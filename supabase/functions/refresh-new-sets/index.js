// refresh-new-sets: keeps the New Sets cache (public.new_sets) up to date, so the app reads one
// list instead of every phone searching YouTube. See supabase/sql/new-sets-cache.sql.
//
// Two ways it's called:
//  - by pg_cron every 2 hours (x-cron-secret header): every followed DJ's own channel and the
//    festival channels (last few days); a YouTube search per DJ every SEARCH_EVERY_HOURS;
//    DJs seen for the first time get the full NEW_SETS_DAYS window.
//  - by the app when someone follows a DJ (signed-in user's token, body { dj: "name" }):
//    looks up that one DJ right away (unless it was looked up in the last few minutes) and
//    returns its sets.
// The scheduled run also keeps the DJ pictures (public.dj_avatars) fresh: about once a day it
// reads every listed DJ's channel picture (1 quota unit per 50 channels). ?avatars=1 forces it.
// ?dry=1 (with the cron secret): finds sets but saves nothing.
// Secrets: YOUTUBE_API_KEY, CRON_SECRET.
import { createClient } from '@supabase/supabase-js';
import { findSets } from './finder.js';
import config from '../_shared/djChannels.json' with { type: 'json' };

const NEW_SETS_DAYS = 45; // the app's New Sets window
const RECENT_DAYS = 3; // regular runs only look this far back on channels
const SEARCH_EVERY_HOURS = 6; // each DJ is searched at most this often
const SEARCH_DAYS = 7; // regular searches look this far back
const MAX_SEARCHES_PER_RUN = 40;
const KEEP_DAYS = 60; // sets older than this are removed
const ON_DEMAND_MIN_MINUTES = 10; // a DJ followed again within this long isn't looked up again
const AVATAR_EVERY_HOURS = 24; // DJ pictures are read again after this long

// a "+" is fine in titles from the festival channels and any DJ's official channel; the same
// channels count as official for search results
const LISTED_CHANNEL_IDS = new Set(
  [...config.sourceChannels, ...config.djs].map((c) => c.channelId).filter(Boolean)
);

const norm = (s) => (s ?? '').trim().toLowerCase();
const daysAgo = (d) => new Date(Date.now() - d * 24 * 3600 * 1000);
const hoursAgo = (h) => new Date(Date.now() - h * 3600 * 1000);
const json = (body, status = 200) =>
  new Response(JSON.stringify(body, null, 2), { status, headers: { 'Content-Type': 'application/json' } });

