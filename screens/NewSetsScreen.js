import React, { useCallback, useState, useMemo, useRef, useEffect } from 'react';
import { useTheme, useThemedStyles } from '../context/ThemeContext';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  Image,
  TouchableOpacity,
  ActivityIndicator,
  Animated,
  Easing,
  LayoutAnimation,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Swipeable } from 'react-native-gesture-handler';
import { useAppContext } from '../AppContext';
import { useClipPlayback } from '../context/ClipPlaybackContext';
import { openYouTubeAt } from '../utils/openYouTubeAt';
import ProfileButton from '../components/ProfileButton';
import { Toast, useToast } from '../components/Toast';
import useTabBarSpace from '../utils/useTabBarSpace';
import { savedTap } from '../services/haptics';
import { buildClipNavParams } from '../services/djLibraryService';

import {
  sortSetsByNewest,
  formatPostedDate,
  keyForSet,
  refreshNewSetsFlow,
  isSetSaved,
} from '../services/newSetsService';

const setIdOf = (item) => item?.videoId ?? item?.id ?? null;

function runAnim(anim) {
  return new Promise((resolve) => anim.start(() => resolve()));
}

// One New Sets card: a plus on the right saves it (with a little pop), and tapping the card
// opens View in YouTube / Create a clip / Dismiss.
function NewSetCard({ item, saved, expanded, onToggle, onSave, onViewYouTube, onCreateClip, onDismiss }) {
  const styles = useThemedStyles(makeStyles);

  // plus button animation
  const [saving, setSaving] = useState(false); // the save animation is playing
  const [showCheck, setShowCheck] = useState(false); // the plus has turned into a tick
  const plusScale = useRef(new Animated.Value(1)).current;
  const plusTurn = useRef(new Animated.Value(0)).current;
  const plusOpacity = useRef(new Animated.Value(1)).current;
  const ring = useRef(new Animated.Value(0)).current;

  // the options arrow fading in once the plus is gone
  const hint = useRef(new Animated.Value(saved ? 1 : 0)).current;
  const justSaved = useRef(false);

  // card leaving after Dismiss
  const leave = useRef(new Animated.Value(1)).current;
  const [leaving, setLeaving] = useState(false);

  // options panel (same as Saved Sets)
  const open = useRef(new Animated.Value(expanded ? 1 : 0)).current;
  const [contentHeight, setContentHeight] = useState(0);

  useEffect(() => {
    Animated.timing(open, {
      toValue: expanded ? 1 : 0,
      duration: expanded ? 260 : 200,
      easing: expanded ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [expanded, open]);

  // saved or unsaved from somewhere else (e.g. removed in Library): show the right state
  useEffect(() => {
    if (saving) return;
    if (saved) {
      if (!justSaved.current) hint.setValue(1);
    } else {
      justSaved.current = false;
      hint.setValue(0);
      plusScale.setValue(1);
      plusTurn.setValue(0);
      plusOpacity.setValue(1);
      ring.setValue(0);
      setShowCheck(false);
    }
  }, [saved, saving, hint, plusScale, plusTurn, plusOpacity, ring]);

  const onPlus = async () => {
    if (saving || saved) return;
    setSaving(true);
    justSaved.current = true;
    savedTap();

    const savePromise = onSave().then(
      () => true,
      () => false
    );

    // 1) the plus grows and turns a quarter, a ring bursts out behind it
    ring.setValue(0);
    Animated.timing(ring, {
      toValue: 1,
      duration: 520,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
    await runAnim(
      Animated.parallel([
        Animated.timing(plusScale, {
          toValue: 1.25,
          duration: 150,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(plusTurn, {
          toValue: 1,
          duration: 150,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
      ])
    );

    // 2) it becomes a tick and settles with a bounce
    setShowCheck(true);
    await runAnim(
      Animated.spring(plusScale, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true })
    );
    await new Promise((r) => setTimeout(r, 220));

    // 3) the tick shrinks away
    await runAnim(
      Animated.parallel([
        Animated.timing(plusScale, {
          toValue: 0,
          duration: 180,
          easing: Easing.in(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(plusOpacity, { toValue: 0, duration: 180, useNativeDriver: true }),
      ])
    );

    const ok = await savePromise;
    if (ok) {
      // 4) the options arrow pops in where the plus was
      Animated.timing(hint, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else {
      justSaved.current = false;
      plusScale.setValue(1);
      plusTurn.setValue(0);
      plusOpacity.setValue(1);
      setShowCheck(false);
    }
    setSaving(false);
  };

  const swipeRef = useRef(null);

  const onDismissPress = async () => {
    if (leaving) return;
    setLeaving(true);
    await runAnim(
      Animated.timing(leave, {
        toValue: 0,
        duration: 220,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      })
    );
    const ok = await onDismiss();
    if (!ok) {
      swipeRef.current?.close();
      leave.setValue(1);
      setLeaving(false);
    }
  };

  // swiping the card left shows a red Dismiss; letting go past it dismisses the set
  const renderDismissAction = () => (
    <View style={styles.swipeDismiss}>
      <Ionicons name="eye-off-outline" size={22} color="#fff" />
      <Text style={styles.swipeDismissText}>Dismiss</Text>
    </View>
  );

  const showPlus = !saved || saving;
  const showHint = saved && !saving;

  const turn = plusTurn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '90deg'] });
  const ringScale = ring.interpolate({ inputRange: [0, 1], outputRange: [1, 2.3] });
  const ringOpacity = ring.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.45, 0] });
  const hintPop = hint.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] });
  // points down when the options are closed, flips up when they're open
  const chevronTurn = open.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] });

  const height = open.interpolate({ inputRange: [0, 1], outputRange: [0, contentHeight] });
  const panelOpacity = open;
  const panelShift = open.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] });

  const leaveScale = leave.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] });

  const options = (live) => (
    <View style={styles.dropdown}>
      <TouchableOpacity
        style={styles.actionBtn}
        onPress={live ? onViewYouTube : undefined}
        activeOpacity={0.85}
      >
        <Text style={styles.actionText}>View in YouTube</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.actionBtn, styles.actionPrimary]}
        onPress={live ? onCreateClip : undefined}
        activeOpacity={0.85}
      >
        <Text style={[styles.actionText, styles.actionPrimaryText]}>Create a clip</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.actionBtn, styles.actionDismiss]}
        onPress={live ? onDismissPress : undefined}
        activeOpacity={0.85}
      >
        <Text style={[styles.actionText, styles.actionDismissText]}>Dismiss</Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <Animated.View
      style={[styles.cardWrap, { opacity: leave, transform: [{ scale: leaveScale }] }]}
      pointerEvents={leaving ? 'none' : 'auto'}
    >
    <Swipeable
      ref={swipeRef}
      renderRightActions={renderDismissAction}
      overshootRight={false}
      rightThreshold={90}
      friction={1.5}
      onSwipeableOpen={() => {
        savedTap();
        onDismissPress();
      }}
    >
    <View style={styles.card}>
      <TouchableOpacity style={styles.row} activeOpacity={0.85} onPress={onToggle}>
        <Image source={{ uri: item.thumbnail }} style={styles.thumbnail} />

        <View style={styles.info}>
          <Text style={styles.title} numberOfLines={2}>
            {item.title}
          </Text>
          <Text style={styles.meta}>{item.djName}</Text>
          <Text style={styles.meta}>Posted: {formatPostedDate(item.publishDate)}</Text>
        </View>

        {showHint ? (
          <Animated.View
            style={[styles.plusWrap, { opacity: hint, transform: [{ scale: hintPop }] }]}
            accessibilityLabel={expanded ? 'Hide options' : 'Show options'}
          >
            <Animated.View style={{ transform: [{ rotate: chevronTurn }] }}>
              <Ionicons name="chevron-down" size={24} style={styles.chevron} />
            </Animated.View>
          </Animated.View>
        ) : null}

        {showPlus ? (
          <View style={styles.plusWrap}>
            <Animated.View
              pointerEvents="none"
              style={[styles.ring, { opacity: ringOpacity, transform: [{ scale: ringScale }] }]}
            />
            <TouchableOpacity
              onPress={onPlus}
              activeOpacity={0.8}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityRole="button"
              accessibilityLabel="Save to Library"
            >
              <Animated.View
                style={[
                  styles.plusBtn,
                  showCheck && styles.plusBtnDone,
                  { opacity: plusOpacity, transform: [{ scale: plusScale }, { rotate: turn }] },
                ]}
              >
                <Ionicons
                  name={showCheck ? 'checkmark' : 'add'}
                  size={22}
                  color="#fff"
                  style={showCheck ? styles.checkIcon : null}
                />
              </Animated.View>
            </TouchableOpacity>
          </View>
        ) : null}
      </TouchableOpacity>

      {/* measures the options panel so it can open smoothly */}
      <View
        pointerEvents="none"
        style={styles.hiddenMeasure}
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h && h !== contentHeight) setContentHeight(h);
        }}
      >
        {options(false)}
      </View>

      <Animated.View style={{ height, overflow: 'hidden' }}>
        <Animated.View style={{ opacity: panelOpacity, transform: [{ translateY: panelShift }] }}>
          {options(true)}
        </Animated.View>
      </Animated.View>
    </View>
    </Swipeable>
    </Animated.View>
  );
}

function NewSetsScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const {
    newSets,
    newSetsLoading,
    loading,
    trackedDJs,
    refreshNewSets,
    savedSets,
    addSavedSet,
    dismissedSetIds,
    dismissSet,
  } = useAppContext();
  const { colors } = useTheme();
  const playback = useClipPlayback();
  const { toast, showToast } = useToast();

  const [refreshing, setRefreshing] = useState(false);
  const [expandedId, setExpandedId] = useState(null);
  const bottomSpace = useTabBarSpace();

  const sortedSets = useMemo(() => {
    const hidden = new Set(dismissedSetIds || []);
    return sortSetsByNewest(newSets).filter((s) => !hidden.has(setIdOf(s)));
  }, [newSets, dismissedSetIds]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshNewSetsFlow({ trackedDJs, refreshTrackedDJs: refreshNewSets });
    } finally {
      setRefreshing(false);
    }
  }, [trackedDJs, refreshNewSets]);

  const renderSet = ({ item }) => {
    const id = setIdOf(item);
    const saved = isSetSaved(savedSets, item);
    const expanded = !!id && expandedId === id;

    const onViewYouTube = async () => {
      if (!id) return;
      try {
        await openYouTubeAt({ videoId: id, start: 0 });
      } catch (e) {
        console.log('openYouTubeAt failed:', e?.message ?? e);
      }
    };

    const onCreateClip = () => {
      navigation.navigate('Clip', buildClipNavParams({ ...item, videoId: id }));
    };

    const onSave = async () => {
      try {
        await addSavedSet(item);
      } catch (e) {
        console.log('save set failed:', e?.message ?? e);
        showToast("Couldn't save that set. Try again.", 'error');
        throw e;
      }
    };

    const onDismiss = async () => {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setExpandedId((prev) => (prev === id ? null : prev));
      try {
        await dismissSet(item);
        return true;
      } catch (e) {
        console.log('dismiss set failed:', e?.message ?? e);
        showToast("Couldn't dismiss that set. Try again.", 'error');
        return false;
      }
    };

    return (
      <NewSetCard
        item={item}
        saved={saved}
        expanded={expanded}
        onToggle={() => setExpandedId((prev) => (prev === id ? null : id))}
        onSave={onSave}
        onViewYouTube={onViewYouTube}
        onCreateClip={onCreateClip}
        onDismiss={onDismiss}
      />
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerRow}>
        <Text style={styles.header}>New Sets</Text>
        <ProfileButton />
      </View>
      <FlatList
        style={styles.list}
        data={sortedSets}
        keyExtractor={keyForSet}
        renderItem={renderSet}
        extraData={expandedId}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            {loading || newSetsLoading ? (
              <>
                <ActivityIndicator color={colors.primary} />
                <Text style={[styles.empty, styles.checking]}>Checking for new sets…</Text>
              </>
            ) : (
              <Text style={styles.empty}>
                {trackedDJs.length
                  ? 'No new sets in the last 45 days'
                  : 'Follow DJs to see their new sets here'}
              </Text>
            )}
          </View>
        }
        refreshing={refreshing}
        onRefresh={onRefresh}
        contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
        alwaysBounceVertical
        bounces
        overScrollMode="always"
        showsVerticalScrollIndicator={false}
      />
      <Toast toast={toast} atBottom={(playback?.miniRectRef?.current?.y ?? Infinity) < 200} />
    </SafeAreaView>
  );
}

