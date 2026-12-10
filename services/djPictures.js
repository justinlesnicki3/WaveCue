// services/djPictures.js
//
// DJ pictures. The app doesn't ship photos of DJs: it shows each DJ's YouTube channel picture,
// which the server saves in the dj_avatars table (see supabase/sql/dj-avatars.sql). Phones read
// that table, never YouTube, and keep a copy so pictures show at once on the next start.
//
// Which picture a DJ gets, first match wins:
//  1. `photo` on the DJ's entry in djData.js: a licensed photo bundled with the app
//     (needs an app update), e.g. photo: require('./assets/images/licensed/fisher.jpg')
//  2. override_url in dj_avatars: a licensed photo on the web (no app update needed)
//  3. avatar_url in dj_avatars: the DJ's YouTube channel picture
//  4. nothing: the DJ's initials on a colored tile (components/DjPicture.js)
import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { DJ_DATABASE } from '../djData';

const STORAGE_KEY = 'wavecue.djPictures.v1';
const REFRESH_EVERY_MS = 6 * 3600 * 1000;

const keyFor = (name) => (name ?? '').trim().toLowerCase();
const BUNDLED = new Map(DJ_DATABASE.filter((dj) => dj.photo).map((dj) => [keyFor(dj.name), dj.photo]));

let urls = {}; // dj_key -> picture address
let loadedAt = 0;
let loading = null;
const listeners = new Set();

function publish(next) {
  urls = next;
  listeners.forEach((l) => l());
}

// Reads the saved copy, then the table. Safe to call often: it only asks the server every few hours.
export function loadDjPictures({ force = false } = {}) {
  if (loading) return loading;
  if (!force && loadedAt && Date.now() - loadedAt < REFRESH_EVERY_MS) return Promise.resolve();
  loading = (async () => {
    try {
      if (!loadedAt) {
        const saved = await AsyncStorage.getItem(STORAGE_KEY).catch(() => null);
        if (saved) publish(JSON.parse(saved) || {});
      }
      const { data, error } = await supabase.from('dj_avatars').select('dj_key, avatar_url, override_url');
      if (error) throw error;
      const next = {};
      for (const row of data ?? []) {
        const url = row.override_url || row.avatar_url;
        if (url) next[row.dj_key] = url;
      }
      loadedAt = Date.now();
      publish(next);
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
    } catch (e) {
      console.log('DJ pictures: could not load', e?.message ?? e);
    } finally {
      loading = null;
    }
  })();
  return loading;
}

// An Image source for the DJ's picture, or null (show initials)
export function djPictureSource(name, table = urls) {
  const key = keyFor(name);
  if (BUNDLED.has(key)) return BUNDLED.get(key);
  const url = table[key];
  return url ? { uri: url } : null;
}

const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snapshot = () => urls;

// The picture for one DJ; updates when the pictures arrive
export function useDjPicture(name) {
  const table = useSyncExternalStore(subscribe, snapshot, snapshot);
  return djPictureSource(name, table);
}

// The whole table, for screens that show many DJs
export function useDjPictures() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

// "Mau P" -> "MP", "FISHER" -> "F", "it's murph" -> "IM", "J. Worra" -> "JW"
export function djInitials(name) {
  const words = (name ?? '').replace(/[^A-Za-z0-9À-ɏ\s]/g, '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return words.slice(0, 2).map((w) => w[0].toUpperCase()).join('');
}

// Two colors for a DJ's initials tile, the same every time for the same name
const TILE_COLORS = [
  ['#33498e', '#6d83d6'],
  ['#5b2a86', '#9a5fd1'],
  ['#0f5e66', '#2fa3ad'],
  ['#8a2d3b', '#d45d6f'],
  ['#7a4b12', '#d0903a'],
  ['#1f5130', '#4fa36a'],
  ['#3b3b4f', '#7a7a96'],
];
export function djTileColors(name) {
  let h = 0;
  for (const ch of keyFor(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TILE_COLORS[h % TILE_COLORS.length];
}
