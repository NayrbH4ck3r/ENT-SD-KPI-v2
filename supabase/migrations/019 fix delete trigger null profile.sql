-- Fixes: "Failed to delete table row ... null value in column profile_id of relation
-- kpi_scores violates not-null constraint".
--
-- Root cause: the legacy trigger function public.sync_ticket_compliance_to_kpi()
-- (from migration 005, bound to the deprecated public.ticket_records table) always
-- reads NEW.profile_id / NEW.opened_at. On a DELETE, Postgres has no NEW row — every
-- field is NULL — so it called refresh_monthly_ticket_compliance(NULL, NULL), which
-- then tried to INSERT INTO kpi_scores with profile_id = NULL and blew up on the
-- NOT NULL constraint. Migration 016's newer trigger (sync_ticket_compliance_records_to_kpi,
-- on ticket_compliance_records) already guards this correctly with OLD; this migration
-- brings the old one up to the same standard and adds a defensive NULL-guard directly
-- inside refresh_monthly_ticket_compliance so this class of bug can't resurface even
-- if another caller passes a bad profile/month.

-- 1. Defensive guard: never let a NULL profile reach the kpi_scores upsert.
create or replace function public.refresh_monthly_ticket_compliance(target_profile uuid, target_month date)
returns void language plpgsql security definer set search_path=public as $$
declare
  total_tickets numeric := 0;
  invalid_tagged numeric := 0;
  has_compliance_count numeric := 0;
  monitoring_score numeric := 100;
  reported_score numeric := 100;
begin
  if target_profile is null or target_month is null then
    return; -- nothing to compute — avoids the NOT NULL violation seen on delete
  end if;

  select count(*),
         count(*) filter(where remarks = 'Invalid'),
         count(*) filter(where compliance_count is not null and compliance_count <> '')
  into total_tickets, invalid_tagged, has_compliance_count
  from public.ticket_compliance_records
  where profile_id = target_profile and date_trunc('month', opened_at) = date_trunc('month', target_month);

  if total_tickets > 0 then
    monitoring_score := round((invalid_tagged / total_tickets) * 100, 2);
    reported_score := round(((total_tickets - has_compliance_count) / total_tickets) * 100, 2);
  end if;

  insert into public.kpi_scores(profile_id, score_month, ticket_compliance)
  values (target_profile, date_trunc('month', target_month)::date, round((monitoring_score + reported_score) / 2, 2))
  on conflict (profile_id, score_month) do update set ticket_compliance = excluded.ticket_compliance;
end; $$;

-- 2. Fix the legacy trigger function so it uses OLD on DELETE instead of NEW.
create or replace function public.sync_ticket_compliance_to_kpi()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_monthly_ticket_compliance(old.profile_id, old.opened_at::date);
    return old;
  end if;
  perform public.refresh_monthly_ticket_compliance(new.profile_id, new.opened_at::date);
  return new;
end; $$;

-- 3. Make sure the trigger on the legacy table actually covers delete (if your live
-- database already added "or delete" to this trigger without fixing the function,
-- this just re-confirms it; if it never had delete, this adds it safely now that the
-- function handles OLD correctly).
drop trigger if exists ticket_changes_update_monthly_compliance on public.ticket_records;
create trigger ticket_changes_update_monthly_compliance
after insert or update or delete on public.ticket_records
for each row execute function public.sync_ticket_compliance_to_kpi();

-- Optional cleanup: if you've fully switched over to ticket_compliance_records
-- (migration 016) and confirmed the migrated data looks right, the deprecated
-- ticket_records table — and this whole legacy trigger — can be dropped instead of
-- patched. That removes this failure mode permanently rather than just fixing it.
-- Uncomment once you're sure nothing in the app still reads ticket_records:
-- drop trigger if exists ticket_changes_update_monthly_compliance on public.ticket_records;
-- drop table if exists public.ticket_records;
