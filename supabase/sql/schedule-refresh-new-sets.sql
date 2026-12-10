-- WaveCue New Sets cache: run once in the Supabase SQL Editor, AFTER new-sets-cache.sql has run
-- and the refresh-new-sets function is deployed. Safe to run again.
-- Runs refresh-new-sets every 2 hours, at 20 past (away from the alert checker's :00 / :30).
-- Copies the alert schedule's request, including its secret, so the secret doesn't have to be
-- pasted here.
--
-- To stop it later:  select cron.unschedule('refresh-new-sets');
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
    'refresh-new-sets',
    '20 */2 * * *',
    replace(alert_command, '/functions/v1/notify-new-sets', '/functions/v1/refresh-new-sets')
  );
end $$;

select jobname, schedule, active from cron.job order by jobname;
