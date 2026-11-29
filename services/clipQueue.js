// services/clipQueue.js
// Small helpers for the clip queue and the clip menu (no React, so they're easy to test).
//
// A playback session is { clips, index, playlistName, queued }. `index` is always the spot
// in the playlist. While a queued clip plays, `queued` holds it ({ qid, clip }) and `index`
// stays put, so the playlist carries on from there once the queue is empty.

export function currentClipOf(session) {
  return session?.queued?.clip ?? session?.clips?.[session.index] ?? null;
}

// Identifies what's playing. A queued clip gets its own key, so queueing the clip that's
// already playing (or the same clip twice) still starts it over each time.
export function playKeyOf(session) {
  if (session?.queued) return `queue-${session.queued.qid}`;
  const clip = currentClipOf(session);
  return clip ? clip.id ?? clip.videoId : null;
}

// Same part of the same video, even if it's saved in more than one playlist
export function isSameMoment(a, b) {
  return (
    !!a && !!b && a.videoId === b.videoId && Number(a.start) === Number(b.start) && Number(a.end) === Number(b.end)
  );
}

// Where to put the clip menu: just below the ⋯ button, or above it when there's no room,
// and never over the mini player (YouTube doesn't allow anything to cover its player).
//   anchor:   { top, bottom } of the ⋯ button
//   menu:     { left, width, height } (its natural size)
//   area:     { top, bottom } the menu has to stay inside
//   obstacle: the mini player's { x, y, width, height }, or null
// Returns { top, maxHeight }; if the menu is taller than maxHeight, it scrolls.
export function placeMenu({ anchor, menu, area, obstacle, gap = 6 }) {
  let free = [{ top: area.top, bottom: area.bottom }];
  if (obstacle) {
    const sideBySide = menu.left >= obstacle.x + obstacle.width || menu.left + menu.width <= obstacle.x;
    if (!sideBySide) {
      free = [
        { top: area.top, bottom: Math.min(area.bottom, obstacle.y - gap) },
        { top: Math.max(area.top, obstacle.y + obstacle.height + gap), bottom: area.bottom },
      ].filter((space) => space.bottom > space.top);
    }
  }

  const options = free.map((space) => {
    const height = Math.min(menu.height, space.bottom - space.top);
    const below = anchor.bottom + gap;
    const above = anchor.top - gap - height;
    const fits = (top) => top >= space.top && top + height <= space.bottom;
    const top = fits(below)
      ? below
      : fits(above)
        ? above
        : Math.max(space.top, Math.min(below, space.bottom - height));
    return { top, maxHeight: height, distance: Math.abs(top - below) };
  });

  // show as much of the menu as possible; if it's a tie, stay closest to the button
  options.sort((a, b) => b.maxHeight - a.maxHeight || a.distance - b.distance);
  const best = options[0] ?? { top: area.top, maxHeight: area.bottom - area.top };
  return { top: best.top, maxHeight: best.maxHeight };
}
