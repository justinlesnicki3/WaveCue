// components/SharedClipLinks.js
// Opening a shared clip link (https://wavecueapp.com/c/<code>) brings the clip up in the clip
// player, playing, with "Save to My Clips". Works whether the link launched the app or came
// in while it was open. Signed out: the link waits until the person signs in.
import { useEffect, useRef } from 'react';
import { Alert, Linking } from 'react-native';
import { navigationRef } from '../navigation/navigationRef';
import { fetchSharedClip, parseShareLink } from '../services/shareService';

// A link that came in before the person signed in. Kept outside the component: signing in
// rebuilds the app's screens (and this component with them).
const pendingCode = { current: null };
// the last link opened, so one arriving twice (launch link + event, or again after the
// screens are rebuilt at sign-in) opens once
const lastOpened = { current: { code: null, at: 0 } };
// the link that launched the app is only handled once (the screens get rebuilt at sign-in)
const launchLinkHandled = { current: false };

export default function SharedClipLinks({ signedIn }) {
  const signedInRef = useRef(signedIn);
  signedInRef.current = signedIn;
  const timers = useRef([]);

  const open = async (code, tries = 0) => {
    if (!signedInRef.current) {
      pendingCode.current = code;
      return;
    }
    // right after launch the screens may not be set up yet
    if (!navigationRef.isReady()) {
      if (tries < 40) timers.current.push(setTimeout(() => open(code, tries + 1), 250));
      return;
    }
    const now = Date.now();
    if (lastOpened.current.code === code && now - lastOpened.current.at < 3000) return;
    lastOpened.current = { code, at: now };

    try {
      const clip = await fetchSharedClip(code);
      if (!clip) {
        Alert.alert('Clip not found', "This shared clip link doesn't work anymore.");
        return;
      }
      navigationRef.navigate('ClipPlayer', {
        clips: [clip],
        startIndex: 0,
        autoplay: true,
        shared: true,
      });
    } catch (e) {
      Alert.alert('Could not open the clip', e?.message ?? 'Please check your connection and try again.');
    }
  };
  const openRef = useRef(open);
  openRef.current = open;

  // links: the one that launched the app, and any that come in while it's open
  useEffect(() => {
    const handle = (url) => {
      const code = parseShareLink(url);
      if (code) openRef.current(code);
    };
    if (!launchLinkHandled.current) {
      launchLinkHandled.current = true;
      Linking.getInitialURL()
        .then(handle)
        .catch(() => {});
    }
    const sub = Linking.addEventListener('url', ({ url }) => handle(url));
    return () => {
      sub.remove();
      timers.current.forEach(clearTimeout);
    };
  }, []);

  // signed in after a link came in: open it now
  useEffect(() => {
    if (signedIn && pendingCode.current) {
      const code = pendingCode.current;
      pendingCode.current = null;
      openRef.current(code);
    }
  }, [signedIn]);

  return null;
}
