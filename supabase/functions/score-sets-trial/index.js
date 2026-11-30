// score-sets-trial: a practice run for wider new-set alerts. Every 6 hours (pg_cron, see
// supabase/sql/score-sets-trial.sql) it searches YouTube for every followed DJ, scores what
// it finds, and writes down what WOULD have been an alert.
//
// It never sends anything: there is no push code here and it never reads push_tokens.
// Real alerts are still sent by notify-new-sets, which this doesn't touch.
//
// Tables: trial_sets (one row per video + DJ, scored once) and trial_runs (one row per run).
// Secrets: YOUTUBE_API_KEY, CRON_SECRET (shared with notify-new-sets).
// Try it without saving anything: POST with ?dry=1 (same x-cron-secret header).
// To stop the trial: select cron.unschedule('score-sets-trial');
import { createClient } from '@supabase/supabase-js';
import { findAndScore } from './finder.js';
import config from '../_shared/djChannels.json' with { type: 'json' };

const LOOKBACK_DAYS = 7; // only videos posted this recently
const MAX_PAST_VIDEOS = 500; // newest scored videos to check for re-uploads
const MAX_DJS = 40; // 2 searches each, 4 runs a day = at most 320 of the 1,000 daily searches

// Festival / label channels and every DJ's official channel (not just followed DJs'):
// a "+" in a title is fine there
const PLUS_CHANNEL_IDS = new Set(
  [...config.sourceChannels, ...config.djs].map((c) => c.channelId).filter(Boolean)
);

const norm = (s) => (s ?? '').trim().toLowerCase();
const check = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) {
    return new Response('Unauthorized', { status: 401 });
  }
  const dry = new URL(req.url).searchParams.get('dry') === '1';
  const startedAt = new Date();
  let db;
  let runId = null;

  try {
    db = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), {
      auth: { persistSession: false },
    });

    // written first, so a run that crashes or times out still leaves a trace
    if (!dry) {
      const row = check(
        await db.from('trial_runs').insert({ started_at: startedAt.toISOString() }).select('id').single()
      );
      runId = row.id;
    }

    // ---- followed DJs (with their channel / search phrase when djData has them) ----
    const subs = check(await db.from('subscriptions').select('djs(name)'));
    const known = new Map(config.djs.map((d) => [norm(d.name), d]));
    const followed = new Map();
    for (const row of subs) {
      const name = row.djs?.name;
      if (name) followed.set(norm(name), known.get(norm(name)) ?? { name });
    }
    const allDjs = [...followed.keys()].sort().map((k) => followed.get(k));
    const djs = allDjs.slice(0, MAX_DJS);
    const notes = [];
    if (allDjs.length > djs.length) {
      notes.push(`Only searched ${djs.length} of ${allDjs.length} followed DJs (MAX_DJS)`);
    }

    // ---- already scored ----
    const since = new Date(startedAt.getTime() - LOOKBACK_DAYS * 24 * 3600 * 1000);
    const existing = new Map();
    let trialStart = startedAt;
    if (!dry) {
      for (const r of check(
        await db
          .from('trial_sets')
          .select('video_id, dj_name, newest_found_at, best_found_at')
          .gte('published_at', since.toISOString())
      )) {
        existing.set(`${r.video_id}|${r.dj_name}`, r);
      }
      const first = check(
        await db.from('trial_runs').select('started_at').eq('ok', true).order('started_at').limit(1)
      );
      if (first.length) trialStart = new Date(first[0].started_at);
    }

    const past = check(
      await db
        .from('trial_sets')
        .select('video_id')
        .order('found_at', { ascending: false })
        .limit(MAX_PAST_VIDEOS)
    );

    const out = await findAndScore({
      apiKey: Deno.env.get('YOUTUBE_API_KEY'),
      djs,
      sourceChannels: config.sourceChannels,
      plusChannelIds: PLUS_CHANNEL_IDS,
      since,
      scored: new Set(existing.keys()),
      pastVideoIds: past.map((r) => r.video_id),
    });
    const ok = out.searches === 0 || out.searchesOk > 0;

    // ---- save ----
    const now = new Date();
    if (!dry && out.results.length) {
      const rows = out.results.map((r) => ({
        video_id: r.videoId,
        dj_name: r.djName,
        title: r.title,
        channel: r.channel,
        channel_id: r.channelId,
        channel_kind: r.kind,
        subscribers: r.subscribers,
        tier: r.tier,
        points: r.points,
        reasons: r.reasons,
        would_alert: r.wouldAlert,
        // posted before the trial began, so how long it took to find means nothing
        posted_before_trial: new Date(r.publishedAt) < trialStart,
        published_at: r.publishedAt,
        found_at: now.toISOString(),
        hours_to_find: Math.round((now - new Date(r.publishedAt)) / 360000) / 10,
        newest_found_at: r.foundBy.includes('newest') ? now.toISOString() : null,
        best_found_at: r.foundBy.includes('best') ? now.toISOString() : null,
      }));
      // the first score is the one that counts (an alert can't be taken back)
      check(
        await db
          .from('trial_sets')
          .upsert(rows, { onConflict: 'video_id,dj_name', ignoreDuplicates: true })
      );
    }
    if (!dry) {
      // note when the other search finds a video too, to compare how fast each one is
      for (const s of out.seenAgain) {
        const row = existing.get(`${s.videoId}|${s.djName}`);
        const patch = {};
        if (s.foundBy.includes('newest') && !row.newest_found_at) patch.newest_found_at = now.toISOString();
        if (s.foundBy.includes('best') && !row.best_found_at) patch.best_found_at = now.toISOString();
        if (Object.keys(patch).length) {
          check(
            await db.from('trial_sets').update(patch).eq('video_id', s.videoId).eq('dj_name', s.djName)
          );
        }
      }
    }

    const count = (tier) => out.results.filter((r) => r.tier === tier).length;
    const summary = {
      djs: djs.length,
      searches: out.searches,
      quota_units: out.quotaUnits,
      new_videos: out.results.length,
      high: count('HIGH'),
      unsure: count('UNSURE'),
      low: count('LOW'),
      would_alert: out.results.filter((r) => r.wouldAlert).length,
      postponed: out.postponed,
      errors: [...notes, ...out.errors].slice(0, 20),
    };
    if (runId) {
      check(
        await db
          .from('trial_runs')
          .update({ ...summary, ok, finished_at: new Date().toISOString() })
          .eq('id', runId)
      );
    }
    return json(
      { ok, dry, ...summary, seconds: (Date.now() - startedAt) / 1000, results: out.results },
      ok ? 200 : 500
    );
  } catch (e) {
    const message = String(e?.message ?? e);
    console.error('score-sets-trial failed:', message);
    if (runId) {
      await db
        .from('trial_runs')
        .update({ ok: false, errors: [message], finished_at: new Date().toISOString() })
        .eq('id', runId);
    }
    return json({ ok: false, error: message }, 500);
  }
});

function json(body, status = 200) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
