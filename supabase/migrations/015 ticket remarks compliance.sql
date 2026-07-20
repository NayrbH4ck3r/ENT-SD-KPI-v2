-- Replaces the boolean is_monitoring_invalid flag with a 3-state Remarks dropdown
-- (For Validation / Valid / Invalid), and updates the Monitoring KPI formula so a
-- ticket tagged Invalid counts automatically as compliant.
--
-- New formula: Monitoring score = (# tickets tagged "Invalid") / (total tickets
-- created that month) * 100.

alter table public.ticket_records add column if not exists remarks text not null default 'For Validation';
alter table public.ticket_records add constraint ticket_records_remarks_check check (remarks in ('For Validation','Valid','Invalid'));

-- Carry over any tickets already marked invalid under the old boolean flag, so
-- nothing that was previously validated gets reset back to "For Validation".
update public.ticket_records set remarks = 'Invalid' where is_monitoring_invalid = true;

alter table public.ticket_records drop column if exists is_monitoring_invalid;

create or replace function public.refresh_monthly_ticket_compliance(target_profile uuid, target_month date)
returns void language plpgsql security definer set search_path=public as $$
declare
  total_tickets numeric := 0;
  invalid_tagged numeric := 0;
  reported_missing numeric := 0;
  monitoring_score numeric := 100;
  reported_score numeric := 100;
begin
  select count(*), count(*) filter(where remarks = 'Invalid'), count(*) filter(where reported_at is null)
  into total_tickets, invalid_tagged, reported_missing
  from ticket_records
  where profile_id = target_profile and date_trunc('month', opened_at) = date_trunc('month', target_month);

  if total_tickets > 0 then
    -- Invalid-tagged tickets count as compliant: score is invalid_tagged / total.
    monitoring_score := round((invalid_tagged / total_tickets) * 100, 2);
    reported_score := round(((total_tickets - reported_missing) / total_tickets) * 100, 2);
  end if;

  insert into kpi_scores(profile_id, score_month, ticket_compliance)
  values (target_profile, date_trunc('month', target_month)::date, round((monitoring_score + reported_score) / 2, 2))
  on conflict (profile_id, score_month) do update set ticket_compliance = excluded.ticket_compliance;
end; $$;

-- The existing trigger (ticket_changes_update_monthly_compliance, from migration 005)
-- already fires on any insert/update of ticket_records, so no trigger change needed —
-- it will pick up the new function body automatically.
