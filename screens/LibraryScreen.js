import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useTheme, useThemedStyles } from '../context/ThemeContext';
import { useAppContext } from '../AppContext';
import ProfileButton from '../components/ProfileButton';
import useTabBarSpace from '../utils/useTabBarSpace';
import { useRecentlyPlayed, youTubeThumb } from '../services/recentlyPlayed';
import { fetchMySharedClips } from '../services/shareService';
import { formatClipTime } from '../services/clipService';
import { toSecondsMaybe } from '../services/clipPlayerService';

// The Library tab: one place for everything saved (it replaced the old "My Clips" and
// "Library" tabs). Each row opens its own page inside this tab; Recently Played below.
export default function LibraryScreen() {
  const navigation = useNavigation();
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const bottomSpace = useTabBarSpace();
  const { playlists, savedSets } = useAppContext();
  const recent = useRecentlyPlayed();

  // Shared Clips count: asked again each time the tab comes back into view
  const [sharedCount, setSharedCount] = useState(null);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      fetchMySharedClips()
        .then((list) => alive && setSharedCount(list.length))
        .catch(() => alive && setSharedCount(null));
      return () => {
        alive = false;
      };
    }, [])
  );

  const allClipsCount = useMemo(
    () => playlists.reduce((n, p) => n + (p.clips?.length ?? 0), 0),
    [playlists]
  );

  const rows = [
    { key: 'Playlists', label: 'Playlists', icon: 'list', count: playlists.length },
    { key: 'SavedSets', label: 'Saved Sets', icon: 'bookmark-outline', count: savedSets.length },
    { key: 'AllClips', label: 'All Clips', icon: 'cut-outline', count: allClipsCount },
    { key: 'SharedClips', label: 'Shared Clips', icon: 'paper-plane-outline', count: sharedCount },
  ];

  // Recently Played, matched to the clips as they are now: a deleted clip drops out, and a
  // renamed one shows its new name
  const cards = useMemo(() => {
    const out = [];
    for (const item of recent) {
      if (item.kind === 'clip') {
        const playlist = playlists.find((p) => p.clips?.some((c) => c.id === item.clipId));
        const clip = playlist?.clips.find((c) => c.id === item.clipId);
        if (!clip) continue;
        out.push({
          key: item.key,
          videoId: clip.videoId,
          title: clip.title,
          subtitle: playlist.name,
          badge: formatClipTime(toSecondsMaybe(clip.end) - toSecondsMaybe(clip.start)),
          open: () =>
            navigation.navigate('ClipPlayer', {
              clips: playlist.clips,
              startIndex: Math.max(0, playlist.clips.indexOf(clip)),
              playlistName: playlist.name,
            }),
        });
      } else {
        out.push({
          key: item.key,
          videoId: item.videoId,
          title: item.title || 'DJ set',
          subtitle: 'Set',
          badge: 'SET',
          open: () => navigation.navigate('Clip', { title: item.title, videoId: item.videoId }),
        });
      }
      if (out.length === 12) break;
    }
    return out;
  }, [recent, playlists, navigation]);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: bottomSpace }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headerRow}>
          <Text style={styles.header} accessibilityRole="header">
            Library
          </Text>
          <ProfileButton />
        </View>

        <View style={styles.rows}>
          {rows.map((row, i) => (
            <TouchableOpacity
              key={row.key}
              style={styles.row}
              activeOpacity={0.6}
              onPress={() => navigation.navigate(row.key)}
              accessibilityRole="button"
              accessibilityLabel={row.count != null ? `${row.label}, ${row.count}` : row.label}
            >
              <View style={styles.iconTile}>
                <Ionicons name={row.icon} size={20} color={colors.primary} />
              </View>
              <View style={[styles.rowBody, i === rows.length - 1 && styles.rowBodyLast]}>
                <Text style={styles.rowLabel}>{row.label}</Text>
                <View style={styles.rowRight}>
                  {row.count != null && <Text style={styles.rowCount}>{row.count}</Text>}
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </View>
              </View>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.sectionTitle} accessibilityRole="header">
          Recently Played
        </Text>
        {cards.length === 0 ? (
          <Text style={styles.emptyRecent}>Clips you play and sets you open will show up here.</Text>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.cardsRow}
            style={styles.cardsScroller}
          >
            {cards.map((card) => (
              <TouchableOpacity
                key={card.key}
                style={styles.card}
                activeOpacity={0.8}
                onPress={card.open}
                accessibilityRole="button"
                accessibilityLabel={`${card.title}, ${card.subtitle}`}
              >
                <View style={styles.thumbWrap}>
                  <Image source={{ uri: youTubeThumb(card.videoId) }} style={styles.thumb} />
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{card.badge}</Text>
                  </View>
                </View>
                <Text style={styles.cardTitle} numberOfLines={2}>
                  {card.title}
                </Text>
                <Text style={styles.cardSub} numberOfLines={1}>
                  {card.subtitle}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const CARD_W = 150;

const makeStyles = (c) => ({
  container: { flex: 1, backgroundColor: c.bg },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
    marginBottom: 8,
  },
  header: { fontSize: 34, fontWeight: '800', color: c.text, letterSpacing: -0.5 },
  rows: { paddingHorizontal: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 60 },
  iconTile: {
    width: 34,
    height: 34,
    borderRadius: 9,
    backgroundColor: c.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBody: {
    flex: 1,
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: c.border,
  },
  rowBodyLast: { borderBottomWidth: 0 },
  rowLabel: { fontSize: 18, fontWeight: '500', color: c.text },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowCount: { fontSize: 16, color: c.textSecondary },
  sectionTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: c.text,
    paddingHorizontal: 20,
    marginTop: 28,
    marginBottom: 12,
  },
  emptyRecent: { paddingHorizontal: 20, color: c.textMuted, fontSize: 14 },
  cardsScroller: { flexGrow: 0 },
  cardsRow: { paddingHorizontal: 20, gap: 12 },
  card: { width: CARD_W },
  thumbWrap: {
    width: CARD_W,
    height: Math.round((CARD_W * 9) / 16),
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: c.cardAlt,
  },
  thumb: { width: '100%', height: '100%' },
  badge: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    backgroundColor: 'rgba(0,0,0,0.65)',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  cardTitle: { marginTop: 6, fontSize: 13, fontWeight: '600', lineHeight: 17, color: c.text },
  cardSub: { marginTop: 2, fontSize: 12, color: c.textSecondary },
});
