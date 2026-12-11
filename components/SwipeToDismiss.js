// components/SwipeToDismiss.js
// Swipe a card left to dismiss it, like the swipe actions in Apple Music / Mail:
//  - a gentle swipe stops partway and shows a Dismiss button, which stays until it's tapped,
//    the card is swiped back, or another card is opened
//  - a long or fast swipe dismisses straight away: the colour fills the row as the card slides off
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  runOnJS,
  Easing,
} from 'react-native-reanimated';
import { savedTap } from '../services/haptics';

export const DISMISS_COLOR = '#5b5bd6'; // purplish blue
const BUTTON_W = 96; // how far a gentle swipe opens
const FULL_PART = 0.5; // past half the card's width, letting go dismisses
const FAST = 1100; // px/s: a quick flick left dismisses too
const SPRING = { damping: 22, stiffness: 240, mass: 0.8 };

export default function SwipeToDismiss({ open, onOpen, onClose, onDismiss, radius = 12, children }) {
  const tx = useSharedValue(0);
  const start = useSharedValue(0);
  const width = useSharedValue(0);
  const pastFull = useSharedValue(false);
  const [busy, setBusy] = useState(false);

  // another card opened (or the screen asked to close this one): slide back
  useEffect(() => {
    if (!open && tx.value !== 0 && !busy) tx.value = withSpring(0, SPRING);
  }, [open, busy, tx]);

  const finish = () => {
    setBusy(true);
    onDismiss?.().then?.((ok) => {
      if (ok === false) {
        tx.value = withSpring(0, SPRING);
        setBusy(false);
      }
    });
  };

  const dismissNow = () => {
    savedTap();
    tx.value = withTiming(-width.value, { duration: 200, easing: Easing.out(Easing.quad) }, (done) => {
      if (done) runOnJS(finish)();
    });
  };

  const pan = Gesture.Pan()
    .activeOffsetX([-12, 12])
    .failOffsetY([-10, 10])
    .enabled(!busy)
    .onBegin(() => {
      start.value = tx.value;
    })
    .onUpdate((e) => {
      const next = Math.min(0, start.value + e.translationX);
      tx.value = Math.max(next, -width.value);
      const beyond = -tx.value > width.value * FULL_PART;
      if (beyond !== pastFull.value) {
        pastFull.value = beyond;
        runOnJS(savedTap)(); // a little bump when crossing into "dismiss"
      }
    })
    .onEnd((e) => {
      const full = -tx.value > width.value * FULL_PART || (e.velocityX < -FAST && -tx.value > 40);
      pastFull.value = false;
      if (full) {
        tx.value = withTiming(-width.value, { duration: 180, easing: Easing.out(Easing.quad) }, (done) => {
          if (done) runOnJS(finish)();
        });
      } else if (-tx.value > BUTTON_W / 2 || e.velocityX < -300) {
        tx.value = withSpring(-BUTTON_W, SPRING);
        runOnJS(onOpen)();
      } else {
        tx.value = withSpring(0, SPRING);
        runOnJS(onClose)();
      }
    });

  const cardStyle = useAnimatedStyle(() => ({ transform: [{ translateX: tx.value }] }));
  // hidden while the card is at rest, so no colour peeks round its corners
  const underStyle = useAnimatedStyle(() => ({ opacity: tx.value < -0.5 ? 1 : 0 }));
  // the icon sits in the button, then follows the card's edge when it's pulled further
  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: Math.min(0, tx.value + BUTTON_W) }],
  }));

  return (
    <View onLayout={(e) => (width.value = e.nativeEvent.layout.width)}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.under, { borderRadius: radius }, underStyle]}>
        <Animated.View style={[styles.button, iconStyle]}>
          <TouchableOpacity
            style={styles.buttonInner}
            activeOpacity={0.8}
            onPress={dismissNow}
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
          >
            <Ionicons name="eye-off-outline" size={22} color="#fff" />
            <Text style={styles.text}>Dismiss</Text>
          </TouchableOpacity>
        </Animated.View>
      </Animated.View>

      <GestureDetector gesture={pan}>
        <Animated.View style={cardStyle}>{children}</Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  under: {
    backgroundColor: DISMISS_COLOR,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  button: { width: BUTTON_W, height: '100%' },
  buttonInner: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  text: { color: '#fff', fontWeight: '700', fontSize: 13, marginTop: 3 },
});
