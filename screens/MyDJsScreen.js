import React from 'react';
import { useTheme, useThemedStyles } from '../context/ThemeContext';
import { Text, StyleSheet, FlatList, TouchableOpacity, Image, View,} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useAppContext } from '../AppContext';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import ProfileButton from '../components/ProfileButton';
import useTabBarSpace from '../utils/useTabBarSpace';

import { buildDjDetailNavParams, formatSubscribeDate, keyForDj, } from '../services/myDjsService';
import { useDjPictures, djPictureSource, djTileColors } from '../services/djPictures';
import DjPicture from '../components/DjPicture';

function MyDJsScreen() {
  const { trackedDJs } = useAppContext();
  const navigation = useNavigation();
  const styles = useThemedStyles(makeStyles);
  const bottomSpace = useTabBarSpace();

  const pictures = useDjPictures();

  // Each card: the DJ's picture blurred behind, and sharp in a circle on the left (or their
  // initials on a colored tile when there's no picture)
  const renderDJ = ({ item }) => {
    const source = djPictureSource(item.name, pictures);

    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => navigation.navigate('DJDetail', buildDjDetailNavParams(item.name))}
        style={styles.djItem}
      >
        <LinearGradient
          colors={djTileColors(item.name)}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        {source && (
          <Image source={source} style={styles.backdrop} resizeMode="cover" blurRadius={25} />
        )}
        <View style={styles.overlay}>
          <DjPicture name={item.name} size={92} style={styles.avatar} />
          <View style={{ flex: 1 }}>
            <Text style={styles.djName} numberOfLines={2}>{item.name}</Text>
            <Text style={styles.djDate}>
              Subscribed: {formatSubscribeDate(item.subscribeDate)}
            </Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.headerRow}>
        <Text style={styles.header}>My DJs</Text>
        <ProfileButton />
      </View>
      <FlatList
        data={trackedDJs}
        keyExtractor={keyForDj}
        renderItem={renderDJ}
        ListEmptyComponent={
          <Text style={styles.empty}>You are not subscribed to any DJs yet.</Text>
        }
        contentContainerStyle={{ paddingBottom: bottomSpace }}
        showsVerticalScrollIndicator={false}
      />
    </SafeAreaView>
  );
}

const makeStyles = (c) => ({
  container: { flex: 1, padding: 20, backgroundColor: c.bg },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 15,
  },
  header: { fontSize: 24, fontWeight: 'bold', color: c.text },
  djItem: { height: 150, marginBottom: 15, borderRadius: 10, overflow: 'hidden' },
  backdrop: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
  overlay: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
  },
  avatar: { marginRight: 16, borderWidth: 2, borderColor: 'rgba(255,255,255,0.85)' },
  djName: { fontSize: 20, color: '#fff', fontWeight: 'bold' },
  djDate: { fontSize: 14, color: '#ddd', marginTop: 2 },
  empty: { textAlign: 'center', marginTop: 50, color: c.textMuted },
});

export default MyDJsScreen;
