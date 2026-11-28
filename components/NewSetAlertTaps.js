// components/NewSetAlertTaps.js
// Tapping a "New set from ..." notification opens the New Sets tab and refreshes it, so the
// new set is there (including when the tap is what launched the app).
import { useEffect, useRef } from 'react';
import { navigationRef } from '../navigation/navigationRef';
import { useAppContext } from '../AppContext';
import { listenForAlertTaps } from '../services/notificationService';

export default function NewSetAlertTaps() {
  const { trackedDJs, refreshTrackedDJs } = useAppContext();
  const latest = useRef({ trackedDJs, refreshTrackedDJs });
  latest.current = { trackedDJs, refreshTrackedDJs };

  useEffect(() => {
    let cancelled = false;
    const timers = [];

    const openNewSets = (tries = 0) => {
      if (cancelled) return;
      // right after launch the screens may not be set up yet
      if (!navigationRef.isReady()) {
        if (tries < 40) timers.push(setTimeout(() => openNewSets(tries + 1), 250));
        return;
      }
      navigationRef.navigate('Home', { screen: 'New Sets' });
      const { trackedDJs: djs, refreshTrackedDJs: refresh } = latest.current;
      if (djs?.length) refresh(djs).catch(() => {});
    };

    const stop = listenForAlertTaps((data) => {
      if (data?.type === 'new_set') openNewSets();
    });
    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      stop();
    };
  }, []);

  return null;
}
