// screens/EditClipTimesScreen.js
// Fix a clip that starts too late or ends too early: the same start / end wheels as when
// making a clip, starting from the clip's current times. Opened from the clip player's
// "Edit" button. Saving updates the clip, then goes back and plays it with the new times.
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert, ActivityIndicator } from 'react-native';
import { useRoute, useNavigation } from '@react-navigation/native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, useThemedStyles } from '../context/ThemeContext';
import { useAppContext } from '../AppContext';
import { useClipPlayback } from '../context/ClipPlaybackContext';
import TimeWheel from '../components/TimeWheel';
import { fetchVideoDurationSeconds } from '../services/youtube';
import { formatClipTime, validateClipInputs } from '../services/clipService';
import { toSecondsMaybe } from '../services/clipPlayerService';

const FALLBACK_MAX_SECONDS = 6 * 3600; // if the set's length can't be looked up
const MIN_CLIP_SECONDS = 1;

export default function EditClipTimesScreen() {
  const { clip } = useRoute().params ?? {};
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { updateClipTimes } = useAppContext();
  const pb = useClipPlayback();

  const oldStart = toSecondsMaybe(clip?.start) || 0;
  const oldEnd = toSecondsMaybe(clip?.end) || oldStart + MIN_CLIP_SECONDS;
  const [start, setStart] = useState(oldStart);
  const [end, setEnd] = useState(oldEnd);
  const [setLength, setSetLength] = useState(null);
  const [saving, setSaving] = useState(false);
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

  // Same rules as making a clip: if Start moves past End, End follows; End stays after Start
  const changeStart = (sec) => {
    const s = Math.max(0, Math.min(sec, maxTime - MIN_CLIP_SECONDS));
    setStart(s);
    setEnd((e) => (e > s ? e : Math.min(maxTime, s + (oldEnd - oldStart || 30))));
  };
  const changeEnd = (sec) => setEnd(Math.max(start + MIN_CLIP_SECONDS, Math.min(sec, maxTime)));

  const changed = start !== oldStart || end !== oldEnd;

  const handleSave = async () => {
    if (!changed) {
      navigation.goBack();
      return;
    }
    const check = validateClipInputs({ start, end, clipTitle: clip?.title || 'clip' });
    if (!check.ok) {
      Alert.alert('Error', check.message);
      return;
    }
    setSaving(true);
    try {
      await updateClipTimes(clip, start, end);
      pb.updateClip(clip.id, { start, end });
      navigation.goBack();
      // play it with the new times once the clip screen is back
      setTimeout(() => pb.play(), 400);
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
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="chevron-back" size={26} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Edit clip times</Text>
        <View style={{ width: 26 }} />
      </View>

      {/* The wheels catch up/down drags, so the page scrolls from the parts around them;
          Save / Cancel are pinned below so they're always reachable */}
      <ScrollView style={styles.page} contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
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
        <TimeWheel value={start} max={maxTime - MIN_CLIP_SECONDS} onChange={changeStart} />

        <View style={styles.timeHeader}>
          <Text style={styles.label}>End Time</Text>
          <Text style={[styles.timeValue, end !== oldEnd && styles.timeChanged]}>{formatClipTime(end)}</Text>
        </View>
        <TimeWheel value={end} max={maxTime} onChange={changeEnd} />

        <Text style={styles.summary}>
          Clip length {formatClipTime(end - start)}
          {setLength ? `  ·  Set length ${formatClipTime(setLength)}` : ''}
        </Text>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <TouchableOpacity
          style={[styles.saveButton, (!changed || saving) && styles.saveDisabled]}
          onPress={handleSave}
          disabled={saving}
          accessibilityRole="button"
        >
          {saving ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Ionicons name="checkmark-circle-outline" size={20} color="#fff" style={{ marginRight: 8 }} />
              <Text style={styles.saveText}>{changed ? 'Save & play' : 'No changes'}</Text>
            </>
          )}
        </TouchableOpacity>
        <TouchableOpacity style={styles.cancelButton} onPress={() => navigation.goBack()} disabled={saving}>
          <Text style={styles.cancelText}>Cancel</Text>
        </TouchableOpacity>
      </View>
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
    paddingTop: 10,
    paddingBottom: 6,
  },
  headerTitle: { fontSize: 17, fontWeight: '700', color: c.text },
  page: { flex: 1, paddingHorizontal: 20 },
  clipTitle: { fontSize: 20, fontWeight: 'bold', color: c.text, textAlign: 'center', marginTop: 8 },
  sub: { fontSize: 13, color: c.textMuted, textAlign: 'center', marginTop: 4 },
  was: { fontSize: 13, color: c.textSecondary, textAlign: 'center', marginTop: 10, fontVariant: ['tabular-nums'] },
  label: { fontSize: 14, fontWeight: '600', marginBottom: 4, color: c.textSecondary },
  timeHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 16 },
  timeValue: { fontSize: 14, fontWeight: '700', color: c.text, marginBottom: 4, fontVariant: ['tabular-nums'] },
  timeChanged: { color: c.primaryFill },
  summary: { fontSize: 13, color: c.textMuted, textAlign: 'center', marginTop: 12 },
  footer: { paddingHorizontal: 20, paddingTop: 10, backgroundColor: c.bg, borderTopWidth: 1, borderTopColor: c.border },
  saveButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: c.primaryFill,
    paddingVertical: 12,
    borderRadius: 8,
    minHeight: 46,
  },
  saveDisabled: { opacity: 0.5 },
  saveText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  cancelButton: { paddingVertical: 8, alignItems: 'center', marginTop: 4 },
  cancelText: { color: c.textMuted, fontSize: 15 },
});