const makeStyles = (c) => ({
  safe: { flex: 1, backgroundColor: c.bg },
  list: { flex: 1 },

  content: {
    flexGrow: 1,
    paddingHorizontal: 20,
  },

  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 20,
    marginBottom: 15,
  },

  header: { fontSize: 24, fontWeight: 'bold', color: c.text },

  cardWrap: { marginBottom: 14 },
  card: {
    backgroundColor: c.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border,
    overflow: 'hidden',
  },

  row: { flexDirection: 'row', alignItems: 'center', padding: 12 },
  thumbnail: { width: 120, height: 67, borderRadius: 8, marginRight: 10 },
  info: { flex: 1 },
  title: { fontSize: 16, fontWeight: '600', color: c.text },
  chevron: { color: c.textSecondary },
  meta: { color: c.textSecondary, fontSize: 14, marginTop: 4 },

  plusWrap: {
    width: 44,
    height: 44,
    marginLeft: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: c.primaryFill,
  },
  plusBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: c.primaryFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plusBtnDone: { backgroundColor: '#34C759' },
  // the tick is drawn upright even though the button turned a quarter
  checkIcon: { transform: [{ rotate: '-90deg' }] },

  swipeDismiss: {
    width: 110,
    marginLeft: 10,
    borderRadius: 12,
    backgroundColor: c.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swipeDismissText: { color: '#fff', fontWeight: '700', fontSize: 13, marginTop: 3 },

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
  actionDismiss: { backgroundColor: 'transparent', borderWidth: 1, borderColor: c.danger },
  actionDismissText: { color: c.danger },

  hiddenMeasure: {
    position: 'absolute',
    left: 0,
    right: 0,
    opacity: 0,
    zIndex: -1,
  },

  emptyWrap: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  empty: { color: c.textMuted },
  checking: { marginTop: 10 },
});

export default NewSetsScreen;
