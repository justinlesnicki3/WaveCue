-- WaveCue clip sharing: run once in the Supabase SQL Editor. Safe to run again.
--
-- Sharing a clip saves a copy of it here under a short code, and the link is
-- https://wavecueapp.com/c/<code>. Anyone with the link can open that one clip (in the app,
-- or on the web page for people without the app), but nobody can list the shared clips:
-- reading only works through get_shared_clip(code), one code at a time.
create table if not exists public.shared_clips (
  id text primary key,                       -- the short code in the link
  video_id text not null,
  start_sec integer not null,
  end_sec integer not null,
  title text not null,
  dj_set_title text,
  shared_by uuid references auth.users (id) on delete set null,  -- never shown to anyone
  created_at timestamptz not null default now(),
  constraint shared_clips_code check (id ~ '^[A-Za-z0-9]{6,16}$'),
  constraint shared_clips_times check (start_sec >= 0 and end_sec > start_sec),
  constraint shared_clips_title check (char_length(title) between 1 and 200)
);

alter table public.shared_clips enable row level security;

-- Signed-in people can share (save) clips as themselves. No select / update / delete policies:
-- the table can't be read or changed directly.
drop policy if exists "Users can share clips" on public.shared_clips;
create policy "Users can share clips"
  on public.shared_clips
  for insert
  to authenticated
  with check (shared_by = auth.uid());

-- Open one shared clip by its code (works without signing in, for the web page too).
-- Returns no rows for an unknown code. Leaves out who shared it.
create or replace function public.get_shared_clip(code text)
returns table (
  id text,
  video_id text,
  start_sec integer,
  end_sec integer,
  title text,
  dj_set_title text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.video_id, s.start_sec, s.end_sec, s.title, s.dj_set_title, s.created_at
  from public.shared_clips s
  where s.id = code;
$$;

revoke all on function public.get_shared_clip(text) from public;
grant execute on function public.get_shared_clip(text) to anon, authenticated;

notify pgrst, 'reload schema';

select 'shared_clips ready' as result;
