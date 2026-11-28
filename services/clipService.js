// services/clipService.js

// start / end are seconds (numbers) picked on the time wheels
export function validateClipInputs({ start, end, clipTitle }) {
  if (!clipTitle?.trim()) {
    return { ok: false, message: 'Please give your clip a title' };
  }
  if (!(Number.isFinite(start) && Number.isFinite(end) && end > start && start >= 0)) {
    return { ok: false, message: 'The end time has to be after the start time' };
  }
  return { ok: true };
}

// 204 -> "3:24", 4485 -> "1:14:45" (how clip times are stored and shown)
export function formatClipTime(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = String(sec % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export function buildLeak({ videoId, start, end, clipTitle, djSetTitle }) {
  const startText = formatClipTime(start);
  const endText = formatClipTime(end);
  return {
    // local-only id (not DB id)
    id: `${videoId}-${startText}-${endText}`,
    title: clipTitle.trim(),
    djSetTitle,
    videoId,
    start: startText,
    end: endText,
  };
}

/**
 * IMPORTANT:
 * - If a playlistName is provided, ONLY call addClipToPlaylist (so playlist_id gets set).
 * - Otherwise call addLeak (playlist_id = null).
 * - Await the async calls so the save actually finishes before you navigate away.
 */
export async function saveLeakFlow({
  leak,
  playlistName,
  addLeak,
  addClipToPlaylist,
}) {
  if (playlistName) {
    await addClipToPlaylist(playlistName, leak);
    return { ok: true, playlistName };
  }

  await addLeak(leak);
  return { ok: true, playlistName: '' };
}
