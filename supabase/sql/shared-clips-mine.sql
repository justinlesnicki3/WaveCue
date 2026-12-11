-- WaveCue: let people see the clips they shared themselves (Library → Shared Clips).
-- Run once in the Supabase SQL Editor. Safe to run again.
--
-- Until now shared_clips couldn't be read directly at all (only one code at a time through
-- get_shared_clip). This adds read access to your OWN shared clips only: nobody can list
-- anyone else's.

drop policy if exists "Users can read their own shared clips" on public.shared_clips;
create policy "Users can read their own shared clips"
  on public.shared_clips
  for select
  to authenticated
  using (shared_by = auth.uid());

-- the Shared Clips list is "my shares, newest first"
create index if not exists shared_clips_shared_by_created_at
  on public.shared_clips (shared_by, created_at desc);

notify pgrst, 'reload schema';

select 'shared clips: own rows readable' as result;
