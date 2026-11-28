// screens/SettingsScreen.js
import React, { useEffect, useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { View, Text, TouchableOpacity, StyleSheet, Alert, AppState } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { getUser, signOut } from '../services/authService';
import { useTheme, useThemedStyles } from '../context/ThemeContext';
import {
  getAlertStatus,
  enableNewSetAlerts,
  openPhoneSettings,
} from '../services/notificationService';

// What the New set alerts row says for each permission state
const ALERT_TEXT = {
  granted: "On. You'll get a notification when a DJ you follow posts a new set.",
  undetermined: 'Get a notification when a DJ you follow posts a new set.',
  denied: "Notifications are turned off for WaveCue in your phone's settings.",
  unavailable: 'Notifications only work on a real phone.',
};

// Appearance options: follow the phone's setting, or always light / always dark
const APPEARANCE = [
  { mode: 'system', label: 'System', icon: 'phone-portrait-outline' },
  { mode: 'light', label: 'Light', icon: 'sunny-outline' },
  { mode: 'dark', label: 'Dark', icon: 'moon-outline' },
];

export default function SettingsScreen() {
  const navigation = useNavigation();
  const { colors, mode, setMode } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [email, setEmail] = useState('');
  const [alertStatus, setAlertStatus] = useState(null);

  // check again whenever the app comes back (they may have changed it in phone Settings)
  useEffect(() => {
    const check = () => getAlertStatus().then(setAlertStatus).catch(() => {});
    check();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => sub.remove();
  }, []);

  const turnOnAlerts = async () => {
    if (alertStatus === 'denied') {
      openPhoneSettings();
      return;
    }
    setAlertStatus(await enableNewSetAlerts({ ask: true }));
  };

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const user = await getUser();
        if (mounted) setEmail(user?.email ?? '');
      } catch {}
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const handleLogout = () => {
    Alert.alert('Log out', 'Are you sure you want to log out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log out',
        style: 'destructive',
        onPress: async () => {
          try {
            await signOut();
          } catch (e) {
            Alert.alert('Logout failed', e?.message ?? 'Unknown error');
          }
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.headerRow}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="chevron-down" size={26} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.header}>Settings</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Signed in as</Text>
        <Text style={styles.value}>{email || '—'}</Text>
      </View>

      {/* ---------- Appearance ---------- */}
      <Text style={styles.sectionTitle}>Appearance</Text>
      <View style={styles.segmented}>
        {APPEARANCE.map((opt) => {
          const active = mode === opt.mode;
          return (
            <TouchableOpacity
              key={opt.mode}
              style={[styles.segment, active && styles.segmentActive]}
              onPress={() => setMode(opt.mode)}
              activeOpacity={0.8}
            >
              <Ionicons
                name={opt.icon}
                size={18}
                color={active ? '#fff' : colors.textSecondary}
              />
              <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={styles.hint}>
        {mode === 'system'
          ? "Matches your phone's light or dark setting."
          : mode === 'dark'
            ? 'WaveCue always uses dark mode.'
            : 'WaveCue always uses light mode.'}
      </Text>

      {/* ---------- Notifications ---------- */}
      <Text style={styles.sectionTitle}>Notifications</Text>
      <View style={styles.alertRow}>
        <Ionicons
          name={alertStatus === 'granted' ? 'notifications' : 'notifications-outline'}
          size={22}
          color={alertStatus === 'granted' ? colors.primary : colors.textSecondary}
        />
        <View style={{ flex: 1 }}>
          <Text style={styles.alertTitle}>New set alerts</Text>
          <Text style={styles.alertText}>{ALERT_TEXT[alertStatus] ?? ' '}</Text>
        </View>
        {(alertStatus === 'undetermined' || alertStatus === 'denied') && (
          <TouchableOpacity style={styles.alertBtn} onPress={turnOnAlerts} activeOpacity={0.85}>
            <Text style={styles.alertBtnText}>
              {alertStatus === 'denied' ? 'Settings' : 'Turn on'}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.85}>
        <Text style={styles.logoutText}>Log out</Text>
      </TouchableOpacity>
    </SafeAreaView>
  );
}

const makeStyles = (c) => ({
  container: { flex: 1, padding: 20, backgroundColor: c.bg },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 15 },
  header: { fontSize: 24, fontWeight: 'bold', color: c.text },
  card: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.isDark ? c.card : '#fafafa',
    marginBottom: 22,
  },
  label: { color: c.textSecondary, marginBottom: 6, fontWeight: '600' },
  value: { fontSize: 16, fontWeight: '700', color: c.text },

  sectionTitle: {
    color: c.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  segmented: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 14,
    backgroundColor: c.cardAlt,
    borderWidth: 1,
    borderColor: c.border,
  },
  segment: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
  },
  segmentActive: { backgroundColor: c.primaryFill },
  segmentText: { color: c.textSecondary, fontSize: 14, fontWeight: '600' },
  segmentTextActive: { color: '#fff' },
  hint: { color: c.textMuted, fontSize: 13, marginTop: 8, marginBottom: 26 },

  alertRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.cardAlt,
    marginBottom: 26,
  },
  alertTitle: { color: c.text, fontSize: 15, fontWeight: '700', marginBottom: 2 },
  alertText: { color: c.textSecondary, fontSize: 13, lineHeight: 18 },
  alertBtn: {
    backgroundColor: c.primaryFill,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  alertBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },

  logoutBtn: {
    backgroundColor: c.danger,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  logoutText: { color: '#fff', fontSize: 16, fontWeight: '800' },
});
