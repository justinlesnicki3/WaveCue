import React, { useEffect, useState } from 'react';
import { useTheme, useThemedStyles } from '../context/ThemeContext';
import {
  Modal,
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  TouchableWithoutFeedback,
  KeyboardAvoidingView,
  ActivityIndicator,
  StyleSheet,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import PlaylistCover from './PlaylistCover';
import { playlistCoverThumbnails, clipCountLabel } from '../services/myLeaksService';

// Bottom sheet for picking which playlist a clip is saved to.
// Opens straight into "create" mode when the user has no playlists yet.
function PlaylistPickerSheet({ visible, playlists = [], onSelect, onClose }) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const hasPlaylists = playlists.length > 0;

  const [mode, setMode] = useState('list');
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);

  // Reset every time the sheet opens
  useEffect(() => {
    if (visible) {
      setMode(hasPlaylists ? 'list' : 'create');
      setNewName('');
      setSaving(false);
    }
  }, [visible]);

  const choose = async (name) => {
    if (saving) return;
    setSaving(true);
    try {
      await onSelect(name);
    } finally {
      setSaving(false);
    }
  };

  const trimmedName = newName.trim();

  const renderPlaylist = ({ item }) => (
    <TouchableOpacity
      style={styles.row}
      activeOpacity={0.7}
      disabled={saving}
      onPress={() => choose(item.name)}
    >
      <PlaylistCover thumbnails={playlistCoverThumbnails(item.clips)} size={52} />
      <View style={styles.rowText}>
        <Text style={styles.rowTitle} numberOfLines={1}>{item.name}</Text>
        <Text style={styles.rowSub}>{clipCountLabel(item.clips?.length ?? 0)}</Text>
      </View>
      <Ionicons name="add-circle-outline" size={24} color={colors.primary} />
    </TouchableOpacity>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={saving ? undefined : onClose}>
        <View style={styles.backdrop} />
      </TouchableWithoutFeedback>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.sheetWrap}
        pointerEvents="box-none"
      >
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.handle} />

          {mode === 'list' ? (
            <>
              <Text style={styles.heading}>Save to Playlist</Text>

              <TouchableOpacity
                style={styles.row}
                activeOpacity={0.7}
                disabled={saving}
                onPress={() => setMode('create')}
              >
                <View style={styles.newIcon}>
                  <Ionicons name="add" size={28} color={colors.primary} />
                </View>
                <Text style={[styles.rowTitle, styles.rowText, { color: colors.primary }]}>
                  New Playlist
                </Text>
              </TouchableOpacity>

              <FlatList
                data={playlists}
                keyExtractor={(p) => p.id ?? p.name}
                renderItem={renderPlaylist}
                style={styles.list}
                keyboardShouldPersistTaps="handled"
              />
            </>
          ) : (
            <>
              <View style={styles.createHeader}>
                {hasPlaylists && (
                  <TouchableOpacity
                    onPress={() => setMode('list')}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    style={styles.backBtn}
                  >
                    <Ionicons name="chevron-back" size={24} color={colors.text} />
                  </TouchableOpacity>
                )}
                <Text style={styles.heading}>
                  {hasPlaylists ? 'New Playlist' : 'Create your first playlist'}
                </Text>
              </View>

              {!hasPlaylists && (
                <View style={styles.emptyArt}>
                  <Ionicons name="musical-notes" size={40} color={colors.primary} />
                </View>
              )}

              <Text style={styles.createSub}>
                {hasPlaylists
                  ? 'Give it a name and this clip will be saved to it.'
                  : "You don't have any playlists yet. Name one and we'll save this clip to it."}
              </Text>

              <TextInput
                style={styles.input}
                placeholder="e.g. Festival IDs"
                placeholderTextColor={colors.placeholder}
                value={newName}
                onChangeText={setNewName}
                autoFocus
                returnKeyType="done"
                onSubmitEditing={() => trimmedName && choose(trimmedName)}
                editable={!saving}
              />

              <TouchableOpacity
                style={[styles.primaryBtn, (!trimmedName || saving) && styles.primaryBtnDisabled]}
                disabled={!trimmedName || saving}
                onPress={() => choose(trimmedName)}
              >
                {saving ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.primaryBtnText}>Create & Save</Text>
                )}
              </TouchableOpacity>
            </>
          )}

          {saving && mode === 'list' && (
            <View style={styles.savingOverlay}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const makeStyles = (c) => ({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: c.overlay },
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: c.card,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 8,
    maxHeight: '80%',
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 5,
    borderRadius: 3,
    backgroundColor: c.borderStrong,
    marginBottom: 12,
  },
  heading: { fontSize: 20, fontWeight: 'bold', color: c.text, marginBottom: 12 },

  list: { flexGrow: 0 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  rowText: { flex: 1, marginLeft: 12 },
  rowTitle: { fontSize: 16, fontWeight: '600', color: c.text },
  rowSub: { fontSize: 13, color: c.textSecondary, marginTop: 2 },
  newIcon: {
    width: 52,
    height: 52,
    borderRadius: 6,
    backgroundColor: c.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },

  createHeader: { flexDirection: 'row', alignItems: 'flex-start' },
  backBtn: { marginRight: 6, marginTop: 1 },
  emptyArt: {
    alignSelf: 'center',
    width: 88,
    height: 88,
    borderRadius: 12,
    backgroundColor: c.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 8,
  },
  createSub: { fontSize: 14, color: c.textSecondary, marginBottom: 14 },
  input: {
    borderColor: c.borderStrong,
    borderWidth: 1,
    borderRadius: 6,
    padding: 12,
    fontSize: 16,
    color: c.text,
    backgroundColor: c.field,
    marginBottom: 14,
  },
  primaryBtn: {
    backgroundColor: c.primaryFill,
    paddingVertical: 13,
    borderRadius: 8,
    alignItems: 'center',
  },
  primaryBtnDisabled: { opacity: 0.5 },
  primaryBtnText: { color: '#fff', fontSize: 16, fontWeight: '600' },

  savingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: c.isDark ? 'rgba(27,27,34,0.7)' : 'rgba(255,255,255,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
});

export default PlaylistPickerSheet;
