// services/shareService.js
// Clip sharing. Sharing a clip saves a copy of it in Supabase (shared_clips) under a short
// code and gives a link, https://wavecueapp.com/c/<code>. Opening that link (tapped in a
// text, or the web page's "Open in WaveCue") brings the clip up in the app, where it plays
// and can be saved to the friend's own playlists. See supabase/sql/shared-clips.sql.
import { Platform, Share } from 'react-native';
import { supabase } from '../lib/supabase';
import { toSecondsMaybe } from './clipPlayerService';
import { formatClipTime } from './clipService';

export const SHARE_HOST = 'wavecueapp.com';
const CODE_LENGTH = 8;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'; // no look-alikes (0/O, 1/l/I)

function randomCode() {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return code;
}

export function shareUrl(code) {
  return `https://${SHARE_HOST}/c/${code}`;
}

// Saves the clip for sharing and returns its link. (Each share gets its own code.)
export async function createShareLink(clip) {
  const { data: auth } = await supabase.auth.getUser();
  const userId = auth?.user?.id;
  if (!userId) throw new Error('Please sign in to share clips.');

  const row = {
    video_id: clip.videoId,
    start_sec: Math.floor(toSecondsMaybe(clip.start)),
    end_sec: Math.ceil(toSecondsMaybe(clip.end)),
    title: (clip.title || 'Clip').trim().slice(0, 200),
    dj_set_title: clip.djSetTitle ?? null,
    shared_by: userId,
  };
  // a new random code; on the (very unlikely) chance it's taken, try another
  for (let attempt = 0; attempt < 3; attempt++) {
    const id = randomCode();
    const { error } = await supabase.from('shared_clips').insert([{ id, ...row }]);
    if (!error) return shareUrl(id);
    if (error.code !== '23505') throw error; // 23505 = code already used
  }
  throw new Error('Could not create a link. Please try again.');
}

// Opens the phone's share sheet (Messages, WhatsApp, copy link...) for a clip.
// Returns false if the person closed the sheet without sharing.
export async function shareClip(clip, { djName } = {}) {
  const url = await createShareLink(clip);
  const where = clip.djSetTitle ? ` from ${clip.djSetTitle}` : djName ? ` from ${djName}` : '';
  const when = `${formatClipTime(toSecondsMaybe(clip.start))}–${formatClipTime(toSecondsMaybe(clip.end))}`;
  const text = `Check out "${clip.title}"${where} (${when}) on WaveCue:`;
  // iOS: the text and the link go separately, so Messages shows the text plus one link
  // preview. (With the link in both, it showed two previews; with the link only inside the
  // text, it showed the preview and dropped the text.) Android has no `url`, so the link
  // goes at the end of the text there.
  const content = Platform.OS === 'ios' ? { message: text, url } : { message: `${text} ${url}` };
  const result = await Share.share(content, { subject: `WaveCue clip: ${clip.title}` });
  return result?.action !== Share.dismissedAction;
}

// The share code in a link, or null if it isn't a clip link. Understands
//   https://wavecueapp.com/c/<code>   (shared links)
//   wavecue://c/<code>                (the app's own address)
//   exp://192.168.1.5:8081/--/c/<code> and exp+...://...  (testing in Expo Go / dev builds)
export function parseShareLink(url) {
  if (!url || typeof url !== 'string') return null;
  const match = url.match(
    /^(?:https?:\/\/(?:www\.)?wavecueapp\.com\/|wavecue:\/\/\/?|exps?(?:\+[a-z0-9-]+)?:\/\/[^/]+\/(?:--\/)?)c\/([A-Za-z0-9]{6,16})(?:[/?#]|$)/i
  );
  return match ? match[1] : null;
}

// The shared clip, shaped like the app's other clips (no id: it isn't in anyone's library).
// null if the code doesn't exist.
export async function fetchSharedClip(code) {
  const { data, error } = await supabase.rpc('get_shared_clip', { code });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  return {
    sharedCode: row.id,
    videoId: row.video_id,
    start: row.start_sec,
    end: row.end_sec,
    title: row.title,
    djSetTitle: row.dj_set_title,
  };
}

// The clips you've shared, newest first, for Library → Shared Clips. Sharing the same moment
// again makes a new link, so repeats show once (the newest link). Needs
// supabase/sql/shared-clips-mine.sql; before that's run this returns an empty list.
export async function fetchMySharedClips() {
  const { data: auth } = await supabase.auth.getUser();
  const userId = auth?.user?.id;
  if (!userId) return [];
  const { data, error } = await supabase
    .from('shared_clips')
    .select('id, video_id, start_sec, end_sec, title, dj_set_title, created_at')
    .eq('shared_by', userId)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  const seen = new Set();
  const out = [];
  for (const row of data ?? []) {
    const key = `${row.video_id}:${row.start_sec}:${row.end_sec}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      sharedCode: row.id,
      videoId: row.video_id,
      start: row.start_sec,
      end: row.end_sec,
      title: row.title,
      djSetTitle: row.dj_set_title,
      sharedAt: row.created_at,
    });
  }
  return out;
}
