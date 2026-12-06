// components/ClipMenu.js
// The menu that opens from a clip's ⋯ button. It's drawn inside the screen (not in a Modal)
// and placed to stay off the mini player, which YouTube doesn't allow anything to cover.
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, useThemedStyles } from '../context/ThemeContext';
import { placeMenu } from '../services/clipQueue';

const MENU_WIDTH = 260;
const EDGE = 16; // gap between the menu and the screen edges

// anchor:   the ⋯ button's { top, bottom } on the screen
// obstacle: the mini player's { x, y, width, height }, or null
// items:    [{ key, icon, iconColor?, label, sub?, divider?, danger?, onPress }]
//           danger: red label (e.g. Delete)
//           (divider: draw a line above this item)
export default function ClipMenu({ anchor, obstacle, items, onClose }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { width: screenW } = useWindowDimensions();

  // where this layer sits in the window, since the button and player positions are measured
  // from the window's top-left corner
  const layerRef = useRef(null);
  const [layer, setLayer] = useState(null); // { x, y, height }
  const [contentHeight, setContentHeight] = useState(0);

  const fade = useRef(new Animated.Value(0)).current;
  const ready = !!layer && contentHeight > 0;
  useEffect(() => {
    if (!ready) return;
    Animated.timing(fade, { toValue: 1, duration: 140, useNativeDriver: true }).start();
  }, [ready, fade]);

  // the phone's Back button closes the menu instead of leaving the screen
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  const left = screenW - MENU_WIDTH - EDGE;
  const place = ready
    ? placeMenu({
        anchor: { top: anchor.top - layer.y, bottom: anchor.bottom - layer.y },
        menu: { left, width: MENU_WIDTH, height: contentHeight + 2 }, // + top and bottom border
        area: { top: insets.top + 8, bottom: layer.height - insets.bottom - 8 },
        obstacle: obstacle && { ...obstacle, x: obstacle.x - layer.x, y: obstacle.y - layer.y },
      })
    : { top: 0, maxHeight: undefined };

  const slide = fade.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] });

  return (
    <View
      ref={layerRef}
      collapsable={false}
      style={StyleSheet.absoluteFill}
      onLayout={() =>
        layerRef.current?.measureInWindow((x, y, w, height) => setLayer({ x, y, height }))
      }
    >
      {/* tap anywhere else to close */}
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close menu" />

      <Animated.View
        style={[
          styles.menu,
          { left, top: place.top, maxHeight: place.maxHeight },
          { opacity: fade, transform: [{ translateY: slide }] },
        ]}
      >
        <ScrollView
          bounces={false}
          showsVerticalScrollIndicator={false}
          onContentSizeChange={(w, h) => setContentHeight(h)}
        >
          {items.map((item) => (
            <TouchableOpacity
              key={item.key}
              style={[styles.item, item.divider && styles.itemDivider]}
              activeOpacity={0.6}
              accessibilityRole="button"
              onPress={() => {
                onClose();
                item.onPress();
              }}
            >
              <Ionicons name={item.icon} size={21} color={item.iconColor ?? colors.primary} />
              <View style={styles.itemText}>
                <Text style={[styles.label, item.danger && styles.labelDanger]} numberOfLines={1}>
                  {item.label}
                </Text>
                {!!item.sub && (
                  <Text style={styles.sub} numberOfLines={2}>
                    {item.sub}
                  </Text>
                )}
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </Animated.View>
    </View>
  );
}

const makeStyles = (c) => ({
  menu: {
    position: 'absolute',
    width: MENU_WIDTH,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.card,
    overflow: 'hidden',
    shadowColor: c.shadow,
    shadowOpacity: 0.3,
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 16,
    elevation: 12,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 50,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  itemDivider: { borderTopWidth: 1, borderTopColor: c.border },
  itemText: { flex: 1, marginLeft: 14 },
  label: { color: c.text, fontSize: 16, fontWeight: '600' },
  labelDanger: { color: '#e5484d' },
  sub: { color: c.textSecondary, fontSize: 13, marginTop: 2 },
});
