// components/Toast.js
// A short message that shows for a moment, then goes away ("Playing next").
// Usage:
//   const { toast, showToast } = useToast();
//   showToast('Playing next');
//   ...
//   <Toast toast={toast} atBottom={...} />   (last child of the screen's root view)
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useThemedStyles } from '../context/ThemeContext';

const SHOW_MS = 2200;

export function useToast() {
  const [toast, setToast] = useState(null); // { id, text }
  const timer = useRef(null);
  const nextId = useRef(1);

  // kind: 'error' shows a warning icon instead of the tick
  const showToast = useCallback((text, kind) => {
    clearTimeout(timer.current);
    setToast({ id: nextId.current++, text, kind });
    timer.current = setTimeout(() => setToast(null), SHOW_MS);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);
  return { toast, showToast };
}

// atBottom: show it at the bottom of the screen (when the mini player is at the top)
export function Toast({ toast, atBottom = false }) {
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const fade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!toast) return;
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: 160, useNativeDriver: true }).start();
  }, [toast?.id, fade]);

  if (!toast) return null;
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[
        styles.toast,
        atBottom ? { bottom: insets.bottom + 24 } : { top: insets.top + 12 },
        { opacity: fade },
      ]}
    >
      <Ionicons
        name={toast.kind === 'error' ? 'alert-circle' : 'checkmark-circle'}
        size={18} color="#fff" />
      <Text style={styles.text} numberOfLines={2}>
        {toast.text}
      </Text>
    </Animated.View>
  );
}

const makeStyles = (c) => ({
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    maxWidth: '88%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 22,
    backgroundColor: c.primaryFill,
    shadowColor: c.shadow,
    shadowOpacity: 0.25,
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 8,
    elevation: 8,
  },
  text: { color: '#fff', fontSize: 14, fontWeight: '600', flexShrink: 1 },
});
