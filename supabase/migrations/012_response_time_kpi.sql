-- Auto-computes each agent's monthly First Response KPI (kpi_scores.first_response_time,
-- 20% weight) from the average "Response Time" duration recorded on their tickets.
--
-- SLA TARGET: 900 seconds (15 minutes). Adjust target_seconds below to your real target.
-- Scoring: score = least(100, target_seconds / average_seconds * 100)
--   - average at or under target  -> 100%
--   - average above target        -> proportionally lower (e.g. 2x the target = 50%)
--   - no valid Response Time data -> defaults to 100 (no penalty until data exists)

create or replace function public.refresh_monthly_response_time(target_profile uuid, target_month date)
returns void language plpgsql security definer set search_path=public as $$
declare
  avg_seconds numeric;
  score numeric := 100;
  target_seconds numeric := 900; -- 15 minutes; change this if your SLA target differs
begin
  select avg(extract(epoch from response_time::interval))
  into avg_seconds
  from public.ticket_records
  where profile_id = target_profile
    and date_trunc('month', opened_at) = date_trunc('month', target_month)
    and response_time is not null
    and response_time ~ '^[0-9]{1,3}:[0-5][0-9](:[0-5][0-9])?$';

  if avg_seconds is not null and avg_seconds > 0 then
    score := round(least(100, (target_seconds / avg_seconds) * 100), 2);
  end if;

  insert into public.kpi_scores(profile_id, score_month, first_response_time)
  values (target_profile, date_trunc('month', target_month)::date, score)
  on conflict (profile_id, score_month)
  do update set first_response_time = excluded.first_response_time;
end; $$;

create or replace function public.sync_ticket_response_time()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_monthly_response_time(old.profile_id, old.opened_at::date);
    return old;
  end if;
  perform public.refresh_monthly_response_time(new.profile_id, new.opened_at::date);
  return new;
end; $$;

drop trigger if exists ticket_records_update_response_time on public.ticket_records;
create trigger ticket_records_update_response_time
after insert or update or delete on public.ticket_records
for each row execute function public.sync_ticket_response_time();
