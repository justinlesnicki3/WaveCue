import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../context/ThemeContext';

// Back arrow + title for the pages inside the Library tab (Playlists, Saved Sets, ...).
// `right` is optional, e.g. a count.
export default function SubPageHeader({ title, right }) {
  const navigation = useNavigation();
  const { colors } = useTheme();
  return (
    <View style={styles.row}>
      <TouchableOpacity
        onPress={() => navigation.goBack()}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        accessibilityRole="button"
        accessibilityLabel="Back to Library"
        style={styles.back}
      >
        <Ionicons name="chevron-back" size={26} color={colors.text} />
      </TouchableOpacity>
      <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
        {title}
      </Text>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 15 },
  back: { marginLeft: -6 },
  title: { flex: 1, fontSize: 24, fontWeight: 'bold' },
});
