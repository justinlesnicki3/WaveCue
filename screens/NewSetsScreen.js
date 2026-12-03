import React, { useCallback, useState, useMemo } from 'react';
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
} from 'react-native';
import { useAppContext } from '../AppContext';
import { openYouTubeAt } from '../utils/openYouTubeAt';
import ProfileButton from '../components/ProfileButton';
import useTabBarSpace from '../utils/useTabBarSpace';

import {
  sortSetsByNewest,
  formatPostedDate,
  keyForSet,
  refreshNewSetsFlow,
  isSetSaved,
  saveSetFlow,
} from '../services/newSetsService';

function NewSetsScreen() {
  const styles = useThemedStyles(makeStyles);
  const {
    newSets,
    newSetsLoading,
    loading,
    trackedDJs,
    refreshNewSets,
    savedSets,
    addSavedSet,
    removeSavedSet,
  } = useAppContext();
  const { colors } = useTheme();

  const [refreshing, setRefreshing] = useState(false);
  const bottomSpace = useTabBarSpace();

  const sortedSets = useMemo(() => sortSetsByNewest(newSets), [newSets]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshNewSetsFlow({ trackedDJs, refreshTrackedDJs: refreshNewSets });
    } finally {
      setRefreshing(false);
    }
  }, [trackedDJs, refreshNewSets]);

  const renderSet = ({ item }) => {
    const saved = isSetSaved(savedSets, item);

    const onOpen = async () => {
      const videoId = item?.videoId ?? item?.id;
      if (!videoId) return;

      try {
        await openYouTubeAt({ videoId, start: 0 });
      } catch (e) {
        console.log('openYouTubeAt failed:', e?.message ?? e);
      }
    };

    const onToggleSave = () => {
      saveSetFlow({
        setItem: item,
        isSaved: saved,
        addSavedSet,
        removeSavedSet,
      });
    };

    return (
      <View style={styles.card}>
        <TouchableOpacity style={styles.row} activeOpacity={0.85} onPress={onOpen}>
          <Image source={{ uri: item.thumbnail }} style={styles.thumbnail} />

          <View style={styles.info}>
            <Text style={styles.title} numberOfLines={2}>
              {item.title}
            </Text>
            <Text style={styles.meta}>{item.djName}</Text>
            <Text style={styles.meta}>Posted: {formatPostedDate(item.publishDate)}</Text>
          </View>
        </TouchableOpacity>

        <View style={styles.actions}>
          <TouchableOpacity
            onPress={(e) => {
              e.stopPropagation?.();
              onToggleSave();
            }}
            style={[styles.saveBtn, saved && styles.saveBtnSaved]}
            activeOpacity={0.85}
          >
            <Text style={[styles.saveText, saved && styles.saveTextSaved]}>
              {saved ? 'Saved' : 'Save for later'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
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

  card: {
    marginBottom: 14,
    backgroundColor: c.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border,
    overflow: 'hidden',
  },

  row: { flexDirection: 'row', padding: 12 },
  thumbnail: { width: 120, height: 67, borderRadius: 8, marginRight: 10 },
  info: { flex: 1 },
  title: { fontSize: 16, fontWeight: '600', color: c.text },
  meta: { color: c.textSecondary, fontSize: 14, marginTop: 4 },

  actions: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    paddingTop: 0,
    alignItems: 'flex-start',
  },

  saveBtn: {
    backgroundColor: c.primaryFill,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  saveBtnSaved: {
    backgroundColor: c.primarySoft,
    borderWidth: 1,
    borderColor: c.primary,
  },
  saveText: { color: '#fff', fontWeight: '700' },
  saveTextSaved: { color: c.primary },

  emptyWrap: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  empty: { color: c.textMuted },
  checking: { marginTop: 10 },
});

export default NewSetsScreen;
