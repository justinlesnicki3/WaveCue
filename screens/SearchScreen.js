import React, { useState, useRef, useEffect } from 'react';
import { useTheme, useThemedStyles } from '../context/ThemeContext';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  StatusBar,
  ScrollView,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import SubscribeButton from '../components/SubscribeButton';
import ProfileButton from '../components/ProfileButton';
import { useNavigation } from '@react-navigation/native';
import useTabBarSpace from '../utils/useTabBarSpace';
import { useAppContext } from '../AppContext';
import { DJ_DATABASE, EDM_GENRES, GENRE_COLORS } from '../djData';
import DjPicture from '../components/DjPicture';
import { useDjPictures, djPictureSource } from '../services/djPictures';
import { Keyboard, TouchableWithoutFeedback } from 'react-native';

import {
  filterDJs,
  buildDjDetailNavParams,
  subscribeFlow,
  unsubscribeFlow,
} from '../services/searchService';

// A few of each genre's DJs, shown as overlapping pictures on its browse card (DJs with a
// picture first)
const GENRE_FACES = 4;
function genreFaces(genre, pictures) {
  const djs = DJ_DATABASE.filter((dj) => dj.genres?.includes(genre));
  const withPic = djs.filter((dj) => djPictureSource(dj.name, pictures));
  return [...withPic, ...djs.filter((dj) => !withPic.includes(dj))].slice(0, GENRE_FACES);
}

