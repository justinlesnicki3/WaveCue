// services/haptics.js
// Light "tick" vibrations (like the iPhone timer's wheels).
// expo-haptics needs native code that's only in builds made after it was added (TestFlight
// build 5 / runtime 1.2.0, and development builds made since then). In an older app the
// module isn't there, so it's loaded carefully and the ticks just don't happen.
let Haptics = null;
try {
  Haptics = require('expo-haptics');
} catch {
  Haptics = null;
}

const MIN_GAP_MS = 35; // a fast flick passes many rows; don't buzz more often than this
let lastTick = 0;

// One light tick, for a wheel moving onto the next number
export function wheelTick() {
  if (!Haptics?.selectionAsync) return;
  const now = Date.now();
  if (now - lastTick < MIN_GAP_MS) return;
  lastTick = now;
  try {
    Haptics.selectionAsync().catch(() => {});
  } catch {
    // the native part isn't in this build
  }
}

// A soft "thump" for saving something (the New Sets plus button)
export function savedTap() {
  if (!Haptics?.impactAsync) return;
  try {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle?.Medium ?? 'medium').catch(() => {});
  } catch {
    // the native part isn't in this build
  }
}
