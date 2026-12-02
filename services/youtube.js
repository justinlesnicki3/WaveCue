// youtubeService.js
import axios from 'axios';
import { YOUTUBE_API_KEY } from '@env';
import { DJ_DATABASE } from '../djData';
import { SET_SOURCE_CHANNELS } from '../config/setSources';
// the set filters live with the notification server so both use exactly the same rules
import {
  isLikelySet,
  isLiveOrUpcoming,
  nameInTitlePattern,
  parseISO8601Duration,
} from '../supabase/functions/_shared/setFilters';
import { organiserHistory, isOrganiser } from '../supabase/functions/_shared/setScorer';

const API_KEY = YOUTUBE_API_KEY;
const SEARCH_URL = 'https://www.googleapis.com/youtube/v3/search';
const VIDEO_DETAILS_URL = 'https://www.googleapis.com/youtube/v3/videos';
const CHANNELS_URL = 'https://www.googleapis.com/youtube/v3/channels';
const PLAYLIST_ITEMS_URL = 'https://www.googleapis.com/youtube/v3/playlistItems';

// djData's entry for a DJ (any capitalization); undefined for DJs that aren't in it
const DJ_BY_NAME = new Map(DJ_DATABASE.map((dj) => [dj.name.trim().toLowerCase(), dj]));
const findDJ = (name) => DJ_BY_NAME.get((name || '').trim().toLowerCase());

// Festival / label channels and every DJ's official channel: a "+" in a title is fine there
const PLUS_CHANNEL_IDS = new Set([
  ...SET_SOURCE_CHANNELS.map((c) => c.channelId),
  ...DJ_DATABASE.map((dj) => dj.youtubeChannelId).filter(Boolean),
]);

// Past sets only show sets from channels we can trust (no fan uploads): the DJ's own channel,
// any DJ's official channel, the festival / label channels, venue / event channels (see
// isOrganiser), or channels at least this big (BBC Radio 1, Resident Advisor, The Lot Radio...)
const TRUSTED_CHANNEL_SUBSCRIBERS = 25000;
const LISTED_CHANNEL_IDS = new Set([
  ...SET_SOURCE_CHANNELS.map((c) => c.channelId),
  ...DJ_DATABASE.map((dj) => dj.youtubeChannelId).filter(Boolean),
]);

// Skip uploads from channels smaller than this (filters out most fan re-uploads)
const MIN_CHANNEL_SUBSCRIBERS = 100;

// Public entry
// options.publishedAfter: ISO date string; only return videos published after it
// options.order: YouTube sort order, e.g. 'date' for newest first (default: relevance)
// options.videoDuration: YouTube length filter, e.g. 'long' (over 20 min) so short uploads
//   (tracks, lyric videos, clips) don't use up the limited number of results
// options.excludeTerms: words YouTube should leave out of the results (e.g. ['style']), so
//   spam uploads don't use up the limited number of results
// options.throwOnError: rethrow request failures instead of returning [] (so callers can
//   tell "no results" apart from "request failed")
export const searchDJSets = async (djName, options = {}) => {
  const {
    signal,
    publishedAfter,
    order,
    videoDuration,
    excludeTerms = [],
    searchText,
    throwOnError = false,
    trustedChannelsOnly = false,
  } = options;
  // What to type into YouTube search: usually just the DJ's name, but DJs with a common
  // word for a name (e.g. "Clouds") get a more specific phrase (djData `youtubeQuery`).
  // Titles are still checked for the DJ's name itself. "-word" = without this word.
  const query = [searchText || djName, ...excludeTerms.map((t) => `-${t}`)].join(' ');

  if (!API_KEY) {
    console.error('!! YOUTUBE_API_KEY is missing');
    return [];
  }

  try {
    const searchResults = [];
    let nextPageToken = null;
    let pageCount = 0;

    while (pageCount < 2) {
      const { data } = await axios.get(SEARCH_URL, {
        signal,
        params: {
          part: 'snippet',
          q: query,
          type: 'video',
          maxResults: 25,
          publishedAfter,
          order,
          videoDuration,
          pageToken: nextPageToken,
          key: API_KEY,
          fields: 'items(id/videoId,snippet(title,channelTitle,publishedAt,thumbnails/high/url)),nextPageToken',
        },
      });

      searchResults.push(...(data.items || []));
      nextPageToken = data.nextPageToken;
      pageCount += 1;

      if (!nextPageToken) break;
    }

    const videoIds = [...new Set(searchResults.map((i) => i?.id?.videoId).filter(Boolean))];
    return await videosToSets(videoIds, djName, { signal, trustedChannelsOnly });
  } catch (error) {
    if (axios.isCancel(error)) {
      console.warn('!!! YouTube API request was aborted');
    } else {
      console.error('YouTube API error:', error.response?.data || error.message);
    }
    if (throwOnError) throw error;
    return [];
  }
};

