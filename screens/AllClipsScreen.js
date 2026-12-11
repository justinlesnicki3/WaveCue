import React, { useMemo } from 'react';
import { View, Text, FlatList, TouchableOpacity, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useThemedStyles } from '../context/ThemeContext';
import { useAppContext } from '../AppContext';
import SubPageHeader from '../components/SubPageHeader';
import useTabBarSpace from '../utils/useTabBarSpace';
import { formatClipTime } from '../services/clipService';
import { toSecondsMaybe } from '../services/clipPlayerService';
import { youTubeThumb } from '../services/recentlyPlayed';
import { Toast, useToast } from '../components/Toast';
import QueueSwipeRow, { useOneOpenRow, useQueueClip } from '../components/QueueSwipeRow';
import { useClipPlayback } from '../context/ClipPlaybackContext';

export const ALL_CLIPS_NAME = 'All Clips';

// Library → All Clips: every clip from every playlist in one list, newest first.
// Tapping one plays it, and the player carries on through this list. Swipe one to the
// right for Play Next / Add to Queue.
export default function AllClipsScreen() {
  const navigation = useNavigation();
  const styles = useThemedStyles(makeStyles);
  const bottomSpace = useTabBarSpace();
  const { playlists } = useAppContext();
  const playback = useClipPlayback();
  const { toast, showToast } = useToast();
  const queueClip = useQueueClip(showToast);
  const { onRowWillOpen } = useOneOpenRow();

  const clips = useMemo(() => {
    const list = [];
    for (const p of playlists) {
      for (const c of p.clips ?? []) list.push({ ...c, playlistName: p.name });
    }
    return list.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  }, [playlists]);

  const play = (index) =>
    navigation.navigate('ClipPlayer', { clips, startIndex: index, playlistName: ALL_CLIPS_NAME });

  const renderItem = ({ item, index }) => (
    <QueueSwipeRow clip={item} onQueue={queueClip} onRowWillOpen={onRowWillOpen} gap={10}>
      <TouchableOpacity
        style={styles.row}
        activeOpacity={0.8}
        onPress={() => play(index)}
        accessibilityRole="button"
        accessibilityLabel={`${item.title}, in ${item.playlistName}`}
      >
        <Image source={{ uri: youTubeThumb(item.videoId) }} style={styles.thumb} />
        <View style={styles.text}>
          <View style={styles.titleRow}>
            {item.isFavorite && (
              <Ionicons name="star" size={13} color="#f5c518" accessibilityLabel="Favorite" />
            )}
            <Text style={styles.title} numberOfLines={1}>
              {item.title}
            </Text>
          </View>
          <Text style={styles.sub} numberOfLines={1}>
            {formatClipTime(toSecondsMaybe(item.start))} – {formatClipTime(toSecondsMaybe(item.end))}
          </Text>
          <Text style={styles.sub} numberOfLines={1}>
            {item.playlistName}
          </Text>
        </View>
      </TouchableOpacity>
    </QueueSwipeRow>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <SubPageHeader title={ALL_CLIPS_NAME} />
      <FlatList
        data={clips}
        keyExtractor={(c) => String(c.id)}
        renderItem={renderItem}
        ListEmptyComponent={<Text style={styles.empty}>No clips yet. Make one from any DJ set.</Text>}
        contentContainerStyle={{ paddingBottom: bottomSpace }}
        showsVerticalScrollIndicator={false}
      />
      <Toast toast={toast} atBottom={(playback.miniRectRef.current?.y ?? Infinity) < 200} />
    </SafeAreaView>
  );
}

export const makeClipRowStyles = (c) => ({
  container: { flex: 1, padding: 20, paddingBottom: 0, backgroundColor: c.bg },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    marginBottom: 10,
    borderRadius: 10,
    backgroundColor: c.cardAlt,
  },
  thumb: { width: 100, height: 56, borderRadius: 6, backgroundColor: '#000' },
  text: { flex: 1, gap: 3 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  title: { flexShrink: 1, fontSize: 16, fontWeight: '700', color: c.text },
  sub: { fontSize: 13, color: c.textSecondary },
  empty: { marginTop: 40, textAlign: 'center', color: c.textMuted },
});
const makeStyles = makeClipRowStyles;
