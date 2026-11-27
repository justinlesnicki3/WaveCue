import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { toSecondsMaybe } from '../services/clipPlayerService';

// App-wide clip playback. One YouTube player lives at the top of the app (see
// components/ClipPlayerOverlay.js) so a clip keeps playing while you move around:
// it sits inside the clip screen when that screen is showing, and shrinks to a
// mini player in the corner everywhere else.

const END_CHECK_MS = 400; // how often we check whether the clip's end time was reached
// If a clip hasn't started this long after Play, nudge it again (see the watchdog below)
const START_RETRY_MS = [2000, 4500];

const ClipPlaybackContext = createContext(null);

export function ClipPlaybackProvider({ children }) {
  const playerRef = useRef(null);

  // { clips, index, playlistName } for whatever the clip screen last opened
  const [session, setSession] = useState(null);
  const [open, setOpen] = useState(false); // player visible (full or mini)
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false); // reached the clip's end time
  const [error, setError] = useState(null); // e.g. 'embed_not_allowed'
  // where the clip screen wants the player drawn ({ x, y, width, height } in window
  // coordinates); null whenever that screen isn't showing, which means "mini player"
  const [slot, setSlot] = useState(null);

  const sessionRef = useRef(null);
  sessionRef.current = session;

  // ---------- Shuffle & loop (like a music app) ----------
  // repeatMode: 'off' (stop after the last clip), 'all' (start the playlist over),
  // 'one' (replay the current clip). Shuffle plays the playlist in a random order: each
  // round goes through every clip once; Previous walks back through that order.
  const [repeatMode, setRepeatMode] = useState('off');
  const [shuffle, setShuffle] = useState(false);
  const repeatRef = useRef(repeatMode);
  repeatRef.current = repeatMode;
  const shuffleRef = useRef(shuffle);
  shuffleRef.current = shuffle;
  const orderRef = useRef(null); // shuffled order of clip indices for this round
  // Which way the last clip change went (1 = forward, -1 = back), so the clip screen
  // slides the right way even when shuffle jumps to an earlier clip
  const navDirRef = useRef(0);

  // the clip index after (step 1) or before (step -1) the current one; null at either end
  const neighborIndex = useCallback((s, step) => {
    const n = s?.clips?.length ?? 0;
    if (!n) return null;
    if (shuffleRef.current) {
      let order = orderRef.current;
      if (!order || order.length !== n || !order.includes(s.index)) {
        order = orderRef.current = shuffledOrder(n, s.index);
      }
      const pos = order.indexOf(s.index) + step;
      if (pos >= 0 && pos < n) return order[pos];
      if (repeatRef.current !== 'all') return null;
      if (step < 0) return order[n - 1];
      // new round: a fresh random order, not starting with the clip that just played
      const fresh = shuffledOrder(n);
      if (n > 1 && fresh[0] === s.index) [fresh[0], fresh[1]] = [fresh[1], fresh[0]];
      orderRef.current = fresh;
      return fresh[0];
    }
    const next = s.index + step;
    if (next >= 0 && next < n) return next;
    if (repeatRef.current !== 'all') return null;
    return step > 0 ? 0 : n - 1;
  }, []);

  const currentClip = session?.clips?.[session.index] ?? null;
  const startSec = toSecondsMaybe(currentClip?.start);
  const endSec = toSecondsMaybe(currentClip?.end);

  // ---------- One-press play ----------
  // Pressing Play should start the clip without also tapping YouTube's own play button.
  // Besides the normal play command, we "kick" the player by seeking to the clip's start:
  // YouTube starts playback when you seek a video that's waiting to be played, and seeking
  // goes through a different, reliable channel. Done when the player reports ready, and by a
  // watchdog if the video still hasn't started a few seconds after Play.
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const startSecRef = useRef(startSec);
  startSecRef.current = startSec;
  const ytStateRef = useRef(null); // last state YouTube reported

  const kickPlayback = useCallback(() => {
    playerRef.current?.seekTo(startSecRef.current, true);
  }, []);

  const onReady = useCallback(() => {
    ytStateRef.current = null;
    if (playingRef.current) kickPlayback();
  }, [kickPlayback]);

  const clipKey = currentClip ? currentClip.id ?? currentClip.videoId : null;
  useEffect(() => {
    if (!open || !playing) return;
    const timers = START_RETRY_MS.map((ms) =>
      setTimeout(() => {
        const s = ytStateRef.current;
        const started = s === 'playing' || s === 'buffering' || s === 'paused' || s === 'ended';
        if (playingRef.current && !started) kickPlayback();
      }, ms)
    );
    return () => timers.forEach(clearTimeout);
  }, [open, playing, clipKey, kickPlayback]);

  // ---------- Playlist continuation ----------
  // When a clip reaches its end, play the next clip in the session (like a playlist in
  // Apple Music); after the last one, stop and offer Replay. Both our end-time check and
  // YouTube's own "ended" event land here, so each clip's end is handled only once
  // (otherwise the two together would skip a clip).
  const endedKeyRef = useRef(null);
  const handleClipEnd = useCallback(() => {
    const s = sessionRef.current;
    const clip = s?.clips?.[s.index];
    const key = clip ? clip.id ?? clip.videoId : null;
    if (!key || endedKeyRef.current === key) return;
    endedKeyRef.current = key;

    const next = repeatRef.current === 'one' ? s.index : neighborIndex(s, 1);
    if (next === s.index) {
      // loop this clip (or a one-clip playlist on loop): jump back to its start
      playerRef.current?.seekTo(toSecondsMaybe(clip.start), true);
      setEnded(false);
      setPlaying(true);
      // let this clip end again later (the end check fires a few more times before the seek lands)
      setTimeout(() => {
        if (endedKeyRef.current === key) endedKeyRef.current = null;
      }, 1500);
    } else if (next != null) {
      navDirRef.current = 1;
      setSession({ ...s, index: next });
      setEnded(false);
      setError(null);
      setPlaying(true);
    } else {
      setPlaying(false);
      setEnded(true);
    }
  }, [neighborIndex]);

  // Watch for the clip's end time. YouTube's own `end` setting only applies to the first
  // play-through, so we check the time ourselves (this also covers Replay).
  useEffect(() => {
    if (!open || !playing || !(endSec > startSec)) return;
    const timer = setInterval(async () => {
      try {
        const t = await playerRef.current?.getCurrentTime();
        if (t != null && t >= endSec) handleClipEnd();
      } catch {}
    }, END_CHECK_MS);
    return () => clearInterval(timer);
  }, [open, playing, startSec, endSec, handleClipEnd]);

  // Called when the clip screen opens. Keeps playing if it's the clip already loaded
  // (e.g. reopening from the mini player); otherwise loads the new clip, not yet playing.
  const startSession = useCallback(({ clips = [], index = 0, playlistName }) => {
    const prev = sessionRef.current;
    const prevClip = prev?.clips?.[prev.index];
    const nextClip = clips[index];
    const sameClip =
      prevClip && nextClip && (prevClip.id ?? prevClip.videoId) === (nextClip.id ?? nextClip.videoId);

    if (prev?.clips !== clips) orderRef.current = null;
    if (!sameClip) {
      endedKeyRef.current = null;
      setOpen(false);
      setPlaying(false);
      setEnded(false);
      setError(null);
    }
    setSession({ clips, index, playlistName });
  }, []);

  // Switch to another clip in the session; plays straight away if the player is open
  const selectIndex = useCallback(
    (index, dir) => {
      const current = sessionRef.current?.index ?? 0;
      navDirRef.current = dir ?? (index >= current ? 1 : -1);
      endedKeyRef.current = null;
      setSession((prev) => (prev ? { ...prev, index } : prev));
      setEnded(false);
      setError(null);
      setPlaying(open);
    },
    [open]
  );

  // Next / Previous buttons (respect shuffle and loop). Return false at the end/start.
  const goNext = useCallback(() => {
    const next = neighborIndex(sessionRef.current, 1);
    if (next == null) return false;
    selectIndex(next, 1);
    return true;
  }, [neighborIndex, selectIndex]);

  const goPrev = useCallback(() => {
    const prev = neighborIndex(sessionRef.current, -1);
    if (prev == null) return false;
    selectIndex(prev, -1);
    return true;
  }, [neighborIndex, selectIndex]);

  const toggleShuffle = useCallback(() => {
    const on = !shuffleRef.current;
    shuffleRef.current = on;
    const s = sessionRef.current;
    // start the shuffled order from the clip that's playing now
    orderRef.current = on && s?.clips?.length ? shuffledOrder(s.clips.length, s.index) : null;
    setShuffle(on);
  }, []);

  // off -> loop playlist -> loop this clip -> off
  const cycleRepeat = useCallback(() => {
    setRepeatMode((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'));
  }, []);

  // for dimming Previous / Next when there's nothing in that direction
  const hasNext = session ? neighborPeek(session, 1, shuffle, repeatMode, orderRef.current) : false;
  const hasPrev = session ? neighborPeek(session, -1, shuffle, repeatMode, orderRef.current) : false;

  const play = useCallback(() => {
    endedKeyRef.current = null;
    setOpen(true);
    setEnded(false);
    setPlaying(true);
  }, []);

  const pause = useCallback(() => setPlaying(false), []);

  const replay = useCallback(() => {
    endedKeyRef.current = null;
    setEnded(false);
    playerRef.current?.seekTo(startSec, true);
    setPlaying(true);
  }, [startSec]);

  // Close the player entirely (mini player X, deleting the clip, signing out)
  const close = useCallback(() => {
    setOpen(false);
    setPlaying(false);
    setEnded(false);
    setError(null);
  }, []);

  const onStateChange = useCallback((state) => {
    ytStateRef.current = state;
    if (state === 'playing') {
      setPlaying(true);
      setEnded(false);
    } else if (state === 'paused') {
      setPlaying(false);
    } else if (state === 'ended') {
      handleClipEnd();
    }
  }, [handleClipEnd]);

  const value = {
    playerRef,
    session,
    currentClip,
    startSec,
    endSec,
    open,
    playing,
    ended,
    error,
    slot,
    setSlot,
    setError,
    startSession,
    selectIndex,
    goNext,
    goPrev,
    hasNext,
    hasPrev,
    shuffle,
    toggleShuffle,
    repeatMode,
    cycleRepeat,
    navDirRef,
    play,
    pause,
    replay,
    close,
    onStateChange,
    onReady,
  };

  return <ClipPlaybackContext.Provider value={value}>{children}</ClipPlaybackContext.Provider>;
}

export function useClipPlayback() {
  const ctx = useContext(ClipPlaybackContext);
  if (!ctx) throw new Error('useClipPlayback must be used inside <ClipPlaybackProvider>');
  return ctx;
}

// A random order of clip indices 0..n-1 (Fisher-Yates); `first` (if given) goes first
function shuffledOrder(n, first) {
  const rest = [];
  for (let i = 0; i < n; i++) if (i !== first) rest.push(i);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return first == null ? rest : [first, ...rest];
}

// Whether there's a clip after (step 1) / before (step -1) the current one, without
// changing anything (used to dim the Next / Previous buttons)
function neighborPeek(s, step, shuffle, repeatMode, order) {
  const n = s?.clips?.length ?? 0;
  if (n < 2) return repeatMode !== 'off' && n === 1;
  if (repeatMode === 'all') return true;
  if (shuffle && order && order.length === n) {
    const pos = order.indexOf(s.index) + step;
    return pos >= 0 && pos < n;
  }
  const next = s.index + step;
  return next >= 0 && next < n;
}
