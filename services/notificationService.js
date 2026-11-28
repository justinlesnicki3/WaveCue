// services/notificationService.js
// New-set alerts. The server (supabase/functions/notify-new-sets) checks YouTube every 30
// minutes and sends a push notification to every phone whose owner follows the DJ. This file
// handles the phone's side: asking permission, and saving this phone's push "address"
// (Expo push token) for the signed-in account so the server knows where to send.
import { Platform, Linking } from 'react-native';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';

const TOKEN_KEY = 'wavecue.pushToken'; // this phone's token, to remove it on log out
const PROJECT_ID =
  Constants.expoConfig?.extra?.eas?.projectId ?? '99b1b4f3-6d8e-4c56-a0b1-c950eddf721f';

// Expo Go on Android can't receive push notifications (Expo removed it in SDK 53) and logs
// an error as soon as expo-notifications loads, so it isn't loaded there at all. Real app
// builds (TestFlight / App Store) and Expo Go on iPhone load it normally.
const PUSH_SUPPORTED = !(
  Platform.OS === 'android' && Constants.executionEnvironment === 'storeClient'
);
const Notifications = PUSH_SUPPORTED ? require('expo-notifications') : null;

// Show alerts even while the app is open
Notifications?.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// 'granted' | 'denied' (said no; only the phone's Settings can change it) |
// 'undetermined' (never asked) | 'unavailable' (simulator / emulator)
export async function getAlertStatus() {
  if (!Notifications || !Device.isDevice) return 'unavailable';
  const { status, canAskAgain } = await Notifications.getPermissionsAsync();
  if (status === 'granted') return 'granted';
  return canAskAgain ? 'undetermined' : 'denied';
}

// Turns on new-set alerts for this phone and the signed-in account.
//  ask: show the "Allow notifications?" prompt if the person hasn't answered it yet
//       (false = only refresh the saved token if they already said yes)
// Returns the alert status afterwards (see getAlertStatus).
export async function enableNewSetAlerts({ ask = false } = {}) {
  if (!Notifications || !Device.isDevice) return 'unavailable';

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('new-sets', {
      name: 'New sets',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }

  let { status, canAskAgain } = await Notifications.getPermissionsAsync();
  if (status !== 'granted' && ask && canAskAgain) {
    ({ status, canAskAgain } = await Notifications.requestPermissionsAsync());
  }
  if (status !== 'granted') return canAskAgain ? 'undetermined' : 'denied';

  try {
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: PROJECT_ID });
    const { error } = await supabase.rpc('register_push_token', {
      p_token: token,
      p_platform: Platform.OS,
    });
    if (error) throw error;
    await AsyncStorage.setItem(TOKEN_KEY, token);
  } catch (e) {
    // e.g. no internet, or an app build without push set up; try again next launch
    console.warn('Could not register for new-set alerts:', e?.message ?? e);
  }
  return 'granted';
}

// Call before signing out, so this phone stops getting the old account's alerts
export async function disableAlertsForThisPhone() {
  try {
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (!token) return;
    await supabase.rpc('unregister_push_token', { p_token: token });
    await AsyncStorage.removeItem(TOKEN_KEY);
  } catch (e) {
    console.warn('Could not remove push token:', e?.message ?? e);
  }
}

// After someone said no, the app can't ask again; only the phone's Settings can turn it on
export function openPhoneSettings() {
  return Linking.openSettings();
}

// Runs `onOpen(data)` when someone taps a new-set notification, including the one that
// launched the app. Returns a cleanup function.
export function listenForAlertTaps(onOpen) {
  if (!Notifications) return () => {};
  let handledLaunch = false;
  Notifications.getLastNotificationResponseAsync()
    .then((response) => {
      if (response && !handledLaunch) {
        handledLaunch = true;
        onOpen(response.notification.request.content.data ?? {});
        // so the next app launch doesn't treat the same tap as new
        Notifications.clearLastNotificationResponseAsync?.().catch(() => {});
      }
    })
    .catch(() => {});

  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    handledLaunch = true;
    onOpen(response.notification.request.content.data ?? {});
  });
  return () => sub.remove();
}
