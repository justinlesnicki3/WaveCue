-- WaveCue favorite clips: run once in the Supabase SQL Editor. Safe to run again.

-- The star on a clip (existing clips start without one)
alter table public.clips
  add column if not exists is_favorite boolean not null default false;

-- Saving a star changes a clip, so people need permission to update their own clips
-- (and only their own). Until now the app only ever added and deleted them.
drop policy if exists "Users can update their own clips" on public.clips;
create policy "Users can update their own clips"
  on public.clips
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Lets the app use the new column right away
notify pgrst, 'reload schema';

select column_name, data_type, column_default
from information_schema.columns
where table_schema = 'public' and table_name = 'clips' and column_name = 'is_favorite';
