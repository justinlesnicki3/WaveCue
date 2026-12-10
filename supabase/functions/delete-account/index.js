// delete-account: permanently deletes the signed-in person's WaveCue account (Apple requires
// apps with sign-up to offer this inside the app). Called from Settings → Delete account with
// the person's own token; it can only ever delete the account that token belongs to.
//
// What goes:
//  - the clips they shared (shared_clips.shared_by would otherwise only be blanked, and the
//    links would keep working)
//  - the login itself (auth.users). Everything else of theirs is removed with it by the
//    database (on delete cascade): profiles, clips, playlists, playlist_clips, saved_sets,
//    subscriptions (follows), push_tokens.
// Secrets: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (provided by Supabase).
import { createClient } from '@supabase/supabase-js';

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'Use POST' }, 405);

  const db = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false },
  });

  // who's asking: only a real, signed-in person, and only for their own account
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ ok: false, error: 'Unauthorized' }, 401);
  const { data: who, error: whoErr } = await db.auth.getUser(token);
  const userId = who?.user?.id;
  if (whoErr || !userId) return json({ ok: false, error: 'Unauthorized' }, 401);

  try {
    const { error: shareErr } = await db.from('shared_clips').delete().eq('shared_by', userId);
    if (shareErr) throw shareErr;

    const { error: delErr } = await db.auth.admin.deleteUser(userId);
    if (delErr) throw delErr;

    console.log('Deleted account', userId);
    return json({ ok: true });
  } catch (e) {
    console.error('delete-account failed for', userId, e?.message ?? e);
    return json({ ok: false, error: 'Could not delete the account. Please try again.' }, 500);
  }
});
