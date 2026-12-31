-- Separate aggregates for v22-1 only. Neither a voyage nor a nickname is recorded here.
create schema sn_metrics;
revoke all on schema sn_metrics from public, anon, authenticated, service_role;
create table sn_metrics.browser_days (
  day date not null,
  browser_key text not null check (browser_key ~ '^[0-9a-f]{64}$'),
  starts integer not null default 1 check (starts > 0),
  primary key (day, browser_key)
);
alter table sn_metrics.browser_days enable row level security;
revoke all on sn_metrics.browser_days from public, anon, authenticated, service_role;

-- Privileged only for the atomic increment. No read interface or direct table grants.
create function public.sn_count_browser(p_browser text) returns void
language sql security definer set search_path = '' as $$
  insert into sn_metrics.browser_days as d(day, browser_key)
  values ((statement_timestamp() at time zone 'Asia/Jerusalem')::date, p_browser)
  on conflict (day, browser_key) do update set starts = d.starts + 1;
$$;
revoke all on function public.sn_count_browser(text) from public, anon, authenticated;
grant execute on function public.sn_count_browser(text) to service_role;

-- pg_cron is already installed in the production project. Retain 30 local dates.
select cron.schedule('sn-browser-count-expiry','5 * * * *', $job$
  delete from sn_metrics.browser_days
  where day < (current_timestamp at time zone 'Asia/Jerusalem')::date - 29
$job$);
