create or replace function public.refresh_monthly_ticket_compliance(target_profile uuid, target_month date)
returns void language plpgsql security definer set search_path=public as $$
declare total_tickets numeric := 0; invalid_tickets numeric := 0; reported_missing numeric := 0; monitoring_score numeric := 100; reported_score numeric := 100;
begin
  select count(*), count(*) filter(where is_monitoring_invalid), count(*) filter(where reported_at is null)
  into total_tickets, invalid_tickets, reported_missing
  from ticket_records where profile_id=target_profile and date_trunc('month', opened_at)=date_trunc('month', target_month);
  if total_tickets > 0 then
    monitoring_score := round(((total_tickets-invalid_tickets)/total_tickets)*100,2);
    reported_score := round(((total_tickets-reported_missing)/total_tickets)*100,2);
  end if;
  insert into kpi_scores(profile_id,score_month,ticket_compliance) values(target_profile,date_trunc('month',target_month)::date,round((monitoring_score+reported_score)/2,2))
  on conflict(profile_id,score_month) do update set ticket_compliance=excluded.ticket_compliance;
end; $$;

create or replace function public.sync_ticket_compliance_to_kpi()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  perform public.refresh_monthly_ticket_compliance(new.profile_id, new.opened_at::date);
  return new;
end; $$;
create trigger ticket_changes_update_monthly_compliance after insert or update on public.ticket_records for each row execute function public.sync_ticket_compliance_to_kpi();
