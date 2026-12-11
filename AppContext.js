import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './lib/supabase';
import { searchDJSets, fetchChannelSets, fetchSourceChannelSets } from './services/youtube';
import { DJ_DATABASE } from './djData';
import { SET_SOURCE_CHANNELS } from './config/setSources';
import { enableNewSetAlerts } from './services/notificationService';
import { isSameMoment } from './services/clipQueue';

export const AppContext = createContext();

// How far back the New Sets screen looks
const NEW_SET_WINDOW_DAYS = 45;
// New Sets is saved on the phone so it shows straight away when the app opens; the app reads
// the server's list again in the background when the saved one is older than this (or on
// pull-down). Reading it is one quick database read, so this can be short.
const NEW_SETS_STALE_MS = 5 * 60 * 1000;
const newSetsCacheKey = (userId) => `wavecue.newSets.${userId}`;

// The New Sets window's start, as a Date
function newSetsCutoff() {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - NEW_SET_WINDOW_DAYS);
  return cutoff;
}

// Keep only sets that are still recent and by DJs that are still followed
function keepCurrentSets(sets, djList) {
  const names = new Set(djList.map((d) => normalizeName(d.name)));
  const cutoff = newSetsCutoff();
  return sets.filter((s) => names.has(normalizeName(s.djName)) && new Date(s.publishDate) >= cutoff);
}

function normalizeName(name) {
  return (name || '').trim().toLowerCase();
}

// DJ name (any capitalization) -> their official YouTube channel id, from djData
const CHANNEL_BY_DJ = new Map(
  DJ_DATABASE.filter((dj) => dj.youtubeChannelId).map((dj) => [
    normalizeName(dj.name),
    dj.youtubeChannelId,
  ])
);

// DJ name -> what to type into YouTube search, when it's not just their name
// (e.g. "Clouds" -> "Clouds techno", since "Clouds" alone finds mostly sky videos)
const SEARCH_TEXT_BY_DJ = new Map(
  DJ_DATABASE.filter((dj) => dj.youtubeQuery && dj.youtubeQuery !== dj.name).map((dj) => [
    normalizeName(dj.name),
    dj.youtubeQuery,
  ])
);

// Converts "mm:ss" or "hh:mm:ss" or "123" or 123 -> seconds (number)
function toSeconds(t) {
  if (t == null) return null;
  if (typeof t === 'number') return t;

  const s = String(t).trim();

  // if it's pure digits, treat as seconds
  if (/^\d+$/.test(s)) return Number(s);

  // mm:ss or hh:mm:ss
  const parts = s.split(':').map((x) => Number(x));
  if (parts.some(Number.isNaN)) return null;

  if (parts.length === 2) {
    const [m, sec] = parts;
    return m * 60 + sec;
  }

  if (parts.length === 3) {
    const [h, m, sec] = parts;
    return h * 3600 + m * 60 + sec;
  }

  return null;
}


async function getUserId() {
  const { data } = await supabase.auth.getUser();
  return data?.user?.id ?? null;
}

