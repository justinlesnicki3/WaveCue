// Searches YouTube for recent sets by each DJ (newest-first AND best-match) and scores what
// passes the usual filters. Only reads from YouTube: no database, no notifications.
import { isLikelySet, isLiveOrUpcoming, parseISO8601Duration } from '../_shared/setFilters.js';
import { exactSeconds, score } from '../_shared/setScorer.js';

const API = 'https://www.googleapis.com/youtube/v3';
const MIN_SET_MINUTES = 50;
const MIN_CHANNEL_SUBSCRIBERS = 100; // same as the app
const AT_ONCE = 5; // YouTube requests in flight
const HISTORY_PAGES = 8; // up to 400 earlier uploads to judge a channel
const KNOWN_PAGES = 2; // up to 100 uploads per trusted channel, to spot copies
const EXCLUDE = ' -style -styles -mashup'; // same as the app's New Sets search

// Runs fn on every item, a few at a time; one failure doesn't stop the rest
async function forEach(items, fn, onError) {
  const queue = [...items];
  const worker = async () => {
    while (queue.length) {
      const item = queue.shift();
      try {
        await fn(item);
      } catch (e) {
        onError(item, e);
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
}

// djs: [{ name, channelId?, searchText?, commonName? }]
// scored: Set of "videoId|djName" already scored on an earlier run. Their score is final, so
//   they're only reported back with which searches found them this time.
// Returns { results, seenAgain, searches, quotaUnits, errors, searchesOk }
// pastVideoIds: videos scored on earlier runs, so new ones can be checked against them too
// plusChannelIds: Set of channel ids whose titles may have a "+"
export async function findAndScore({
  apiKey,
  djs,
  sourceChannels,
  since,
  scored = new Set(),
  pastVideoIds = [],
  plusChannelIds = new Set(),
}) {
  let searches = 0;
  let quotaUnits = 0; // everything except searches
  let searchesOk = 0;
  const errors = [];
  const fail = (what, e) => errors.push(`${what}: ${e?.message ?? e}`);

  const get = async (path, params) => {
    const url = new URL(`${API}/${path}`);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));
    url.searchParams.set('key', apiKey);
    if (path === 'search') searches++;
    else quotaUnits++;
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) {
      const body = (await res.text()).replaceAll(apiKey, '***').replace(/\s+/g, ' ');
      throw new Error(`YouTube ${path} ${res.status}: ${body.slice(0, 160)}`);
    }
    return res.json();
  };

  // ---------- 1. search: each DJ twice ----------
  const foundBy = new Map(); // "videoId|djName" -> Set of 'newest' / 'best'
  const jobs = djs.flatMap((dj) => [
    { dj, by: 'newest', order: 'date' },
    { dj, by: 'best', order: 'relevance' },
  ]);
  await forEach(
    jobs,
    async ({ dj, by, order }) => {
      const data = await get('search', {
        part: 'id',
        q: (dj.searchText ?? dj.name) + EXCLUDE,
        type: 'video',
        order,
        videoDuration: 'long',
        publishedAfter: since.toISOString(),
        maxResults: 50,
        fields: 'items(id/videoId)',
      });
      searchesOk++;
      for (const item of data.items ?? []) {
        const id = item.id?.videoId;
        if (!id) continue;
        const key = `${id}|${dj.name}`;
        if (!foundBy.has(key)) foundBy.set(key, new Set());
        foundBy.get(key).add(by);
      }
    },
    ({ dj, by }, e) => fail(`search ${dj.name} (${by})`, e)
  );

  const split = (key) => {
    const i = key.indexOf('|'); // video ids never contain "|"
    return { videoId: key.slice(0, i), djName: key.slice(i + 1) };
  };
  const seenAgain = [];
  const fresh = [];
  for (const [key, by] of foundBy) {
    const entry = { ...split(key), foundBy: [...by] };
    (scored.has(key) ? seenAgain : fresh).push(entry);
  }

  // ---------- 2. video details + the usual filters ----------
  const toVideo = (v) => ({
    id: v.id,
    title: v.snippet?.title ?? '',
    channel: v.snippet?.channelTitle ?? '',
    channelId: v.snippet?.channelId,
    publishedAt: v.snippet?.publishedAt,
    min: parseISO8601Duration(v.contentDetails?.duration),
    sec: exactSeconds(v.contentDetails?.duration),
    live: isLiveOrUpcoming(v),
  });
  const loadVideos = async (ids) => {
    const out = [];
    for (let i = 0; i < ids.length; i += 50) {
      const data = await get('videos', {
        part: 'contentDetails,snippet',
        id: ids.slice(i, i + 50).join(','),
        fields:
          'items(id,contentDetails/duration,snippet(title,channelId,channelTitle,publishedAt,liveBroadcastContent))',
      });
      out.push(...(data.items ?? []).map(toVideo));
    }
    return out;
  };

  const videos = new Map(
    (await loadVideos([...new Set(fresh.map((f) => f.videoId))])).map((v) => [v.id, v])
  );
  const djByName = new Map(djs.map((d) => [d.name, d]));
  const sourceIds = new Set(sourceChannels.map((c) => c.channelId));
  let candidates = [];
  for (const entry of fresh) {
    const v = videos.get(entry.videoId);
    const dj = djByName.get(entry.djName);
    if (!v || v.live || v.min < MIN_SET_MINUTES || new Date(v.publishedAt) < since) continue;
    const own = !!dj.channelId && v.channelId === dj.channelId;
    const passes = isLikelySet(v.title, v.channel, dj.name, {
      officialChannel: own,
      commonName: !!dj.commonName,
      allowPlus: plusChannelIds.has(v.channelId),
    });
    if (!passes) continue;
    candidates.push({ ...entry, v, kind: own ? 'own' : sourceIds.has(v.channelId) ? 'source' : 'other' });
  }

  // ---------- 3. channel size ----------
  const subscribers = new Map(); // channel id -> count (null = hidden)
  const channelIds = [...new Set(candidates.map((c) => c.v.channelId))];
  for (let i = 0; i < channelIds.length; i += 50) {
    const data = await get('channels', {
      part: 'statistics',
      id: channelIds.slice(i, i + 50).join(','),
      fields: 'items(id,statistics(subscriberCount,hiddenSubscriberCount))',
    });
    for (const ch of data.items ?? []) {
      const n = Number(ch.statistics?.subscriberCount);
      subscribers.set(ch.id, ch.statistics?.hiddenSubscriberCount || !Number.isFinite(n) ? null : n);
    }
  }
  candidates = candidates.filter((c) => {
    const n = subscribers.get(c.v.channelId);
    return c.kind === 'own' || n == null || n >= MIN_CHANNEL_SUBSCRIBERS;
  });

  // ---------- 4. channel history, and trusted uploads to compare against ----------
  const readUploads = async (channelId, maxPages) => {
    const ids = [];
    let pageToken;
    for (let page = 0; page < maxPages; page++) {
      const data = await get('playlistItems', {
        part: 'contentDetails',
        playlistId: 'UU' + channelId.slice(2),
        maxResults: 50,
        pageToken,
        fields: 'items(contentDetails/videoId),nextPageToken',
      });
      ids.push(...(data.items ?? []).map((x) => x.contentDetails?.videoId).filter(Boolean));
      pageToken = data.nextPageToken;
      if (!pageToken) break;
    }
    return loadVideos(ids);
  };

  const unknown = candidates.filter((c) => c.kind === 'other');
  const history = new Map(); // channel id -> its uploads
  const known = [];
  let knownOk = true;
  if (unknown.length) {
    await forEach(
      [...new Set(unknown.map((c) => c.v.channelId))],
      async (id) => history.set(id, await readUploads(id, HISTORY_PAGES)),
      (id, e) => fail(`history of ${id}`, e)
    );
    const ownIds = unknown.map((c) => djByName.get(c.djName).channelId).filter(Boolean);
    await forEach(
      [...new Set([...ownIds, ...sourceIds])],
      async (id) => {
        for (const v of await readUploads(id, KNOWN_PAGES)) known.push({ ...v, trusted: true });
      },
      (id, e) => {
        knownOk = false;
        fail(`trusted uploads of ${id}`, e);
      }
    );

    // Also compare with everything else these searches found, even videos that are too small
    // to score, and with videos scored before. That catches fan copies of each other.
    const haveIds = new Set([...known.map((v) => v.id), ...videos.keys()]);
    try {
      const past = await loadVideos([...new Set(pastVideoIds)].filter((id) => !haveIds.has(id)));
      known.push(...[...videos.values(), ...past].filter((v) => !known.some((k) => k.id === v.id)));
    } catch (e) {
      knownOk = false;
      fail('earlier videos', e);
    }
  }

  // ---------- 5. score ----------
  const results = [];
  let postponed = 0;
  for (const c of candidates) {
    // scores are final, so never guess with missing information: the next run tries again
    if (c.kind === 'other' && (!knownOk || !history.has(c.v.channelId))) {
      postponed++;
      continue;
    }
    const subs = subscribers.get(c.v.channelId) ?? null;
    const s = score(c.v, c.djName, {
      kind: c.kind,
      subs,
      history: history.get(c.v.channelId) ?? [],
      known,
    });
    results.push({
      videoId: c.videoId,
      djName: c.djName,
      foundBy: c.foundBy,
      title: c.v.title,
      channel: c.v.channel,
      channelId: c.v.channelId,
      publishedAt: c.v.publishedAt,
      kind: c.kind,
      subscribers: subs,
      tier: s.tier,
      points: s.points,
      reasons: s.why,
      // own / festival channels already get real alerts, so only count the ones that are new
      wouldAlert: s.tier === 'HIGH' && c.kind === 'other',
    });
  }
  return { results, seenAgain, postponed, searches, searchesOk, quotaUnits, errors };
}
