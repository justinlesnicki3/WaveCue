// components/RenameClipModal.js
// "Rename" from a clip's ⋯ menu (playlist screen and clip player): a small box with the
// clip's title in a text field, Cancel and Save. Works the same on iPhone and Android.
import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  KeyboardAvoidingView,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { useTheme, useThemedStyles } from '../context/ThemeContext';

const MAX_LENGTH = 200; // same limit as a shared clip's title

export default function RenameClipModal({ clip, onSave, onClose }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [title, setTitle] = useState(clip?.title ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setTitle(clip?.title ?? '');
    setSaving(false);
  }, [clip?.id, !!clip]); // only when it opens, so typing isn't reset

  const trimmed = title.trim();
  const canSave = !!trimmed && trimmed !== (clip?.title ?? '').trim() && !saving;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      await onSave(trimmed);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={!!clip} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableWithoutFeedback onPress={saving ? undefined : onClose}>
          <View style={StyleSheetAbsolute} />
        </TouchableWithoutFeedback>
        <View style={styles.box}>
          <Text style={styles.heading}>Rename Clip</Text>
          <TextInput
            style={styles.input}
            value={title}
            onChangeText={setTitle}
            placeholder="Clip name"
            placeholderTextColor={colors.placeholder}
            autoFocus
            selectTextOnFocus
            maxLength={MAX_LENGTH}
            returnKeyType="done"
            onSubmitEditing={save}
            editable={!saving}
          />
          <View style={styles.buttons}>
            <TouchableOpacity onPress={onClose} disabled={saving} style={styles.button}>
              <Text style={styles.cancel}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={save} disabled={!canSave} style={styles.button}>
              {saving ? (
                <ActivityIndicator color={colors.primary} />
              ) : (
                <Text style={[styles.save, !canSave && styles.disabled]}>Save</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const StyleSheetAbsolute = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 };

const makeStyles = (c) => ({
  backdrop: { flex: 1, backgroundColor: c.overlay, alignItems: 'center', justifyContent: 'center', padding: 24 },
  box: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: c.card,
    borderRadius: 16,
    padding: 20,
    borderWidth: c.isDark ? 1 : 0,
    borderColor: c.border,
  },
  heading: { fontSize: 17, fontWeight: '700', color: c.text, textAlign: 'center', marginBottom: 14 },
  input: {
    fontSize: 16,
    color: c.text,
    backgroundColor: c.field,
    borderWidth: 1,
    borderColor: c.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 16, gap: 8 },
  button: { paddingVertical: 8, paddingHorizontal: 14, minWidth: 70, alignItems: 'center' },
  cancel: { fontSize: 16, color: c.textMuted },
  save: { fontSize: 16, fontWeight: '700', color: c.primary },
  disabled: { opacity: 0.4 },
});
