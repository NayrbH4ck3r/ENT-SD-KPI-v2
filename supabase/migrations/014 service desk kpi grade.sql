-- Adds a second, 1-5 scale "KPI grade" for Service Desk Agent scorecards, matching the
-- rating/grading logic from the reference app (app.js): each metric's raw 0-100 value
-- is first converted into a 1-5 star rating (1 = best), then the ratings themselves
-- (not the raw percentages) are combined using the same 30/20/20/10/10/10 weights
-- already used for kpi_score. This is purely additive — kpi_score (the 0-100% column)
-- is untouched and keeps working exactly as before. kpi_grade is shown alongside it.
--
-- Reference thresholds ported from app.js:
--   Reliability / Attendance : 100 -> 1, >=97 -> 2, >=95 -> 3, >=90 -> 4, else 5
--   Ticket Compliance, Knowledge Check, Communication QA (scoreQuality):
--                               100 -> 1, >=90 -> 2, >=80 -> 3, >=75 -> 4, else 5
--   MTTR                      : >=90 -> 1, >=85 -> 2, >=80 -> 3, >=65 -> 4, else 5
--   First Response (minutes)  : <=5 -> 1, <=10 -> 2, <=20 -> 3, <=30 -> 4, else 5
-- A null/0 (no data) input for any metric makes that metric's rating 0, and any
-- rating of 0 makes the overall kpi_grade null ("Needs Data"), same as the reference.

alter table public.kpi_scores add column if not exists kpi_grade numeric(3,2);

create or replace function public.rating_reliability(value numeric)
returns int language sql immutable as $$
  select case
    when value is null or value = 0 then 0
    when value >= 100 then 1
    when value >= 97  then 2
    when value >= 95  then 3
    when value >= 90  then 4
    else 5
  end
$$;

create or replace function public.rating_percent_standard(value numeric)
returns int language sql immutable as $$
  select case
    when value is null or value = 0 then 0
    when value >= 100 then 1
    when value >= 90  then 2
    when value >= 80  then 3
    when value >= 75  then 4
    else 5
  end
$$;

create or replace function public.rating_mttr(value numeric)
returns int language sql immutable as $$
  select case
    when value is null or value = 0 then 0
    when value >= 90 then 1
    when value >= 85 then 2
    when value >= 80 then 3
    when value >= 65 then 4
    else 5
  end
$$;

create or replace function public.rating_first_response_minutes(value numeric)
returns int language sql immutable as $$
  select case
    when value is null or value = 0 then 0
    when value <= 5  then 1
    when value <= 10 then 2
    when value <= 20 then 3
    when value <= 30 then 4
    else 5
  end
$$;

create or replace function public.compute_service_desk_kpi_grade()
returns trigger language plpgsql as $$
declare
  r_att  int := public.rating_reliability(new.reliability);
  r_tkt  int := public.rating_percent_standard(new.ticket_compliance);
  r_know int := public.rating_percent_standard(new.knowledge_check);
  r_comm int := public.rating_percent_standard(new.communication_qa);
  r_mttr int := public.rating_mttr(new.mttr);
  r_fr   int := public.rating_first_response_minutes(new.avg_response_minutes);
begin
  if r_att > 0 and r_tkt > 0 and r_know > 0 and r_comm > 0 and r_mttr > 0 and r_fr > 0 then
    new.kpi_grade := round(
      r_att  * .30 +
      r_tkt  * .20 +
      r_fr   * .20 +
      r_know * .10 +
      r_mttr * .10 +
      r_comm * .10
    , 2);
  else
    new.kpi_grade := null;
  end if;
  return new;
end; $$;

drop trigger if exists kpi_scores_compute_grade on public.kpi_scores;
create trigger kpi_scores_compute_grade
before insert or update on public.kpi_scores
for each row execute function public.compute_service_desk_kpi_grade();

-- Backfill kpi_grade for every existing row (re-fires the trigger above with no
-- actual data change).
update public.kpi_scores set profile_id = profile_id;
