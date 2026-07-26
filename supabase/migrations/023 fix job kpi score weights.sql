-- Fixes: Sr. Service Desk Agent / Shift Supervisor / Head kpi_score formulas silently
-- dropped "Service Level & Responsiveness" from the weighted sum.
--
-- Root cause: migration 007_job_kpi_scores.sql accidentally defined the table and its
-- scoring trigger TWICE in one file. The second (winning) version of
-- compute_job_kpi_score() omitted service_level_responsiveness entirely, so the three
-- non-Service-Desk-Agent job titles were scoring against 80%, 75%, and 75% of their
-- on-screen weights instead of 100%.
--
-- This migration is purely additive: it does not touch "create table" at all (so it's
-- safe to run against any existing database regardless of which version of migration
-- 007 happened to apply), it only:
--   1. Defensively ensures the service_level_responsiveness column exists, in case any
--      environment ended up with the second (broken) table definition.
--   2. Re-applies compute_job_kpi_score() with the correct weights (matching the
--      weight labels already shown in the app's JOB_METRIC_CONFIG).
--   3. Re-attaches the trigger (drop-if-exists + create, same pattern as migrations
--      013/019/020/021).
--   4. Backfills kpi_score on every existing job_kpi_scores row so historical data
--      reflects the corrected formula immediately, with no manual re-entry needed.

-- 1. Defensive column guard -----------------------------------------------------------
alter table public.job_kpi_scores
  add column if not exists service_level_responsiveness numeric(5,2);

-- (Only add the range check if the column didn't already carry one; wrapped so this
-- migration can't fail on a database where the check already exists.)
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'job_kpi_scores_service_level_responsiveness_check'
  ) then
    alter table public.job_kpi_scores
      add constraint job_kpi_scores_service_level_responsiveness_check
      check (service_level_responsiveness between 0 and 100);
  end if;
end $$;

-- 2. Corrected weighted formula --------------------------------------------------------
-- Weights now sum to 100% for every job title, matching JOB_METRIC_CONFIG in
-- app/dashboard/ui.tsx:
--   Sr. Service Desk Agent : Reliability 30, Escalation Support 20,
--                            Service Level & Responsiveness 20,
--                            Ticket Quality/Resolution 10, Knowledge Check 10, MTTR 10
--   Shift Supervisor       : Service Level & Responsiveness 25, Reliability 20,
--                            Coaching Monitoring Compliance 20,
--                            Escalation Support 15, Ticket Quality/Resolution 10, MTTR 10
--   Head                   : Ticket Handling & Quality 30,
--                            Service Level & Responsiveness 30, Reliability 25, MTTR 15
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
      coalesce(new.service_level_responsiveness,0) * .30 +
      coalesce(new.team_attendance_reliability,0) * .25 +
      coalesce(new.mttr,0) * .15, 2);
  end if;
  return new;
end; $$;

-- 3. Re-attach the trigger --------------------------------------------------------------
drop trigger if exists job_kpi_scores_compute on public.job_kpi_scores;
create trigger job_kpi_scores_compute
before insert or update on public.job_kpi_scores
for each row execute function public.compute_job_kpi_score();

-- 4. Backfill existing rows with the corrected formula -----------------------------------
-- No-op update re-fires the BEFORE UPDATE trigger above for every existing row, the
-- same backfill pattern used in migration 014.
update public.job_kpi_scores set profile_id = profile_id;
