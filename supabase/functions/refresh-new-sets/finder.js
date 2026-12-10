// Finds DJ sets for the New Sets cache, with the same sources and rules as the app's New Sets
// tab (services/youtube.js + AppContext.refreshTrackedDJs):
//  1. each DJ's official channel uploads                    (cheap: 1 unit per 50 videos)
//  2. the listed festival / label channels, read once and matched against every DJ name
//  3. a YouTube search for each DJ                           (expensive: 100 units each)
// and the same filters: real-set checks (setFilters.js), 50+ minutes, not live/upcoming, no
// tiny channels, and for search results official uploads only: the DJ's own channel, any
// listed channel, a 25k+ subscriber channel, or a venue / event channel (setScorer.js).
import {
  isLikelySet,
  isLiveOrUpcoming,
  nameInTitlePattern,
  parseISO8601Duration,
} from '../_shared/setFilters.js';
import { organiserHistory, isOrganiser } from '../_shared/setScorer.js';

const API = 'https://www.googleapis.com/youtube/v3';
const MIN_SET_MINUTES = 50;
const MIN_CHANNEL_SUBSCRIBERS = 100; // smaller = most likely a fan re-upload
const TRUSTED_CHANNEL_SUBSCRIBERS = 25000; // search results from channels this big count
const SEARCH_EXCLUDE = ['style', 'styles', 'mashup']; // AI "style" mixes flood some names

