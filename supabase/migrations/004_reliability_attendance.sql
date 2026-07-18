create table public.attendance_logs (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  work_date date not null,
  login_at timestamptz,
  logout_at timestamptz,
  source_file text,
  created_at timestamptz not null default now(),
  unique(profile_id, work_date)
);
alter table public.attendance_logs enable row level security;
create policy "users view own attendance or admins view all" on public.attendance_logs for select to authenticated using (profile_id=auth.uid() or public.is_admin());
create policy "admins manage attendance logs" on public.attendance_logs for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Monthly reliability: worked hours / scheduled working hours.
-- Excused codes (VL, ML, MDL, APE, HO, RD, LWOP) do not reduce the denominator.
create or replace function public.refresh_monthly_reliability(target_profile uuid, target_month date)
returns void language plpgsql security definer set search_path=public as $$
declare scheduled_hours numeric := 0; worked_hours numeric := 0; result numeric := 100;
begin
  select coalesce(sum(case when coalesce(attendance_code,'') in ('VL','ML','MDL','APE','HO','RD','LWOP') then 0 else 8 end),0) into scheduled_hours
  from schedules where profile_id=target_profile and date_trunc('month',shift_date)=date_trunc('month',target_month);
  select coalesce(sum(least(8, greatest(0, extract(epoch from (logout_at-login_at))/3600))),0) into worked_hours
  from attendance_logs where profile_id=target_profile and date_trunc('month',work_date)=date_trunc('month',target_month);
  if scheduled_hours > 0 then result := round(least(100,worked_hours/scheduled_hours*100),2); end if;
  insert into kpi_scores(profile_id,score_month,reliability) values(target_profile,date_trunc('month',target_month)::date,result)
  on conflict(profile_id,score_month) do update set reliability=excluded.reliability;
end; $$;
