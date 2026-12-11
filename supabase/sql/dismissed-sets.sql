-- WaveCue: "Dismiss" on the New Sets tab.
-- Run once in the Supabase SQL Editor. Safe to run again.
--
-- One row per (person, video) they dismissed. The app hides those sets from that person's
-- New Sets tab. Nobody can see anyone else's rows. Rows go away with the account
-- (on delete cascade), so account deletion needs no change.

create table if not exists public.dismissed_sets (
  user_id uuid not null references auth.users (id) on delete cascade,
  video_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, video_id)
);

alter table public.dismissed_sets enable row level security;

drop policy if exists "dismissed_sets_select_own" on public.dismissed_sets;
create policy "dismissed_sets_select_own"
  on public.dismissed_sets for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "dismissed_sets_insert_own" on public.dismissed_sets;
create policy "dismissed_sets_insert_own"
  on public.dismissed_sets for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "dismissed_sets_delete_own" on public.dismissed_sets;
create policy "dismissed_sets_delete_own"
  on public.dismissed_sets for delete to authenticated
  using (auth.uid() = user_id);

grant select, insert, delete on public.dismissed_sets to authenticated;

notify pgrst, 'reload schema';

select 'dismissed sets: ready' as result;
