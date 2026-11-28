// services/authService.js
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