// Sets the DJ uploaded to their own official channel since publishedAfter.
// Popular DJs get so many fan uploads, lyric videos and AI "style" mixes that a general
// search can't reach back far enough; reading the channel's uploads list directly is
// reliable, and costs 1 quota unit per 50 videos instead of 100 per search.
export const fetchChannelSets = async (channelId, djName, options = {}) => {
  const { signal, publishedAfter, throwOnError = false } = options;
  if (!API_KEY || !channelId) return [];

  try {
    // every channel's uploads playlist id is its channel id with "UC" swapped for "UU"
    const uploadsPlaylist = 'UU' + channelId.slice(2);
    const after = publishedAfter ? new Date(publishedAfter).getTime() : 0;
    const videoIds = [];
    let pageToken = null;

    for (let page = 0; page < 2; page++) {
      const { data } = await axios.get(PLAYLIST_ITEMS_URL, {
        signal,
        params: {
          part: 'contentDetails',
          playlistId: uploadsPlaylist,
          maxResults: 50,
          pageToken,
          key: API_KEY,
          fields: 'items(contentDetails(videoId,videoPublishedAt)),nextPageToken',
        },
      });

      let reachedOlder = false;
      for (const item of data.items || []) {
        const id = item.contentDetails?.videoId;
        const published = new Date(item.contentDetails?.videoPublishedAt).getTime();
        if (after && published < after) {
          reachedOlder = true;
          continue;
        }
        if (id) videoIds.push(id);
      }

      pageToken = data.nextPageToken;
      // uploads are listed newest first, so once we pass the cutoff there's nothing newer left
      if (!pageToken || reachedOlder) break;
    }

    return await videosToSets([...new Set(videoIds)], djName, { signal, officialChannel: true });
  } catch (error) {
    if (axios.isCancel(error)) {
      console.warn('!!! YouTube API request was aborted');
    } else {
      console.error('YouTube channel uploads error:', error.response?.data || error.message);
    }
    if (throwOnError) throw error;
    return [];
  }
};

// Sets by any of the given DJs posted since publishedAfter on the big festival / label /
// media channels in config/setSources.js. Each channel's uploads list is read once (not
// once per DJ) and titles are matched against every DJ name.
// Returns a Map: DJ name (as given) -> sets.
export const fetchSourceChannelSets = async (channels, djNames, options = {}) => {
  const { signal, publishedAfter } = options;
  const found = new Map();
  if (!API_KEY || !channels?.length || !djNames?.length) return found;

  const after = publishedAfter ? new Date(publishedAfter).getTime() : 0;
  // whole-name match, any capitalization ("FISHER" shouldn't match "fisherman")
  const matchers = djNames.map((name) => ({ name, pattern: nameInTitlePattern(name) }));

  // read every channel's recent uploads in parallel; one failing channel doesn't stop the rest
  const uploads = await Promise.allSettled(
    channels.map((c) => recentUploads(c.channelId, after, signal))
  );

  // DJ name -> ids of uploads whose title mentions that DJ
  const idsByDj = new Map();
  uploads.forEach((result, i) => {
    if (result.status === 'rejected') {
      console.warn(`!! Couldn't read ${channels[i].name} uploads:`, result.reason?.message);
      return;
    }
    for (const video of result.value) {
      for (const { name, pattern } of matchers) {
        if (!pattern.test(video.title)) continue;
        if (!idsByDj.has(name)) idsByDj.set(name, []);
        idsByDj.get(name).push(video.id);
      }
    }
  });

  // run the usual set filters (length, keywords, blacklist...) for each DJ's matches
  for (const [name, ids] of idsByDj) {
    try {
      found.set(name, await videosToSets([...new Set(ids)], name, { signal }));
    } catch (error) {
      console.warn(`!! Couldn't check festival uploads for ${name}:`, error?.message);
    }
  }
  return found;
};

