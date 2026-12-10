import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  ImageBackground,
  Animated,
  Easing,
  FlatList,
  BackHandler,
  Alert,
  Platform,
  InteractionManager,
  useWindowDimensions,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { CLIP_PLAYBACK } from '../config/playback';
import { useClipPlayback } from '../context/ClipPlaybackContext';
import { useRoute, useNavigation, useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppContext } from '../AppContext';

import {
  openClipInYouTube,
  findDjForSetTitle,
  clipDurationLabel,
  toSecondsMaybe,
} from '../services/clipPlayerService';

import { confirmDeleteClip, deleteClipFromPlaylist } from '../services/playlistService';
import { currentClipOf, playKeyOf } from '../services/clipQueue';
import { fetchVideoDurationSeconds } from '../services/youtube';
import EditTimesPanel from '../components/EditTimesPanel';
import ClipMenu from '../components/ClipMenu';
import PlaylistPickerSheet from '../components/PlaylistPickerSheet';
import RenameClipModal from '../components/RenameClipModal';
import { Toast, useToast } from '../components/Toast';
import { isSameMoment } from '../services/clipQueue';
import { openYouTubeAt } from '../utils/openYouTubeAt';
import { shareClip } from '../services/shareService';
import { useDjPicture } from '../services/djPictures';

const BG = '#0e0e12';
const YOUTUBE_RED = '#e62117'; // only for YouTube's own logo
const STAR = '#ffd54a'; // a favorite's star (same as in playlists)
const DANGER = '#e5484d'; // Delete in the ⋯ menu
// WaveCue navy, the same as the clip cards and buttons elsewhere in the app: buttons get
// the clip cards' gradient; icons and text that are "on" get the lighter navy used in dark
// mode, which reads on this dark screen
const NAVY = '#33498e';
const NAVY_LIGHT = '#5a74e0';
const ACCENT = '#8fa3f0';
const BUTTON_GRADIENT = [NAVY, NAVY_LIGHT];

// YouTube requires embedded players to be at least 200 x 200
const MIN_PLAYER_SIZE = 200;

// Switching clips slides the pages like stories: the old clip slides out as the new one
// slides in from the side you're heading toward
const SLIDE_MS = 340;
const BODY_SLIDE_PX = 48; // the lower content just nudges in, rather than a full-width slide

// Playlist panel: slides up over the lower part of the screen (never over the video, which
// YouTube doesn't allow while it plays)
const PANEL_MS = 260;
const PANEL_ROW_H = 64;
// Dragging its top bar down closes it past this distance, or on a flick
const PANEL_DISMISS_PX = 120;
const PANEL_DISMISS_VELOCITY = 550; // points per second

// Edit times: the video slides up (to just under the back button) and the panel with the
// wheels slides up under it, over a blurred copy of the DJ photo
// Opening: the panel glides up its own height and eases to a stop, while the photo fades
// into its blur a little more slowly. Closing is quicker and runs it back.
const EDIT_OPEN_MS = 560;
const EDIT_BLUR_MS = 680;
const EDIT_CLOSE_MS = 320;
const EDIT_OPEN_EASING = Easing.bezier(0.33, 1, 0.68, 1); // ease-out: steady glide, soft landing
const EDIT_CLOSE_EASING = Easing.bezier(0.4, 0, 0.7, 0.2);
const EDIT_BLUR_EASING = Easing.inOut(Easing.quad);
// Dragging the panel's top bar down closes it past this share of its height, or on a flick
const EDIT_DISMISS_FRACTION = 0.3;
const EDIT_DISMISS_VELOCITY = 550; // points per second
const EDIT_VIDEO_TOP = 56; // below the safe area: room for the back button
const EDIT_TITLE_H = 64; // the clip's title above the wheels when nothing is playing
const FALLBACK_SET_SECONDS = 6 * 3600; // if the set's length can't be looked up

// Every clip in the playlist, with the current one highlighted. Tapping a clip plays it.
// (queuedPlaying: a queued clip is playing, so none of the playlist's clips is.)
function PlaylistPanel({
  clips,
  currentIndex,
  queuedPlaying,
  playing,
  playlistName,
  onSelect,
  headerGesture,
}) {
  const renderRow = ({ item: clip, index }) => {
    const isCurrent = !queuedPlaying && index === currentIndex;
    const dj = findDjForSetTitle(clip.djSetTitle);
    const s = toSecondsMaybe(clip.start);
    const e = toSecondsMaybe(clip.end);
    return (
      <TouchableOpacity
        style={[styles.panelRow, isCurrent && styles.panelRowActive]}
        onPress={() => onSelect(index)}
        activeOpacity={0.8}
      >
        <Image
          source={{ uri: `https://img.youtube.com/vi/${clip.videoId}/mqdefault.jpg` }}
          style={styles.panelThumb}
        />
        <View style={styles.panelRowText}>
          <Text style={[styles.panelTitle, isCurrent && styles.panelTitleActive]} numberOfLines={1}>
            {clip.title}
          </Text>
          <Text style={styles.panelSub} numberOfLines={1}>
            {dj ? `${dj.name} · ` : ''}
            {formatTime(s)} – {formatTime(e)}
          </Text>
        </View>
        {isCurrent ? (
          <Ionicons name={playing ? 'volume-high' : 'pause'} size={18} color={ACCENT} />
        ) : (
          <Text style={styles.panelNumber}>{index + 1}</Text>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.panel}>
      {/* tap the top bar, or drag it down, to put the panel away */}
      <GestureDetector gesture={headerGesture}>
      <View style={styles.panelHeader} collapsable={false}>
        <View style={styles.panelHandle} />
        <View style={styles.panelHeaderRow}>
          <Ionicons name="list" size={18} color="#fff" />
          <Text style={styles.panelHeaderTitle} numberOfLines={1}>
            {playlistName}
          </Text>
          <Text style={styles.panelHeaderCount}>
            {currentIndex + 1} / {clips.length}
          </Text>
          <Ionicons name="chevron-down" size={22} color="#c9c9d4" />
        </View>
      </View>
      </GestureDetector>
      <FlatList
        data={clips}
        keyExtractor={(clip, i) => String(clip.id ?? `${clip.videoId}-${i}`)}
        renderItem={renderRow}
        getItemLayout={(_, index) => ({ length: PANEL_ROW_H, offset: PANEL_ROW_H * index, index })}
        initialScrollIndex={Math.max(0, Math.min(currentIndex - 1, clips.length - 1))}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24 }}
      />
    </View>
  );
}

