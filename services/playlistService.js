import { Alert } from 'react-native';

// Ask before deleting a clip; calls onConfirm only if the user taps Delete
export function confirmDeleteClip({ clip, playlistName, onConfirm }) {
  if (!clip) return;
  const name = clip.title ? `"${clip.title}"` : 'This clip';
  const from = playlistName ? ` from ${playlistName}` : '';
  Alert.alert(
    'Delete clip?',
    `${name} will be removed${from}. This can't be undone.`,
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: onConfirm },
    ],
    { cancelable: true }
  );
}

export function deleteClipFromPlaylist({ clip, playlistName, removeClipFromPlaylist, navigation }) {
  if (!clip) return;

  removeClipFromPlaylist?.(playlistName, clip.id);
  navigation?.goBack?.();
}
