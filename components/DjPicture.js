// components/DjPicture.js
// A DJ's picture in a circle (or any shape via style): their YouTube channel picture, a
// licensed photo, or their initials on a colored tile. See services/djPictures.js.
import React, { useState } from 'react';
import { Image, Text, View, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useDjPicture, djInitials, djTileColors } from '../services/djPictures';

export function DjInitialsTile({ name, size, style }) {
  return (
    <LinearGradient
      colors={djTileColors(name)}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.tile, style]}
    >
      <Text style={[styles.initials, { fontSize: Math.max(12, Math.round((size ?? 72) * 0.36)) }]}>
        {djInitials(name)}
      </Text>
    </LinearGradient>
  );
}

export default function DjPicture({ name, size = 72, style }) {
  const source = useDjPicture(name);
  const [failed, setFailed] = useState(null); // the address that didn't load
  const box = { width: size, height: size, borderRadius: size / 2 };

  if (!source || (source.uri && failed === source.uri)) {
    return <DjInitialsTile name={name} size={size} style={[box, style]} />;
  }
  return (
    <View style={[box, styles.clip, style]}>
      <Image
        source={source}
        style={styles.fill}
        resizeMode="cover"
        onError={() => source.uri && setFailed(source.uri)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  initials: { color: '#fff', fontWeight: '800', letterSpacing: 1 },
  clip: { overflow: 'hidden', backgroundColor: '#2c2c36' },
  fill: { width: '100%', height: '100%' },
});
