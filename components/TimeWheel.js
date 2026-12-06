// components/TimeWheel.js
// Hour / minute / second scroll wheels (like the iPhone timer) for picking a time in a set.
// `value` and `max` are in seconds. The parent keeps the value in range (e.g. end after
// start); when it changes `value`, the wheels roll to match.
//
// Feel (modelled on the iOS timer picker):
//  - The drag runs on the UI thread (Reanimated + gesture-handler), so the wheel stays glued
//    to the finger instead of waiting on JavaScript.
//  - A flick keeps spinning with momentum: how far it goes depends on how fast it was
//    flicked, and a spring that starts at the finger's speed eases it onto the nearest row.
//  - Rows are drawn on a drum: they tilt, shrink and fade the further they are from the
//    middle row.
//  - Tapping a row above or below the middle rolls to it.
//  - A light tick vibration for each number the wheel passes while you're spinning it (not
//    when it rolls by itself, e.g. End following Start). See services/haptics.js.
//
// A gesture-handler pan is used rather than a nested ScrollView: inside the scrolling clip
// page, Android hands slow drags to the page instead of an inner ScrollView.
import React, { useCallback, useEffect, useRef } from 'react';
import { View, Text } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useTheme, useThemedStyles } from '../context/ThemeContext';
import { wheelTick } from '../services/haptics';

const ITEM_H = 34; // height of one row
const VISIBLE = 5; // rows showing; the middle one is the picked value
const CENTER = ((VISIBLE - 1) / 2) * ITEM_H; // where the middle row sits in the window
// How far a flick carries: the wheel coasts for about this many seconds of the release speed
// before settling (the iOS picker coasts a bit more than a third of a second)
const MOMENTUM_SECONDS = 0.32;
// Settling spring. Critically damped (damping = 2 * sqrt(stiffness * mass)), so it eases onto
// the row without bouncing past it, starting at whatever speed the finger let go with.
const SETTLE = { stiffness: 150, damping: 24.5, mass: 1 };
const RUBBER = 0.35; // how much the wheel gives when pulled past either end

function WheelRow({ index, offset, text, styles, compact }) {
  const animatedStyle = useAnimatedStyle(() => {
    // rows away from the middle (negative = above)
    const d = (index * ITEM_H - offset.value) / ITEM_H;
    const far = Math.abs(d);
    if (far > 3.5) return { opacity: 0 };
    return {
      opacity: interpolate(far, [0, 1, 2, 3], [1, 0.62, 0.3, 0.08], 'clamp'),
      transform: [
        { perspective: 420 },
        { rotateX: `${interpolate(d, [-3, 3], [66, -66], 'clamp')}deg` },
        { scale: interpolate(far, [0, 2.5], [1, 0.86], 'clamp') },
      ],
    };
  });
  return (
    <Animated.View style={[styles.item, animatedStyle]}>
      <Text style={[styles.itemText, compact && styles.itemTextCompact]}>{text}</Text>
    </Animated.View>
  );
}

