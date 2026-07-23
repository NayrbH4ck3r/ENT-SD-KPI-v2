-- Consolidates ticket_monitoring_records and ticket_reported_records into one table,
-- "Ticket Compliance". A single monthly Excel upload now populates this table, and the
-- Ticket Monitoring / Ticket Reported tabs are just two filtered views over it:
--   * Ticket Monitoring = rows whose ticket_state is one of the "open" states
--   * Ticket Reported   = every row for the month, judged by compliance_count

create table if not exists public.ticket_compliance_records (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.profiles(id) on delete cascade,
  ticket_number text not null unique,
  ticket_state text not null default 'Opened',
  opened_at timestamptz,
  reported_at timestamptz,
  compliance_count text,
  remarks text not null default 'For Validation',
  channel text,
  configuration_item text,
  account_name text,
  classification text,
  category text,
  short_description text,
  assignment_group text,
  parent_ticket text,
  response_time text,
  resolution_code text,
  proactive_case text,
  created_at timestamptz not null default now()
);

alter table public.ticket_compliance_records
  add constraint ticket_compliance_records_remarks_check
  check (remarks in ('For Validation','Valid','Invalid'));

alter table public.ticket_compliance_records enable row level security;
create policy "users view own or admin tickets" on public.ticket_compliance_records
  for select to authenticated using (profile_id = auth.uid() or public.is_admin());
create policy "admins manage tickets" on public.ticket_compliance_records
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Migrate any existing data from the old two tables, if they exist.
do $$
begin
  if to_regclass('public.ticket_monitoring_records') is not null then
    insert into public.ticket_compliance_records
      (profile_id, ticket_number, ticket_state, opened_at, remarks, channel,
       configuration_item, account_name, classification, category, short_description,
       assignment_group, parent_ticket, response_time, resolution_code, proactive_case)
    select profile_id, ticket_number, ticket_state, opened_at, remarks, channel,
           configuration_item, account_name, classification, category, short_description,
           assignment_group, parent_ticket, response_time, resolution_code, proactive_case
    from public.ticket_monitoring_records
    on conflict (ticket_number) do nothing;
  end if;

  if to_regclass('public.ticket_reported_records') is not null then
    insert into public.ticket_compliance_records
      (profile_id, ticket_number, opened_at, reported_at, compliance_count, channel,
       configuration_item, account_name, classification, category, short_description,
       assignment_group, parent_ticket, response_time, resolution_code, proactive_case)
    select profile_id, ticket_number, opened_at, reported_at, compliance_count, channel,
           configuration_item, account_name, classification, category, short_description,
           assignment_group, parent_ticket, response_time, resolution_code, proactive_case
    from public.ticket_reported_records
    on conflict (ticket_number) do update set
      reported_at = excluded.reported_at,
      compliance_count = excluded.compliance_count;
  end if;
end $$;

-- Point the Ticket Compliance KPI formula at the unified table. Same formula as
-- migration 015: monitoring score = invalid-tagged / total; reported score =
-- (total - has-compliance-count) / total; kpi = average of the two.
create or replace function public.refresh_monthly_ticket_compliance(target_profile uuid, target_month date)
returns void language plpgsql security definer set search_path=public as $$
declare
  total_tickets numeric := 0;
  invalid_tagged numeric := 0;
  has_compliance_count numeric := 0;
  monitoring_score numeric := 100;
  reported_score numeric := 100;
begin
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

create or replace function public.sync_ticket_compliance_records_to_kpi()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_monthly_ticket_compliance(old.profile_id, old.opened_at::date);
    return old;
  end if;
  perform public.refresh_monthly_ticket_compliance(new.profile_id, new.opened_at::date);
  return new;
end; $$;

drop trigger if exists ticket_compliance_records_update_monthly on public.ticket_compliance_records;
create trigger ticket_compliance_records_update_monthly
after insert or update or delete on public.ticket_compliance_records
for each row execute function public.sync_ticket_compliance_records_to_kpi();

-- Old tables and their trigger are no longer used once the app is switched over to
-- ticket_compliance_records. Safe to drop after you've confirmed the migrated data
-- above looks correct. Left commented out so nothing is destroyed automatically.
-- drop trigger if exists ticket_changes_update_monthly_compliance on public.ticket_reported_records;
-- drop table if exists public.ticket_monitoring_records;
-- drop table if exists public.ticket_reported_records;
