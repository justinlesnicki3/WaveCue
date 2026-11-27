import { supabase } from '../lib/supabase';
import { searchDJSets } from './youtube';
import { DJ_DATABASE } from '../djData';

export function normalizeDjName(name) {
  return (name || '').trim().toLowerCase();
}

export async function fetchAndSortDjSets(djName) {
  const q = (djName || '').trim();
  if (!q) return [];
  // some DJs need a more specific search phrase than their name (djData `youtubeQuery`)
  const dj = DJ_DATABASE.find((d) => normalizeDjName(d.name) === normalizeDjName(q));
  const searchText = dj?.youtubeQuery && dj.youtubeQuery !== dj.name ? dj.youtubeQuery : undefined;
  const freshSets = await searchDJSets(q, { searchText });
  return [...freshSets].sort((a, b) => new Date(b.publishDate) - new Date(a.publishDate));
}

export async function ensureDjRow({ name, thumbnailUrl = null }) {
  const clean = (name || '').trim();
  if (!clean) return null;

  const { data, error } = await supabase
    .from('djs')
    .upsert(
      { name: clean, image_url: thumbnailUrl ?? null },
      { onConflict: 'name_key' }
    )
    .select('id')
    .single();

  if (error) throw error;
  return data?.id ?? null;
}

