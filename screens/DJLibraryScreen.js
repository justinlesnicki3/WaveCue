import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useTheme, useThemedStyles } from '../context/ThemeContext';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  Image,
  View,
  Animated,
  Easing,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppContext } from '../AppContext';
import { openYouTubeAt } from '../utils/openYouTubeAt';
import SubPageHeader from '../components/SubPageHeader';
import { recordPlayed } from '../services/recentlyPlayed';
import useTabBarSpace from '../utils/useTabBarSpace';

import {
  buildClipNavParams,
  removeSavedSetById,
  keyForSavedSet,
  toggleExpandedId,
  isExpanded,
  buildYouTubeVideoId,
} from '../services/djLibraryService';

function LibraryRow({ item, expanded, onToggle, onRemove, onViewYouTube, onCreateClip }) {
  const styles = useThemedStyles(makeStyles);
  const anim = useRef(new Animated.Value(expanded ? 1 : 0)).current;
  const [contentHeight, setContentHeight] = useState(0);

  useEffect(() => {
    Animated.timing(anim, {
      toValue: expanded ? 1 : 0,
      duration: expanded ? 260 : 200,
      easing: expanded ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [expanded, anim]);

  const height = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, contentHeight],
  });

  const opacity = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  });

  const translateY = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [-6, 0],
  });

  // points down when the options are closed, flips up when they're open
  const chevronTurn = anim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '180deg'],
  });

  return (
    <View style={styles.cardWrap}>
      <TouchableOpacity activeOpacity={0.85} style={styles.item} onPress={onToggle}>
        <Image source={{ uri: item.thumbnail }} style={styles.thumbnail} />

        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={2}>
            {item.title}
          </Text>

          <View style={styles.rowMeta}>
            <TouchableOpacity
              style={styles.removeButton}
              activeOpacity={0.85}
              onPress={onRemove}
            >
              <Text style={styles.removeButtonText}>Remove</Text>
            </TouchableOpacity>
          </View>
        </View>

        <Animated.View
          style={[styles.chevronWrap, { transform: [{ rotate: chevronTurn }] }]}
          accessibilityLabel={expanded ? 'Hide options' : 'Show options'}
        >
          <Ionicons name="chevron-down" size={24} style={styles.chevron} />
        </Animated.View>
      </TouchableOpacity>

      <View
        pointerEvents="none"
        style={styles.hiddenMeasure}
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h && h !== contentHeight) setContentHeight(h);
        }}
      >
        <View style={styles.dropdown}>
          <TouchableOpacity style={styles.actionBtn}>
            <Text style={styles.actionText}>View in YouTube</Text>
          </TouchableOpacity>

          <TouchableOpacity style={[styles.actionBtn, styles.actionPrimary]}>
            <Text style={[styles.actionText, styles.actionPrimaryText]}>Create a clip</Text>
          </TouchableOpacity>
        </View>
      </View>

      <Animated.View style={{ height, overflow: 'hidden' }}>
        <Animated.View style={{ opacity, transform: [{ translateY }] }}>
          <View style={styles.dropdown}>
            <TouchableOpacity style={styles.actionBtn} onPress={onViewYouTube} activeOpacity={0.85}>
              <Text style={styles.actionText}>View in YouTube</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.actionBtn, styles.actionPrimary]}
              onPress={onCreateClip}
              activeOpacity={0.85}
            >
              <Text style={[styles.actionText, styles.actionPrimaryText]}>Create a clip</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

function DJLibraryScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const { savedSets, removeSavedSet } = useAppContext();
  const [expandedId, setExpandedId] = useState(null);
  const bottomSpace = useTabBarSpace();

  const onToggleRow = useCallback((item) => {
    setExpandedId((prev) => toggleExpandedId(prev, item));
  }, []);

  const renderItem = ({ item }) => {
    const expanded = isExpanded(expandedId, item);

    const onRemove = (e) => {
      e?.stopPropagation?.();
      removeSavedSetById(removeSavedSet, item.id);
    };

    const onViewYouTube = async () => {
      const videoId = buildYouTubeVideoId(item);
      if (!videoId) return;
      recordPlayed({ kind: 'set', videoId, title: item.title ?? '', djName: item.djName ?? null });

      try {
        await openYouTubeAt({ videoId, start: 0 });
      } catch (e) {
        console.log('openYouTubeAt failed:', e?.message ?? e);
      }
    };

    const onCreateClip = () => {
      navigation.navigate('Clip', buildClipNavParams(item));
    };

    return (
      <LibraryRow
        item={item}
        expanded={expanded}
        onToggle={() => onToggleRow(item)}
        onRemove={onRemove}
        onViewYouTube={onViewYouTube}
        onCreateClip={onCreateClip}
      />
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <SubPageHeader title="Saved Sets" />
      <FlatList
        data={savedSets}
        keyExtractor={keyForSavedSet}
        renderItem={renderItem}
        ListEmptyComponent={<Text style={styles.empty}>No DJ sets saved yet.</Text>}
        contentContainerStyle={{ paddingBottom: bottomSpace }}
        showsVerticalScrollIndicator={false}
      />
    </SafeAreaView>
  );
}

const makeStyles = (c) => ({
  container: { flex: 1, padding: 20, paddingBottom: 0, backgroundColor: c.bg },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 15,
  },
  header: { fontSize: 24, fontWeight: 'bold', color: c.text },

  cardWrap: {
    marginBottom: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.card,
    overflow: 'hidden',
  },

  item: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
  },

  thumbnail: {
    width: 120,
    height: 67,
    marginRight: 10,
    borderRadius: 6,
    backgroundColor: '#000',
  },

  title: { fontSize: 16, fontWeight: '500', color: c.text },

  rowMeta: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  chevronWrap: { width: 34, alignItems: 'center', justifyContent: 'center', marginLeft: 6 },
  chevron: { color: c.textSecondary },

  removeButton: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    backgroundColor: c.danger,
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  removeButtonText: { color: '#fff', fontSize: 13, fontWeight: '600' },

  dropdown: {
    borderTopWidth: 1,
    borderTopColor: c.border,
    padding: 10,
    gap: 8,
  },

  actionBtn: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: c.cardAlt,
  },
  actionText: { fontWeight: '700', color: c.text },

  actionPrimary: { backgroundColor: c.primaryFill },
  actionPrimaryText: { color: '#fff' },

  hiddenMeasure: {
    position: 'absolute',
    left: 0,
    right: 0,
    opacity: 0,
    zIndex: -1,
  },

  empty: { textAlign: 'center', marginTop: 50, color: c.textMuted },
});

export default DJLibraryScreen;