// djData's entry (official channel, search phrase...) for a DJ name, or just the name
const KNOWN = new Map(config.djs.map((d) => [norm(d.name), d]));
const djFor = (name) => {
  const d = KNOWN.get(norm(name)) ?? { name };
  return { key: norm(name), name: d.name ?? name, channelId: d.channelId, searchText: d.searchText, commonName: d.commonName };
};

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const dry = url.searchParams.get('dry') === '1';
  const db = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false },
  });

  // who's calling: the scheduled job, or a signed-in person in the app
  const secret = Deno.env.get('CRON_SECRET');
  const fromCron = !!secret && req.headers.get('x-cron-secret') === secret;
  let fromUser = false;
  if (!fromCron) {
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (token) {
      const { data } = await db.auth.getUser(token);
      fromUser = !!data?.user;
    }
  }
  if (!fromCron && !fromUser) return json({ ok: false, error: 'Unauthorized' }, 401);

  const log = [];
  const say = (...a) => {
    const line = a.map(String).join(' ');
    log.push(line);
    console.log(line);
  };

  try {
    const { data: djRows, error: djErr } = await db.from('new_sets_djs').select('*');
    if (djErr) throw djErr;
    const stateByKey = new Map((djRows ?? []).map((r) => [r.dj_key, r]));

    // ---- the app: someone just followed a DJ ----
    if (!fromCron) {
      const body = await req.json().catch(() => ({}));
      const name = String(body?.dj ?? '').trim();
      if (!name || name.length > 100) return json({ ok: false, error: 'Missing DJ name' }, 400);
      const dj = djFor(name);
      const state = stateByKey.get(dj.key);
      const fresh = state?.last_searched_at && new Date(state.last_searched_at) > hoursAgo(ON_DEMAND_MIN_MINUTES / 60);
      if (!fresh) await lookUp(db, [dj], { full: true, dry: false, say });
      const { data: sets, error } = await db
        .from('new_sets')
        .select('*')
        .eq('dj_key', dj.key)
        .gte('published_at', daysAgo(NEW_SETS_DAYS).toISOString())
        .order('published_at', { ascending: false });
      if (error) throw error;
      return json({ ok: true, dj: dj.name, lookedUp: !fresh, sets });
    }

    // ---- the schedule: DJ pictures, then every followed DJ ----
    if (!dry) await refreshAvatars(db, { force: url.searchParams.get('avatars') === '1', say });

    const { data: subs, error: subsErr } = await db.from('subscriptions').select('djs(name)');
    if (subsErr) throw subsErr;
    const names = new Map();
    for (const row of subs ?? []) if (row.djs?.name) names.set(norm(row.djs.name), row.djs.name);
    if (!names.size) return json({ ok: true, message: 'Nobody follows anyone yet' });
    const djs = [...names.values()].map(djFor);

    // first time: the whole window; otherwise the last few days, plus searches when due
    const isNew = (dj) => !stateByKey.get(dj.key)?.last_checked_at;
    const newDjs = djs.filter(isNew);
    const knownDjs = djs.filter((d) => !isNew(d));
    const searchDue = knownDjs
      .filter((d) => {
        const last = stateByKey.get(d.key)?.last_searched_at;
        return !last || new Date(last) < hoursAgo(SEARCH_EVERY_HOURS - 0.25);
      })
      .sort((a, b) => String(stateByKey.get(a.key)?.last_searched_at ?? '').localeCompare(String(stateByKey.get(b.key)?.last_searched_at ?? '')))
      .slice(0, MAX_SEARCHES_PER_RUN);

    const results = [];
    if (newDjs.length) results.push(await lookUp(db, newDjs, { full: true, dry, say }));
    if (knownDjs.length) results.push(await lookUp(db, knownDjs, { full: false, searchKeys: searchDue.map((d) => d.key), dry, say }));

    if (!dry) {
      const { error } = await db.from('new_sets').delete().lt('published_at', daysAgo(KEEP_DAYS).toISOString());
      if (error) say('Could not remove old sets:', error.message);
    }

    return json({
      ok: true,
      dry,
      djs: djs.length,
      newDjs: newDjs.map((d) => d.name),
      searched: results.flatMap((r) => r.searched).length,
      quotaUnits: results.reduce((n, r) => n + r.quotaUsed, 0),
      setsFound: results.reduce((n, r) => n + r.sets.length, 0),
      errors: results.flatMap((r) => r.errors),
      ...(dry ? { sets: results.flatMap((r) => r.sets) } : {}),
      log,
    });
  } catch (e) {
    say('Failed:', e?.message ?? e);
    return json({ ok: false, error: String(e?.message ?? e), log }, 500);
  }
});

