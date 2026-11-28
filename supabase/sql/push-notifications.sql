-- WaveCue push notifications: run once in the Supabase dashboard (SQL Editor -> New query
-- -> paste -> Run). Safe to run again.

-- Each phone that can receive notifications, and who's signed in on it.
create table if not exists public.push_tokens (
  token text primary key,               -- Expo push token ("ExponentPushToken[...]")
  user_id uuid not null references auth.users (id) on delete cascade,
  platform text,
  updated_at timestamptz not null default now()
);
create index if not exists push_tokens_user_id_idx on public.push_tokens (user_id);

-- Only the app's two functions below and the server touch this table.
alter table public.push_tokens enable row level security;

-- Saves this phone's token for whoever is signed in (a phone moves to the new account
-- when someone else signs in on it).
create or replace function public.register_push_token(p_token text, p_platform text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.push_tokens (token, user_id, platform, updated_at)
  values (p_token, auth.uid(), p_platform, now())
  on conflict (token) do update
    set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
$$;

-- Removes this phone's token on log out (only if it belongs to the signed-in user).
create or replace function public.unregister_push_token(p_token text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.push_tokens where token = p_token and user_id = auth.uid();
$$;

revoke all on function public.register_push_token(text, text) from public, anon;
revoke all on function public.unregister_push_token(text) from public, anon;
grant execute on function public.register_push_token(text, text) to authenticated;
grant execute on function public.unregister_push_token(text) to authenticated;

-- Sets the server has already sent notifications for (each set is announced once).
create table if not exists public.announced_sets (
  video_id text primary key,
  title text,
  dj_names text[],
  published_at timestamptz,
  announced_at timestamptz not null default now()
);
alter table public.announced_sets enable row level security; -- server only, no app access
