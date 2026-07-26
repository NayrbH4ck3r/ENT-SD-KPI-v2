-- The Weekly Schedule roster needs every team member's shifts visible to every
-- signed-in user (read-only), not just admins and the row owner. Writes stay
-- admin-only via the existing "admins manage schedules" policy — this migration
-- only changes who can SELECT.

drop policy if exists "users view own or admin schedules" on public.schedules;

create policy "schedules readable by signed in users" on public.schedules
  for select to authenticated using (true);

-- "admins manage schedules" (insert/update/delete, and select via for all)
-- already exists from migration 001 and still restricts writes to admins.