// A channel's uploads published after `after` (ms), newest first: [{ id, title }].
// Reads up to 4 pages of 50, stopping as soon as it passes the cutoff.
const recentUploads = async (channelId, after, signal) => {
  const uploadsPlaylist = 'UU' + channelId.slice(2);
  const videos = [];
  let pageToken = null;

  for (let page = 0; page < 4; page++) {
    const { data } = await axios.get(PLAYLIST_ITEMS_URL, {
      signal,
      params: {
        part: 'snippet,contentDetails',
        playlistId: uploadsPlaylist,
        maxResults: 50,
        pageToken,
        key: API_KEY,
        fields: 'items(snippet/title,contentDetails(videoId,videoPublishedAt)),nextPageToken',
      },
    });

    let reachedOlder = false;
    for (const item of data.items || []) {
      const id = item.contentDetails?.videoId;
      const published = new Date(item.contentDetails?.videoPublishedAt).getTime();
      if (after && published < after) {
        reachedOlder = true;
        continue;
      }
      if (id) videos.push({ id, title: item.snippet?.title || '' });
    }

    pageToken = data.nextPageToken;
    if (!pageToken || reachedOlder) break;
  }
  return videos;
};


// Looks up video details and keeps only the ones that look like real DJ sets.
// officialChannel: the videos come from the DJ's own channel, so skip the "is the DJ's
// name in the title" and small-channel checks (every other filter still applies).
// trustedChannelsOnly: drop sets from channels that aren't trusted (see LISTED_CHANNEL_IDS)
const videosToSets = async (
  videoIds,
  djName,
  { signal, officialChannel = false, trustedChannelsOnly = false } = {}
) => {
  if (!videoIds.length) return [];

  const details = [];
  // the API accepts up to 50 ids per request
  for (let i = 0; i < videoIds.length; i += 50) {
    const { data } = await axios.get(VIDEO_DETAILS_URL, {
      signal,
      params: {
        part: 'contentDetails,snippet',
        id: videoIds.slice(i, i + 50).join(','),
        key: API_KEY,
        fields:
          'items(id,contentDetails/duration,snippet(title,channelId,channelTitle,publishedAt,liveBroadcastContent,thumbnails(high,medium,default)))',
      },
    });
    details.push(...(data.items || []));
  }

  const uniqueDetailsMap = new Map();
  for (const v of details) {
    if (!uniqueDetailsMap.has(v.id)) uniqueDetailsMap.set(v.id, v);
  }
  const uniqueDetails = Array.from(uniqueDetailsMap.values());

  const dj = findDJ(djName);
  const longSets = uniqueDetails.filter(video => {
    const duration = parseISO8601Duration(video.contentDetails?.duration);
    const title = video.snippet?.title || '';
    const channel = video.snippet?.channelTitle || '';
    if (isLiveOrUpcoming(video)) {
      console.log('!! Skipped (live now / upcoming):', title);
      return false;
    }
    // a search can find the DJ's own uploads too; those also skip the name checks
    const ownUpload =
      officialChannel ||
      (!!dj?.youtubeChannelId && video.snippet?.channelId === dj.youtubeChannelId);
    return (
      duration >= 50 &&
      isLikelySet(title, channel, djName, {
        officialChannel: ownUpload,
        commonName: !!dj?.commonName,
        allowPlus: PLUS_CHANNEL_IDS.has(video.snippet?.channelId),
      })
    );
  });

  // Drop uploads from tiny channels (mostly fan re-uploads). One batched request.
  let fromRealChannels = longSets;
  if (!officialChannel) {
    const subscribers = await fetchSubscriberCounts(
      longSets.map(v => v.snippet?.channelId),
      signal
    );
    fromRealChannels = longSets.filter(video => {
      const count = subscribers.get(video.snippet?.channelId);
      // undefined = channel hides its count (or wasn't returned); give it the benefit of the doubt
      if (count !== undefined && count < MIN_CHANNEL_SUBSCRIBERS) {
        console.log(`!! Skipped (channel has ${count} subscribers):`, video.snippet?.title);
        return false;
      }
      return true;
    });
  }

  if (trustedChannelsOnly) {
    const subscribers = await fetchSubscriberCounts(
      fromRealChannels.map((v) => v.snippet?.channelId),
      signal
    );
    const unsure = [
      ...new Set(
        fromRealChannels
          .map((v) => v.snippet?.channelId)
          .filter(
            (id) =>
              id &&
              !LISTED_CHANNEL_IDS.has(id) &&
              !((subscribers.get(id) ?? 0) >= TRUSTED_CHANNEL_SUBSCRIBERS)
          )
      ),
    ];
    // smaller channels count if their uploads show they're a venue / event channel
    const eventChannels = new Set();
    await Promise.all(
      unsure.map(async (id) => {
        try {
          const video = fromRealChannels.find((v) => v.snippet?.channelId === id);
          const history = await channelUploads(id, signal);
          const found = organiserHistory(video.snippet.channelTitle, history, '9999');
          if (isOrganiser(found)) eventChannels.add(id);
        } catch {
          // can't tell, so leave it out
        }
      })
    );
    fromRealChannels = fromRealChannels.filter((video) => {
      const id = video.snippet?.channelId;
      const keep = !unsure.includes(id) || eventChannels.has(id);
      if (!keep) console.log('!! Skipped (not an official channel):', video.snippet?.title, '-', video.snippet?.channelTitle);
      return keep;
    });
  }

  return fromRealChannels.map(video => ({
    id: video.id,
    videoId: video.id,
    title: video.snippet.title,
    thumbnail:
      video.snippet.thumbnails?.high?.url ||
      video.snippet.thumbnails?.medium?.url ||
      video.snippet.thumbnails?.default?.url ||
      null,
    publishDate: video.snippet.publishedAt,
    channelTitle: video.snippet.channelTitle,
  }));
};