function formatTime(value) {
  const sec = toSecondsMaybe(value);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const r = Math.floor(sec % 60);
  const ss = String(r).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

// The top of the screen for one clip: DJ photo fading into the dark background, with the
// clip's title, set and times over it
// onEditTimes: shows an Adjust Time button next to the times (only on the clip that's showing)
// onSaveShared: a clip someone shared (not in the library): "Save to My Clips" instead
function ClipHero({ clip, index, total, topInset, onEditTimes, onSaveShared }) {
  const thumbnailUri = `https://img.youtube.com/vi/${clip.videoId}/hqdefault.jpg`;
  const dj = findDjForSetTitle(clip.djSetTitle);
  const djPicture = useDjPicture(dj?.name);
  const backdrop = djPicture ?? { uri: thumbnailUri };
  const startSec = toSecondsMaybe(clip.start);
  const endSec = toSecondsMaybe(clip.end);

  return (
    // imageStyle sizes the photo to the box: without it, a photo bundled with the app can fall
    // back to its full original size (a zoomed-in corner), e.g. when a menu opens
    <ImageBackground source={backdrop} style={styles.heroFill} imageStyle={styles.heroImage} resizeMode="cover">
      <LinearGradient
        colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0)', 'rgba(14,14,18,0.65)', BG]}
        locations={[0, 0.3, 0.72, 1]}
        style={StyleSheet.absoluteFill}
      />


      <View style={styles.heroText}>
        {dj && <Text style={styles.djName}>{dj.name}</Text>}
        <Text style={styles.title} numberOfLines={2}>
          {clip.title}
        </Text>
        {!!clip.djSetTitle && (
          <Text style={styles.setTitle} numberOfLines={2}>
            {clip.djSetTitle}
          </Text>
        )}

        <View style={styles.timeRow}>
          <View style={styles.timePill}>
            <Ionicons name="time-outline" size={14} color="#fff" />
            <Text style={styles.timeText}>
              {formatTime(startSec)} – {formatTime(endSec)}
            </Text>
            <Text style={styles.timeDivider}>·</Text>
            <Text style={styles.timeText}>{clipDurationLabel(startSec, endSec)}</Text>
          </View>
          {onSaveShared && (
            <TouchableOpacity
              style={styles.editTimesButton}
              onPress={onSaveShared}
              hitSlop={{ top: 8, bottom: 8, left: 6, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Save to My Clips"
            >
              <Ionicons name="add-circle-outline" size={14} color="#fff" />
              <Text style={styles.editTimesText}>Save to My Clips</Text>
            </TouchableOpacity>
          )}
          {onEditTimes && (
            <TouchableOpacity
              style={styles.editTimesButton}
              onPress={onEditTimes}
              hitSlop={{ top: 8, bottom: 8, left: 6, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Adjust time"
            >
              <Ionicons name="time-outline" size={14} color="#fff" />
              <Text style={styles.editTimesText}>Adjust Time</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </ImageBackground>
  );
}

// -------------------- Component --------------------
export default function ClipPlayerScreen() {
  const route = useRoute();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const params = route.params ?? {};

  const { playlists, removeClipFromPlaylist, updateClipTimes, setClipFavorite, addClipToPlaylist, renameClip } =
    useAppContext();

  // Playback lives app-wide (context/ClipPlaybackContext.js) so it can continue in the
  // mini player after you leave this screen. `resume` = reopened from the mini player.
  const pb = useClipPlayback();
  // set once this screen's session is in place; after that the session is followed even
  // when its clip list is replaced (e.g. a clip's times were edited)
  const startedRef = useRef(!!params.resume);

  useLayoutEffect(() => {
    startedRef.current = true;
    if (params.resume) return;
    pb.startSession({
      clips: params.clips ?? [],
      index: params.startIndex ?? 0,
      playlistName: params.playlistName,
    });
    // Play All / Shuffle: start the first clip right away (no need to press play); the
    // playlist then continues on its own as each clip ends
    if (params.autoplay && CLIP_PLAYBACK === 'in-app') pb.play();
  }, []);

  // Until the session above is in place, show what this screen was opened with
  const session = startedRef.current && pb.session
    ? pb.session
    : pb.session && pb.session.clips === params.clips
      ? pb.session
      : { clips: params.clips ?? [], index: params.startIndex ?? 0, playlistName: params.playlistName };

  const clips = session?.clips ?? [];
  const currentIndex = session?.index ?? 0;
  const playlistName = session?.playlistName;
  // a clip from the queue plays in place of the playlist's clip, which keeps its spot
  const currentClip = currentClipOf(session);
  const queuedPlaying = !!session?.queued;
  const playKey = playKeyOf(session);

  const playerOpen = pb.open;
  const { playing, ended, error: playerError } = pb;
  const startSec = toSecondsMaybe(currentClip?.start);
  const endSec = toSecondsMaybe(currentClip?.end);

  // ---------- Slide between clips ----------
  // Whenever the clip changes within this session (Next, Previous, the queue, "From this
  // set", or autoplay moving on), keep the old clip's top section on screen for a moment and slide it
  // out while the new one slides in. 1 = moving forward (new comes from the right).
  const slide = useRef(new Animated.Value(1)).current;
  const [outgoing, setOutgoing] = useState(null); // { clip, index } being slid away
  const [slideDir, setSlideDir] = useState(1);
  const shownRef = useRef({ clips, index: currentIndex, clip: currentClip, playKey });

  useEffect(() => {
    const prev = shownRef.current;
    shownRef.current = { clips, index: currentIndex, clip: currentClip, playKey };
    if (prev.clips !== clips || prev.playKey === playKey) return;
    const oldClip = prev.clip;
    if (!oldClip) return;

    // direction of the last move (shuffle can go "forward" to an earlier clip)
    setSlideDir(pb.navDirRef.current || (currentIndex > prev.index ? 1 : -1));
    setOutgoing({ clip: oldClip, index: prev.index });
    slide.stopAnimation();
    slide.setValue(0);
    Animated.timing(slide, {
      toValue: 1,
      duration: SLIDE_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setOutgoing(null);
    });
  }, [clips, currentIndex, playKey, slide]);

  const incomingX = slide.interpolate({ inputRange: [0, 1], outputRange: [slideDir * width, 0] });
  const outgoingX = slide.interpolate({ inputRange: [0, 1], outputRange: [0, -slideDir * width] });
  const bodyX = slide.interpolate({ inputRange: [0, 1], outputRange: [slideDir * BODY_SLIDE_PX, 0] });
  const bodyOpacity = slide.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 0.85, 1] });
  const bodySlideStyle = { opacity: bodyOpacity, transform: [{ translateX: bodyX }] };

  // ---------- Playlist panel ----------
  const [panelVisible, setPanelVisible] = useState(false);
  const [panelTop, setPanelTop] = useState(0); // where the panel's top edge sits in the body
  const panelAnim = useRef(new Animated.Value(0)).current;
  const panelDragY = useRef(new Animated.Value(0)).current; // how far its top bar is pulled down

  const openPanel = useCallback(() => {
    panelDragY.setValue(0);
    setPanelVisible(true);
    Animated.timing(panelAnim, {
      toValue: 1,
      duration: PANEL_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [panelAnim]);

  const closePanel = useCallback(() => {
    Animated.timing(panelAnim, {
      toValue: 0,
      duration: PANEL_MS * 0.8,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setPanelVisible(false);
    });
  }, [panelAnim]);

  // the phone's Back button closes the panel instead of leaving the screen
  useEffect(() => {
    if (!panelVisible) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closePanel();
      return true;
    });
    return () => sub.remove();
  }, [panelVisible, closePanel]);

  const panelY = Animated.add(
    panelAnim.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }),
    panelDragY
  );

  // Drag the top bar down: the panel follows the finger; let go far enough down, or flick,
  // and it slides away; otherwise it springs back. A tap on the bar closes it too.
  const playlistHeaderGesture = Gesture.Race(
    Gesture.Pan()
      .runOnJS(true)
      .activeOffsetY([-6, 6])
      .failOffsetX([-24, 24])
      .onUpdate((e) => panelDragY.setValue(Math.max(0, e.translationY)))
      .onEnd((e) => {
        if (e.translationY > PANEL_DISMISS_PX || e.velocityY > PANEL_DISMISS_VELOCITY) {
          closePanel();
        } else {
          Animated.spring(panelDragY, { toValue: 0, useNativeDriver: true, speed: 14, bounciness: 3 }).start();
        }
      }),
    Gesture.Tap().runOnJS(true).onEnd((_e, success) => {
      if (success) closePanel();
    })
  );

  // ⋯ menu in the top-right corner (Delete clip)
  // the ⋯ menu (same as a playlist clip's ⋯ menu): where its button is, or null when closed
  const [menuAnchor, setMenuAnchor] = useState(null);
  const setMenuOpen = (open) => {
    if (!open) setMenuAnchor(null);
  };
  const menuButtonRef = useRef(null);
  const [addingClip, setAddingClip] = useState(null); // clip being added to a playlist
  const { toast, showToast } = useToast();

  // ---------- Adjust Time ----------
  // Opens the start / end wheels under the clip. Nothing starts playing: if the clip is
  // already playing, the video slides up above the wheels and changes are heard right away
  // (the clip loops meanwhile); if it isn't, the wheels come up with just the clip's title
  // above them, and "Play to listen" starts it. Save writes the times; Cancel drops them.
  // draft = { start, end } being tried; also handed to the player (pb.setEditDraft).
  const [editing, setEditing] = useState(false);
  const [draft, setDraftState] = useState(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editOriginal, setEditOriginal] = useState(null); // { start, end } before editing
  const [editSetLength, setEditSetLength] = useState(null);
  const editAnim = useRef(new Animated.Value(0)).current; // panel (and video) position
  const blurAnim = useRef(new Animated.Value(0)).current; // how far the photo has faded to blurred
  const [editPanelH, setEditPanelH] = useState(0); // measured, so it slides up its own height
  const dragY = useRef(new Animated.Value(0)).current; // how far the panel is pulled down

  // The blurred photo and the panel (two wheels = a few hundred animated rows) are built
  // ahead of time, hidden, once the screen has settled. Building them at the moment of the
  // tap made the opening slide choppy; this way opening only moves and fades, like closing.
  const [editMounted, setEditMounted] = useState(false);
  const canAdjust = !!currentClip?.id;
  useEffect(() => {
    if (!canAdjust || editMounted) return undefined;
    const task = InteractionManager.runAfterInteractions(() => setEditMounted(true));
    return () => task.cancel();
  }, [canAdjust, editMounted]);

  // the set's length (the wheels' limit), looked up ahead of time for the same reason
  const clipVideoId = currentClip?.videoId;
  useEffect(() => {
    if (!editMounted || !clipVideoId) return undefined;
    let alive = true;
    setEditSetLength(null);
    fetchVideoDurationSeconds(clipVideoId)
      .then((sec) => {
        if (alive && sec > 0) setEditSetLength(sec);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [editMounted, clipVideoId]);
  const editingRef = useRef(false);
  // how far the video moves up: from its spot under the photo (measured once it's showing;
  // estimated before that) to just below the back button
  const videoY = pb.slot?.y ?? height * 0.4 + 16;
  const editShift = Math.min(0, insets.top + EDIT_VIDEO_TOP - videoY);
  // the video is showing (so it moves up over the blurred photo); otherwise only the title does
  const editVideoMode = playerOpen && !playerError;

  const animateEdit = useCallback(
    (to, done) => {
      const opening = !!to;
      const move = {
        duration: opening ? EDIT_OPEN_MS : EDIT_CLOSE_MS,
        easing: opening ? EDIT_OPEN_EASING : EDIT_CLOSE_EASING,
      };
      Animated.parallel([
        // panel and blur run on the native side, so they stay smooth even when JS is busy
        Animated.timing(editAnim, { toValue: to, ...move, useNativeDriver: true }),
        // the video's shift is shared with the mini player's (JS-driven) drag, so it stays JS
        Animated.timing(pb.slotShift, {
          toValue: opening && editVideoMode ? editShift : 0,
          ...move,
          useNativeDriver: false,
        }),
        Animated.timing(blurAnim, {
          toValue: to,
          duration: opening ? EDIT_BLUR_MS : EDIT_CLOSE_MS,
          easing: EDIT_BLUR_EASING,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) done?.();
      });
    },
    [editAnim, blurAnim, pb.slotShift, editShift, editVideoMode]
  );

  const stopEditing = useCallback(() => {
    if (!editingRef.current) return;
    editingRef.current = false;
    pb.setEditDraft(null); // back to the clip's saved times
    animateEdit(0, () => {
      setEditing(false);
      setEditSaving(false);
      setDraftState(null);
      setEditOriginal(null);
      dragY.setValue(0);
    });
  }, [animateEdit, pb.setEditDraft]);

  // "Play to listen" while adjusting: once the video appears (and its spot is measured),
  // move it up to the adjust position
  useEffect(() => {
    if (!editingRef.current) return;
    Animated.timing(pb.slotShift, {
      toValue: editVideoMode ? editShift : 0,
      duration: EDIT_OPEN_MS,
      easing: EDIT_OPEN_EASING,
      useNativeDriver: false,
    }).start();
  }, [editShift, editVideoMode, pb.slotShift]);

  // the phone's Back button closes the edit panel (without saving)
  useEffect(() => {
    if (!editing) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      stopEditing();
      return true;
    });
    return () => sub.remove();
  }, [editing, stopEditing]);

  // Tell the app-wide player where to draw itself on this screen. Measured on layout and
  // again once the slide-in animation finishes; cleared when you leave, which shrinks the
  // player to the mini player.
  const slotRef = useRef(null);
  const measureSlot = useCallback(() => {
    slotRef.current?.measureInWindow((x, y, w, h) => {
      if (w > 0 && h > 0) pb.setSlot({ x, y, width: w, height: h });
    });
  }, [pb.setSlot]);

  useFocusEffect(
    useCallback(() => {
      measureSlot();
      const unsubscribe = navigation.addListener('transitionEnd', (e) => {
        if (!e?.data?.closing) measureSlot();
      });
      return () => {
        unsubscribe();
        pb.setSlot(null);
        // leaving mid-edit drops the unsaved times
        if (editingRef.current) {
          editingRef.current = false;
          pb.setEditDraft(null);
          setDraftState(null);
          pb.slotShift.setValue(0);
          editAnim.setValue(0);
          blurAnim.setValue(0);
          dragY.setValue(0);
          setEditing(false);
          setEditSaving(false);
        }
      };
    }, [measureSlot, navigation, pb.setSlot, pb.setEditDraft, pb.slotShift, editAnim, blurAnim])
  );

  const backButton = (
    <TouchableOpacity
      style={[styles.circleBtn, { top: insets.top + 8 }]}
      onPress={() => (editingRef.current ? stopEditing() : navigation.goBack())}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
    >
      <Ionicons name="chevron-back" size={22} color="#fff" />
    </TouchableOpacity>
  );

  if (!currentClip) {
    return (
      <View style={[styles.container, styles.center]}>
        <StatusBar style="light" />
        {backButton}
        <Text style={styles.emptyText}>No clip selected</Text>
      </View>
    );
  }

  const thumbnailUri = `https://img.youtube.com/vi/${currentClip.videoId}/hqdefault.jpg`;

  // dim Previous / Next when there's nothing that way (loop and shuffle change this)
  const isFirst = !pb.hasPrev;
  const isLast = !pb.hasNext;

  // Player fills the card width at 16:9, but never below YouTube's 200px minimum
  const playerW = Math.max(MIN_PLAYER_SIZE, width - 40);
  const playerH = Math.max(MIN_PLAYER_SIZE, Math.round((playerW * 9) / 16));

  const inApp = CLIP_PLAYBACK === 'in-app';

  // Other clips in this playlist from the same set (same YouTube video), in set order
  const setClips = clips
    .map((clip, index) => ({ clip, index }))
    .filter(({ clip }) => clip.videoId === currentClip.videoId)
    .sort((a, b) => toSecondsMaybe(a.clip.start) - toSecondsMaybe(b.clip.start));

  const handlePlay = () => {
    if (inApp) pb.play();
    else handleOpenInYouTube();
  };

  // Picking a clip from "From this set" switches to it and starts it playing
  const handleSelectSetClip = (index) => {
    if (index === currentIndex && !queuedPlaying) {
      if (inApp && !playerOpen) pb.play();
      else if (inApp && ended) pb.replay();
      return;
    }
    pb.selectIndex(index);
    if (inApp && !playerOpen) pb.play();
  };

  // Picking a clip from the playlist panel plays it and closes the panel
  const handleSelectFromPanel = (index) => {
    if (index !== currentIndex || queuedPlaying) pb.selectIndex(index);
    if (inApp && !playerOpen) pb.play();
    closePanel();
  };

  const canBrowsePlaylist = !!playlistName && clips.length > 1;

  // The big button between Previous and Next: start, pause, resume, or replay once it ends
  const handlePlayPause = () => {
    if (!inApp || (playerOpen && playerError)) return handleOpenInYouTube();
    if (!playerOpen) return pb.play();
    if (ended) return pb.replay();
    if (playing) pb.pause();
    else pb.play();
  };
  const playPauseIcon = playerOpen && playing ? 'pause' : playerOpen && ended ? 'refresh' : 'play';

  const handleDelete = () => {
    setMenuOpen(false);
    // a queued clip can come from a different playlist than the one that's open
    const fromPlaylist = queuedPlaying
      ? playlists.find((p) => p.id === currentClip.playlistId)?.name
      : playlistName;
    confirmDeleteClip({
      clip: currentClip,
      playlistName: fromPlaylist,
      onConfirm: () => {
        pb.close(); // stop the clip being deleted
        pb.removeClipFromQueue(currentClip.id);
        deleteClipFromPlaylist({
          clip: currentClip,
          playlistName: fromPlaylist,
          removeClipFromPlaylist,
          navigation,
        });
      },
    });
  };

  // ---------- ⋯ menu ----------
  const openMenu = () => {
    menuButtonRef.current?.measureInWindow((x, y, w, h) => setMenuAnchor({ top: y, bottom: y + h }));
  };

  // the clip as saved (a star or new times may have changed since this screen opened)
  const savedClip =
    playlists.flatMap((p) => p.clips ?? []).find((c) => c.id === currentClip.id) ?? currentClip;

  // Rename (from the ⋯ menu)
  const [renaming, setRenaming] = useState(false);
  const saveClipName = async (title) => {
    try {
      await renameClip(savedClip, title);
      pb.updateClip(savedClip.id, { title });
      setRenaming(false);
      showToast('Clip renamed');
    } catch (e) {
      Alert.alert('Could not rename clip', e?.message ?? 'Please try again.');
    }
  };

  const toggleFavorite = async () => {
    try {
      await setClipFavorite(savedClip, !savedClip.isFavorite);
      showToast(savedClip.isFavorite ? 'Removed from favorites' : 'Added to favorites');
    } catch (e) {
      Alert.alert('Could not save favorite', e?.message ?? 'Please try again.');
    }
  };

  // The playlist picker is a full sheet, so the video is paused first rather than covered
  // while it plays
  const startAddToPlaylist = () => {
    if (playing) pb.pause();
    setAddingClip(savedClip);
  };
  const addToPlaylist = async (name) => {
    const clip = addingClip;
    if (!clip) return;
    const target = playlists.find((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (target?.clips?.some((c) => isSameMoment(c, clip))) {
      Alert.alert('Already added', `This clip is already in "${target.name}".`);
      return;
    }
    try {
      await addClipToPlaylist(target?.name ?? name, clip);
      setAddingClip(null);
      showToast(`${clip.id ? 'Added' : 'Saved'} to ${target?.name ?? name}`);
    } catch (e) {
      Alert.alert('Could not add clip', e?.message ?? 'Please try again.');
    }
  };

  const addToQueue = () => {
    pb.queueLast(savedClip);
    showToast('Added to queue');
  };

  // the full set on YouTube, from the beginning
  const goToSet = async () => {
    pb.pause();
    try {
      await openYouTubeAt({ videoId: currentClip.videoId, start: 0 });
    } catch (e) {
      Alert.alert('Could not open YouTube', e?.message ?? 'Please try again.');
    }
  };

  const handleShare = async () => {
    try {
      await shareClip(savedClip);
    } catch (e) {
      Alert.alert('Could not share', e?.message ?? 'Please try again.');
    }
  };
  const shareItem = { key: 'share', icon: 'share-outline', label: 'Share', onPress: handleShare };

  // a clip someone shared isn't in the library: save, queue, open the set, or pass it on
  const sharedMenuItems = [
    { key: 'save', icon: 'add-circle-outline', label: 'Save to My Clips', onPress: startAddToPlaylist },
    shareItem,
    { key: 'queue', icon: 'list-outline', label: 'Add to Queue', divider: true, onPress: addToQueue },
    {
      key: 'set',
      icon: 'logo-youtube',
      label: 'Go to Set',
      sub: currentClip.djSetTitle || undefined,
      divider: true,
      onPress: goToSet,
    },
  ];

  const menuItems = !currentClip.id ? sharedMenuItems : [
    {
      key: 'favorite',
      icon: savedClip.isFavorite ? 'star' : 'star-outline',
      iconColor: savedClip.isFavorite ? STAR : undefined,
      label: savedClip.isFavorite ? 'Remove Favorite' : 'Favorite',
      onPress: toggleFavorite,
    },
    { key: 'playlist', icon: 'add-circle-outline', label: 'Add to Playlist', onPress: startAddToPlaylist },
    shareItem,
    ...(currentClip.id
      ? [
          { key: 'adjust', icon: 'time-outline', label: 'Adjust Time', onPress: () => handleEditTimes() },
          { key: 'rename', icon: 'pencil-outline', label: 'Rename', onPress: () => setRenaming(true) },
        ]
      : []),
    { key: 'queue', icon: 'list-outline', label: 'Add to Queue', divider: true, onPress: addToQueue },
    {
      key: 'set',
      icon: 'logo-youtube',
      label: 'Go to Set',
      sub: currentClip.djSetTitle || undefined,
      divider: true,
      onPress: goToSet,
    },
    {
      key: 'delete',
      icon: 'trash-outline',
      iconColor: DANGER,
      label: 'Delete',
      danger: true,
      divider: true,
      onPress: handleDelete,
    },
  ];

  // the times being tried, here and in the player
  const writeDraft = (next) => {
    setDraftState(next);
    pb.setEditDraft(next ? { key: playKey, ...next } : null);
  };

  // Adjust Time (see above). Never starts playback by itself.
  const handleEditTimes = () => {
    if (editingRef.current) return;
    setMenuOpen(false);
    if (panelVisible) closePanel();
    setEditMounted(true); // normally built already
    setEditOriginal({ start: startSec, end: endSec });
    writeDraft({ start: startSec, end: endSec });
    editingRef.current = true;
    setEditing(true);
    animateEdit(1);
  };

  const editMax = Math.max(editSetLength || FALLBACK_SET_SECONDS, editOriginal?.end ?? endSec ?? 0);
  // what the (possibly still hidden) panel shows: the times being tried, else the clip's own
  const panelStart = draft?.start ?? startSec;
  const panelEnd = draft?.end ?? endSec;
  const panelOld = editOriginal ?? { start: startSec, end: endSec };
  // same rules as making a clip: if Start passes End, End follows; End stays after Start
  const changeDraftStart = (sec) => {
    const s = Math.max(0, Math.min(sec, editMax - 1));
    const length = (editOriginal?.end ?? 30) - (editOriginal?.start ?? 0) || 30;
    if (!draft) return;
    writeDraft({ start: s, end: draft.end > s ? draft.end : Math.min(editMax, s + length) });
  };
  const changeDraftEnd = (sec) => {
    if (!draft) return;
    writeDraft({ start: draft.start, end: Math.max(draft.start + 1, Math.min(sec, editMax)) });
  };
  const hearAt = (sec) => {
    pb.playerRef.current?.seekTo(sec, true);
    pb.play();
  };

  // Drag the panel's top bar down: it follows the finger (and the photo un-blurs as it goes);
  // let go far enough down, or flick, and it closes like Cancel; otherwise it springs back
  const panelDrag = Gesture.Pan()
    .runOnJS(true)
    .enabled(editing && !editSaving)
    .activeOffsetY([-6, 6])
    .failOffsetX([-24, 24])
    .onUpdate((e) => dragY.setValue(Math.max(0, e.translationY)))
    .onEnd((e) => {
      const panelHeight = editPanelH || 400;
      if (e.translationY > panelHeight * EDIT_DISMISS_FRACTION || e.velocityY > EDIT_DISMISS_VELOCITY) {
        stopEditing();
      } else {
        Animated.spring(dragY, { toValue: 0, useNativeDriver: true, speed: 14, bounciness: 3 }).start();
      }
    });
  const dragFade = dragY.interpolate({
    inputRange: [0, editPanelH || 400],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  const saveEditing = async () => {
    if (!draft || !editOriginal) return;
    const { start, end } = draft;
    if (start === editOriginal.start && end === editOriginal.end) {
      stopEditing();
      return;
    }
    setEditSaving(true);
    try {
      await updateClipTimes(currentClip, start, end);
      pb.updateClip(currentClip.id, { start, end });
      stopEditing();
    } catch (e) {
      setEditSaving(false);
      Alert.alert('Could not save', e?.message ?? 'Please try again.');
    }
  };

  // The panel sits at the bottom, only as tall as it needs. It can grow up to just under the
  // raised video (or, with nothing playing, the clip's title), and scrolls past that.
  const editPanelMinTop = insets.top + EDIT_VIDEO_TOP + (editVideoMode ? playerH + 10 : EDIT_TITLE_H);
  const editDjPicture = useDjPicture(findDjForSetTitle(currentClip?.djSetTitle)?.name);
  const editBackdrop = editDjPicture ?? { uri: thumbnailUri };

  // Backup for videos that can't play inside the app
  const handleOpenInYouTube = async () => {
    pb.pause();
    try {
      await openClipInYouTube(currentClip);
    } catch (e) {
      console.log('Open in YouTube failed', e?.message ?? e);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar style="light" />

      {/* ---------- Hero: DJ photo + clip info, sliding like stories between clips ---------- */}
      <View style={[styles.hero, { height: height * (playerOpen ? 0.4 : 0.55) }]}>
        {outgoing && (
          <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: outgoingX }] }]}>
            <ClipHero clip={outgoing.clip} index={outgoing.index} total={clips.length} topInset={insets.top} />
          </Animated.View>
        )}
        <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: incomingX }] }]}>
          <ClipHero
            clip={currentClip}
            index={currentIndex}
            total={clips.length}
            topInset={insets.top}
            onEditTimes={currentClip.id ? handleEditTimes : undefined}
            onSaveShared={currentClip.id ? undefined : startAddToPlaylist}
          />
        </Animated.View>
      </View>

      {/* ---------- Thumbnail (tap to play), which turns into the in-app player ---------- */}
      <View style={styles.body}>
        {!playerOpen ? (
          <Animated.View style={bodySlideStyle}>
            <TouchableOpacity style={styles.playRow} onPress={handlePlay} activeOpacity={0.85}>
              <Image source={{ uri: thumbnailUri }} style={styles.thumbnail} />

              <View style={styles.playInfo}>
                <Text style={styles.playLabel}>Play clip</Text>
                <Text style={styles.playSub}>
                  {inApp
                    ? `Plays ${formatTime(startSec)} – ${formatTime(endSec)}`
                    : `Opens YouTube at ${formatTime(startSec)}`}
                </Text>
              </View>

              <TouchableOpacity onPress={handlePlay} activeOpacity={0.85}>
                <LinearGradient colors={BUTTON_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.playButton}>
                  <Ionicons name="play" size={30} color="#fff" style={{ marginLeft: 4 }} />
                </LinearGradient>
              </TouchableOpacity>
            </TouchableOpacity>
          </Animated.View>
        ) : playerError ? (
          <View style={[styles.playerFallback, { height: playerH }]}>
            <Ionicons name="logo-youtube" size={36} color={YOUTUBE_RED} />
            <Text style={styles.fallbackTitle}>This set can't play inside WaveCue</Text>
            <Text style={styles.fallbackSub}>
              {playerError === 'embed_not_allowed'
                ? "The channel doesn't allow playback in other apps."
                : 'Something went wrong loading the video.'}
            </Text>
            <TouchableOpacity style={styles.fallbackButton} onPress={handleOpenInYouTube}>
              <Text style={styles.fallbackButtonText}>Open in YouTube at {formatTime(startSec)}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {/* Empty slot: the app-wide player (components/ClipPlayerOverlay.js) is drawn here */}
            <View
              ref={slotRef}
              onLayout={measureSlot}
              collapsable={false}
              style={[styles.playerWrap, { width: playerW, height: playerH }]}
            />

            <View style={styles.playerActions}>
              {ended ? (
                <TouchableOpacity style={styles.replayButton} onPress={pb.replay}>
                  <Ionicons name="refresh" size={16} color="#fff" />
                  <Text style={styles.replayText}>Replay clip</Text>
                </TouchableOpacity>
              ) : (
                <Text style={styles.playSub}>
                  Clip {formatTime(startSec)} – {formatTime(endSec)}
                </Text>
              )}

              <TouchableOpacity onPress={handleOpenInYouTube} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Text style={styles.openInYouTube}>Open in YouTube</Text>
              </TouchableOpacity>
            </View>
          </>
        )}

        {/* ---------- Previous / Play-Pause / Next, right under the clip ----------
            Only once the clip has been started; before that, the play button lives in the
            "Play clip" box above */}
        {playerOpen && (
        <View style={styles.controls}>
          <TouchableOpacity
            onPress={pb.toggleShuffle}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            style={styles.modeButton}
          >
            <Ionicons name="shuffle" size={24} color={pb.shuffle ? ACCENT : '#8a8a96'} />
            {pb.shuffle && <View style={styles.modeDot} />}
          </TouchableOpacity>

          <TouchableOpacity
            onPress={pb.goPrev}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <View style={[styles.controlCircle, isFirst && styles.dimmed]}>
              <Ionicons name="play-skip-back" size={24} color="#fff" />
            </View>
          </TouchableOpacity>

          <TouchableOpacity onPress={handlePlayPause} activeOpacity={0.85}>
            <LinearGradient colors={BUTTON_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.playPauseCircle}>
              <Ionicons
                name={playPauseIcon}
                size={34}
                color="#fff"
                style={playPauseIcon === 'play' ? { marginLeft: 4 } : null}
              />
            </LinearGradient>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={pb.goNext}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <View style={[styles.controlCircle, isLast && styles.dimmed]}>
              <Ionicons name="play-skip-forward" size={24} color="#fff" />
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={pb.cycleRepeat}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            style={styles.modeButton}
          >
            <Ionicons name="repeat" size={26} color={pb.repeatMode === 'off' ? '#8a8a96' : ACCENT} />
            {pb.repeatMode === 'one' && (
              <View style={styles.repeatOneBadge}>
                <Text style={styles.repeatOneText}>1</Text>
              </View>
            )}
            {pb.repeatMode !== 'off' && <View style={styles.modeDot} />}
          </TouchableOpacity>
        </View>
        )}

        <Animated.ScrollView
          style={[styles.middle, bodySlideStyle]}
          contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
          showsVerticalScrollIndicator={false}
          onLayout={(e) => setPanelTop(e.nativeEvent.layout.y)}
        >
          {!!playlistName && (
            <TouchableOpacity
              style={[styles.playlistRow, canBrowsePlaylist && styles.playlistRowButton]}
              onPress={canBrowsePlaylist ? openPanel : undefined}
              disabled={!canBrowsePlaylist}
              activeOpacity={0.7}
            >
              <Ionicons name="list" size={16} color={canBrowsePlaylist ? '#c9c9d4' : '#8a8a96'} />
              <Text style={[styles.playlistText, canBrowsePlaylist && styles.playlistTextButton]} numberOfLines={1}>
                {playlistName}
              </Text>
              {canBrowsePlaylist && (
                <>
                  <Text style={styles.playlistCount}>{clips.length} clips</Text>
                  <Ionicons name="chevron-up" size={16} color="#c9c9d4" />
                </>
              )}
            </TouchableOpacity>
          )}

          {/* ---------- Queue: plays before the rest of the playlist ---------- */}
          {inApp && pb.queue.length > 0 && (
            <View style={styles.setSection}>
              <View style={styles.queueHeader}>
                <Text style={[styles.sectionTitle, styles.queueTitle]}>
                  Up next · {pb.queue.length} {pb.queue.length === 1 ? 'clip' : 'clips'}
                </Text>
                <TouchableOpacity onPress={pb.clearQueue} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <Text style={styles.queueClear}>Clear</Text>
                </TouchableOpacity>
              </View>
              {pb.queue.map(({ qid, clip }) => {
                const dj = findDjForSetTitle(clip.djSetTitle);
                return (
                  <TouchableOpacity
                    key={qid}
                    style={styles.setClipRow}
                    onPress={() => pb.playQueued(qid)}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="play-circle" size={22} color="#8a8a96" />
                    <View style={styles.setClipText}>
                      <Text style={styles.setClipTitle} numberOfLines={1}>
                        {clip.title}
                      </Text>
                      <Text style={styles.setClipTime} numberOfLines={1}>
                        {dj ? `${dj.name} · ` : ''}
                        {formatTime(clip.start)} – {formatTime(clip.end)}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => pb.removeFromQueue(qid)}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${clip.title} from the queue`}
                    >
                      <Ionicons name="close" size={20} color="#8a8a96" />
                    </TouchableOpacity>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {/* ---------- Other clips from the same set ---------- */}
          {setClips.length > 1 && (
            <View style={styles.setSection}>
              <Text style={styles.sectionTitle}>From this set · {setClips.length} clips</Text>
              {setClips.map(({ clip, index }) => {
                const isCurrent = !queuedPlaying && index === currentIndex;
                const s = toSecondsMaybe(clip.start);
                const e = toSecondsMaybe(clip.end);
                return (
                  <TouchableOpacity
                    key={clip.id ?? `${clip.videoId}-${index}`}
                    style={[styles.setClipRow, isCurrent && styles.setClipRowActive]}
                    onPress={() => handleSelectSetClip(index)}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name={isCurrent && playing ? 'volume-high' : 'play-circle'}
                      size={22}
                      color={isCurrent ? ACCENT : '#8a8a96'}
                    />
                    <View style={styles.setClipText}>
                      <Text style={[styles.setClipTitle, isCurrent && styles.setClipTitleActive]} numberOfLines={1}>
                        {clip.title}
                      </Text>
                      <Text style={styles.setClipTime}>
                        {formatTime(s)} – {formatTime(e)} · {clipDurationLabel(s, e)}
                      </Text>
                    </View>
                    {isCurrent && <Text style={styles.nowTag}>NOW</Text>}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </Animated.ScrollView>

        {/* ---------- Playlist panel (slides up from the bottom, stops below the video) ---------- */}
        {panelVisible && (
          <Animated.View
            style={[styles.panelWrap, { top: panelTop, transform: [{ translateY: panelY }] }]}
          >
            <PlaylistPanel
              clips={clips}
              currentIndex={currentIndex}
              queuedPlaying={queuedPlaying}
              playing={playing}
              playlistName={playlistName}
              onSelect={handleSelectFromPanel}
              headerGesture={playlistHeaderGesture}
            />
          </Animated.View>
        )}
      </View>

      {/* ---------- Edit times: blurred DJ photo behind the raised video, wheels below it ---------- */}
      {editMounted && canAdjust && (
        <Animated.View
          pointerEvents={editing ? 'auto' : 'none'}
          style={[styles.editBackdrop, { opacity: Animated.multiply(blurAnim, dragFade) }]}
        >
          {/* the same photo in the same spot and size as the normal screen, just blurred,
              fading into the dark background the same way */}
          <View style={[styles.editPhoto, { height: height * (playerOpen ? 0.4 : 0.55) }]}>
            {/* iPhone: the photo as usual with the system blur over it (the Image blurRadius
                shows a zoomed-in corner there). Android: blurRadius, which draws it right. */}
            {/* sized explicitly: a photo bundled with the app otherwise keeps its full original
                size (showing a zoomed-in corner), since absoluteFill only sets the edges */}
            <Image
              source={editBackdrop}
              style={styles.editPhotoImage}
              resizeMode="cover"
              blurRadius={Platform.OS === 'android' ? 16 : 0}
            />
            {Platform.OS === 'ios' && <BlurView intensity={45} tint="dark" style={StyleSheet.absoluteFill} />}
            <LinearGradient
              colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0)', 'rgba(14,14,18,0.65)', BG]}
              locations={[0, 0.3, 0.72, 1]}
              style={StyleSheet.absoluteFill}
            />
          </View>
          {!editVideoMode && (
            <View style={[styles.editTitleBox, { top: insets.top + EDIT_VIDEO_TOP }]}>
              <Text style={styles.editTitle} numberOfLines={1}>
                {currentClip.title}
              </Text>
              {!!currentClip.djSetTitle && (
                <Text style={styles.editSetTitle} numberOfLines={1}>
                  {currentClip.djSetTitle}
                </Text>
              )}
            </View>
          )}
        </Animated.View>
      )}
      {editMounted && canAdjust && (
        <Animated.View
          pointerEvents={editing ? 'auto' : 'none'}
          style={[
            styles.editPanelWrap,
            {
              maxHeight: height - editPanelMinTop,
              // slides up its own height (before it's measured, far enough to start out of sight)
              transform: [
                {
                  translateY: Animated.add(
                    editAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [editPanelH ? editPanelH + 24 : height, 0],
                    }),
                    dragY
                  ),
                },
              ],
            },
          ]}
          onLayout={(e) => setEditPanelH(e.nativeEvent.layout.height)}
        >
          <EditTimesPanel
            start={panelStart}
            end={panelEnd}
            oldStart={panelOld.start}
            oldEnd={panelOld.end}
            max={editMax}
            setLength={editSetLength}
            onChangeStart={changeDraftStart}
            onChangeEnd={changeDraftEnd}
            canHear={inApp && editVideoMode}
            onPlay={inApp ? pb.play : undefined}
            onHearStart={() => hearAt(panelStart)}
            onHearEnd={() => hearAt(Math.max(panelStart, panelEnd - 5))}
            onSave={saveEditing}
            onCancel={stopEditing}
            saving={editSaving}
            bottomInset={insets.bottom}
            dragGesture={panelDrag}
          />
        </Animated.View>
      )}

      {backButton}

      {/* ---------- Top right: position in the playlist, then the ⋯ menu ---------- */}
      {!editing && (
      <View style={[styles.headerRight, { top: insets.top + 8 }]}>
        {(clips.length > 1 || queuedPlaying) && (
          <View style={styles.positionPill}>
            <Text style={styles.positionText}>
              {queuedPlaying ? 'From queue' : `${currentIndex + 1} / ${clips.length}`}
            </Text>
          </View>
        )}
        <TouchableOpacity
          ref={menuButtonRef}
          style={styles.headerCircle}
          onPress={openMenu}
          accessibilityLabel="Clip options"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="ellipsis-vertical" size={18} color="#fff" />
        </TouchableOpacity>
      </View>
      )}

      {/* ---------- ⋯ menu: kept off the video (YouTube doesn't allow covering it) ---------- */}
      {menuAnchor && (
        <ClipMenu
          anchor={menuAnchor}
          obstacle={playerOpen && !playerError ? pb.slot : null}
          items={menuItems}
          onClose={() => setMenuAnchor(null)}
        />
      )}

      <PlaylistPickerSheet
        visible={!!addingClip}
        playlists={playlists}
        onSelect={addToPlaylist}
        onClose={() => setAddingClip(null)}
      />

      <RenameClipModal
        clip={renaming ? savedClip : null}
        onSave={saveClipName}
        onClose={() => setRenaming(false)}
      />

      <Toast toast={toast} />
    </View>
  );
}

// -------------------- Styles --------------------
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BG },
  center: { alignItems: 'center', justifyContent: 'center' },
  emptyText: { color: '#aaa', fontSize: 16 },

  circleBtn: {
    position: 'absolute',
    left: 16,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  hero: { width: '100%', overflow: 'hidden', backgroundColor: BG },
  heroFill: { flex: 1, justifyContent: 'flex-end' },
  heroImage: { width: '100%', height: '100%' },
  // top-right: "6 / 8" pill, then the ⋯ button (matches the back button's circle)
  headerRight: {
    position: 'absolute',
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  positionPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.45)',
    marginRight: 8,
  },
  menu: {
    position: 'absolute',
    right: 16,
    minWidth: 170,
    borderRadius: 14,
    backgroundColor: '#23232b',
    borderWidth: 1,
    borderColor: '#33333d',
    paddingVertical: 4,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  menuItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 14 },
  menuItemDanger: { color: '#ff5a52', fontSize: 15, fontWeight: '600', marginLeft: 10 },
  positionText: { color: '#fff', fontSize: 13, fontWeight: '600' },

  heroText: { paddingHorizontal: 20, paddingBottom: 8 },
  djName: {
    color: '#c9c9d4',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  title: { color: '#fff', fontSize: 30, fontWeight: '800' },
  setTitle: { color: '#b4b4be', fontSize: 15, marginTop: 4 },
  // times pill, with the Edit button to its right
  timeRow: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  timePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  timeText: { color: '#fff', fontSize: 13, fontWeight: '600', marginLeft: 6 },
  timeDivider: { color: '#aaa', marginLeft: 6 },
  // covers the screen behind the video and the panel: blurred photo on top, dark below
  editBackdrop: { ...StyleSheet.absoluteFillObject, overflow: 'hidden', backgroundColor: BG },
  editPhoto: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden' },
  editPhotoImage: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  editTitleBox: { position: 'absolute', left: 20, right: 20 },
  // soft shadow so the title stays readable over light parts of the photo
  editTitle: { color: '#fff', fontSize: 20, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 6 },
  editSetTitle: { color: '#e4e4ec', fontSize: 13, marginTop: 3, textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 6 },
  editPanelWrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  editTimesButton: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  editTimesText: { color: '#fff', fontSize: 13, fontWeight: '600', marginLeft: 5, textDecorationLine: 'underline' },

  body: { flex: 1, paddingHorizontal: 20, paddingTop: 16 },

  playRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 16,
    backgroundColor: '#1b1b22',
  },
  thumbnail: { width: 112, height: 63, borderRadius: 8, backgroundColor: '#2a2a33' },
  playInfo: { flex: 1, marginHorizontal: 12 },
  playLabel: { color: '#fff', fontSize: 16, fontWeight: '700' },
  playSub: { color: '#8a8a96', fontSize: 12, marginTop: 3 },
  playButton: {
    width: 60,
    height: 60,
    borderRadius: 30,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },

  playerWrap: { borderRadius: 12, overflow: 'hidden', backgroundColor: '#000' },
  playerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingHorizontal: 4,
  },
  replayButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: '#23232b',
  },
  replayText: { color: '#fff', fontSize: 13, fontWeight: '600', marginLeft: 6 },
  openInYouTube: { color: '#8a8a96', fontSize: 13, fontWeight: '600', textDecorationLine: 'underline' },

  playerFallback: {
    borderRadius: 12,
    backgroundColor: '#1b1b22',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  fallbackTitle: { color: '#fff', fontSize: 16, fontWeight: '700', marginTop: 10, textAlign: 'center' },
  fallbackSub: { color: '#8a8a96', fontSize: 13, marginTop: 4, textAlign: 'center' },
  fallbackButton: {
    marginTop: 14,
    backgroundColor: NAVY,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
  },
  fallbackButtonText: { color: '#fff', fontSize: 14, fontWeight: '700' },

  middle: { flex: 1, marginBottom: 12 },
  setSection: { marginTop: 14 },
  queueHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  queueTitle: { marginBottom: 0 },
  queueClear: { color: '#8fa3f0', fontSize: 13, fontWeight: '700', paddingHorizontal: 4 },
  sectionTitle: {
    color: '#c9c9d4',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  setClipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#16161c',
    marginBottom: 6,
  },
  setClipRowActive: { backgroundColor: '#23232b' },
  setClipText: { flex: 1, marginLeft: 10 },
  setClipTitle: { color: '#d6d6de', fontSize: 14, fontWeight: '600' },
  setClipTitleActive: { color: '#fff' },
  setClipTime: { color: '#8a8a96', fontSize: 12, marginTop: 2 },
  nowTag: { color: ACCENT, fontSize: 11, fontWeight: '800', letterSpacing: 1, marginLeft: 8 },

  playlistRow: { flexDirection: 'row', alignItems: 'center', marginTop: 14, paddingHorizontal: 4 },
  playlistRowButton: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#1b1b22',
  },
  playlistText: { color: '#8a8a96', fontSize: 13, marginLeft: 6, flex: 1 },
  playlistTextButton: { color: '#fff', fontSize: 14, fontWeight: '600' },
  playlistCount: { color: '#8a8a96', fontSize: 12, marginRight: 6 },

  // playlist panel
  panelWrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  panel: {
    flex: 1,
    backgroundColor: '#16161c',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: 1,
    borderColor: '#2a2a33',
    overflow: 'hidden',
  },
  panelHeader: { paddingTop: 8, paddingBottom: 10, paddingHorizontal: 16 },
  panelHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#3a3a44',
    marginBottom: 10,
  },
  panelHeaderRow: { flexDirection: 'row', alignItems: 'center' },
  panelHeaderTitle: { color: '#fff', fontSize: 16, fontWeight: '700', marginLeft: 8, flex: 1 },
  panelHeaderCount: { color: '#8a8a96', fontSize: 13, marginRight: 8 },
  panelRow: {
    height: PANEL_ROW_H,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  panelRowActive: { backgroundColor: '#23232b' },
  panelThumb: { width: 72, height: 40, borderRadius: 6, backgroundColor: '#2a2a33' },
  panelRowText: { flex: 1, marginHorizontal: 12 },
  panelTitle: { color: '#d6d6de', fontSize: 14, fontWeight: '600' },
  panelTitleActive: { color: '#fff' },
  panelSub: { color: '#8a8a96', fontSize: 12, marginTop: 2 },
  panelNumber: { color: '#6a6a76', fontSize: 12, fontWeight: '600', width: 18, textAlign: 'right' },

  // Previous / Play-Pause / Next, right under the clip
  controls: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 16,
    paddingHorizontal: 6,
  },
  // shuffle / loop: plain icons that turn navy (with a dot underneath) when on
  modeButton: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  modeDot: {
    position: 'absolute',
    bottom: 2,
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: ACCENT,
  },
  repeatOneBadge: {
    position: 'absolute',
    top: 6,
    right: 0,
    minWidth: 13,
    height: 13,
    borderRadius: 7,
    backgroundColor: NAVY_LIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  repeatOneText: { color: '#fff', fontSize: 9, fontWeight: '800' },
  controlCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#23232b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playPauseCircle: {
    width: 70,
    height: 70,
    borderRadius: 35,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dimmed: { opacity: 0.35 },
});
