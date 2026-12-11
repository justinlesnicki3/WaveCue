import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Animated } from 'react-native';
import { toSecondsMaybe } from '../services/clipPlayerService';
import { currentClipOf, playKeyOf } from '../services/clipQueue';
import { recordPlayed } from '../services/recentlyPlayed';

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

  // { clips, index, playlistName, queued } for whatever the clip screen last opened.
  // `queued` is set while a clip from the queue plays (see services/clipQueue.js)
  const [session, setSession] = useState(null);
  const [open, setOpen] = useState(false); // player visible (full or mini)
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false); // reached the clip's end time
  const [error, setError] = useState(null); // e.g. 'embed_not_allowed'
  // where the clip screen wants the player drawn ({ x, y, width, height } in window
  // coordinates); null whenever that screen isn't showing, which means "mini player"
  const [slot, setSlot] = useState(null);
  // Moves the full-size player up or down from its slot (the clip screen slides the video
  // up while the edit-times panel is open). Not used by the mini player.
  const slotShift = useRef(new Animated.Value(0)).current;

  // ---------- Editing a clip's times while it plays ----------
  // { key, start, end }: times being tried out on the clip that's playing (key = its play
  // key). They take effect straight away (end check, fades, Replay), and while editing the
  // clip loops instead of moving on, so you can hear the new start and end.
  const [editDraft, setEditDraft] = useState(null);
  const editDraftRef = useRef(null);
  editDraftRef.current = editDraft;

  const sessionRef = useRef(null);
  sessionRef.current = session;

  // Where the mini player is on screen ({ x, y, width, height }), or null when it isn't
  // showing. Kept up to date by ClipPlayerOverlay so menus can stay off it.
  const miniRectRef = useRef(null);

  // ---------- Queue (Play Next / Add to Queue) ----------
  // Clips picked from a clip's ⋯ menu: [{ qid, clip }]. They play before the rest of the
  // playlist, in order. Lasts until the app closes or the user signs out.
  const [queue, setQueueState] = useState([]);
  const queueRef = useRef(queue); // always current, even between renders
  const nextQueueId = useRef(1);
  const updateQueue = useCallback((change) => {
    queueRef.current = change(queueRef.current);
    setQueueState(queueRef.current);
  }, []);

  // Play Next: front of the queue. Add to Queue: end of the queue.
  const queueNext = useCallback(
    (clip) => updateQueue((q) => [{ qid: nextQueueId.current++, clip }, ...q]),
    [updateQueue]
  );
  const queueLast = useCallback(
    (clip) => updateQueue((q) => [...q, { qid: nextQueueId.current++, clip }]),
    [updateQueue]
  );
  const removeFromQueue = useCallback(
    (qid) => updateQueue((q) => q.filter((item) => item.qid !== qid)),
    [updateQueue]
  );
  // when a clip is deleted, it shouldn't still be waiting to play
  const removeClipFromQueue = useCallback(
    (clipId) => updateQueue((q) => q.filter((item) => item.clip.id !== clipId)),
    [updateQueue]
  );
  const clearQueue = useCallback(() => updateQueue(() => []), [updateQueue]);

  // A clip's times were edited: use the new times wherever that clip is (the playlist
  // being played, the clip playing from the queue, clips waiting in the queue)
  const updateClip = useCallback(
    (clipId, changes) => {
      if (!clipId) return;
      const fix = (clip) => (clip?.id === clipId ? { ...clip, ...changes } : clip);
      setSession((prev) =>
        prev
          ? {
              ...prev,
              clips: prev.clips.map(fix),
              queued: prev.queued ? { ...prev.queued, clip: fix(prev.queued.clip) } : prev.queued,
            }
          : prev
      );
      updateQueue((q) => q.map((item) => ({ ...item, clip: fix(item.clip) })));
    },
    [updateQueue]
  );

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

  // the clip index after (step 1) or before (step -1) the current one; null at either end.
  // wrap: always go around (Next / Previous buttons). Shuffle then goes back to the start of
  // the same shuffled order, so you hear the clips again in the order you just heard them.
  const neighborIndex = useCallback((s, step, wrap = false) => {
    const n = s?.clips?.length ?? 0;
    if (!n) return null;
    if (shuffleRef.current) {
      let order = orderRef.current;
      if (!order || order.length !== n || !order.includes(s.index)) {
        order = orderRef.current = shuffledOrder(n, s.index);
      }
      const pos = order.indexOf(s.index) + step;
      if (pos >= 0 && pos < n) return order[pos];
      if (wrap) return step > 0 ? order[0] : order[n - 1];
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
    if (!wrap && repeatRef.current !== 'all') return null;
    return step > 0 ? 0 : n - 1;
  }, []);

  const currentClip = currentClipOf(session);
  const draft = editDraft && editDraft.key === playKeyOf(session) ? editDraft : null;
  const startSec = draft ? draft.start : toSecondsMaybe(currentClip?.start);
  const endSec = draft ? draft.end : toSecondsMaybe(currentClip?.end);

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

  const clipKey = playKeyOf(session);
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

  // Library's "Recently Played": note each saved clip once it starts playing. (A clip
  // someone shared isn't in the library, so it has no id and isn't noted.)
  useEffect(() => {
    if (!open || !playing || !currentClip?.id) return;
    recordPlayed({
      kind: 'clip',
      clipId: currentClip.id,
      videoId: currentClip.videoId,
      title: currentClip.title,
      djSetTitle: currentClip.djSetTitle ?? null,
      playlistId: currentClip.playlistId ?? null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, playing, clipKey]);

  // ---------- Playlist continuation ----------
  // When a clip reaches its end, play the next queued clip, or the next clip in the playlist
  // once the queue is empty (like a music app); after the last one, stop and offer Replay.
  // Both our end-time check and YouTube's own "ended" event land here, so each clip's end is
  // handled only once (otherwise the two together would skip a clip).
  const endedKeyRef = useRef(null);

  // Start a clip from the queue. The playlist keeps its place and carries on afterwards.
  const playQueued = useCallback(
    (qid) => {
      const item = queueRef.current.find((q) => q.qid === qid);
      if (!item) return;
      removeFromQueue(qid);
      navDirRef.current = 1;
      setSession((prev) => (prev ? { ...prev, queued: item } : prev));
      setOpen(true);
      setEnded(false);
      setError(null);
      setPlaying(true);
    },
    [removeFromQueue]
  );

  // forKey: the clip an end-time check was for; ignored if another clip has started since
  const handleClipEnd = useCallback((forKey) => {
    const s = sessionRef.current;
    const clip = currentClipOf(s);
    const key = playKeyOf(s);
    if (!key || (forKey && forKey !== key) || endedKeyRef.current === key) return;
    endedKeyRef.current = key;

    // while its times are being edited, a clip loops (so the new end and start can be heard)
    const loopOne = repeatRef.current === 'one' || !!editDraftRef.current;
    if (!loopOne && queueRef.current.length) {
      playQueued(queueRef.current[0].qid);
      return;
    }

    const next = loopOne ? s.index : neighborIndex(s, 1);
    if (loopOne || (next === s.index && !s.queued)) {
      // loop this clip (or a one-clip playlist on loop): jump back to its start
      playerRef.current?.seekTo(startSecRef.current ?? toSecondsMaybe(clip.start), true);
      setEnded(false);
      setPlaying(true);
      // let this clip end again later (the end check fires a few more times before the seek lands)
      setTimeout(() => {
        if (endedKeyRef.current === key) endedKeyRef.current = null;
      }, 1500);
    } else if (next != null) {
      navDirRef.current = 1;
      setSession({ ...s, index: next, queued: null });
      setEnded(false);
      setError(null);
      setPlaying(true);
    } else {
      setPlaying(false);
      setEnded(true);
    }
  }, [neighborIndex, playQueued]);

  // Watch for the clip's end time. YouTube's own `end` setting only applies to the first
  // play-through, so we check the time ourselves (this also covers Replay).
  useEffect(() => {
    if (!open || !playing || !(endSec > startSec)) return;
    const timer = setInterval(async () => {
      try {
        const t = await playerRef.current?.getCurrentTime();
        if (t != null && t >= endSec) handleClipEnd(clipKey);
      } catch {}
    }, END_CHECK_MS);
    return () => clearInterval(timer);
  }, [open, playing, startSec, endSec, clipKey, handleClipEnd]);

  // Called when the clip screen opens. Keeps playing if it's the clip already loaded
  // (e.g. reopening from the mini player); otherwise loads the new clip, not yet playing.
  const startSession = useCallback(({ clips = [], index = 0, playlistName }) => {
    const prev = sessionRef.current;
    const prevClip = prev?.clips?.[prev.index];
    const nextClip = clips[index];
    const sameClip =
      !prev?.queued && // a queued clip is playing, not this playlist's clip
      prevClip &&
      nextClip &&
      (prevClip.id ?? prevClip.videoId) === (nextClip.id ?? nextClip.videoId);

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
      setSession((prev) => (prev ? { ...prev, index, queued: null } : prev));
      setEnded(false);
      setError(null);
      setPlaying(open);
    },
    [open]
  );

  // Next / Previous buttons (respect shuffle). Next plays the queue first, and Previous goes
  // from a queued clip back to the playlist. They never stop at the end: Next on the last
  // clip goes back to the first, Previous on the first goes to the last. A one-clip playlist
  // just starts its clip over.
  const goStep = useCallback(
    (step) => {
      const s = sessionRef.current;
      if (step > 0 && queueRef.current.length) {
        playQueued(queueRef.current[0].qid);
        return true;
      }
      if (step < 0 && s?.queued) {
        selectIndex(s.index, -1);
        return true;
      }
      const target = neighborIndex(s, step, true);
      if (target == null) return false;
      if (target === s.index && !s.queued) replayRef.current?.();
      else selectIndex(target, step);
      return true;
    },
    [neighborIndex, selectIndex, playQueued]
  );
  const goNext = useCallback(() => goStep(1), [goStep]);
  const goPrev = useCallback(() => goStep(-1), [goStep]);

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

  // Next / Previous always have somewhere to go (they wrap around)
  const hasNext = (session?.clips?.length ?? 0) > 0;
  const hasPrev = hasNext;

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
  const replayRef = useRef(replay);
  replayRef.current = replay;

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
    clipKey,
    queue,
    queueNext,
    queueLast,
    playQueued,
    removeFromQueue,
    removeClipFromQueue,
    clearQueue,
    updateClip,
    editDraft: draft,
    setEditDraft,
    slotShift,
    miniRectRef,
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