/* ----------------------- helpers ----------------------- */


// A channel's 100 newest uploads as { title, publishedAt, min }, to tell venue / event
// channels from fans (about 4 quota units)
const channelUploads = async (channelId, signal) => {
  const ids = [];
  let pageToken;
  for (let page = 0; page < 2; page++) {
    const { data } = await axios.get(PLAYLIST_ITEMS_URL, {
      signal,
      params: {
        part: 'contentDetails',
        playlistId: 'UU' + channelId.slice(2),
        maxResults: 50,
        pageToken,
        key: API_KEY,
        fields: 'items(contentDetails/videoId),nextPageToken',
      },
    });
    ids.push(...(data.items || []).map((x) => x.contentDetails?.videoId).filter(Boolean));
    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }
  const uploads = [];
  for (let i = 0; i < ids.length; i += 50) {
    const { data } = await axios.get(VIDEO_DETAILS_URL, {
      signal,
      params: {
        part: 'contentDetails,snippet',
        id: ids.slice(i, i + 50).join(','),
        key: API_KEY,
        fields: 'items(contentDetails/duration,snippet(title,publishedAt))',
      },
    });
    for (const v of data.items || []) {
      uploads.push({
        title: v.snippet?.title ?? '',
        publishedAt: v.snippet?.publishedAt ?? '',
        min: parseISO8601Duration(v.contentDetails?.duration),
      });
    }
  }
  return uploads;
};

// Map of channelId -> subscriber count. Channels that hide their count are left out.
const fetchSubscriberCounts = async (channelIds, signal) => {
  const ids = [...new Set(channelIds.filter(Boolean))];
  const counts = new Map();

  // the API accepts up to 50 ids per request
  for (let i = 0; i < ids.length; i += 50) {
    const { data } = await axios.get(CHANNELS_URL, {
      signal,
      params: {
        part: 'statistics',
        id: ids.slice(i, i + 50).join(','),
        key: API_KEY,
        fields: 'items(id,statistics(subscriberCount,hiddenSubscriberCount))',
      },
    });
    for (const ch of data.items || []) {
      if (ch.statistics?.hiddenSubscriberCount) continue;
      const n = Number(ch.statistics?.subscriberCount);
      if (Number.isFinite(n)) counts.set(ch.id, n);
    }
  }
  return counts;
};



// Full length of one video in seconds (used by the clip maker's time wheels); 0 if unknown.
// Costs 1 unit of API quota.
export const fetchVideoDurationSeconds = async (videoId) => {
  if (!videoId) return 0;
  const { data } = await axios.get(VIDEO_DETAILS_URL, {
    params: { part: 'contentDetails', id: videoId, key: API_KEY, fields: 'items(contentDetails/duration)' },
  });
  const iso = data?.items?.[0]?.contentDetails?.duration;
  const match = iso?.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 0;
  const [, d, h, m, s] = match.map((x) => parseInt(x || '0', 10));
  return d * 86400 + h * 3600 + m * 60 + s;
};
