-- Adds the raw values the 1-5 rating thresholds need (minutes, not the derived
-- 0-100 weighting score) for First Response Time and Service Level & Responsiveness.

alter table public.kpi_scores
  add column if not exists avg_response_minutes numeric(8,2);

alter table public.job_kpi_scores
  add column if not exists service_level_minutes numeric(8,2);

-- Recompute First Response Time to also store the raw average minutes, alongside
-- the existing 0-100 weighting score used in the overall KPI formula.
create or replace function public.refresh_monthly_response_time(target_profile uuid, target_month date)
returns void language plpgsql security definer set search_path=public as $$
declare
  avg_seconds numeric;
  score numeric := 100;
  target_seconds numeric := 900; -- 15 minutes SLA target; adjust if different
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

  insert into public.kpi_scores(profile_id, score_month, first_response_time, avg_response_minutes)
  values (
    target_profile,
    date_trunc('month', target_month)::date,
    score,
    case when avg_seconds is not null then round(avg_seconds / 60, 2) else null end
  )
  on conflict (profile_id, score_month)
  do update set first_response_time = excluded.first_response_time,
                avg_response_minutes = excluded.avg_response_minutes;
end; $$;