async function loadUserData() {
  const userId = await getUserId();
  if (!userId) {
    return { trackedDJs: [], savedSets: [], playlists: [], clips: [], dismissedSetIds: [] };
  }

  const [subsRes, savedRes, playlistsRes, clipsRes, dismissedRes] = await Promise.all([
    supabase
      .from('subscriptions')
      .select('created_at, dj_id, djs:dj_id ( id, name, image_url )')
      .eq('user_id', userId),

    supabase
      .from('saved_sets')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),

    supabase
      .from('playlists')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true }),

    supabase
      .from('clips')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true }),

    // sets this person dismissed from New Sets (if the table isn't there yet, nothing is hidden)
    supabase.from('dismissed_sets').select('video_id').eq('user_id', userId),
  ]);

  if (subsRes.error) throw subsRes.error;
  if (savedRes.error) throw savedRes.error;
  if (playlistsRes.error) throw playlistsRes.error;
  if (clipsRes.error) throw clipsRes.error;

  const trackedDJs = (subsRes.data || [])
    .map((row) => ({
      djId: row.dj_id,
      name: normalizeName(row?.djs?.name),
      imageUrl: row?.djs?.image_url ?? null,
      subscribeDate: row.created_at,
    }))
    .filter((d) => d.name);

  const savedSets = (savedRes.data || []).map((row) => ({
    id: row.video_id,
    videoId: row.video_id,
    title: row.title,
    thumbnail: row.thumbnail,
    djName: row.dj_name,
    publishDate: row.publish_date,
  }));

  const playlistRows = playlistsRes.data || [];
  const clipRows = clipsRes.data || [];

  const clipsByPlaylistId = clipRows.reduce((acc, c) => {
    const pid = c.playlist_id || '__NO_PLAYLIST__';
    if (!acc[pid]) acc[pid] = [];
    acc[pid].push({
      id: c.id,
      title: c.title,
      djSetTitle: c.dj_set_title,
      videoId: c.video_id,
      start: c.start_sec,
      end: c.end_sec,
      playlistId: c.playlist_id,
      createdAt: c.created_at,
      isFavorite: !!c.is_favorite,
    });
    return acc;
  }, {});

  const playlists = playlistRows.map((p) => ({
    id: p.id,
    name: p.name,
    clips: clipsByPlaylistId[p.id] || [],
  }));

  if (dismissedRes.error) console.log('dismissed_sets load failed:', dismissedRes.error.message);
  const dismissedSetIds = (dismissedRes.data || []).map((r) => r.video_id).filter(Boolean);

  return { trackedDJs, savedSets, playlists, clips: clipRows, dismissedSetIds };
}