function WheelColumn({ count, value, onChange, label, compact }) {
  const styles = useThemedStyles(makeStyles);
  // how far the wheel is turned, in points (row i is in the middle at i * ITEM_H)
  const offset = useSharedValue(value * ITEM_H);
  const maxOffset = useSharedValue((count - 1) * ITEM_H);
  const dragStart = useSharedValue(0);
  const busy = useSharedValue(false); // being dragged or still moving after a flick

  // tick each time a new number reaches the middle while the person is spinning the wheel
  useAnimatedReaction(
    () => Math.round(offset.value / ITEM_H),
    (row, previous) => {
      if (previous === null || row === previous || !busy.value) return;
      if (row < 0 || row > maxOffset.value / ITEM_H) return; // pulled past either end
      runOnJS(wheelTick)();
    }
  );

  // latest props, for the JS-side callbacks
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };

  useEffect(() => {
    maxOffset.value = (count - 1) * ITEM_H;
  }, [count, maxOffset]);

  const rollTo = useCallback(
    (idx) => {
      offset.value = withTiming(idx * ITEM_H, { duration: 260, easing: Easing.out(Easing.cubic) });
    },
    [offset]
  );

  // roll to the value when it's changed from outside (other wheel, range limits)
  useEffect(() => {
    if (busy.value) return;
    if (Math.abs(offset.value - value * ITEM_H) > 0.5) rollTo(value);
  }, [value, busy, offset, rollTo]);

  // called on the JS thread once the wheel has a target row
  const pick = useCallback((idx) => {
    if (idx !== latest.current.value) latest.current.onChange(idx);
  }, []);

  // called once the wheel has settled: if the parent didn't take the row (e.g. End can't go
  // before Start), roll to the value it kept
  const settled = useCallback(
    (idx) => {
      busy.value = false;
      const v = latest.current.value;
      if (v !== idx) rollTo(v);
    },
    [busy, rollTo]
  );

  const pan = Gesture.Pan()
    .activeOffsetY([-3, 3])
    .failOffsetX([-20, 20])
    .onBegin(() => {
      // catch the wheel mid-spin, like a finger on a real wheel
      busy.value = true;
      cancelAnimation(offset);
    })
    .onStart(() => {
      dragStart.value = offset.value;
    })
    .onUpdate((e) => {
      const next = dragStart.value - e.translationY;
      const max = maxOffset.value;
      if (next < 0) offset.value = next * RUBBER;
      else if (next > max) offset.value = max + (next - max) * RUBBER;
      else offset.value = next;
    })
    .onEnd((e) => {
      const max = maxOffset.value;
      const projected = offset.value - e.velocityY * MOMENTUM_SECONDS;
      const idx = Math.min(max / ITEM_H, Math.max(0, Math.round(projected / ITEM_H)));
      runOnJS(pick)(idx);
      offset.value = withSpring(idx * ITEM_H, { ...SETTLE, velocity: -e.velocityY }, (finished) => {
        if (finished) runOnJS(settled)(idx);
      });
    })
    .onFinalize((e, success) => {
      // touched but never dragged (a tap, or a catch-and-release): settle where it is
      if (success) return;
      const idx = Math.min(maxOffset.value / ITEM_H, Math.max(0, Math.round(offset.value / ITEM_H)));
      offset.value = withSpring(idx * ITEM_H, SETTLE, (finished) => {
        if (finished) runOnJS(settled)(idx);
      });
      runOnJS(pick)(idx);
    });

  // tap a row above or below the middle to roll to it
  const tap = Gesture.Tap().onEnd((e) => {
    const steps = Math.round((e.y - CENTER - ITEM_H / 2) / ITEM_H);
    if (steps === 0) return;
    const current = Math.round(offset.value / ITEM_H);
    const idx = Math.min(maxOffset.value / ITEM_H, Math.max(0, current + steps));
    busy.value = true;
    runOnJS(pick)(idx);
    offset.value = withTiming(idx * ITEM_H, { duration: 280, easing: Easing.out(Easing.cubic) }, (finished) => {
      if (finished) runOnJS(settled)(idx);
    });
  });

  const gesture = Gesture.Exclusive(pan, tap);

  // row 0 sits in the middle slot when offset is 0
  const listStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: CENTER - offset.value }],
  }));

  return (
    <View style={[styles.column, compact && styles.columnCompact]}>
      <GestureDetector gesture={gesture}>
        <View style={styles.window} collapsable={false}>
          <Animated.View style={listStyle}>
            {Array.from({ length: count }, (_, i) => (
              <WheelRow
                key={i}
                index={i}
                offset={offset}
                text={String(i).padStart(2, '0')}
                styles={styles}
                compact={compact}
              />
            ))}
          </Animated.View>
        </View>
      </GestureDetector>
      <Text style={styles.unit}>{label}</Text>
    </View>
  );
}

// compact: narrower columns, so two wheels fit side by side (the clip player's edit panel)
// onTouchActive(true/false): a finger is down anywhere on the wheel's box / lifted. Screens
// turn off their page scrolling meanwhile, so the box only ever spins the digits.
export default function TimeWheel({ value, max, onChange, compact = false, onTouchActive }) {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const showHours = max >= 3600;

  const h = Math.floor(value / 3600);
  const m = Math.floor((value % 3600) / 60);
  const s = Math.floor(value % 60);

  const hourCount = Math.floor(max / 3600) + 1;
  const minuteCount = showHours ? 60 : Math.floor(max / 60) + 1;

  const colon = (
    <Text style={[styles.colon, compact && styles.colonCompact, { color: colors.textMuted }]}>:</Text>
  );

  return (
    <View
      style={[styles.wheel, compact && styles.wheelCompact]}
      onTouchStart={onTouchActive ? () => onTouchActive(true) : undefined}
      onTouchEnd={onTouchActive ? () => onTouchActive(false) : undefined}
      onTouchCancel={onTouchActive ? () => onTouchActive(false) : undefined}
    >
      {/* band behind the middle row */}
      <View pointerEvents="none" style={[styles.band, compact && styles.bandCompact]} />
      {showHours && (
        <>
          <WheelColumn compact={compact} count={hourCount} value={h} label="hr" onChange={(v) => onChange(v * 3600 + m * 60 + s)} />
          {colon}
        </>
      )}
      <WheelColumn compact={compact} count={minuteCount} value={m} label="min" onChange={(v) => onChange(h * 3600 + v * 60 + s)} />
      {colon}
      <WheelColumn compact={compact} count={60} value={s} label="sec" onChange={(v) => onChange(h * 3600 + m * 60 + v)} />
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
    top: 6 + CENTER,
    height: ITEM_H,
    borderRadius: 8,
    backgroundColor: c.isDark ? 'rgba(255,255,255,0.08)' : 'rgba(51,73,142,0.10)',
  },
  column: { width: 72, alignItems: 'center' },
  window: { height: ITEM_H * VISIBLE, width: '100%', overflow: 'hidden' },
  item: { height: ITEM_H, alignItems: 'center', justifyContent: 'center' },
  itemText: { fontSize: 22, fontWeight: '600', color: c.text, fontVariant: ['tabular-nums'] },
  unit: { fontSize: 11, color: c.textMuted, marginTop: 2, fontWeight: '600' },
  colon: { fontSize: 22, fontWeight: '700', lineHeight: ITEM_H, marginTop: CENTER },
  // compact
  wheelCompact: { paddingHorizontal: 2 },
  bandCompact: { left: 4, right: 4 },
  columnCompact: { width: 38 },
  itemTextCompact: { fontSize: 19 },
  colonCompact: { fontSize: 18 },
});
