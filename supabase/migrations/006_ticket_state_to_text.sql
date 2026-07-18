-- The original ticket_state enum only allowed 6 values, but real ServiceNow exports
-- include additional states (Open, Closed, Resolved, Cancelled, Endorsed - FSM, etc).
-- Converting to free-form text avoids rejecting entire import batches on unrecognized states.
alter table public.ticket_records
  alter column ticket_state type text using ticket_state::text;
 
-- Optional cleanup: the enum type is no longer used anywhere after the change above.
-- Safe to drop it. Comment this out if you'd rather keep it around for reference.
drop type if exists public.ticket_state;
