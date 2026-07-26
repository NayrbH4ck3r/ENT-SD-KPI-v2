-- Fixes overnight-shift attendance: logout_at was being stamped on the same
-- calendar date as login_at, so shifts like 22:00 -> 07:00 computed as a
-- NEGATIVE duration and got floored to 0 worked hours in reliability.

-- 1. Correct every existing row where logout happened "before" login on the
--    same date — push logout_at forward by 1 day.
update public.attendance_logs
set logout_at = logout_at + interval '1 day'
where logout_at < login_at;

-- 2. Add a defensive guard directly in the formula so this can't silently
--    zero-out hours again even if a future import path has the same bug.
create or replace function public.refresh_monthly_reliability(target_profile uuid, target_month date)
returns void language plpgsql security definer set search_path=public as $$
declare
  scheduled_hours numeric := 0;
  worked_hours numeric := 0;
  result numeric := 100;
begin
  select coalesce(sum(
    case
      when coalesce(attendance_code,'') in ('VL','ML','MDL','APE','HO','RD','LWOP') then 8
      when coalesce(attendance_code,'') = 'HD EL' then 4
      else 8
    end
  ),0) into scheduled_hours
  from schedules
  where profile_id=target_profile and date_trunc('month',shift_date)=date_trunc('month',target_month);

  select coalesce(sum(
    case
      when coalesce(s.attendance_code,'') in ('VL','ML','MDL','APE','HO','RD','LWOP') then 8
      when coalesce(s.attendance_code,'') = 'HD EL' then 4
      when coalesce(s.attendance_code,'') in ('SL','EL','ABS') then 0
      else greatest(0, least(8,
        extract(epoch from (
          (case when a.logout_at < a.login_at then a.logout_at + interval '1 day' else a.logout_at end)
          - a.login_at
        )) / 3600
        - greatest(0, extract(epoch from (a.login_at::time - s.start_time)) / 3600)
      ))
    end
  ),0) into worked_hours
  from schedules s
  left join attendance_logs a on a.profile_id = s.profile_id and a.work_date = s.shift_date
  where s.profile_id=target_profile and date_trunc('month',s.shift_date)=date_trunc('month',target_month);

  if scheduled_hours > 0 then
    result := round(least(100, worked_hours/scheduled_hours*100), 2);
  end if;

  insert into kpi_scores(profile_id,score_month,reliability)
  values(target_profile,date_trunc('month',target_month)::date,result)
  on conflict(profile_id,score_month) do update set reliability=excluded.reliability;
end; $$;
