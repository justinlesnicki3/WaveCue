// services/authService.js
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { disableAlertsForThisPhone } from './notificationService';

export async function signUpWithEmail(email, password) {
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) throw error;
  return data;
}

export async function signInWithEmail(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function getSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session ?? null;
}

export async function getUser() {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  return data.user ?? null;
}

export async function signOut() {
  // stop this phone getting new-set alerts for the account that's signing out
  await disableAlertsForThisPhone();
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
  return true;
}

// Permanently deletes the signed-in account and everything saved with it (follows, clips,
// playlists, saved sets, shared clip links), then signs out on this phone.
// The server function supabase/functions/delete-account does the deleting.
export async function deleteAccount() {
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData?.user?.id;

  // stop this phone's alerts first, while the account still exists
  await disableAlertsForThisPhone();

  const { data, error } = await supabase.functions.invoke('delete-account', { method: 'POST' });
  if (error || !data?.ok) throw new Error(data?.error || 'Could not delete your account. Please try again.');

  // this phone's copy of the account's New Sets list
  if (userId) await AsyncStorage.removeItem(`wavecue.newSets.${userId}`).catch(() => {});

  // the account is gone on the server, so only forget the login on this phone
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
  return true;
}
