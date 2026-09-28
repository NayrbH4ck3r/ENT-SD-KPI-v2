-- Store the KPI Matrix month separately from the date on which QA was completed.
-- Existing reviews keep their original behaviour: their review-date month is used.
alter table public.communication_qa_reviews
  add column if not exists kpi_month date;

update public.communication_qa_reviews
set kpi_month = date_trunc('month', review_date)::date
where kpi_month is null;

alter table public.communication_qa_reviews
  alter column kpi_month set default date_trunc('month', current_date)::date,
  alter column kpi_month set not null;

alter table public.communication_qa_reviews
  drop constraint if exists communication_qa_reviews_kpi_month_first_day;

alter table public.communication_qa_reviews
  add constraint communication_qa_reviews_kpi_month_first_day
  check (kpi_month = date_trunc('month', kpi_month)::date);

-- Recalculate the selected Matrix month whenever QA is created or changed.
-- If an edited review moves to another KPI month, the original month is also refreshed.
create or replace function public.sync_communication_qa_to_kpi()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  target_month date := date_trunc('month', coalesce(new.kpi_month, new.review_date))::date;
  previous_month date;
  monthly_qa numeric(5,2);
begin
  select round(avg(total_score), 2) into monthly_qa
  from public.communication_qa_reviews
  where profile_id = new.profile_id
    and date_trunc('month', coalesce(kpi_month, review_date)) = target_month;

  insert into public.kpi_scores (profile_id, score_month, communication_qa)
  values (new.profile_id, target_month, coalesce(monthly_qa, 0))
  on conflict (profile_id, score_month)
  do update set communication_qa = case
    when kpi_scores.manual_overrides ? 'communication_qa' then kpi_scores.communication_qa
    else excluded.communication_qa
  end;

  if tg_op = 'UPDATE' then
    previous_month := date_trunc('month', coalesce(old.kpi_month, old.review_date))::date;
    if old.profile_id <> new.profile_id or previous_month <> target_month then
      select round(avg(total_score), 2) into monthly_qa
      from public.communication_qa_reviews
      where profile_id = old.profile_id
        and date_trunc('month', coalesce(kpi_month, review_date)) = previous_month;

      insert into public.kpi_scores (profile_id, score_month, communication_qa)
      values (old.profile_id, previous_month, coalesce(monthly_qa, 0))
      on conflict (profile_id, score_month)
      do update set communication_qa = case
        when kpi_scores.manual_overrides ? 'communication_qa' then kpi_scores.communication_qa
        else excluded.communication_qa
      end;
    end if;
  end if;
  return new;
end;
$$;