// opts:
//   djs:            [{ key, name, channelId?, searchText?, commonName? }]
//   sourceChannels: [{ name, channelId }]
//   since:          Date, oldest upload to look at (own + festival channels)
//   searchDjs:      keys of the DJs to search for this run (may be empty)
//   searchSince:    Date, oldest upload for searches
//   plusChannelIds / listedChannelIds: Sets of channel ids
// Returns { sets: [{ videoId, djKey, djName, title, channelTitle, channelId, publishedAt,
//   thumbnail, foundBy }], quotaUsed, searched: [keys], errors: [...] }
export async function findSets(opts) {
  const { apiKey, djs, sourceChannels, since, searchSince, plusChannelIds, listedChannelIds } = opts;
  const searchDjs = new Set(opts.searchDjs ?? []);
  const log = opts.log ?? (() => {});
  const errors = [];
  let quotaUsed = 0;

  const get = async (path, params) => {
    const url = new URL(`${API}/${path}`);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));
    url.searchParams.set('key', apiKey);
    quotaUsed += path === 'search' ? 100 : 1;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`YouTube ${path} ${res.status}: ${(await res.text()).slice(0, 160)}`);
    return res.json();
  };

  // a channel's uploads published after `after`, newest first: [{ id, title }]
  const recentUploads = async (channelId, after, maxPages) => {
    const out = [];
    let pageToken;
    for (let page = 0; page < maxPages; page++) {
      const data = await get('playlistItems', {
        part: 'snippet,contentDetails',
        playlistId: 'UU' + channelId.slice(2),
        maxResults: 50,
        pageToken,
        fields: 'items(snippet/title,contentDetails(videoId,videoPublishedAt)),nextPageToken',
      });
      let reachedOlder = false;
      for (const item of data.items ?? []) {
        if (new Date(item.contentDetails?.videoPublishedAt) < after) {
          reachedOlder = true;
          continue;
        }
        if (item.contentDetails?.videoId) out.push({ id: item.contentDetails.videoId, title: item.snippet?.title ?? '' });
      }
      pageToken = data.nextPageToken;
      if (!pageToken || reachedOlder) break;
    }
    return out;
  };

  // a channel's 100 newest uploads, to tell venue / event channels from fans (about 4 units)
  const channelHistory = async (channelId) => {
    const ids = [];
    let pageToken;
    for (let page = 0; page < 2; page++) {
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
    const uploads = [];
    for (let i = 0; i < ids.length; i += 50) {
      const data = await get('videos', {
        part: 'contentDetails,snippet',
        id: ids.slice(i, i + 50).join(','),
        fields: 'items(contentDetails/duration,snippet(title,publishedAt))',
      });
      for (const v of data.items ?? []) {
        uploads.push({
          title: v.snippet?.title ?? '',
          publishedAt: v.snippet?.publishedAt ?? '',
          min: parseISO8601Duration(v.contentDetails?.duration),
        });
      }
    }
    return uploads;
  };

  // videoId -> [{ djKey, foundBy }]
  const candidates = new Map();
  const add = (videoId, djKey, foundBy) => {
    const list = candidates.get(videoId) ?? [];
    const existing = list.find((c) => c.djKey === djKey);
    // own channel beats festival channel beats search
    const rank = { own: 0, source: 1, search: 2 };
    if (existing) {
      if (rank[foundBy] < rank[existing.foundBy]) existing.foundBy = foundBy;
    } else {
      list.push({ djKey, foundBy });
    }
    candidates.set(videoId, list);
  };

  // 1. official channels
  const withChannel = djs.filter((d) => d.channelId);
  const own = await Promise.allSettled(withChannel.map((d) => recentUploads(d.channelId, since, 2)));
  own.forEach((r, i) => {
    if (r.status === 'rejected') return errors.push(`${withChannel[i].name} channel: ${r.reason?.message}`);
    for (const v of r.value) add(v.id, withChannel[i].key, 'own');
  });

  // 2. festival / label channels, matched against every DJ's name (whole name, any case)
  const matchers = djs.map((d) => ({ key: d.key, pattern: nameInTitlePattern(d.name) }));
  const festival = await Promise.allSettled(sourceChannels.map((c) => recentUploads(c.channelId, since, 4)));
  festival.forEach((r, i) => {
    if (r.status === 'rejected') return errors.push(`${sourceChannels[i].name}: ${r.reason?.message}`);
    for (const v of r.value) for (const m of matchers) if (m.pattern.test(v.title)) add(v.id, m.key, 'source');
  });

  // 3. searches (newest first, long videos only)
  const toSearch = djs.filter((d) => searchDjs.has(d.key));
  const searched = [];
  const searches = await Promise.allSettled(
    toSearch.map((d) =>
      get('search', {
        part: 'id',
        q: [d.searchText || d.name, ...SEARCH_EXCLUDE.map((t) => `-${t}`)].join(' '),
        type: 'video',
        order: 'date',
        videoDuration: 'long',
        publishedAfter: searchSince.toISOString(),
        maxResults: 25,
        fields: 'items(id/videoId)',
      })
    )
  );
  searches.forEach((r, i) => {
    if (r.status === 'rejected') return errors.push(`search ${toSearch[i].name}: ${r.reason?.message}`);
    searched.push(toSearch[i].key);
    for (const item of r.value.items ?? []) if (item.id?.videoId) add(item.id.videoId, toSearch[i].key, 'search');
  });

  // details for every candidate, 50 per request
  const ids = [...candidates.keys()];
  const details = [];
  for (let i = 0; i < ids.length; i += 50) {
    const data = await get('videos', {
      part: 'contentDetails,snippet',
      id: ids.slice(i, i + 50).join(','),
      fields:
        'items(id,contentDetails/duration,snippet(title,channelId,channelTitle,publishedAt,liveBroadcastContent,thumbnails(high,medium,default)))',
    });
    details.push(...(data.items ?? []));
  }

  // the set filters, per (video, DJ)
  const djByKey = new Map(djs.map((d) => [d.key, d]));
  const passing = []; // { video, djKey, foundBy, ownUpload }
  for (const video of details) {
    const title = video.snippet?.title ?? '';
    const channel = video.snippet?.channelTitle ?? '';
    const channelId = video.snippet?.channelId;
    if (isLiveOrUpcoming(video)) continue;
    if (parseISO8601Duration(video.contentDetails?.duration) < MIN_SET_MINUTES) continue;
    for (const c of candidates.get(video.id) ?? []) {
      const dj = djByKey.get(c.djKey);
      if (!dj) continue;
      const oldest = c.foundBy === 'search' ? searchSince : since;
      if (new Date(video.snippet?.publishedAt) < oldest) continue;
      const ownUpload = c.foundBy === 'own' || (!!dj.channelId && channelId === dj.channelId);
      const ok = isLikelySet(title, channel, dj.name, {
        officialChannel: ownUpload,
        commonName: !!dj.commonName,
        allowPlus: plusChannelIds.has(channelId),
      });
      if (ok) passing.push({ video, djKey: c.djKey, foundBy: ownUpload ? 'own' : c.foundBy, ownUpload });
    }
  }

  // subscriber counts for every channel that isn't the DJ's own
  const needCounts = [...new Set(passing.filter((p) => !p.ownUpload).map((p) => p.video.snippet.channelId))];
  const subscribers = new Map();
  for (let i = 0; i < needCounts.length; i += 50) {
    const data = await get('channels', {
      part: 'statistics',
      id: needCounts.slice(i, i + 50).join(','),
      fields: 'items(id,statistics(subscriberCount,hiddenSubscriberCount))',
    });
    for (const ch of data.items ?? []) {
      if (ch.statistics?.hiddenSubscriberCount) continue;
      const n = Number(ch.statistics?.subscriberCount);
      if (Number.isFinite(n)) subscribers.set(ch.id, n);
    }
  }

  // search results from channels that aren't listed or big: keep only venue / event channels
  const unsure = new Set();
  for (const p of passing) {
    const id = p.video.snippet.channelId;
    if (p.foundBy !== 'search' || p.ownUpload || listedChannelIds.has(id)) continue;
    if ((subscribers.get(id) ?? 0) >= TRUSTED_CHANNEL_SUBSCRIBERS) continue;
    unsure.add(id);
  }
  const eventChannels = new Set();
  await Promise.all(
    [...unsure].map(async (id) => {
      try {
        const sample = passing.find((p) => p.video.snippet.channelId === id);
        const history = await channelHistory(id);
        if (isOrganiser(organiserHistory(sample.video.snippet.channelTitle, history, '9999'))) eventChannels.add(id);
      } catch (e) {
        errors.push(`channel check ${id}: ${e?.message}`); // can't tell, so it's left out
      }
    })
  );

  const sets = [];
  for (const p of passing) {
    const id = p.video.snippet.channelId;
    const count = subscribers.get(id);
    if (!p.ownUpload && count !== undefined && count < MIN_CHANNEL_SUBSCRIBERS) {
      log(`skip (${count} subscribers): ${p.video.snippet.title}`);
      continue;
    }
    if (unsure.has(id) && !eventChannels.has(id)) {
      log(`skip (not an official channel): ${p.video.snippet.title} - ${p.video.snippet.channelTitle}`);
      continue;
    }
    const t = p.video.snippet.thumbnails ?? {};
    sets.push({
      videoId: p.video.id,
      djKey: p.djKey,
      djName: djByKey.get(p.djKey).name,
      title: p.video.snippet.title,
      channelTitle: p.video.snippet.channelTitle,
      channelId: id,
      publishedAt: p.video.snippet.publishedAt,
      thumbnail: t.high?.url ?? t.medium?.url ?? t.default?.url ?? null,
      foundBy: p.foundBy,
    });
  }
  return { sets, quotaUsed, searched, errors };
}
