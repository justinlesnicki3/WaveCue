-- WaveCue New Sets cache: run once in the Supabase SQL Editor. Safe to run again.
--
-- The server (edge function refresh-new-sets) looks for each followed DJ's new sets and
-- saves them here, so the app's New Sets tab reads one list instead of every phone searching
-- YouTube itself. Same rules as the app: official uploads only (the DJ's own channel, the
-- listed festival / label channels, event channels, or 25k+ subscriber channels).

-- One row per (set, DJ). A b2b set by two followed DJs has a row for each.
create table if not exists public.new_sets (
  video_id text not null,
  dj_key text not null,                  -- DJ name, lowercased (matches the app's follows)
  dj_name text not null,                 -- DJ name as shown
  title text not null,
  channel_title text,
  channel_id text,
  published_at timestamptz not null,
  thumbnail text,
  found_by text not null,                -- own / source / search
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (video_id, dj_key)
);
create index if not exists new_sets_dj_published_idx on public.new_sets (dj_key, published_at desc);

-- When each DJ was last looked up (so a DJ who was just followed gets looked up once, right
-- away, and searches don't repeat too often)
create table if not exists public.new_sets_djs (
  dj_key text primary key,
  dj_name text not null,
  last_checked_at timestamptz,           -- own channel + festival channels (cheap)
  last_searched_at timestamptz           -- YouTube search (expensive)
);

-- Signed-in people can read the list; only the server writes it.
alter table public.new_sets enable row level security;
alter table public.new_sets_djs enable row level security;

drop policy if exists "Signed-in users can read new sets" on public.new_sets;
create policy "Signed-in users can read new sets"
  on public.new_sets
  for select
  to authenticated
  using (true);

revoke insert, update, delete on public.new_sets from anon, authenticated;
revoke all on public.new_sets_djs from anon, authenticated;
grant all on public.new_sets, public.new_sets_djs to service_role;

notify pgrst, 'reload schema';

select 'new_sets ready' as result;
