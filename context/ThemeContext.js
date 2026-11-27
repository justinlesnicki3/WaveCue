import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { StyleSheet, useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Light / dark colors for the app's regular screens. (The welcome, log in / sign up and
// clip player screens have their own dark night-time look in both modes.)
//
// Usage in a screen:
//   const makeStyles = (c) => StyleSheet.create({ container: { backgroundColor: c.bg } });
//   ...
//   const { colors } = useTheme();
//   const styles = useThemedStyles(makeStyles);

export const LIGHT = {
  isDark: false,
  bg: '#ffffff', // screen background
  bgAlt: '#f5f6fa', // softer screen background (Search)
  card: '#ffffff', // cards / rows on the background
  cardAlt: '#f2f2f2', // subtle filled boxes (playlist rows, chips)
  field: '#ffffff', // text inputs
  border: '#eeeeee',
  borderStrong: '#cccccc',
  text: '#111111',
  textSecondary: '#666666',
  textMuted: '#888888',
  placeholder: '#888888',
  primary: '#33498e', // brand navy for text, icons and outlines
  primaryFill: '#33498e', // brand navy for filled buttons (white text on top)
  primarySoft: '#e9eefc', // light navy tint (selected "Saved" button, chips)
  danger: '#FF3B30',
  success: '#4CAF50',
  overlay: 'rgba(0,0,0,0.4)', // dim behind sheets
  shadow: '#000000',
  tabActive: '#33498e',
  tabInactive: 'gray',
  tabBlurTint: 'light',
  tabGlass: 'rgba(255,255,255,0.45)',
  tabGlassBorder: 'rgba(255,255,255,0.6)',
  searchGlass: ['rgba(255,255,255,0.9)', 'rgba(240,240,240,0.95)'],
  statusBar: 'dark',
};

export const DARK = {
  isDark: true,
  bg: '#0e0e12',
  bgAlt: '#0e0e12',
  card: '#1b1b22',
  cardAlt: '#23232b',
  field: '#1b1b22',
  border: '#2c2c36',
  borderStrong: '#3a3a46',
  text: '#f2f2f5',
  textSecondary: '#a3a3ae',
  textMuted: '#7c7c88',
  placeholder: '#7c7c88',
  primary: '#8fa3f0', // brighter navy so it reads on dark backgrounds
  primaryFill: '#3d56a8',
  primarySoft: '#252c45',
  danger: '#FF453A',
  success: '#43a047',
  overlay: 'rgba(0,0,0,0.6)',
  shadow: '#000000',
  tabActive: '#8fa3f0',
  tabInactive: '#8a8a96',
  tabBlurTint: 'dark',
  tabGlass: 'rgba(22,22,28,0.6)',
  tabGlassBorder: 'rgba(255,255,255,0.08)',
  searchGlass: ['rgba(32,32,40,0.95)', 'rgba(26,26,32,0.98)'],
  statusBar: 'light',
};

const STORAGE_KEY = 'wavecue.themeMode';
export const THEME_MODES = ['system', 'light', 'dark'];

const ThemeContext = createContext({ colors: LIGHT, mode: 'system', setMode: () => {} });

export function ThemeProvider({ children }) {
  const systemScheme = useColorScheme(); // 'light' | 'dark' | null
  const [mode, setModeState] = useState('system'); // what the user picked in Settings

  // remember the choice between app launches
  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => {
        if (THEME_MODES.includes(saved)) setModeState(saved);
      })
      .catch(() => {});
  }, []);

  const setMode = (next) => {
    if (!THEME_MODES.includes(next)) return;
    setModeState(next);
    AsyncStorage.setItem(STORAGE_KEY, next).catch(() => {});
  };

  const isDark = mode === 'dark' || (mode === 'system' && systemScheme === 'dark');
  const value = useMemo(
    () => ({ colors: isDark ? DARK : LIGHT, isDark, mode, setMode }),
    [isDark, mode]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}

// StyleSheet built from the current colors; rebuilt only when the theme changes
export function useThemedStyles(makeStyles) {
  const { colors } = useTheme();
  return useMemo(() => StyleSheet.create(makeStyles(colors)), [colors, makeStyles]);
}
