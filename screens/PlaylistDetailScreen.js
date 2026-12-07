import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useTheme, useThemedStyles } from '../context/ThemeContext';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  Alert,
  Image,
  ActivityIndicator,
} from 'react-native';
import { useRoute, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { Swipeable } from 'react-native-gesture-handler';
import { useAppContext } from '../AppContext';
import { useClipPlayback } from '../context/ClipPlaybackContext';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import ClipMenu from '../components/ClipMenu';
import { confirmDeleteClip } from '../services/playlistService';
import { shareClip } from '../services/shareService';
import PlaylistPickerSheet from '../components/PlaylistPickerSheet';
import RenameClipModal from '../components/RenameClipModal';
import { Toast, useToast } from '../components/Toast';
import { isSameMoment } from '../services/clipQueue';
import { openYouTubeAt } from '../utils/openYouTubeAt';

const STAR = '#ffd54a';
const DANGER = '#e5484d'; // Delete in the clip menu

function norm(s) {
  return (s || '').trim().toLowerCase();
}

export default function PlaylistDetailScreen() {
  const { playlists, removeClipFromPlaylist, renamePlaylist, addClipToPlaylist, setClipFavorite, renameClip } =
    useAppContext();
  const playback = useClipPlayback();
  const route = useRoute();
  const navigation = useNavigation();
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { playlistName } = route.params;

  // Swipe-to-delete: keep only one row swiped open at a time
  const openRowRef = useRef(null);
  const onRowWillOpen = (row) => {
    if (openRowRef.current && openRowRef.current !== row) openRowRef.current.close();
    openRowRef.current = row;
  };

  // Rename: the pencil turns the title into a text field with save / cancel
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [savingName, setSavingName] = useState(false);

  const startRename = () => {
    setDraftName(playlistName);
    setEditingName(true);
  };

  const cancelRename = () => {
    setEditingName(false);
    setDraftName('');
  };

  const saveRename = async () => {
    if (savingName) return;
    const next = draftName.trim();
    if (!next || next === playlistName) {
      cancelRename();
      return;
    }
    setSavingName(true);
    try {
      const saved = await renamePlaylist(playlistName, next);
      // this screen looks its playlist up by name, so follow the new name
      navigation.setParams({ playlistName: saved });
      setEditingName(false);
    } catch (e) {
      Alert.alert('Could not rename playlist', e?.message ?? 'Please try again.');
    } finally {
      setSavingName(false);
    }
  };

  const deleteClip = async (clip) => {
    try {
      // don't leave a deleted clip playing in the player / mini player
      if (playback.currentClip?.id === clip.id) playback.close();
      await removeClipFromPlaylist(playlistName, clip.id);
      playback.removeClipFromQueue(clip.id);
      openRowRef.current = null;
    } catch (e) {
      Alert.alert('Could not delete clip', e?.message ?? 'Please try again.');
    }
  };

  // Always pull the latest playlist from context
  const playlist = useMemo(() => {
    const target = norm(playlistName);
    return playlists.find((p) => norm(p.name) === target) || null;
  }, [playlists, playlistName]);

  const playClips = (clips) => {
    if (!clips?.length) {
      Alert.alert('No clips', 'This playlist has no clips yet.');
      return;
    }
    navigation.navigate('ClipPlayer', {
      clips,
      startIndex: 0,
      playlistName,
      // Play All / Shuffle start playing straight away; the player then moves on to the
      // next clip by itself when each one ends
      autoplay: true,
    });
  };

  const handlePlayAll = () => {
    playClips(playlist?.clips || []);
  };

  const handleShuffle = () => {
    const clips = playlist?.clips || [];
    if (!clips.length) {
      Alert.alert('No clips', 'This playlist has no clips yet.');
      return;
    }
    const shuffledClips = [...clips].sort(() => Math.random() - 0.5);
    playClips(shuffledClips);
  };

  // ---------- Each clip's ⋯ menu ----------
  const dotsRefs = useRef(new Map()); // clip id -> its ⋯ button
  const [menu, setMenu] = useState(null); // { clip, anchor, obstacle }
  const [addingClip, setAddingClip] = useState(null); // clip being added to another playlist
  const [renamingClip, setRenamingClip] = useState(null); // clip whose name is being changed
  const { toast, showToast } = useToast();
  const closeMenu = useCallback(() => setMenu(null), []);

  const openMenu = (clip) => {
    openRowRef.current?.close();
    dotsRefs.current.get(clip.id)?.measureInWindow((x, y, w, h) => {
      setMenu({
        clip,
        anchor: { top: y, bottom: y + h },
        obstacle: playback.miniRectRef.current,
      });
    });
  };

  const toggleFavorite = async (clip) => {
    try {
      await setClipFavorite(clip, !clip.isFavorite);
    } catch (e) {
      Alert.alert('Could not save favorite', e?.message ?? 'Please try again.');
    }
  };

  // Queued clips need something to play after. If nothing has been started, they wait.
  const addToQueue = (clip, next) => {
    if (next) playback.queueNext(clip);
    else playback.queueLast(clip);
    if (!playback.open) showToast('Added to queue. Play any clip to start.');
    else showToast(next ? 'Playing next' : 'Added to queue');
  };

  const addToPlaylist = async (name) => {
    const clip = addingClip;
    if (!clip) return;
    const target = playlists.find((p) => norm(p.name) === norm(name));
    if (target?.clips?.some((c) => isSameMoment(c, clip))) {
      Alert.alert('Already added', `This clip is already in "${target.name}".`);
      return;
    }
    try {
      // use the existing playlist's exact name, so "top IDs" doesn't make a second "top ids"
      await addClipToPlaylist(target?.name ?? name, clip);
      setAddingClip(null);
      showToast(`Added to ${target?.name ?? name}`);
    } catch (e) {
      Alert.alert('Could not add clip', e?.message ?? 'Please try again.');
    }
  };

  // The full set, from the beginning
  const goToSet = async (clip) => {
    playback.pause();
    try {
      await openYouTubeAt({ videoId: clip.videoId, start: 0 });
    } catch (e) {
      Alert.alert('Could not open YouTube', e?.message ?? 'Please try again.');
    }
  };

  const saveClipName = async (title) => {
    const clip = renamingClip;
    if (!clip) return;
    try {
      await renameClip(clip, title);
      // if this clip is in the player (playing, or waiting in the queue), show the new name
      playback.updateClip(clip.id, { title });
      setRenamingClip(null);
      showToast('Clip renamed');
    } catch (e) {
      Alert.alert('Could not rename clip', e?.message ?? 'Please try again.');
    }
  };

  const menuItems = (clip) => [
    {
      key: 'favorite',
      icon: clip.isFavorite ? 'star' : 'star-outline',
      iconColor: clip.isFavorite ? STAR : undefined,
      label: clip.isFavorite ? 'Remove Favorite' : 'Favorite',
      onPress: () => toggleFavorite(clip),
    },
    {
      key: 'playlist',
      icon: 'add-circle-outline',
      label: 'Add to Playlist',
      onPress: () => setAddingClip(clip),
    },
    {
      key: 'share',
      icon: 'share-outline',
      label: 'Share',
      onPress: async () => {
        try {
          await shareClip(clip);
        } catch (e) {
          Alert.alert('Could not share', e?.message ?? 'Please try again.');
        }
      },
    },
    {
      key: 'adjust',
      icon: 'time-outline',
      label: 'Adjust Time',
      // just the start / end wheels for this clip (nothing plays)
      onPress: () => navigation.navigate('AdjustTime', { clip }),
    },
    {
      key: 'rename',
      icon: 'pencil-outline',
      label: 'Rename',
      onPress: () => setRenamingClip(clip),
    },
    {
      key: 'next',
      icon: 'play-skip-forward-outline',
      label: 'Play Next',
      divider: true,
      onPress: () => addToQueue(clip, true),
    },
    {
      key: 'queue',
      icon: 'list-outline',
      label: 'Add to Queue',
      onPress: () => addToQueue(clip, false),
    },
    {
      key: 'set',
      icon: 'logo-youtube',
      label: 'Go to Set',
      sub: clip.djSetTitle || undefined,
      divider: true,
      onPress: () => goToSet(clip),
    },
    {
      key: 'delete',
      icon: 'trash-outline',
      iconColor: DANGER,
      label: 'Delete',
      danger: true,
      divider: true,
      // asks first, like the clip player's Delete (swiping the clip left also deletes)
      onPress: () => confirmDeleteClip({ clip, playlistName, onConfirm: () => deleteClip(clip) }),
    },
  ];

  const renderClip = ({ item }) => {
    const thumbnailURL =
      item.thumbnail ||
      item.thumnail || // keeping your typo fallback
      (item.videoId ? `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg` : '');

    const clips = playlist?.clips || [];
    const idx = clips.findIndex((c) => c.id === item.id);

    // -------------------- Time Helpers --------------------
function toSecondsMaybe(value) {
  if (value == null) return 0;
  if (typeof value === 'number' && Number.isFinite(value)) return value;

  const s = String(value).trim();

  // "120"
  if (/^\d+$/.test(s)) return Number(s);

  // "mm:ss" or "hh:mm:ss"
  const parts = s.split(':').map(Number);
  if (parts.some(Number.isNaN)) return 0;

  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];

  return 0;
}

// 3:24, or 1:14:45 once a clip is an hour or more into the set
function formatTime(value) {
  const sec = toSecondsMaybe(value);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const r = Math.floor(sec % 60);
  const ss = String(r).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

    let rowRef = null;

    // Revealed by swiping the clip to the left (like Apple Music); tapping it deletes
    const renderDeleteAction = () => (
      <TouchableOpacity
        style={styles.swipeDelete}
        activeOpacity={0.85}
        onPress={() => deleteClip(item)}
      >
        <Ionicons name="trash-outline" size={22} color="#fff" />
        <Text style={styles.swipeDeleteText}>Delete</Text>
      </TouchableOpacity>
    );

    return (
      <Swipeable
        ref={(r) => {
          rowRef = r;
        }}
        renderRightActions={renderDeleteAction}
        overshootRight={false}
        rightThreshold={40}
        onSwipeableWillOpen={() => onRowWillOpen(rowRef)}
      >
        <TouchableOpacity
          style={styles.clipTouchable}
          activeOpacity={0.9}
          onPress={() =>
            navigation.navigate('ClipPlayer', {
              clips,
              startIndex: Math.max(idx, 0),
              playlistName,
            })
          }
        >
          <LinearGradient
            colors={['#33498e', '#5a74e0']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.clipCard}
          >
            <View style={styles.cardContent}>
              <Image source={{ uri: thumbnailURL || '' }} style={styles.thumbnail} />
              <View style={styles.textContent}>
                <View style={styles.titleRow}>
                  {item.isFavorite && (
                    <Ionicons
                      name="star"
                      size={14}
                      color={STAR}
                      style={styles.star}
                      accessibilityLabel="Favorite"
                    />
                  )}
                  <Text style={styles.clipTitle} numberOfLines={1}>
                    {item.title}
                  </Text>
                </View>
                <Text style={styles.clipTime}>
                  {formatTime(item.start)} - {formatTime(item.end)}
                </Text>
              </View>
              <TouchableOpacity
                ref={(r) => {
                  if (r) dotsRefs.current.set(item.id, r);
                  else dotsRefs.current.delete(item.id);
                }}
                style={styles.dots}
                hitSlop={hit}
                onPress={() => openMenu(item)}
                accessibilityRole="button"
                accessibilityLabel={`More options for ${item.title}`}
              >
                <Ionicons name="ellipsis-horizontal" size={22} color="#fff" />
              </TouchableOpacity>
            </View>
          </LinearGradient>
        </TouchableOpacity>
      </Swipeable>
    );
  };

  if (!playlist) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="chevron-back" size={26} color={colors.text} />
          </TouchableOpacity>
        </View>
        <Text style={styles.empty}>Playlist not found.</Text>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.root}>
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.headerRow}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="chevron-back" size={26} color={colors.text} />
        </TouchableOpacity>

        {editingName ? (
          <>
            <TextInput
              style={[styles.header, styles.nameInput]}
              value={draftName}
              onChangeText={setDraftName}
              autoFocus
              selectTextOnFocus
              maxLength={60}
              returnKeyType="done"
              onSubmitEditing={saveRename}
              editable={!savingName}
              placeholder="Playlist name"
              placeholderTextColor={colors.placeholder}
            />
            {savingName ? (
              <ActivityIndicator color={colors.primary} style={styles.headerIcon} />
            ) : (
              <>
                <TouchableOpacity onPress={saveRename} hitSlop={hit} style={styles.headerIcon}>
                  <Ionicons name="checkmark" size={26} color={colors.primary} />
                </TouchableOpacity>
                <TouchableOpacity onPress={cancelRename} hitSlop={hit} style={styles.headerIcon}>
                  <Ionicons name="close" size={24} color={colors.textMuted} />
                </TouchableOpacity>
              </>
            )}
          </>
        ) : (
          <>
            <Text style={[styles.header, styles.headerTitle]} numberOfLines={1}>
              {playlist.name}
            </Text>
            <TouchableOpacity onPress={startRename} hitSlop={hit} style={styles.headerIcon}>
              <Ionicons name="pencil" size={20} color={colors.primary} />
            </TouchableOpacity>
          </>
        )}
      </View>

      <View style={styles.buttonRow}>
        <TouchableOpacity style={styles.actionButton} onPress={handlePlayAll}>
          <Text style={styles.actionText}>Play All</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.actionButton} onPress={handleShuffle}>
          <Text style={styles.actionText}>Shuffle</Text>
        </TouchableOpacity>
      </View>

      {playlist.clips?.length === 0 ? (
        <Text style={styles.empty}>No clips in this playlist yet.</Text>
      ) : (
        <FlatList
          data={playlist.clips}
          keyExtractor={(item) => String(item.id)}   //  always string
          renderItem={renderClip}
          showsVerticalScrollIndicator={false}
          // room to scroll the last clips (and their ... buttons) above the mini player
          contentContainerStyle={{ paddingBottom: playback.open ? 360 : 20 }}
        />
      )}
    </SafeAreaView>

      {menu && (
        <ClipMenu
          anchor={menu.anchor}
          obstacle={menu.obstacle}
          items={menuItems(menu.clip)}
          onClose={closeMenu}
        />
      )}

      <PlaylistPickerSheet
        visible={!!addingClip}
        playlists={playlists}
        onSelect={addToPlaylist}
        onClose={() => setAddingClip(null)}
      />

      <RenameClipModal clip={renamingClip} onSave={saveClipName} onClose={() => setRenamingClip(null)} />

      {/* stays clear of the mini player: at the bottom if that's in a top corner */}
      <Toast toast={toast} atBottom={(playback.miniRectRef.current?.y ?? Infinity) < 200} />
    </View>
  );
}

