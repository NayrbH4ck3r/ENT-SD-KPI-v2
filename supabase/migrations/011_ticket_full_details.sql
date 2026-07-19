alter table public.ticket_records
  add column if not exists channel text,
  add column if not exists configuration_item text,
  add column if not exists account_name text,
  add column if not exists classification text,
  add column if not exists category text,
  add column if not exists short_description text,
  add column if not exists assignment_group text,
  add column if not exists parent_ticket text,
  add column if not exists response_time text,
  add column if not exists resolution_code text,
  add column if not exists proactive_case text;
