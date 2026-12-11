import React, { useCallback, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, Image, ActivityIndicator, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useTheme, useThemedStyles } from '../context/ThemeContext';
import SubPageHeader from '../components/SubPageHeader';
import useTabBarSpace from '../utils/useTabBarSpace';
import { fetchMySharedClips, shareClip } from '../services/shareService';
import { formatClipTime } from '../services/clipService';
import { toSecondsMaybe } from '../services/clipPlayerService';
import { youTubeThumb } from '../services/recentlyPlayed';
import { makeClipRowStyles } from './AllClipsScreen';
import { Toast, useToast } from '../components/Toast';
import QueueSwipeRow, { useOneOpenRow, useQueueClip } from '../components/QueueSwipeRow';
import { useClipPlayback } from '../context/ClipPlaybackContext';

function sharedOn(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `Shared ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
}

// Library → Shared Clips: the clips you've sent to people, newest first. Tap one to play
// it (with "Save to Library", the same as opening its link); the arrow shares it again.
// Swipe one to the right for Play Next / Add to Queue.
export default function SharedClipsScreen() {
  const navigation = useNavigation();
  const { colors } = useTheme();
  const styles = useThemedStyles(makeClipRowStyles);
  const bottomSpace = useTabBarSpace();
  const playback = useClipPlayback();
  const { toast, showToast } = useToast();
  const queueClip = useQueueClip(showToast);
  const { onRowWillOpen } = useOneOpenRow();
  const [clips, setClips] = useState(null); // null while loading
  const [failed, setFailed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      fetchMySharedClips()
        .then((list) => {
          if (!alive) return;
          setClips(list);
          setFailed(false);
        })
        .catch(() => {
          if (!alive) return;
          setClips((prev) => prev ?? []);
          setFailed(true);
        });
      return () => {
        alive = false;
      };
    }, [])
  );

  const play = (clip) =>
    navigation.navigate('ClipPlayer', { clips: [clip], startIndex: 0, autoplay: true, shared: true });

  const shareAgain = async (clip) => {
    try {
      await shareClip(clip);
    } catch (e) {
      Alert.alert('Could not share', e?.message ?? 'Please try again.');
    }
  };

  const renderItem = ({ item }) => (
    <QueueSwipeRow clip={item} onQueue={queueClip} onRowWillOpen={onRowWillOpen} gap={10}>
      <TouchableOpacity
        style={styles.row}
        activeOpacity={0.8}
        onPress={() => play(item)}
        accessibilityRole="button"
        accessibilityLabel={item.title}
      >
        <Image source={{ uri: youTubeThumb(item.videoId) }} style={styles.thumb} />
        <View style={styles.text}>
          <Text style={styles.title} numberOfLines={1}>
            {item.title}
          </Text>
          <Text style={styles.sub} numberOfLines={1}>
            {formatClipTime(toSecondsMaybe(item.start))} – {formatClipTime(toSecondsMaybe(item.end))}
          </Text>
          <Text style={styles.sub} numberOfLines={1}>
            {sharedOn(item.sharedAt)}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => shareAgain(item)}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel={`Share ${item.title} again`}
          style={{ padding: 6 }}
        >
          <Ionicons name="share-outline" size={22} color={colors.primary} />
        </TouchableOpacity>
      </TouchableOpacity>
    </QueueSwipeRow>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <SubPageHeader title="Shared Clips" />
      {clips === null ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={clips}
          keyExtractor={(c) => c.sharedCode}
          renderItem={renderItem}
          ListEmptyComponent={
            <Text style={styles.empty}>
              {failed
                ? "Couldn't load your shared clips. Check your connection and try again."
                : 'Clips you share with friends will show up here.'}
            </Text>
          }
          contentContainerStyle={{ paddingBottom: bottomSpace }}
          showsVerticalScrollIndicator={false}
        />
      )}
      <Toast toast={toast} atBottom={(playback.miniRectRef.current?.y ?? Infinity) < 200} />
    </SafeAreaView>
  );
}
