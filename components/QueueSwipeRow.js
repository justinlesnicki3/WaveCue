import React, { useCallback, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Swipeable } from 'react-native-gesture-handler';
import { useClipPlayback } from '../context/ClipPlaybackContext';

const PLAY_NEXT = '#6c5ce7';
const ADD_TO_QUEUE = '#f0932b';

// Keeps only one row swiped open at a time on a screen.
export function useOneOpenRow() {
  const openRowRef = useRef(null);
  const onRowWillOpen = useCallback((row) => {
    if (openRowRef.current && openRowRef.current !== row) openRowRef.current.close();
    openRowRef.current = row;
  }, []);
  const closeOpenRow = useCallback(() => {
    openRowRef.current?.close();
    openRowRef.current = null;
  }, []);
  return { onRowWillOpen, closeOpenRow };
}

// Play Next / Add to Queue for a clip, with a short message so you know it worked.
// Queued clips need something to play after: if nothing has been started, they wait.
export function useQueueClip(showToast) {
  const playback = useClipPlayback();
  return useCallback(
    (clip, next) => {
      if (next) playback.queueNext(clip);
      else playback.queueLast(clip);
      if (!playback.open) showToast?.('Added to queue. Play any clip to start.');
      else showToast?.(next ? 'Playing next' : 'Added to queue');
    },
    [playback, showToast],
  );
}

// A clip row that, like Apple Music, shows Play Next and Add to Queue when you swipe it
// to the right. Screens can also pass renderRightActions (e.g. Delete on a swipe left).
//   gap: space below the row, so the buttons line up with the card
export default function QueueSwipeRow({
  clip,
  onQueue,
  onRowWillOpen,
  renderRightActions,
  gap = 0,
  radius = 10,
  children,
}) {
  const rowRef = useRef(null);

  const tap = (next) => {
    rowRef.current?.close();
    onQueue(clip, next);
  };

  const renderLeftActions = () => (
    <View style={[styles.actions, { marginBottom: gap }]}>
      <TouchableOpacity
        style={[styles.action, { backgroundColor: PLAY_NEXT, borderRadius: radius }]}
        activeOpacity={0.85}
        onPress={() => tap(true)}
        accessibilityRole="button"
        accessibilityLabel={`Play ${clip.title} next`}
      >
        <Ionicons name="play-forward" size={22} color="#fff" />
        <Text style={styles.actionText}>Play Next</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.action, { backgroundColor: ADD_TO_QUEUE, borderRadius: radius }]}
        activeOpacity={0.85}
        onPress={() => tap(false)}
        accessibilityRole="button"
        accessibilityLabel={`Add ${clip.title} to queue`}
      >
        <Ionicons name="list" size={22} color="#fff" />
        <Text style={styles.actionText}>Add to Queue</Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <Swipeable
      ref={rowRef}
      renderLeftActions={renderLeftActions}
      renderRightActions={renderRightActions}
      overshootLeft={false}
      overshootRight={false}
      leftThreshold={40}
      rightThreshold={40}
      onSwipeableWillOpen={() => onRowWillOpen?.(rowRef.current)}
    >
      {children}
    </Swipeable>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', marginRight: 10, gap: 8 },
  action: {
    width: 88,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  actionText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 12,
    marginTop: 3,
    textAlign: 'center',
  },
});
