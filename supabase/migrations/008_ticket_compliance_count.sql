-- "Compliance Count" from the Ticket Monitoring workbook: blank means the ticket is
-- compliant for the Ticket Reported KPI; any value in the cell means it's not.
alter table public.ticket_records add column compliance_count text;
