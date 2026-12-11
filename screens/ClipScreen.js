import React, { useState, useRef, useEffect } from 'react';
import { useTheme, useThemedStyles } from '../context/ThemeContext';
import { KeyboardAvoidingView, ScrollView } from 'react-native';
import { View, Text, TextInput, StyleSheet, Alert, TouchableOpacity, Animated, Easing, Image, Platform } from 'react-native';
import { useRoute, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useAppContext } from '../AppContext';
import { Keyboard } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import PlaylistPickerSheet from '../components/PlaylistPickerSheet';
import TimeWheel from '../components/TimeWheel';
import { fetchVideoDurationSeconds } from '../services/youtube';

import {
  validateClipInputs,
  buildLeak,
  saveLeakFlow,
  formatClipTime,
} from '../services/clipService'; // services for clip creation
import { recordPlayed } from '../services/recentlyPlayed';

//navigation hooks

const DEFAULT_CLIP_SECONDS = 30; // End starts this far after Start
const FALLBACK_MAX_SECONDS = 6 * 3600; // if the set's length can't be looked up

function ClipScreen() {
  const route = useRoute();
  const navigation = useNavigation();
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const scrollRef = useRef(null);
  const { title, videoId } = route.params; //extract dj set info passed from search results

  const { addLeak, playlists, addClipToPlaylist } = useAppContext(); //gloabal state access, allow updating playlists across entrie app

  // local state form inputs for creating a clip from this dj set
  // clip times in seconds, picked on scroll wheels (no typing, so they're always valid)
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(DEFAULT_CLIP_SECONDS);
  // length of the whole set; until it's known (or if it can't be fetched) allow up to 6 hours
  const [setLength, setSetLength] = useState(null);
  const maxTime = setLength || FALLBACK_MAX_SECONDS;
  const [clipTitle, setClipTitle] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [showPlaylistSheet, setShowPlaylistSheet] = useState(false);
  // finger on a time wheel: the page doesn't scroll (only the digits do)
  const [wheelTouched, setWheelTouched] = useState(false);

  //control smooth fade in/fade out animations
  const formOpacity = useRef(new Animated.Value(0)).current;
  const formTranslate = useRef(new Animated.Value(-20)).current;


  // Library's "Recently Played" shows sets opened here
  useEffect(() => {
    if (videoId) recordPlayed({ kind: 'set', videoId, title: title ?? '' });
  }, [videoId]);

  useEffect(() => {
    let alive = true;
    fetchVideoDurationSeconds(videoId)
      .then((sec) => {
        if (!alive || !(sec > 0)) return;
        setSetLength(sec);
        setStart((s) => Math.min(s, sec - 1));
        setEnd((e) => Math.min(e, sec));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [videoId]);

  // Start can be anything before the end of the set. If it moves past End, End follows.
  const changeStart = (sec) => {
    const s = Math.max(0, Math.min(sec, maxTime - 1));
    setStart(s);
    setEnd((e) => (e > s ? e : Math.min(maxTime, s + DEFAULT_CLIP_SECONDS)));
  };
  // End is always at least a second after Start and no later than the end of the set
  const changeEnd = (sec) => setEnd(Math.max(start + 1, Math.min(sec, maxTime)));

  //animation function that smoothly reveals the clip creation form
  const animateFormIn = () => {
    setShowForm(true);
    // bring the form up into view (the thumbnail can scroll off the top)
    setTimeout(() => scrollRef.current?.scrollTo({ y: 230, animated: true }), 120);
    Animated.parallel([
      Animated.timing(formOpacity, {
        toValue: 1,
        duration: 300,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.timing(formTranslate, {
        toValue: 0,
        duration: 300,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
    ]).start();
  };

  const animateFormOut = () => {
    Animated.parallel([
      Animated.timing(formOpacity, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }),
      Animated.timing(formTranslate, {
        toValue: -20,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setShowForm(false);
      setStart(0);
      setEnd(Math.min(maxTime, DEFAULT_CLIP_SECONDS));
      setClipTitle('');
    });
  };

  // "Save to Playlist": validate the clip first, then let the user pick (or create) a playlist
  const handleOpenPlaylistSheet = () => {
    const validation = validateClipInputs({ start, end, clipTitle });
    if (!validation.ok) {
      Alert.alert('Error', validation.message);
      return;
    }
    Keyboard.dismiss();
    setShowPlaylistSheet(true);
  };

  // called by the sheet with the chosen (or newly named) playlist
  const handleSaveToPlaylist = async (playlistName) => {
    const leak = buildLeak({
      videoId,
      start,
      end,
      clipTitle,
      djSetTitle: title,
    });

    try {
      await saveLeakFlow({
        leak,
        playlistName,
        addLeak,
        addClipToPlaylist,
      });

      setShowPlaylistSheet(false);
      Alert.alert('Saved', `Clip saved to "${playlistName}"`);
      navigation.goBack();
    } catch (e) {
      Alert.alert('Error', e?.message ?? 'Failed to save clip');
    }
  };



  //Main render, build UI
  return (
  <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
    <View style={styles.headerRow}>
      <TouchableOpacity
        onPress={() => navigation.goBack()}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <Ionicons name="chevron-back" size={26} color={colors.text} />
      </TouchableOpacity>
    </View>
    {/*Prevents keyboard from covering input fields */}
    <KeyboardAvoidingView
      style={{ flex: 1 }}

      // iOS: pad the page above the keyboard. Android resizes the screen for the keyboard by
      // itself ('height' there left a gap under the buttons after the keyboard closed)
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0} // tweak if needed
    >
      {/*Allows scrolling when content exceeds height*/}
      {/* tapping an empty spot or dragging the page puts the keyboard away. The time wheels
          catch up/down drags, so the page scrolls from the parts around them; Save / Cancel
          are pinned below the page so they're always reachable. */}
      <ScrollView
        scrollEnabled={!wheelTouched}
        ref={scrollRef}
        style={styles.container}
        contentContainerStyle={{ paddingBottom: 24 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        showsVerticalScrollIndicator={false}
      >
        {/*Display name of the dj set*/}
        <Text style={styles.title}>{title}</Text>

        {/*preview image of the dj set video, using YouTube thumbnail API*/}
        <Image
          source={{ uri: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg` }}
          style={styles.thumbnail}
        />

        {/*create make clip button when form is hidden*/}
        {!showForm && (
          <TouchableOpacity style={styles.makeClipButton} onPress={animateFormIn}>
            <Text style={styles.makeClipText}>+ Make Clip</Text>
          </TouchableOpacity>
        )}
        
        {/*show animated form*/}
        {showForm && (
          <Animated.View
            style={{
              opacity: formOpacity,
              transform: [{ translateY: formTranslate }],
            }}
          >
            {/*clip title input section*/}
            <Text style={styles.label}>Clip Title</Text>
            <TextInput
              style={styles.input}
              placeholderTextColor={colors.placeholder}
              placeholder="Enter song or clip name"
              value={clipTitle}
              onChangeText={setClipTitle}
              returnKeyType="done"
              onSubmitEditing={Keyboard.dismiss}
            />
            
            {/*start / end time wheels*/}
            <View style={styles.timeHeader}>
              <Text style={styles.label}>Start Time</Text>
              <Text style={styles.timeValue}>{formatClipTime(start)}</Text>
            </View>
            <TimeWheel value={start} max={maxTime - 1} onChange={changeStart} onTouchActive={setWheelTouched} />

            <View style={styles.timeHeader}>
              <Text style={styles.label}>End Time</Text>
              <Text style={styles.timeValue}>{formatClipTime(end)}</Text>
            </View>
            <TimeWheel value={end} max={maxTime} onChange={changeEnd} onTouchActive={setWheelTouched} />

            <Text style={styles.timeSummary}>
              Clip length {formatClipTime(end - start)}
              {setLength ? `  ·  Set length ${formatClipTime(setLength)}` : ''}
            </Text>
          </Animated.View>
        )}
      </ScrollView>

      {/* pinned under the page while making a clip, so Save is always on screen
          (above the keyboard too) */}
      {showForm && (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          {/*opens the playlist sheet (or "create a playlist" if none exist yet)*/}
          <TouchableOpacity style={styles.saveButton} onPress={handleOpenPlaylistSheet}>
            <Ionicons name="add-circle-outline" size={20} color="#fff" style={{ marginRight: 8 }} />
            <Text style={styles.saveButtonText}>Save to Playlist</Text>
          </TouchableOpacity>

          {/*cancel button to trigger animations out and reset all form fields*/}
          <TouchableOpacity style={styles.cancelButton} onPress={animateFormOut}>
            <Text style={styles.cancelText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      )}
    </KeyboardAvoidingView>

    <PlaylistPickerSheet
      visible={showPlaylistSheet}
      playlists={playlists}
      onSelect={handleSaveToPlaylist}
      onClose={() => setShowPlaylistSheet(false)}
    />
    </SafeAreaView>
);
}

const makeStyles = (c) => ({
  headerRow: { paddingHorizontal: 20, paddingTop: 10 },
  container: { flex: 1, padding: 20, backgroundColor: c.bg },
  title: { fontSize: 20, fontWeight: 'bold', marginBottom: 10, textAlign: 'center', color: c.text },
  thumbnail: { width: '100%', height: 200, borderRadius: 12, marginBottom: 20 },
  makeClipButton: {
    backgroundColor: c.primaryFill,
    paddingVertical: 12,
    borderRadius: 20,
    alignItems: 'center',
    marginTop: 10,
    marginBottom: 20,
  },
  makeClipText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  label: { fontSize: 14, fontWeight: '600', marginTop: 10, marginBottom: 4, color: c.textSecondary },
  input: { borderColor: c.borderStrong, borderWidth: 1, borderRadius: 6, padding: 10, marginBottom: 10, color: c.text, backgroundColor: c.field },
  footer: { paddingHorizontal: 20, paddingTop: 10, backgroundColor: c.bg, borderTopWidth: 1, borderTopColor: c.border },
  saveButton: { flexDirection: 'row', justifyContent: 'center', backgroundColor: c.primaryFill, paddingVertical: 12, borderRadius: 8, alignItems: 'center' },
  saveButtonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  cancelButton: { paddingVertical: 8, alignItems: 'center', marginTop: 4 },
  cancelText: { color: c.textMuted, fontSize: 15 },
  timeHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 12 },
  timeValue: { fontSize: 14, fontWeight: '700', color: c.text, marginBottom: 4, fontVariant: ['tabular-nums'] },
  timeSummary: { fontSize: 13, color: c.textMuted, textAlign: 'center', marginTop: 12 },
});

export default ClipScreen;
