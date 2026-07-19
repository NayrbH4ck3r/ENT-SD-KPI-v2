-- KPI scores for job titles other than Service Desk Agent (whose scores live in kpi_scores).
-- Each title has a different weighting, so kpi_score is computed by trigger instead of a
-- single generated column expression.
create table public.job_kpi_scores (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  score_month date not null,
  escalation_support_responsiveness numeric(5,2) check (escalation_support_responsiveness between 0 and 100),
  service_level_responsiveness numeric(5,2) check (service_level_responsiveness between 0 and 100),
  reliability numeric(5,2) check (reliability between 0 and 100),
  knowledge_check numeric(5,2) check (knowledge_check between 0 and 100),
  ticket_quality_resolution numeric(5,2) check (ticket_quality_resolution between 0 and 100),
  team_attendance_reliability numeric(5,2) check (team_attendance_reliability between 0 and 100),
  coaching_monitoring_compliance numeric(5,2) check (coaching_monitoring_compliance between 0 and 100),
  ticket_handling_quality numeric(5,2) check (ticket_handling_quality between 0 and 100),
  mttr numeric(5,2) check (mttr between 0 and 100),
  kpi_score numeric(5,2),
  created_at timestamptz not null default now(),
  unique(profile_id, score_month)
);

create or replace function public.compute_job_kpi_score()
returns trigger language plpgsql security definer set search_path=public as $$
declare title public.job_title;
begin
  select job_title into title from public.profiles where id = new.profile_id;

  if title = 'Sr. Service Desk Agent' then
    new.kpi_score := round(
      coalesce(new.escalation_support_responsiveness,0) * .20 +
      coalesce(new.service_level_responsiveness,0) * .20 +
      coalesce(new.reliability,0) * .30 +
      coalesce(new.knowledge_check,0) * .10 +
      coalesce(new.ticket_quality_resolution,0) * .10 +
      coalesce(new.mttr,0) * .10, 2);
  elsif title = 'Shift Supervisor' then
    new.kpi_score := round(
      coalesce(new.escalation_support_responsiveness,0) * .15 +
      coalesce(new.service_level_responsiveness,0) * .25 +
      coalesce(new.team_attendance_reliability,0) * .20 +
      coalesce(new.coaching_monitoring_compliance,0) * .20 +
      coalesce(new.mttr,0) * .10 +
      coalesce(new.ticket_quality_resolution,0) * .10, 2);
  elsif title = 'Head' then
    new.kpi_score := round(
      coalesce(new.ticket_handling_quality,0) * .30 +
      coalesce(new.team_attendance_reliability,0) * .30 +
      coalesce(new.service_level_responsiveness,0) * .25 +
      coalesce(new.mttr,0) * .15, 2);
  end if;
  return new;
end; $$;

create trigger job_kpi_scores_compute
before insert or update on public.job_kpi_scores
for each row execute function public.compute_job_kpi_score();

alter table public.job_kpi_scores enable row level security;
create policy "users view own or admin job kpis" on public.job_kpi_scores for select to authenticated using (profile_id = auth.uid() or public.is_admin());
create policy "admins manage job kpis" on public.job_kpi_scores for all to authenticated using (public.is_admin()) with check (public.is_admin());

create table public.job_kpi_scores (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  score_month date not null,
  escalation_support_responsiveness numeric(5,2) check (escalation_support_responsiveness between 0 and 100),
  service_level_minutes numeric(6,2) check (service_level_minutes >= 0),
  reliability numeric(5,2) check (reliability between 0 and 100),
  knowledge_check numeric(5,2) check (knowledge_check between 0 and 100),
  ticket_quality_resolution numeric(5,2) check (ticket_quality_resolution between 0 and 100),
  team_attendance_reliability numeric(5,2) check (team_attendance_reliability between 0 and 100),
  coaching_monitoring_compliance numeric(5,2) check (coaching_monitoring_compliance between 0 and 100),
  ticket_handling_quality numeric(5,2) check (ticket_handling_quality between 0 and 100),
  mttr numeric(5,2) check (mttr between 0 and 100),
  kpi_score numeric(5,2),
  created_at timestamptz not null default now(),
  unique(profile_id, score_month)
);

create or replace function public.compute_job_kpi_score()
returns trigger language plpgsql security definer set search_path=public as $$
declare title public.job_title;
begin
  select job_title into title from public.profiles where id = new.profile_id;
  if title = 'Sr. Service Desk Agent' then
    new.kpi_score := round(
      coalesce(new.escalation_support_responsiveness,0)*.20 +
      coalesce(new.reliability,0)*.30 +
      coalesce(new.knowledge_check,0)*.10 +
      coalesce(new.ticket_quality_resolution,0)*.10 +
      coalesce(new.mttr,0)*.10, 2);
  elsif title = 'Shift Supervisor' then
    new.kpi_score := round(
      coalesce(new.escalation_support_responsiveness,0)*.15 +
      coalesce(new.team_attendance_reliability,0)*.20 +
      coalesce(new.coaching_monitoring_compliance,0)*.20 +
      coalesce(new.mttr,0)*.10 +
      coalesce(new.ticket_quality_resolution,0)*.10, 2);
  elsif title = 'Head' then
    new.kpi_score := round(
      coalesce(new.ticket_handling_quality,0)*.30 +
      coalesce(new.team_attendance_reliability,0)*.30 +
      coalesce(new.mttr,0)*.15, 2);
  end if;
  return new;
end; $$;

create trigger job_kpi_scores_compute before insert or update on public.job_kpi_scores for each row execute function public.compute_job_kpi_score();
alter table public.job_kpi_scores enable row level security;
create policy "users view own or admin job kpis" on public.job_kpi_scores for select to authenticated using (profile_id = auth.uid() or public.is_admin());
create policy "admins manage job kpis" on public.job_kpi_scores for all to authenticated using (public.is_admin()) with check (public.is_admin());
