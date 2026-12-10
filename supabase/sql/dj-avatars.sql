-- WaveCue DJ pictures: run once in the Supabase SQL Editor. Safe to run again.
--
-- The app no longer ships photos of DJs. It shows each DJ's YouTube channel picture instead
-- (or the DJ's initials when there is none). The server (edge function refresh-new-sets) looks
-- the pictures up about once a day, for every DJ in the app's list that has an official
-- channel, and saves them here, so phones never ask YouTube for them.
--
-- To use a licensed photo for one DJ (for example from their management), put its web address
-- in override_url for that DJ's row. It wins over the channel picture and the server never
-- changes it. Example:
--   update public.dj_avatars set override_url = 'https://.../fisher.jpg' where dj_key = 'fisher';
-- Set it back to null to return to the channel picture.

create table if not exists public.dj_avatars (
  dj_key text primary key,               -- DJ name, lowercased (matches the app)
  dj_name text not null,                 -- DJ name as shown
  channel_id text,                       -- the DJ's official YouTube channel
  avatar_url text,                       -- that channel's picture (filled by the server)
  override_url text,                     -- a licensed photo, set by hand; wins when present
  updated_at timestamptz not null default now()
);

-- Anyone can read the pictures (they're public YouTube images); only the server and the
-- SQL Editor can change them.
alter table public.dj_avatars enable row level security;

drop policy if exists "Anyone can read DJ pictures" on public.dj_avatars;
create policy "Anyone can read DJ pictures"
  on public.dj_avatars
  for select
  to anon, authenticated
  using (true);

revoke insert, update, delete on public.dj_avatars from anon, authenticated;
grant select on public.dj_avatars to anon, authenticated;
grant all on public.dj_avatars to service_role;

notify pgrst, 'reload schema';

select 'dj_avatars ready' as result;
