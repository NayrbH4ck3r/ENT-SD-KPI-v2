-- Sync each completed QA review into the employee's monthly Communication QA KPI.
create or replace function public.sync_communication_qa_to_kpi()
returns trigger language plpgsql security definer set search_path=public as $$
declare month_start date := date_trunc('month', new.review_date)::date;
declare monthly_qa numeric(5,2);
begin
  select round(avg(total_score), 2) into monthly_qa
  from public.communication_qa_reviews
  where profile_id = new.profile_id and date_trunc('month', review_date) = date_trunc('month', new.review_date);

  insert into public.kpi_scores (profile_id, score_month, communication_qa)
  values (new.profile_id, month_start, monthly_qa)
  on conflict (profile_id, score_month)
  do update set communication_qa = excluded.communication_qa;
  return new;
end;
$$;

create trigger communication_qa_updates_monthly_kpi
after insert or update on public.communication_qa_reviews
for each row execute function public.sync_communication_qa_to_kpi();
