-- Runs the notify-new-sets function every 30 minutes. Run once in the SQL Editor AFTER the
-- function is deployed. Replace YOUR_CRON_SECRET with the same value you gave
-- `supabase secrets set CRON_SECRET=...` (a filled-in copy is in setup-cron.local.sql,
-- which is not committed to git).
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('notify-new-sets')
where exists (select 1 from cron.job where jobname = 'notify-new-sets');

select cron.schedule(
  'notify-new-sets',
  '*/30 * * * *',
  $$
  select net.http_post(
    url := 'https://wmjethmwwuqdgalnpbyj.supabase.co/functions/v1/notify-new-sets',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', 'YOUR_CRON_SECRET'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);