const hit = { top: 10, bottom: 10, left: 10, right: 10 };

const makeStyles = (c) => ({
  root: { flex: 1, backgroundColor: c.bg },
  container: { flex: 1, padding: 20, backgroundColor: c.bg },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 20,
  },
  header: {
    fontSize: 26,
    fontWeight: 'bold',
    color: c.primary,
  },
  headerTitle: { flex: 1 },
  headerIcon: { padding: 4 },
  // same height as the title so the header doesn't jump when editing starts
  nameInput: {
    flex: 1,
    paddingVertical: 0,
    paddingHorizontal: 0,
    includeFontPadding: false,
    borderBottomWidth: 2,
    borderBottomColor: c.primary,
    marginBottom: -2, // the underline sits below the text instead of pushing it
  },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 20,
  },
  clipTouchable: {
    marginBottom: 15,
    borderRadius: 12,
    overflow: 'hidden',
  },
  clipCard: {
    padding: 12,
    borderRadius: 12,
  },
  cardContent: { flexDirection: 'row', alignItems: 'center' },
  thumbnail: {
    width: 120,
    height: (120 * 9) / 16,
    borderRadius: 8,
    marginRight: 12,
    backgroundColor: '#000',
  },
  textContent: { flex: 1 },
  swipeDelete: {
    justifyContent: 'center',
    alignItems: 'center',
    width: 92,
    marginBottom: 15, // matches clipTouchable so the button lines up with the card
    marginLeft: 10,
    borderRadius: 12,
    backgroundColor: c.danger,
  },
  swipeDeleteText: { color: '#fff', fontWeight: '700', fontSize: 13, marginTop: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  star: { marginRight: 5 },
  clipTitle: { flexShrink: 1, fontSize: 16, fontWeight: '600', color: '#fff' },
  dots: { paddingLeft: 10, paddingVertical: 8 },
  clipTime: { fontSize: 14, color: '#ccc' },
  empty: { marginTop: 40, textAlign: 'center', color: c.textMuted, fontSize: 16 },
  actionButton: {
    backgroundColor: c.primaryFill,
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 25,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 3,
  },
  actionText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