function SearchScreen() {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedGenre, setSelectedGenre] = useState(null);
  const navigation = useNavigation();
  const bottomSpace = useTabBarSpace();
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { addTrackedDJ, trackedDJs, loading, removeTrackedDJ } = useAppContext();
  const pictures = useDjPictures();

  const resultsOpacity = useRef(new Animated.Value(0)).current;
  const resultsTranslate = useRef(new Animated.Value(12)).current;

  const isBrowsing = searchTerm.trim().length === 0 && !selectedGenre;

  useEffect(() => {
    if (isBrowsing) return;

    resultsOpacity.setValue(0);
    resultsTranslate.setValue(12);

    Animated.parallel([
      Animated.timing(resultsOpacity, {
        toValue: 1,
        duration: 250,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.timing(resultsTranslate, {
        toValue: 0,
        duration: 250,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
    ]).start();
  }, [searchTerm, selectedGenre, isBrowsing, resultsOpacity, resultsTranslate]);

  const filteredDJs = filterDJs(DJ_DATABASE, searchTerm, selectedGenre || 'All');

  const handleViewDJ = (djName) => {
    navigation.navigate('DJDetail', buildDjDetailNavParams(djName));
  };

  const handleSelectGenre = (genre) => {
    setSelectedGenre((prev) => (prev === genre ? null : genre));
  };

  const handleBackToBrowse = () => {
    setSelectedGenre(null);
    setSearchTerm('');
    Keyboard.dismiss();
  };

  const renderDJItem = ({ item }) => (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={() => handleViewDJ(item.name)}
      style={styles.card}
    >
      <DjPicture name={item.name} size={72} style={styles.thumbnail} />

      <View style={{ flex: 1 }}>
        <Text style={styles.djName}>{item.name}</Text>

        <SubscribeButton
          djName={item.name}
          style={styles.subscribePill}
          onSubbed={() =>
            subscribeFlow({
              database: DJ_DATABASE,
              djName: item.name,
              addTrackedDJ,
            })
          }
          onUnsubbed={() =>
            unsubscribeFlow({
              djName: item.name,
              removeTrackedDJ,
            })
          }
        />
      </View>
    </TouchableOpacity>
  );

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={{ marginTop: 10, color: colors.textSecondary }}>Loading DJ data...</Text>
      </View>
    );
  }

  return (
    <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
      <View style={styles.screenWrapper}>
        <StatusBar barStyle={colors.isDark ? 'light-content' : 'dark-content'} />

        <View style={styles.header}>
          <View style={styles.titleRow}>
            <Text style={styles.title}>Search DJs</Text>
            <ProfileButton />
          </View>

          <View style={styles.searchBarShadowWrapper}>
            <LinearGradient
              colors={colors.searchGlass}
              style={styles.searchBar}
            >
              <TextInput
                placeholder="Type DJ name..."
                placeholderTextColor={colors.placeholder}
                style={styles.input}
                value={searchTerm}
                onChangeText={setSearchTerm}
                returnKeyType="search"
              />
            </LinearGradient>
          </View>
        </View>

        {isBrowsing ? (
          // -------------------- BROWSE MODE: big genre cards --------------------
          <ScrollView
            contentContainerStyle={[styles.browseContent, { paddingBottom: bottomSpace }]}
            showsVerticalScrollIndicator={false}
          >
            {EDM_GENRES.map((genre) => {
              const active = selectedGenre === genre;
              return (
                <TouchableOpacity
                  key={genre}
                  activeOpacity={0.85}
                  onPress={() => handleSelectGenre(genre)}
                  style={[styles.genreCardWrap, active && styles.genreCardWrapActive]}
                >
                  <LinearGradient
                    colors={GENRE_COLORS[genre] || GENRE_COLORS['Tech House']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.genreCard}
                  >
                    <Text style={styles.genreCardText}>{genre}</Text>
                    <View style={styles.genreFaces}>
                      {genreFaces(genre, pictures).map((dj, i) => (
                        <DjPicture
                          key={dj.id}
                          name={dj.name}
                          size={52}
                          style={[styles.genreFace, i > 0 && styles.genreFaceOverlap]}
                        />
                      ))}
                    </View>
                  </LinearGradient>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        ) : (
          // -------------------- RESULTS MODE: chip row + list --------------------
          <>
            <View style={styles.resultsHeaderRow}>
              <TouchableOpacity onPress={handleBackToBrowse} style={styles.backButton}>
                <Text style={styles.backButtonText}>‹ Genres</Text>
              </TouchableOpacity>
            </View>

            <Animated.FlatList
              data={filteredDJs}
              keyExtractor={(item) => item.id}
              renderItem={renderDJItem}
              contentContainerStyle={{ padding: 20, paddingTop: 10, paddingBottom: bottomSpace }}
              ListEmptyComponent={<Text style={styles.emptyText}>No DJs found</Text>}
              style={{
                flex: 1,
                opacity: resultsOpacity,
                transform: [{ translateY: resultsTranslate }],
              }}
              keyboardShouldPersistTaps="handled"
            />
          </>
        )}
      </View>
    </TouchableWithoutFeedback>
  );
}

const makeStyles = (c) => ({
  screenWrapper: { flex: 1, backgroundColor: c.bgAlt },
  header: { paddingTop: 60, paddingHorizontal: 20, paddingBottom: 16 },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: { fontSize: 28, fontWeight: '700', color: c.text },
  searchBarShadowWrapper: {
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
    borderRadius: 25,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 25,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  input: { flex: 1, fontSize: 16, color: c.text },

  // Browse mode (big cards)
  browseContent: { paddingHorizontal: 20 },
  genreCardWrap: {
    borderRadius: 24,
    marginBottom: 16,
    borderWidth: 3,
    borderColor: 'transparent',
    overflow: 'hidden',
  },
  genreCardWrapActive: {
    borderColor: '#8B5CF6',
  },
  genreCard: {
    height: 130,
    borderRadius: 21,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  genreFaces: { flexDirection: 'row', alignSelf: 'center' },
  genreFace: { borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)' },
  genreFaceOverlap: { marginLeft: -16 },
  genreCardText: {
    flexShrink: 1,
    fontSize: 26,
    fontWeight: '700',
    color: '#fff',
    textShadowColor: 'rgba(0, 0, 0, 0.75)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 6,
  },

  // Results mode (chip row)
  resultsHeaderRow: { paddingHorizontal: 20 },
  backButton: { paddingVertical: 6 },
  backButtonText: { color: c.primary, fontSize: 15, fontWeight: '600' },

  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: c.card,
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  thumbnail: { marginRight: 14 },
  djName: { fontSize: 17, fontWeight: '600', color: c.text },
  emptyText: { textAlign: 'center', marginTop: 40, color: c.textMuted, fontSize: 16 },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: c.bgAlt,
  },
  subscribePill: { marginTop: 6, alignSelf: 'flex-start' },
});

export default SearchScreen;