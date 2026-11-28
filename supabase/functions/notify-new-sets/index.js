// notify-new-sets: runs every 30 minutes (scheduled with pg_cron, see
// supabase/sql/schedule-notify-new-sets.sql). Looks for new sets by every DJ that anyone
// is subscribed to, and sends a push notification to each subscriber's phone(s).
//
// Each set is announced once (remembered in the announced_sets table). Only sets from the
// last LOOKBACK_HOURS count, so there's never a burst of old sets.
//
// Secrets (supabase secrets set ...): YOUTUBE_API_KEY, CRON_SECRET.
// Test without sending anything: POST with ?dry=1 (same x-cron-secret header).
// Send one test alert to the most recently registered phone: ?test=latest
import { createClient } from '@supabase/supabase-js';
import { findNewSets } from './checker.js';
import config from '../_shared/djChannels.json' with { type: 'json' };

const LOOKBACK_HOURS = 48; // only sets published this recently count as "new"
const SEARCH_EVERY_HOURS = 3; // YouTube searches (for DJs without a channel) are expensive
const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

// Festival / label channels and every DJ's official channel (not just followed DJs'):
// a "+" in a title is fine there
const PLUS_CHANNEL_IDS = new Set(
  [...config.sourceChannels, ...config.djs].map((c) => c.channelId).filter(Boolean)
);

const norm = (s) => (s ?? '').trim().toLowerCase();

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) {
    return new Response('Unauthorized', { status: 401 });
  }
  const params = new URL(req.url).searchParams;
  const dry = params.get('dry') === '1';
  const log = [];
  const say = (...a) => {
    const line = a.map(String).join(' ');
    log.push(line);
    console.log(line);
  };

  try {
    const db = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), {
      auth: { persistSession: false },
    });

    // ---- test: ?test=latest sends one test alert to the most recently registered phone ----
    if (params.get('test') === 'latest') {
      const { data: rows, error } = await db
        .from('push_tokens')
        .select('token, platform, updated_at')
        .order('updated_at', { ascending: false })
        .limit(1);
      if (error) throw error;
      const { count } = await db.from('push_tokens').select('token', { count: 'exact', head: true });
      if (!rows?.length) return json({ ok: false, message: 'No phones registered yet', phones: count ?? 0 });
      const res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify([
          {
            to: rows[0].token,
            title: 'WaveCue test alert',
            body: 'New set alerts are working. Tap to open New Sets.',
            sound: 'default',
            data: { type: 'new_set' },
          },
        ]),
      });
      return json({
        ok: res.ok,
        phones: count ?? 0,
        sentTo: { platform: rows[0].platform, registered: rows[0].updated_at },
        expo: await res.json().catch(() => null),
      });
    }

    // ---- who follows whom ----
    const { data: subs, error: subsErr } = await db.from('subscriptions').select('user_id, djs(name)');
    if (subsErr) throw subsErr;
    const usersByDj = new Map(); // normalized DJ name -> Set of user ids
    const nameByDj = new Map(); // normalized -> name as stored
    for (const row of subs ?? []) {
      const name = row.djs?.name;
      if (!name) continue;
      const key = norm(name);
      if (!usersByDj.has(key)) usersByDj.set(key, new Set());
      usersByDj.get(key).add(row.user_id);
      nameByDj.set(key, name);
    }
    if (!usersByDj.size) return json({ ok: true, message: 'No subscriptions yet', log });

    // subscribed DJs, with their official channel / search phrase when djData has them
    const known = new Map(config.djs.map((d) => [norm(d.name), d]));
    const djs = [...usersByDj.keys()].map((key) => known.get(key) ?? { name: nameByDj.get(key) });

    // ---- what's already been announced ----
    const since = new Date(Date.now() - LOOKBACK_HOURS * 3600 * 1000);
    const { data: announced, error: annErr } = await db
      .from('announced_sets')
      .select('video_id')
      .gte('announced_at', new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString());
    if (annErr) throw annErr;
    const skip = new Set((announced ?? []).map((r) => r.video_id));

    const includeSearch = new Date().getUTCHours() % SEARCH_EVERY_HOURS === 0 && new Date().getUTCMinutes() < 30;
    const { sets, quotaUsed } = await findNewSets({
      apiKey: Deno.env.get('YOUTUBE_API_KEY'),
      djs,
      sourceChannels: config.sourceChannels,
      plusChannelIds: PLUS_CHANNEL_IDS,
      since,
      includeSearch,
      skipVideoIds: skip,
      log: say,
    });
    say(`Checked ${djs.length} DJs (search: ${includeSearch}), ${quotaUsed} quota units, ${sets.length} new set(s)`);

    if (!sets.length) return json({ ok: true, newSets: 0, quotaUsed, log });

    // ---- one notification per (person, set) ----
    const messagesFor = new Map(); // user id -> sets
    for (const set of sets) {
      const users = new Set();
      for (const dj of set.djNames) for (const u of usersByDj.get(norm(dj)) ?? []) users.add(u);
      for (const u of users) {
        if (!messagesFor.has(u)) messagesFor.set(u, []);
        messagesFor.get(u).push(set);
      }
    }

    const { data: tokens, error: tokErr } = await db
      .from('push_tokens')
      .select('token, user_id')
      .in('user_id', [...messagesFor.keys()]);
    if (tokErr) throw tokErr;

    const messages = [];
    for (const { token, user_id } of tokens ?? []) {
      for (const set of messagesFor.get(user_id) ?? []) {
        const dj = set.djNames.map((d) => known.get(norm(d))?.name ?? nameByDj.get(norm(d)) ?? d).join(' & ');
        messages.push({
          to: token,
          title: `New set from ${dj}`,
          body: set.title,
          sound: 'default',
          data: { type: 'new_set', videoId: set.videoId, title: set.title, djName: dj },
        });
      }
    }

    if (dry) {
      say(`Dry run: would send ${messages.length} notification(s)`);
    } else {
      const dead = await sendPush(messages, say);
      if (dead.length) await db.from('push_tokens').delete().in('token', dead);
    }

    if (!dry) {
      const { error: insErr } = await db.from('announced_sets').upsert(
        sets.map((s) => ({
          video_id: s.videoId,
          title: s.title,
          dj_names: s.djNames,
          published_at: s.publishedAt,
        })),
        { onConflict: 'video_id' }
      );
      if (insErr) throw insErr;
    }

    return json({
      ok: true,
      dry,
      quotaUsed,
      newSets: sets.map((s) => ({ dj: s.djNames, title: s.title, videoId: s.videoId })),
      notifications: messages.length,
      log,
    });
  } catch (e) {
    say('Error:', e?.message ?? e);
    return json({ ok: false, error: String(e?.message ?? e), log }, 500);
  }
});

// Sends through Expo's push service (100 per request). Returns tokens of phones that no
// longer accept notifications (app deleted), so they can be removed.
async function sendPush(messages, say) {
  const dead = [];
  for (let i = 0; i < messages.length; i += 100) {
    const batch = messages.slice(i, i + 100);
    const res = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(batch),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      say('Expo push error:', res.status, JSON.stringify(body).slice(0, 300));
      continue;
    }
    (body.data ?? []).forEach((ticket, j) => {
      if (ticket.status === 'error') {
        say('Push failed:', ticket.message);
        if (ticket.details?.error === 'DeviceNotRegistered') dead.push(batch[j].to);
      }
    });
  }
  say(`Sent ${messages.length} notification(s)`);
  return dead;
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
