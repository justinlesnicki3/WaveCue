// services/recentlyPlayed.js
// "Recently Played" on the Library tab: the last clips played and sets opened, newest first.
// Kept on the phone only (AsyncStorage), one list per signed-in user. Nothing goes to the server.
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';

const MAX_ITEMS = 20;
const keyFor = (userId) => `wavecue.recentlyPlayed.${userId}`;

let items = [];
let loadedFor = null; // user id the list in memory belongs to
let loading = null;
const listeners = new Set();

const emit = () => listeners.forEach((fn) => fn(items));

async function currentUserId() {
  const { data } = await supabase.auth.getSession();
  return data?.session?.user?.id ?? null;
}

async function ensureLoaded() {
  const userId = await currentUserId();
  if (!userId) {
    items = [];
    loadedFor = null;
    return null;
  }
  if (loadedFor === userId) return userId;
  if (!loading) {
    loading = AsyncStorage.getItem(keyFor(userId))
      .then((raw) => {
        const saved = raw ? JSON.parse(raw) : [];
        items = Array.isArray(saved) ? saved : [];
      })
      .catch(() => {
        items = [];
      })
      .then(() => {
        loadedFor = userId;
        loading = null;
        emit();
      });
  }
  await loading;
  return userId;
}

// entry: { kind: 'clip', clipId, videoId, title, djSetTitle, playlistId }
//     or { kind: 'set', videoId, title, djName }
// The same clip / set moves to the front instead of showing twice.
export async function recordPlayed(entry) {
  if (!entry?.videoId) return;
  const userId = await ensureLoaded();
  if (!userId) return;
  const key = entry.kind === 'clip' ? `clip:${entry.clipId ?? entry.videoId}` : `set:${entry.videoId}`;
  const next = { ...entry, key, playedAt: Date.now() };
  if (items[0]?.key === key) {
    items = [next, ...items.slice(1)];
  } else {
    items = [next, ...items.filter((it) => it.key !== key)].slice(0, MAX_ITEMS);
  }
  emit();
  AsyncStorage.setItem(keyFor(userId), JSON.stringify(items)).catch(() => {});
}

// The list, kept up to date while the screen is showing
export function useRecentlyPlayed() {
  const [list, setList] = useState(items);
  useEffect(() => {
    listeners.add(setList);
    ensureLoaded().then(() => setList(items));
    return () => listeners.delete(setList);
  }, []);
  return list;
}

export function youTubeThumb(videoId) {
  return videoId ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` : null;
}
