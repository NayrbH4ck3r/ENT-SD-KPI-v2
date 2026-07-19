-- Updates the monthly reliability formula:
--  * Adds HD EL (Half Day Emergency Leave) as a 50%-credit day (counts as 4 of the 8
--    scheduled hours, rather than the full 8 like VL/RD/etc, or the 0 like SL/EL/ABS).
--  * Deducts for lateness: any minutes the actual login_at is later than the shift's
--    scheduled start_time reduce that day's worked hours.
--  * Wires up triggers so reliability recomputes automatically whenever a schedule row
--    or an attendance log row is inserted/updated/deleted — no manual refresh needed.

create or replace function public.refresh_monthly_reliability(target_profile uuid, target_month date)
returns void language plpgsql security definer set search_path=public as $$
declare
  scheduled_hours numeric := 0;
  worked_hours numeric := 0;
  result numeric := 100;
begin
  -- Scheduled hours: full 8h for a normal shift or any no-impact code (VL, ML, MDL, APE,
  -- HO, RD, LWOP); half credit (4h) for HD EL; zero for SL/EL/ABS (they don't add to the
  -- denominator at all, since the excused-vs-affected distinction already lives in
  -- worked_hours below — an affected day simply contributes 0 worked against its 8
  -- scheduled hours, dragging the percentage down).
  select coalesce(sum(
    case
      when coalesce(attendance_code,'') in ('VL','ML','MDL','APE','HO','RD','LWOP') then 8
      when coalesce(attendance_code,'') = 'HD EL' then 4
      else 8
    end
  ),0) into scheduled_hours
  from schedules
  where profile_id=target_profile and date_trunc('month',shift_date)=date_trunc('month',target_month);

  -- Worked hours: for excused days, credit the same as their scheduled contribution
  -- (so they don't reduce the score). For SL/EL/ABS, credit 0. For HD EL, credit 4.
  -- Otherwise, use actual clocked time (login_at to logout_at), reduced by any late
  -- minutes past the shift's scheduled start_time, capped at 8h/day.
  select coalesce(sum(
    case
      when coalesce(s.attendance_code,'') in ('VL','ML','MDL','APE','HO','RD','LWOP') then 8
      when coalesce(s.attendance_code,'') = 'HD EL' then 4
      when coalesce(s.attendance_code,'') in ('SL','EL','ABS') then 0
      else greatest(0, least(8,
        extract(epoch from (a.logout_at - a.login_at)) / 3600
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

-- Auto-recompute triggers -----------------------------------------------------------

create or replace function public.sync_schedule_to_reliability()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_monthly_reliability(old.profile_id, old.shift_date);
    return old;
  end if;
  perform public.refresh_monthly_reliability(new.profile_id, new.shift_date);
  return new;
end; $$;

drop trigger if exists schedules_update_monthly_reliability on public.schedules;
create trigger schedules_update_monthly_reliability
after insert or update or delete on public.schedules
for each row execute function public.sync_schedule_to_reliability();

create or replace function public.sync_attendance_to_reliability()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_monthly_reliability(old.profile_id, old.work_date);
    return old;
  end if;
  perform public.refresh_monthly_reliability(new.profile_id, new.work_date);
  return new;
end; $$;

drop trigger if exists attendance_update_monthly_reliability on public.attendance_logs;
create trigger attendance_update_monthly_reliability
after insert or update or delete on public.attendance_logs
for each row execute function public.sync_attendance_to_reliability();
