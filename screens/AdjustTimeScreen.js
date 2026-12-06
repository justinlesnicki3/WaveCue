// screens/AdjustTimeScreen.js
// "Adjust Time" from a playlist's clip menu: the start / end wheels for that clip, nothing
// else (nothing plays). Slides up from the bottom. Cancel and Save sit at the top, out of
// the way of the mini player, which sits in a bottom corner by default.
// (On the clip player, Adjust Time is a panel under the video instead, so you can listen.)
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert, ActivityIndicator } from 'react-native';
import { useRoute, useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme, useThemedStyles } from '../context/ThemeContext';
import { useAppContext } from '../AppContext';
import { useClipPlayback } from '../context/ClipPlaybackContext';
import TimeWheel from '../components/TimeWheel';
import { fetchVideoDurationSeconds } from '../services/youtube';
import { formatClipTime } from '../services/clipService';
import { toSecondsMaybe } from '../services/clipPlayerService';

const FALLBACK_MAX_SECONDS = 6 * 3600; // if the set's length can't be looked up

export default function AdjustTimeScreen() {
  const { clip } = useRoute().params ?? {};
  const navigation = useNavigation();
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { updateClipTimes } = useAppContext();
  const pb = useClipPlayback();

  const oldStart = toSecondsMaybe(clip?.start) || 0;
  const oldEnd = toSecondsMaybe(clip?.end) || oldStart + 1;
  const [start, setStart] = useState(oldStart);
  const [end, setEnd] = useState(oldEnd);
  const [setLength, setSetLength] = useState(null);
  const [saving, setSaving] = useState(false);
  // finger on a time wheel: the page doesn't scroll (only the digits do)
  const [wheelTouched, setWheelTouched] = useState(false);
  // never cut off a clip that's already saved, even if the length lookup comes back short
  const maxTime = Math.max(setLength || FALLBACK_MAX_SECONDS, oldEnd);

  useEffect(() => {
    let alive = true;
    fetchVideoDurationSeconds(clip?.videoId)
      .then((sec) => {
        if (alive && sec > 0) setSetLength(sec);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [clip?.videoId]);

  // Same rules as making a clip: if Start passes End, End follows; End stays after Start
  const changeStart = (sec) => {
    const s = Math.max(0, Math.min(sec, maxTime - 1));
    setStart(s);
    setEnd((e) => (e > s ? e : Math.min(maxTime, s + (oldEnd - oldStart || 30))));
  };
  const changeEnd = (sec) => setEnd(Math.max(start + 1, Math.min(sec, maxTime)));

  const changed = start !== oldStart || end !== oldEnd;

  const handleSave = async () => {
    if (!changed) {
      navigation.goBack();
      return;
    }
    setSaving(true);
    try {
      await updateClipTimes(clip, start, end);
      // if this clip is in the player (playing, or waiting in the queue), use the new times
      pb.updateClip(clip.id, { start, end });
      navigation.goBack();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save', e?.message ?? 'Please try again.');
    }
  };

  if (!clip) {
    return (
      <SafeAreaView style={[styles.screen, styles.center]}>
        <Text style={styles.sub}>No clip selected</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.headerRow}>
        <TouchableOpacity onPress={() => navigation.goBack()} disabled={saving} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Text style={styles.cancelText}>Cancel</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Adjust Time</Text>
        <TouchableOpacity
          onPress={handleSave}
          disabled={saving || !changed}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
        >
          {saving ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <Text style={[styles.saveText, !changed && styles.saveDisabled]}>Save</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* the wheels catch up/down drags, so the page scrolls from the parts around them */}
      <ScrollView scrollEnabled={!wheelTouched} style={styles.page} contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <Text style={styles.clipTitle} numberOfLines={2}>
          {clip.title}
        </Text>
        {!!clip.djSetTitle && (
          <Text style={styles.sub} numberOfLines={2}>
            {clip.djSetTitle}
          </Text>
        )}
        <Text style={styles.was}>
          Now {formatClipTime(oldStart)} – {formatClipTime(oldEnd)}
        </Text>

        <View style={styles.timeHeader}>
          <Text style={styles.label}>Start Time</Text>
          <Text style={[styles.timeValue, start !== oldStart && styles.timeChanged]}>{formatClipTime(start)}</Text>
        </View>
        <TimeWheel value={start} max={maxTime - 1} onChange={changeStart} onTouchActive={setWheelTouched} />

        <View style={styles.timeHeader}>
          <Text style={styles.label}>End Time</Text>
          <Text style={[styles.timeValue, end !== oldEnd && styles.timeChanged]}>{formatClipTime(end)}</Text>
        </View>
        <TimeWheel value={end} max={maxTime} onChange={changeEnd} onTouchActive={setWheelTouched} />

        <Text style={styles.summary}>
          Clip length {formatClipTime(end - start)}
          {setLength ? `  ·  Set length ${formatClipTime(setLength)}` : ''}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: c.border,
  },
  headerTitle: { fontSize: 17, fontWeight: '700', color: c.text },
  cancelText: { fontSize: 16, color: c.textMuted, minWidth: 56 },
  saveText: { fontSize: 16, fontWeight: '700', color: c.primary, minWidth: 56, textAlign: 'right' },
  saveDisabled: { opacity: 0.4 },
  page: { flex: 1, paddingHorizontal: 20 },
  clipTitle: { fontSize: 20, fontWeight: 'bold', color: c.text, textAlign: 'center', marginTop: 16 },
  sub: { fontSize: 13, color: c.textMuted, textAlign: 'center', marginTop: 4 },
  was: { fontSize: 13, color: c.textSecondary, textAlign: 'center', marginTop: 10, fontVariant: ['tabular-nums'] },
  label: { fontSize: 14, fontWeight: '600', marginBottom: 4, color: c.textSecondary },
  timeHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 16 },
  timeValue: { fontSize: 14, fontWeight: '700', color: c.text, marginBottom: 4, fontVariant: ['tabular-nums'] },
  timeChanged: { color: c.primary },
  summary: { fontSize: 13, color: c.textMuted, textAlign: 'center', marginTop: 12 },
});