export const AppProvider = ({ children }) => {
  const [trackedDJs, setTrackedDJs] = useState([]);
  const [savedSets, setSavedSets] = useState([]);
  const [dismissedSetIds, setDismissedSetIds] = useState([]); // video ids hidden from New Sets
  const [playlists, setPlaylists] = useState([]);

  const [djLibrary, setDjLibrary] = useState([]);
  const [newSets, setNewSets] = useState([]);

  const [currentClip, setCurrentClip] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);

  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState(null);
  // true while New Sets is being looked up and there's nothing to show yet
  const [newSetsLoading, setNewSetsLoading] = useState(false);
  const lastRefreshAt = useRef(0); // when New Sets was last checked against YouTube
  const refreshInFlight = useRef(null); // the full refresh that's running, if any
  const shownForRef = useRef({ userId: null, names: [] }); // whose DJs New Sets shows

  // ---------- Supabase load on mount + auth changes ----------
  useEffect(() => {
    let mounted = true;

    const init = async () => {
      setLoading(true);
      try {
        const userId = await getUserId();
        if (!mounted) return;
        setUserId(userId);
        if (!userId) {
          setTrackedDJs([]);
          setSavedSets([]);
          setDismissedSetIds([]);
          setPlaylists([]);
          setDjLibrary([]);
          setNewSets([]);
          return;
        }

        const [data, cached] = await Promise.all([
          loadUserData(),
          AsyncStorage.getItem(newSetsCacheKey(userId)).catch(() => null),
        ]);
        if (!mounted) return;

        // show the New Sets saved last time straight away (the refresh below brings it up
        // to date), so opening the app never shows an empty list first
        if (shownForRef.current.userId !== userId) {
          // a different account than the one shown (or the app just opened): never show
          // another account's sets, even for a moment
          let saved = null;
          try {
            saved = cached ? JSON.parse(cached) : null;
          } catch {}
          setNewSets(saved?.sets ? keepCurrentSets(saved.sets, data.trackedDJs) : []);
          lastRefreshAt.current = saved?.savedAt ?? 0;
        }

        // keep this phone's new-set alerts pointed at this account (no prompt here; the
        // app asks the first time someone subscribes to a DJ, or from Settings)
        enableNewSetAlerts({ ask: false }).catch(() => {});

        setTrackedDJs(data.trackedDJs);
        setSavedSets(data.savedSets);
        setDismissedSetIds(data.dismissedSetIds);
        setPlaylists(data.playlists);
      } catch (e) {
        console.log('❌ Supabase init error:', e?.message ?? e);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    init();

    const { data: sub } = supabase.auth.onAuthStateChange(() => {
      init();
    });

    return () => {
      mounted = false;
      sub?.subscription?.unsubscribe?.();
    };
  }, []);

  // ---------- DJ tracking ----------
  const addTrackedDJ = (dj) => {
    const cleanName = normalizeName(dj?.name);
    if (!cleanName) return;

    setTrackedDJs((prev) => {
      if (prev.some((d) => d.name === cleanName)) return prev;
      return [
        ...prev,
        {
          name: cleanName,
          imageUrl: dj?.image_url ?? dj?.imageUrl ?? null,
          subscribeDate: new Date().toISOString(),
          djId: dj?.djId ?? dj?.id ?? null,
        },
      ];
    });
  };

  const removeTrackedDJ = (djName) => {
    const clean = normalizeName(djName);
    if (!clean) return;
    setTrackedDJs((prev) => prev.filter((dj) => dj.name !== clean));
  };

  // ---------- Saved sets ----------
  const addSavedSet = async (setItem) => {
    const userId = await getUserId();
    if (!userId) throw new Error('Not logged in');

    const videoId = setItem?.videoId ?? setItem?.id;
    if (!videoId) throw new Error('Missing videoId');

    if (savedSets.some((s) => (s.videoId ?? s.id) === videoId)) return;

    const payload = {
      user_id: userId,
      video_id: videoId,
      title: setItem?.title ?? '',
      thumbnail: setItem?.thumbnail ?? null,
      dj_name: setItem?.djName ?? null,
      publish_date: setItem?.publishDate ?? null,
    };

    const { error } = await supabase.from('saved_sets').insert(payload);
    if (error) throw error;

    setSavedSets((prev) => [{ ...payload, id: videoId, videoId }, ...prev]);
  };

  const removeSavedSet = async (setIdOrVideoId) => {
    const userId = await getUserId();
    if (!userId) throw new Error('Not logged in');

    const videoId = setIdOrVideoId;
    if (!videoId) return;

    const { error } = await supabase
      .from('saved_sets')
      .delete()
      .eq('user_id', userId)
      .eq('video_id', videoId);

    if (error) throw error;

    setSavedSets((prev) => prev.filter((s) => (s.videoId ?? s.id) !== videoId));
  };

  // ---------- Dismissed sets (hidden from New Sets) ----------
  const dismissSet = async (setItem) => {
    const userId = await getUserId();
    if (!userId) throw new Error('Not logged in');

    const videoId = setItem?.videoId ?? setItem?.id;
    if (!videoId) return;

    // hide it straight away; put it back if the save fails
    setDismissedSetIds((prev) => (prev.includes(videoId) ? prev : [...prev, videoId]));

    const { error } = await supabase
      .from('dismissed_sets')
      .upsert({ user_id: userId, video_id: videoId }, { onConflict: 'user_id,video_id', ignoreDuplicates: true });

    if (error) {
      setDismissedSetIds((prev) => prev.filter((id) => id !== videoId));
      throw error;
    }
  };

  // ---------- Playlists ----------
  const upsertPlaylistByName = async (nameRaw) => {
    const userId = await getUserId();
    if (!userId) throw new Error('Not logged in');

    const name = (nameRaw || '').trim();
    if (!name) throw new Error('Playlist name required');

    // UPSERT uses your unique constraint (user_id, name)
    // This prevents duplicate key crashes.
    const { data, error } = await supabase
      .from('playlists')
      .upsert({ user_id: userId, name }, { onConflict: 'user_id,name' })
      .select('id, name')
      .single();

    if (error) throw error;

    // Ensure playlist exists in local state
    setPlaylists((prev) => {
      const exists = prev.some((p) => p.id === data.id);
      if (exists) return prev;
      return [...prev, { id: data.id, name: data.name, clips: [] }];
    });

    return data; // {id, name}
  };

  const addPlaylist = async (name) => {
    return upsertPlaylistByName(name);
  };

  const removePlaylist = async (nameRaw) => {
    const userId = await getUserId();
    if (!userId) throw new Error('Not logged in');

    const name = (nameRaw || '').trim();
    if (!name) return;

    // Find in state (case-insensitive)
    const match = playlists.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (!match?.id) {
      setPlaylists((prev) => prev.filter((p) => p.name.toLowerCase() !== name.toLowerCase()));
      return;
    }

    const { error } = await supabase
      .from('playlists')
      .delete()
      .eq('user_id', userId)
      .eq('id', match.id);

    if (error) throw error;

    setPlaylists((prev) => prev.filter((p) => p.id !== match.id));
  };

  // Rename a playlist. Names are unique per user (case-insensitive here, and the
  // user_id + name constraint in the database), so a clashing name is rejected.
  const renamePlaylist = async (oldNameRaw, newNameRaw) => {
    const userId = await getUserId();
    if (!userId) throw new Error('Not logged in');

    const oldName = (oldNameRaw || '').trim();
    const newName = (newNameRaw || '').trim();
    if (!newName) throw new Error('Playlist name can’t be empty.');

    const match = playlists.find((p) => p.name.toLowerCase() === oldName.toLowerCase());
    if (!match?.id) throw new Error('Playlist not found.');
    if (newName === match.name) return match.name; // nothing changed

    const taken = playlists.some(
      (p) => p.id !== match.id && p.name.toLowerCase() === newName.toLowerCase()
    );
    if (taken) throw new Error(`You already have a playlist called "${newName}".`);

    const { error } = await supabase
      .from('playlists')
      .update({ name: newName })
      .eq('user_id', userId)
      .eq('id', match.id);

    if (error) throw error;

    setPlaylists((prev) => prev.map((p) => (p.id === match.id ? { ...p, name: newName } : p)));
    return newName;
  };

  // ---------- Clips ----------
  const addLeak = async (leak) => {
    const userId = await getUserId();
    if (!userId) throw new Error('Not logged in');

    const startSec = toSeconds(leak?.start);
    const endSec = toSeconds(leak?.end);

    if (!leak?.videoId) throw new Error('Missing videoId');
    if (startSec == null || endSec == null) throw new Error('Invalid start/end time');
    if (!leak?.title?.trim()) throw new Error('Missing clip title');

    const payload = {
      user_id: userId,
      playlist_id: null,
      video_id: leak.videoId,
      title: leak.title.trim(),
      dj_set_title: leak.djSetTitle ?? null,
      start_sec: startSec,
      end_sec: endSec,
    };

    const { data, error } = await supabase
      .from('clips')
      .insert([payload])
      .select('*')
      .single();

    if (error) throw error;

    return data;
  };

  const addClipToPlaylist = async (playlistName, clip) => {
  const startSec = toSeconds(clip?.start);
  const endSec = toSeconds(clip?.end);

  console.log('RAW clip.start/end ->', clip?.start, clip?.end);
  console.log('toSeconds(start/end) ->', startSec, endSec);

  if (!clip?.videoId) throw new Error('Missing videoId');
  if (startSec == null || endSec == null) throw new Error('Invalid start/end time');
  if (!clip?.title?.trim()) throw new Error('Missing clip title');

  // Always ensure playlist exists in DB (no stale state issues)
  const pl = await upsertPlaylistByName(playlistName);

  const userId = await getUserId();
  if (!userId) throw new Error('Not logged in');

  const payload = {
    user_id: userId,
    playlist_id: pl.id,
    video_id: clip.videoId,
    title: clip.title.trim(),
    dj_set_title: clip.djSetTitle ?? null,
    start_sec: startSec,
    end_sec: endSec,
  };

  // a copy of a favorite clip is a favorite too
  if (clip.isFavorite) payload.is_favorite = true;

  const { data: inserted, error } = await supabase
    .from('clips')
    .insert([payload])
    .select('*')
    .single();

  if (error) throw error;

  setPlaylists((prev) =>
    prev.map((p) => {
      if (p.id !== pl.id) return p;

      const exists = p.clips?.some((c) => c.id === inserted.id);
      if (exists) return p;

      const newClip = {
        id: inserted.id,
        title: inserted.title,
        djSetTitle: inserted.dj_set_title,
        videoId: inserted.video_id,
        start: inserted.start_sec,
        end: inserted.end_sec,
        playlistId: inserted.playlist_id,
        createdAt: inserted.created_at,
        isFavorite: !!inserted.is_favorite,
      };

      return { ...p, clips: [...(p.clips || []), newClip] };
    })
  );

  return inserted;
};


  const removeClipFromPlaylist = async (playlistNameRaw, clipId) => {
    const userId = await getUserId();
    if (!userId) throw new Error('Not logged in');
    if (!clipId) return;

    const { error } = await supabase
      .from('clips')
      .delete()
      .eq('user_id', userId)
      .eq('id', clipId);

    if (error) throw error;

    // Clip ids are unique, so remove it wherever it is. (Matching by playlist name
    // would miss it if the playlist was renamed while the clip player was open.)
    setPlaylists((prev) =>
      prev.map((p) =>
        p.clips?.some((c) => c.id === clipId)
          ? { ...p, clips: p.clips.filter((c) => c.id !== clipId) }
          : p
      )
    );
  };

  // Star or unstar a clip. The star belongs to that part of the set, so every copy of the
  // clip (in any playlist) changes with it. Shows right away, and goes back if saving fails.
  const setClipFavorite = async (clip, isFavorite) => {
    const apply = (value) =>
      setPlaylists((prev) =>
        prev.map((p) =>
          p.clips?.some((c) => isSameMoment(c, clip))
            ? { ...p, clips: p.clips.map((c) => (isSameMoment(c, clip) ? { ...c, isFavorite: value } : c)) }
            : p
        )
      );

    apply(isFavorite);
    try {
      const userId = await getUserId();
      if (!userId) throw new Error('Not logged in');

      const { data, error } = await supabase
        .from('clips')
        .update({ is_favorite: isFavorite })
        .eq('user_id', userId)
        .eq('video_id', clip.videoId)
        .eq('start_sec', toSeconds(clip.start))
        .eq('end_sec', toSeconds(clip.end))
        .select('id');
      if (error) throw error;
      // a blocked update isn't an error in Supabase, it just changes nothing
      if (!data?.length) throw new Error('The change could not be saved.');
    } catch (e) {
      apply(!isFavorite);
      throw e;
    }
  };

  // Change when a clip starts and ends (fixing a clip that starts too late or ends too
  // early). Only this clip changes: a copy saved in another playlist keeps its own times.
  // Returns the clip with its new times.
  const updateClipTimes = async (clip, startSec, endSec) => {
    const userId = await getUserId();
    if (!userId) throw new Error('Not logged in');
    if (!clip?.id) throw new Error('This clip has not been saved yet.');

    const { data, error } = await supabase
      .from('clips')
      .update({ start_sec: startSec, end_sec: endSec })
      .eq('user_id', userId)
      .eq('id', clip.id)
      .select('id');
    if (error) throw error;
    // a blocked update isn't an error in Supabase, it just changes nothing
    if (!data?.length) throw new Error('The change could not be saved.');

    setPlaylists((prev) =>
      prev.map((p) =>
        p.clips?.some((c) => c.id === clip.id)
          ? { ...p, clips: p.clips.map((c) => (c.id === clip.id ? { ...c, start: startSec, end: endSec } : c)) }
          : p
      )
    );
    return { ...clip, start: startSec, end: endSec };
  };

  // Rename a clip (from its ⋯ menu). Only this clip changes: a copy saved in another
  // playlist keeps its own title. Returns the clip with its new title.
  const renameClip = async (clip, newTitle) => {
    const title = (newTitle ?? '').trim();
    if (!title) throw new Error('Please enter a name.');
    const userId = await getUserId();
    if (!userId) throw new Error('Not logged in');
    if (!clip?.id) throw new Error('This clip has not been saved yet.');

    const { data, error } = await supabase
      .from('clips')
      .update({ title })
      .eq('user_id', userId)
      .eq('id', clip.id)
      .select('id');
    if (error) throw error;
    // a blocked update isn't an error in Supabase, it just changes nothing
    if (!data?.length) throw new Error('The change could not be saved.');

    setPlaylists((prev) =>
      prev.map((p) =>
        p.clips?.some((c) => c.id === clip.id)
          ? { ...p, clips: p.clips.map((c) => (c.id === clip.id ? { ...c, title } : c)) }
          : p
      )
    );
    return { ...clip, title };
  };

  // ---------- New Sets ----------
  // New Sets = every set published in the last NEW_SET_WINDOW_DAYS by a followed DJ.
  // The server (edge function refresh-new-sets) looks for them every couple of hours and
  // keeps the list in the new_sets table, so the app just reads it: instant, and phones don't
  // use up the YouTube search allowance. A full refresh rebuilds the list, so sets drop off
  // once they age past the window.
  // { merge: true } (someone just followed a DJ): asks the server to look up those DJs right
  // away and adds their sets to the list.
  // If the server's list can't be reached, falls back to searching YouTube from the phone.
  const refreshTrackedDJs = async (djList, { merge = false } = {}) => {
    if (!Array.isArray(djList) || djList.length === 0) {
      if (!merge) setNewSets([]);
      return;
    }
    const cutoff = newSetsCutoff();
    try {
      let rows = [];
      if (merge) {
        for (const dj of djList) {
          const { data, error } = await supabase.functions.invoke('refresh-new-sets', {
            body: { dj: dj.name },
          });
          if (error || !data?.ok) throw error ?? new Error(data?.error || 'Look-up failed');
          rows.push(...(data.sets ?? []));
        }
      } else {
        const keys = [...new Set(djList.map((d) => normalizeName(d.name)).filter(Boolean))];
        const { data, error } = await supabase
          .from('new_sets')
          .select('video_id, dj_key, title, thumbnail, published_at, channel_title')
          .in('dj_key', keys)
          .gte('published_at', cutoff.toISOString())
          .order('published_at', { ascending: false });
        if (error) throw error;
        rows = data ?? [];
      }

      // same shape as the sets the app found itself; a b2b of two followed DJs shows once
      const found = new Map();
      for (const row of rows) {
        if (found.has(row.video_id) || new Date(row.published_at) < cutoff) continue;
        found.set(row.video_id, {
          id: row.video_id,
          videoId: row.video_id,
          title: row.title,
          thumbnail: row.thumbnail,
          publishDate: row.published_at,
          channelTitle: row.channel_title,
          djName: row.dj_key,
        });
      }
      const sets = Array.from(found.values());
      setDjLibrary((prev) => {
        const have = new Set(prev.map((s) => s.id));
        const extra = sets.filter((s) => !have.has(s.id));
        return extra.length ? [...prev, ...extra] : prev;
      });
      if (merge) {
        setNewSets((prev) => {
          const byId = new Map(prev.map((s) => [s.id, s]));
          for (const s of sets) byId.set(s.id, s);
          return Array.from(byId.values());
        });
      } else {
        setNewSets(sets);
        lastRefreshAt.current = Date.now();
      }
    } catch (err) {
      console.warn('New Sets list unavailable, searching YouTube instead:', err?.message || err);
      await searchYouTubeForNewSets(djList, { merge });
    }
  };

  // The old way, kept as a backup: the phone searches YouTube itself (about 2 searches per DJ).
  const searchYouTubeForNewSets = async (djList, { merge = false } = {}) => {
    if (!Array.isArray(djList) || djList.length === 0) {
      if (!merge) setNewSets([]);
      return;
    }

    const cutoff = newSetsCutoff();

    const publishedAfter = cutoff.toISOString();
    const found = new Map();
    let anySucceeded = false;

    const addResults = (djName, results) => {
      for (const set of results) {
        const fullSet = { ...set, djName: (djName || '').toLowerCase() };

        setDjLibrary((prev) =>
          prev.some((s) => s.id === fullSet.id) ? prev : [...prev, fullSet]
        );

        if (new Date(set.publishDate) >= cutoff) {
          found.set(fullSet.id, fullSet);
        }
      }
    };

    // Three sources, since none catches everything on its own:
    //  1. the DJ's own channel uploads (their own sets, however busy YouTube gets)
    //  2. a search for recent long videos (sets posted anywhere, e.g. smaller channels)
    //  3. the big festival / label channels in config/setSources.js, read once for all DJs
    //     (festival sets even when a DJ's name is flooded with fan uploads)
    for (const dj of djList) {
      try {
        const channelId = CHANNEL_BY_DJ.get(normalizeName(dj.name));

        const [searchResult, channelResult] = await Promise.allSettled([
          searchDJSets(dj.name, {
            searchText: SEARCH_TEXT_BY_DJ.get(normalizeName(dj.name)),
            publishedAfter,
            order: 'date',
            videoDuration: 'long',
            // AI "style" mixes and mashups flood some DJs' names; leaving them out lets
            // the search reach further back
            excludeTerms: ['style', 'styles', 'mashup'],
            // no fan uploads: only sets from the DJ's own channel, listed festival / label
            // channels, venue / event channels, or 25k+ subscriber channels (same as past sets)
            trustedChannelsOnly: true,
            throwOnError: true,
          }),
          channelId
            ? fetchChannelSets(channelId, dj.name, { publishedAfter, throwOnError: true })
            : Promise.resolve([]),
        ]);
        if (searchResult.status === 'rejected' && channelResult.status === 'rejected') {
          throw searchResult.reason;
        }
        anySucceeded = true;

        addResults(dj.name, [
          ...(channelResult.status === 'fulfilled' ? channelResult.value : []),
          ...(searchResult.status === 'fulfilled' ? searchResult.value : []),
        ]);
      } catch (err) {
        console.warn(`⚠️ Failed to fetch for ${dj.name}:`, err?.message || err);
      }
    }

    try {
      const festivalSets = await fetchSourceChannelSets(
        SET_SOURCE_CHANNELS,
        djList.map((dj) => dj.name),
        { publishedAfter }
      );
      for (const [djName, sets] of festivalSets) addResults(djName, sets);
      if (festivalSets.size) anySucceeded = true;
    } catch (err) {
      console.warn('⚠️ Failed to check festival channels:', err?.message || err);
    }

    // if every request failed (e.g. offline), keep showing the previous list
    if (!anySucceeded) return;
    if (merge) {
      setNewSets((prev) => {
        const byId = new Map(prev.map((s) => [s.id, s]));
        for (const s of found.values()) byId.set(s.id, s);
        return Array.from(byId.values());
      });
    } else {
      setNewSets(Array.from(found.values()));
      lastRefreshAt.current = Date.now();
    }
  };

  // A full refresh of New Sets, at most one at a time (pull-down, opening the app, coming back
  // to it after a while). Shows "Checking for new sets…" while the list is still empty.
  const refreshNewSets = async (djList = trackedDJs) => {
    if (refreshInFlight.current) return refreshInFlight.current;
    setNewSetsLoading(true);
    refreshInFlight.current = refreshTrackedDJs(djList)
      .catch(() => {})
      .finally(() => {
        refreshInFlight.current = null;
        setNewSetsLoading(false);
      });
    return refreshInFlight.current;
  };
  const refreshNewSetsRef = useRef(refreshNewSets);
  refreshNewSetsRef.current = refreshNewSets;

  // Keep New Sets in step with the followed DJs, once the account has loaded:
  //  - signed in (or the app just opened): refresh, unless the saved list is under 15 min old
  //  - subscribed to a DJ: look up just that DJ and add their sets
  //  - unsubscribed: drop that DJ's sets
  useEffect(() => {
    if (loading) return;
    const names = trackedDJs.map((d) => normalizeName(d.name)).filter(Boolean);
    const shown = shownForRef.current;
    shownForRef.current = { userId, names };

    if (!userId) return;
    if (shown.userId !== userId) {
      if (!names.length) {
        setNewSets([]);
        return;
      }
      if (Date.now() - lastRefreshAt.current > NEW_SETS_STALE_MS) refreshNewSetsRef.current(trackedDJs);
      return;
    }

    const removed = shown.names.filter((n) => !names.includes(n));
    const added = trackedDJs.filter((d) => !shown.names.includes(normalizeName(d.name)));
    if (removed.length) setNewSets((prev) => keepCurrentSets(prev, trackedDJs));
    if (added.length) refreshTrackedDJs(added, { merge: true }).catch(() => {});
  }, [loading, userId, trackedDJs]);

  // Coming back to the app after a while: check for new sets again
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || !userId || !trackedDJs.length) return;
      if (Date.now() - lastRefreshAt.current > NEW_SETS_STALE_MS) refreshNewSetsRef.current(trackedDJs);
    });
    return () => sub.remove();
  }, [userId, trackedDJs]);

  // Save New Sets on the phone for next time (per account)
  useEffect(() => {
    if (!userId || loading) return;
    AsyncStorage.setItem(
      newSetsCacheKey(userId),
      JSON.stringify({ savedAt: lastRefreshAt.current, sets: newSets })
    ).catch(() => {});
  }, [newSets, userId, loading]);

  const clearAllData = async () => {
    const userId = await getUserId();
    if (!userId) throw new Error('Not logged in');

    await supabase.from('clips').delete().eq('user_id', userId);
    await supabase.from('playlists').delete().eq('user_id', userId);
    await supabase.from('saved_sets').delete().eq('user_id', userId);
    await supabase.from('dismissed_sets').delete().eq('user_id', userId);
    await supabase.from('subscriptions').delete().eq('user_id', userId);

    setTrackedDJs([]);
    setSavedSets([]);
    setDismissedSetIds([]);
    setPlaylists([]);
    setDjLibrary([]);
    setNewSets([]);
    setCurrentClip(null);
    setIsPlaying(false);
  };

  return (
    <AppContext.Provider
      value={{
        trackedDJs,
        addTrackedDJ,
        removeTrackedDJ,

        djLibrary,
        addSetToLibrary: () => {},

        // you’re not using a separate leaks array yet; saving still works in DB
        myLeaks: [],
        addLeak,

        refreshTrackedDJs,
        refreshNewSets,
        newSets,
        newSetsLoading,
        loading,

        savedSets,
        addSavedSet,
        removeSavedSet,

        dismissedSetIds,
        dismissSet,

        playlists,
        addPlaylist,
        addClipToPlaylist,
        removeClipFromPlaylist,
        setClipFavorite,
        updateClipTimes,
        renameClip,
        removePlaylist,
        renamePlaylist,

        currentClip,
        setCurrentClip,
        isPlaying,
        setIsPlaying,

        clearAllData,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useAppContext = () => useContext(AppContext);
