// components/TimeWheel.js
// Hour / minute / second scroll wheels (like the iPhone timer) for picking a time in a set.
// `value` and `max` are in seconds. The parent keeps the value in range (e.g. end after
// start); when it changes `value`, the wheels roll to match.
//
// Each wheel is driven by a pan gesture (react-native-gesture-handler) rather than a nested
// ScrollView: inside the scrolling clip page, Android hands slow drags to the page instead of
// an inner ScrollView, so the wheels wouldn't turn. A gesture-handler pan claims the drag.
import React, { useEffect, useRef } from 'react';
import { View, Text, Animated, Easing } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useTheme, useThemedStyles } from '../context/ThemeContext';

const ITEM_H = 40; // height of one row
const VISIBLE = 3; // rows showing; the middle one is the picked value
const FLING = 0.18; // how far a flick carries (seconds of velocity)

function WheelColumn({ count, value, onChange, label }) {
  const styles = useThemedStyles(makeStyles);
  // how far the wheel is turned, in points (row i is in the middle at i * ITEM_H)
  const offset = useRef(new Animated.Value(value * ITEM_H)).current;
  const pos = useRef(value * ITEM_H); // same, readable from JS
  const dragStart = useRef(0);
  const dragging = useRef(false);

  // latest props for the gesture callbacks
  const latest = useRef({ count, value, onChange });
  latest.current = { count, value, onChange };

  useEffect(() => {
    const id = offset.addListener(({ value: v }) => (pos.current = v));
    return () => offset.removeListener(id);
  }, [offset]);

  const rollTo = (idx, cb) => {
    Animated.timing(offset, {
      toValue: idx * ITEM_H,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false, // keeps `pos` exact for the next drag
    }).start(cb);
  };

  // roll to the value when it's changed from outside (other wheel, range limits)
  useEffect(() => {
    if (dragging.current) return;
    if (Math.abs(pos.current - value * ITEM_H) > 0.5) rollTo(value);
  }, [value]);

  const maxOffset = () => (latest.current.count - 1) * ITEM_H;

  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetY([-4, 4])
    .failOffsetX([-20, 20])
    .onStart(() => {
      dragging.current = true;
      offset.stopAnimation((v) => (pos.current = v));
      dragStart.current = pos.current;
    })
    .onUpdate((e) => {
      let next = dragStart.current - e.translationY;
      // a little give past either end
      if (next < 0) next = next / 3;
      else if (next > maxOffset()) next = maxOffset() + (next - maxOffset()) / 3;
      offset.setValue(next);
      pos.current = next;
    })
    .onEnd((e) => {
      const projected = pos.current - e.velocityY * FLING;
      const idx = Math.min(latest.current.count - 1, Math.max(0, Math.round(projected / ITEM_H)));
      if (idx !== latest.current.value) latest.current.onChange(idx);
      rollTo(idx, ({ finished }) => {
        if (!finished) return; // grabbed again mid-roll
        dragging.current = false;
        // the parent may not have accepted it (e.g. End can't go before Start): roll back
        const v = latest.current.value;
        if (v !== idx) rollTo(v);
      });
    });

  // row 0 sits in the middle slot when offset is 0
  const translateY = Animated.add(Animated.multiply(offset, -1), ITEM_H * ((VISIBLE - 1) / 2));

  return (
    <View style={styles.column}>
      <GestureDetector gesture={pan}>
        <View style={styles.window} collapsable={false}>
          <Animated.View style={{ transform: [{ translateY }] }}>
            {Array.from({ length: count }, (_, i) => (
              <View key={i} style={styles.item}>
                <Text style={[styles.itemText, i === value && styles.itemTextActive]}>
                  {String(i).padStart(2, '0')}
                </Text>
              </View>
            ))}
          </Animated.View>
        </View>
      </GestureDetector>
      <Text style={styles.unit}>{label}</Text>
    </View>
  );
}

export default function TimeWheel({ value, max, onChange }) {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const showHours = max >= 3600;

  const h = Math.floor(value / 3600);
  const m = Math.floor((value % 3600) / 60);
  const s = Math.floor(value % 60);

  const hourCount = Math.floor(max / 3600) + 1;
  const minuteCount = showHours ? 60 : Math.floor(max / 60) + 1;

  const colon = <Text style={[styles.colon, { color: colors.textMuted }]}>:</Text>;

  return (
    <View style={styles.wheel}>
      {/* band behind the middle row */}
      <View pointerEvents="none" style={styles.band} />
      {showHours && (
        <>
          <WheelColumn count={hourCount} value={h} label="hr" onChange={(v) => onChange(v * 3600 + m * 60 + s)} />
          {colon}
        </>
      )}
      <WheelColumn count={minuteCount} value={m} label="min" onChange={(v) => onChange(h * 3600 + v * 60 + s)} />
      {colon}
      <WheelColumn count={60} value={s} label="sec" onChange={(v) => onChange(h * 3600 + m * 60 + v)} />
    </View>
  );
}

const makeStyles = (c) => ({
  wheel: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'center',
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: c.cardAlt,
    borderWidth: 1,
    borderColor: c.border,
  },
  band: {
    position: 'absolute',
    left: 10,
    right: 10,
    top: 6 + ITEM_H,
    height: ITEM_H,
    borderRadius: 8,
    backgroundColor: c.isDark ? 'rgba(255,255,255,0.08)' : 'rgba(51,73,142,0.10)',
  },
  column: { width: 72, alignItems: 'center' },
  window: { height: ITEM_H * VISIBLE, width: '100%', overflow: 'hidden' },
  item: { height: ITEM_H, alignItems: 'center', justifyContent: 'center' },
  itemText: { fontSize: 20, color: c.textMuted, fontVariant: ['tabular-nums'] },
  itemTextActive: { color: c.text, fontWeight: '700' },
  unit: { fontSize: 11, color: c.textMuted, marginTop: 2, fontWeight: '600' },
  colon: { fontSize: 20, fontWeight: '700', lineHeight: ITEM_H, marginTop: ITEM_H },
});
