// Finds new DJ sets on YouTube for a list of DJs, using the same sources and filters as the
// app's New Sets screen:
//  1. each DJ's official channel uploads (cheap: 1 quota unit per 50 videos)
//  2. the big festival / label channels, read once and matched against every DJ name
//  3. a YouTube search, only for DJs without an official channel on file, and only when
//     `includeSearch` is set (searches cost 100 units, so the server runs them every few hours)
import {
  isLikelySet,
  isLiveOrUpcoming,
  nameInTitlePattern,
  parseISO8601Duration,
} from '../_shared/setFilters.js';

const API = 'https://www.googleapis.com/youtube/v3';
const MIN_SET_MINUTES = 50;
const MIN_CHANNEL_SUBSCRIBERS = 100; // same as the app: skip most fan re-uploads
const MAX_SEARCHES_PER_RUN = 30;

// djs: [{ name, channelId?, searchText?, commonName? }]
// Returns { sets: [{ videoId, title, channelTitle, publishedAt, thumbnail, djNames }], quotaUsed }
// (djNames: which of the given DJs it's a set by)

// skipVideoIds: Set of video ids already announced
// plusChannelIds: Set of channel ids whose titles may have a "+"
export async function findNewSets(opts) {
  const { apiKey, djs, sourceChannels, since, includeSearch, skipVideoIds = new Set() } = opts;
  const plusChannelIds = opts.plusChannelIds ?? new Set();
  const log = opts.log ?? (() => {});
  let quotaUsed = 0;

  const get = async (path, params) => {
    const url = new URL(`${API}/${path}`);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));
    url.searchParams.set('key', apiKey);
    quotaUsed += path === 'search' ? 100 : 1;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`YouTube ${path} ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res.json();
  };

  // a channel's uploads since `since`, newest first
  const recentUploads = async (channelId, maxPages) => {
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
        const id = item.contentDetails?.videoId;
        if (new Date(item.contentDetails?.videoPublishedAt) < since) {
          reachedOlder = true;
          continue;
        }
        if (id) out.push({ id, title: item.snippet?.title ?? '' });
      }
      pageToken = data.nextPageToken;
      if (!pageToken || reachedOlder) break;
    }
    return out;
  };

  // videoId -> which DJs it might be a set by
  const candidates = new Map();
  const add = (videoId, c) => {
    if (skipVideoIds.has(videoId)) return;
    const list = candidates.get(videoId) ?? [];
    if (!list.some((x) => x.djName === c.djName)) list.push(c);
    candidates.set(videoId, list);
  };

  // 1. official channels
  const withChannel = djs.filter((d) => d.channelId);
  const official = await Promise.allSettled(withChannel.map((d) => recentUploads(d.channelId, 1)));
  official.forEach((r, i) => {
    if (r.status === 'rejected') return log(`! ${withChannel[i].name} channel:`, r.reason?.message);
    for (const v of r.value) add(v.id, { djName: withChannel[i].name, official: true });
  });

  // 2. festival / label channels
  const matchers = djs.map((d) => ({ name: d.name, pattern: nameInTitlePattern(d.name) }));
  const festival = await Promise.allSettled(sourceChannels.map((c) => recentUploads(c.channelId, 2)));
  festival.forEach((r, i) => {
    if (r.status === 'rejected') return log(`! ${sourceChannels[i].name}:`, r.reason?.message);
    for (const v of r.value) {
      for (const m of matchers) if (m.pattern.test(v.title)) add(v.id, { djName: m.name, official: false });
    }
  });

  // 3. search, for DJs with no official channel
  if (includeSearch) {
    const noChannel = djs.filter((d) => !d.channelId).slice(0, MAX_SEARCHES_PER_RUN);
    const searches = await Promise.allSettled(
      noChannel.map((d) =>
        get('search', {
          part: 'id',
          q: d.searchText ?? d.name,
          type: 'video',
          order: 'date',
          videoDuration: 'long',
          publishedAfter: since.toISOString(),
          maxResults: 25,
          fields: 'items(id/videoId)',
        })
      )
    );
    searches.forEach((r, i) => {
      if (r.status === 'rejected') return log(`! search ${noChannel[i].name}:`, r.reason?.message);
      for (const item of r.value.items ?? []) {
        if (item.id?.videoId) add(item.id.videoId, { djName: noChannel[i].name, official: false });
      }
    });
  }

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

  // which DJs each video passes the filters for (a DJ's own uploads skip the name checks,
  // even when they were found on another source)
  const djByName = new Map(djs.map((d) => [d.name, d]));
  const passing = [];
  for (const video of details) {
    const title = video.snippet?.title ?? '';
    const channel = video.snippet?.channelTitle ?? '';
    if (new Date(video.snippet?.publishedAt) < since) continue;
    if (isLiveOrUpcoming(video)) continue;
    if (parseISO8601Duration(video.contentDetails?.duration) < MIN_SET_MINUTES) continue;
    const ok = (candidates.get(video.id) ?? []).filter((c) => {
      const dj = djByName.get(c.djName);
      const ownUpload = c.official || (!!dj?.channelId && video.snippet?.channelId === dj.channelId);
      return isLikelySet(title, channel, c.djName, {
        officialChannel: ownUpload,
        commonName: !!dj?.commonName,
        allowPlus: plusChannelIds.has(video.snippet?.channelId),
      });
    });
    if (!ok.length) continue;
    passing.push({
      video,
      djNames: ok.map((c) => c.djName),
      needsChannelCheck: !ok.some((c) => c.official),
    });
  }

  // drop uploads from tiny channels (fan re-uploads), except from the DJ's own channel
  const channelIds = [...new Set(passing.filter((p) => p.needsChannelCheck).map((p) => p.video.snippet.channelId))];
  const subscribers = new Map();
  for (let i = 0; i < channelIds.length; i += 50) {
    const data = await get('channels', {
      part: 'statistics',
      id: channelIds.slice(i, i + 50).join(','),
      fields: 'items(id,statistics(subscriberCount,hiddenSubscriberCount))',
    });
    for (const ch of data.items ?? []) {
      if (ch.statistics?.hiddenSubscriberCount) continue;
      const n = Number(ch.statistics?.subscriberCount);
      if (Number.isFinite(n)) subscribers.set(ch.id, n);
    }
  }

  const sets = [];
  for (const p of passing) {
    const count = subscribers.get(p.video.snippet.channelId);
    if (p.needsChannelCheck && count !== undefined && count < MIN_CHANNEL_SUBSCRIBERS) continue;
    const t = p.video.snippet.thumbnails ?? {};
    sets.push({
      videoId: p.video.id,
      title: p.video.snippet.title,
      channelTitle: p.video.snippet.channelTitle,
      publishedAt: p.video.snippet.publishedAt,
      thumbnail: t.high?.url ?? t.medium?.url ?? t.default?.url ?? null,
      djNames: p.djNames,
    });
  }
  return { sets, quotaUsed };
}