// Looks up a group of DJs and saves what's found.
//  full: the whole New Sets window and a search for every DJ (DJs seen for the first time)
//  otherwise: channels for the last few days, and searches only for searchKeys
async function lookUp(db, djs, { full, searchKeys = [], dry, say }) {
  const since = full ? daysAgo(NEW_SETS_DAYS) : daysAgo(RECENT_DAYS);
  const result = await findSets({
    apiKey: Deno.env.get('YOUTUBE_API_KEY'),
    djs,
    sourceChannels: config.sourceChannels,
    since,
    searchDjs: full ? djs.map((d) => d.key) : searchKeys,
    searchSince: full ? daysAgo(NEW_SETS_DAYS) : daysAgo(SEARCH_DAYS),
    plusChannelIds: LISTED_CHANNEL_IDS,
    listedChannelIds: LISTED_CHANNEL_IDS,
    log: say,
  });
  say(
    `${full ? 'Full' : 'Regular'} look-up of ${djs.length} DJ(s): ${result.sets.length} set(s), ` +
      `${result.searched.length} search(es), ${result.quotaUsed} quota units, ${result.errors.length} error(s)`
  );
  for (const e of result.errors) say('!', e);
  if (dry) return result;

  const now = new Date().toISOString();
  if (result.sets.length) {
    const rows = result.sets.map((s) => ({
      video_id: s.videoId,
      dj_key: s.djKey,
      dj_name: s.djName,
      title: s.title,
      channel_title: s.channelTitle,
      channel_id: s.channelId,
      published_at: s.publishedAt,
      thumbnail: s.thumbnail,
      found_by: s.foundBy,
      last_seen_at: now,
    }));
    const { error } = await db.from('new_sets').upsert(rows, { onConflict: 'video_id,dj_key' });
    if (error) throw error;
  }

  // remember when each DJ was looked up (a DJ whose own channel failed isn't marked checked,
  // so a full look-up is tried again next time)
  const failed = new Set(result.errors.map((e) => e.split(' channel:')[0]));
  const searched = new Set(result.searched);
  const state = djs
    .filter((d) => !(full && failed.has(d.name)))
    .map((d) => ({
      dj_key: d.key,
      dj_name: d.name,
      last_checked_at: now,
      ...(searched.has(d.key) ? { last_searched_at: now } : {}),
    }));
  // two passes so DJs that weren't searched keep their last search time
  const withSearch = state.filter((s) => s.last_searched_at);
  const withoutSearch = state.filter((s) => !s.last_searched_at);
  for (const rows of [withSearch, withoutSearch]) {
    if (!rows.length) continue;
    const { error } = await db.from('new_sets_djs').upsert(rows, { onConflict: 'dj_key' });
    if (error) throw error;
  }
  return result;
}

// Saves each listed DJ's YouTube channel picture in public.dj_avatars (the app shows these
// instead of bundled photos). Runs when a DJ has no picture yet, or the oldest is a day old.
// Never touches override_url (a licensed photo set by hand). A failure here only logs.
async function refreshAvatars(db, { force, say }) {
  try {
    const listed = config.djs.filter((d) => d.channelId);
    const { data: rows, error } = await db.from('dj_avatars').select('dj_key, avatar_url, updated_at');
    if (error) throw error;
    const byKey = new Map((rows ?? []).map((r) => [r.dj_key, r]));
    const due = force || listed.some((d) => {
      const r = byKey.get(norm(d.name));
      return !r?.avatar_url || new Date(r.updated_at) < hoursAgo(AVATAR_EVERY_HOURS);
    });
    if (!due) return;

    const apiKey = Deno.env.get('YOUTUBE_API_KEY');
    const pictureByChannel = new Map();
    for (let i = 0; i < listed.length; i += 50) {
      const ids = listed.slice(i, i + 50).map((d) => d.channelId).join(',');
      const res = await fetch(
        `https://www.googleapis.com/youtube/v3/channels?part=snippet&maxResults=50&id=${ids}&key=${apiKey}`
      );
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message ?? `YouTube ${res.status}`);
      for (const ch of body.items ?? []) {
        const t = ch.snippet?.thumbnails ?? {};
        const pic = (t.high ?? t.medium ?? t.default)?.url;
        if (pic) pictureByChannel.set(ch.id, pic);
      }
    }

    const now = new Date().toISOString();
    const upserts = listed
      .filter((d) => pictureByChannel.has(d.channelId))
      .map((d) => ({
        dj_key: norm(d.name),
        dj_name: d.name,
        channel_id: d.channelId,
        avatar_url: pictureByChannel.get(d.channelId),
        updated_at: now,
      }));
    if (upserts.length) {
      const { error: upErr } = await db.from('dj_avatars').upsert(upserts, { onConflict: 'dj_key' });
      if (upErr) throw upErr;
    }
    say(`DJ pictures: ${upserts.length} of ${listed.length} saved`);
  } catch (e) {
    say('Could not refresh DJ pictures:', e?.message ?? e);
  }
}
