// components/EditTimesPanel.js
// The clip player's "Adjust Time" panel: start and end wheels side by side, used while the clip
// keeps playing. The clip screen slides it up under the video (never over it: YouTube
// doesn't allow covering its player). Changes are heard right away; Save keeps them.
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GestureDetector } from 'react-native-gesture-handler';
import TimeWheel from './TimeWheel';
import { formatClipTime } from '../services/clipService';

export default function EditTimesPanel({
  start,
  end,
  oldStart,
  oldEnd,
  max, // latest time a clip can end (the set's length)
  setLength, // shown when known
  onChangeStart,
  onChangeEnd,
  canHear, // the clip is playing: offer Hear start / Hear end
  onPlay, // not playing yet: "Play to listen" starts it (only if the user taps it)
  onHearStart,
  onHearEnd,
  onSave,
  onCancel,
  saving,
  bottomInset,
  dragGesture, // drag the top bar / header down to close (set up by the clip screen)
}) {
  const changed = start !== oldStart || end !== oldEnd;
  // finger on a time wheel: the panel doesn't scroll (only the digits do)
  const [wheelTouched, setWheelTouched] = useState(false);

  return (
    <View style={styles.panel}>
      {/* the grab area: the little bar and the header row */}
      <MaybeGesture gesture={dragGesture}>
        <View style={styles.grabArea} collapsable={false}>
          <View style={styles.handle} />
          <View style={styles.headerRow}>
            <Text style={styles.headerTitle}>Adjust Time</Text>
            <Text style={styles.was}>
              was {formatClipTime(oldStart)} – {formatClipTime(oldEnd)}
            </Text>
          </View>
        </View>
      </MaybeGesture>

      {/* The wheels catch up/down drags, so on a short screen this scrolls from around them;
          Save / Cancel stay pinned below */}
      <ScrollView scrollEnabled={!wheelTouched} style={styles.scroll} contentContainerStyle={styles.scrollContent} bounces={false}>
        <View style={styles.wheelsRow}>
          <View style={styles.wheelCol}>
            <View style={styles.timeHeader}>
              <Text style={styles.label}>Start</Text>
              <Text style={[styles.timeValue, start !== oldStart && styles.timeChanged]}>{formatClipTime(start)}</Text>
            </View>
            <TimeWheel compact value={start} max={max - 1} onChange={onChangeStart} onTouchActive={setWheelTouched} />
            {canHear && (
              <TouchableOpacity style={styles.hearButton} onPress={onHearStart} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                <Ionicons name="play-back" size={13} color="#c9c9d4" />
                <Text style={styles.hearText}>Hear start</Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.wheelCol}>
            <View style={styles.timeHeader}>
              <Text style={styles.label}>End</Text>
              <Text style={[styles.timeValue, end !== oldEnd && styles.timeChanged]}>{formatClipTime(end)}</Text>
            </View>
            <TimeWheel compact value={end} max={max} onChange={onChangeEnd} onTouchActive={setWheelTouched} />
            {canHear && (
              <TouchableOpacity style={styles.hearButton} onPress={onHearEnd} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                <Ionicons name="play-forward" size={13} color="#c9c9d4" />
                <Text style={styles.hearText}>Hear end</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {!canHear && onPlay && (
          <TouchableOpacity style={[styles.hearButton, styles.playToListen]} onPress={onPlay} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
            <Ionicons name="play" size={13} color="#c9c9d4" />
            <Text style={styles.hearText}>Play to listen</Text>
          </TouchableOpacity>
        )}

        <Text style={styles.summary}>
          Clip length {formatClipTime(end - start)}
          {setLength ? `  ·  Set ${formatClipTime(setLength)}` : ''}
        </Text>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(bottomInset, 12) }]}>
        <TouchableOpacity
          style={[styles.saveButton, (!changed || saving) && styles.saveDisabled]}
          onPress={onSave}
          disabled={saving}
          accessibilityRole="button"
        >
          {saving ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Ionicons name="checkmark-circle-outline" size={20} color="#fff" style={{ marginRight: 8 }} />
              <Text style={styles.saveText}>{changed ? 'Save times' : 'No changes'}</Text>
            </>
          )}
        </TouchableOpacity>
        <TouchableOpacity style={styles.cancelButton} onPress={onCancel} disabled={saving}>
          <Text style={styles.cancelText}>Cancel</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function MaybeGesture({ gesture, children }) {
  return gesture ? <GestureDetector gesture={gesture}>{children}</GestureDetector> : children;
}

const NAVY = '#33498e'; // WaveCue navy, like the clip cards and buttons elsewhere
const ACCENT = '#8fa3f0'; // lighter navy for text on this dark panel

const styles = StyleSheet.create({
  // only as tall as its content (the screen caps it; then the middle scrolls)
  panel: {
    flexShrink: 1,
    backgroundColor: '#16161c',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: '#2c2c36',
  },
  grabArea: { paddingTop: 2 },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#3a3a46',
    marginTop: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 4,
  },
  headerTitle: { color: '#fff', fontSize: 16, fontWeight: '700' },
  was: { color: '#8a8a96', fontSize: 12, fontVariant: ['tabular-nums'] },
  scroll: { flexGrow: 0, flexShrink: 1 },
  scrollContent: { paddingHorizontal: 16, paddingBottom: 8 },
  wheelsRow: { flexDirection: 'row', justifyContent: 'space-between' },
  wheelCol: { flex: 1, marginHorizontal: 4 },
  timeHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginTop: 8,
    marginBottom: 4,
    paddingHorizontal: 2,
  },
  label: { color: '#c9c9d4', fontSize: 13, fontWeight: '600' },
  timeValue: { color: '#fff', fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  timeChanged: { color: ACCENT },
  hearButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  playToListen: { marginTop: 12 },
  hearText: { color: '#c9c9d4', fontSize: 12, fontWeight: '600', marginLeft: 5 },
  summary: { color: '#8a8a96', fontSize: 12, textAlign: 'center', marginTop: 10 },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#2c2c36',
  },
  saveButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: NAVY,
    paddingVertical: 12,
    borderRadius: 10,
    minHeight: 46,
  },
  saveDisabled: { opacity: 0.45 },
  saveText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  cancelButton: { paddingVertical: 8, alignItems: 'center', marginTop: 4 },
  cancelText: { color: '#8a8a96', fontSize: 15 },
});
