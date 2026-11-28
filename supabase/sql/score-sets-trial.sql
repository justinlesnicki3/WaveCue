-- WaveCue no-alerts trial: run once in the Supabase SQL Editor, AFTER score-sets-trial is
-- deployed. Safe to run again. Creates two private tables and runs the trial every 6 hours.
-- It sends nothing, and doesn't change the real alerts.
--
-- To stop the trial later:  select cron.unschedule('score-sets-trial');

-- Every video the trial scored (one row per video + DJ)
create table if not exists public.trial_sets (
  video_id text not null,
  dj_name text not null,
  title text,
  channel text,
  channel_id text,
  channel_kind text,             -- own / source (both already get real alerts) / other
  subscribers bigint,
  tier text not null,            -- HIGH / UNSURE / LOW
  points integer,
  reasons text[],
  would_alert boolean not null default false,
  posted_before_trial boolean not null default false,
  published_at timestamptz not null,
  found_at timestamptz not null default now(),
  hours_to_find numeric,
  newest_found_at timestamptz,   -- when the newest-first search first found it
  best_found_at timestamptz,     -- when the best-match search first found it
  primary key (video_id, dj_name)
);

-- One row per run. No finished_at = the run crashed or ran out of time.
create table if not exists public.trial_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean,
  djs integer,
  searches integer,
  quota_units integer,
  new_videos integer,
  high integer,
  unsure integer,
  low integer,
  would_alert integer,
  postponed integer,             -- left for the next run because some information was missing
  errors text[]
);

-- Server only: the app can't read or change these
alter table public.trial_sets enable row level security;
alter table public.trial_runs enable row level security;
revoke all on public.trial_sets, public.trial_runs from anon, authenticated;
grant all on public.trial_sets, public.trial_runs to service_role;

-- Every 6 hours, at 10 past (so it doesn't overlap the alert check). Copies the alert
-- schedule's request, including its secret, so the secret doesn't have to be pasted here.
do $$
declare
  alert_command text;
begin
  select command into alert_command from cron.job where jobname = 'notify-new-sets';
  if alert_command is null then
    raise exception 'The notify-new-sets schedule is missing, so there is nothing to copy. Run setup-cron.local.sql first.';
  end if;
  if position('/functions/v1/notify-new-sets' in alert_command) = 0 then
    raise exception 'The notify-new-sets schedule does not look as expected, so nothing was scheduled.';
  end if;
  perform cron.schedule(
    'score-sets-trial',
    '10 */6 * * *',
    replace(alert_command, '/functions/v1/notify-new-sets', '/functions/v1/score-sets-trial')
  );
end $$;

select jobname, schedule, active from cron.job order by jobname;
