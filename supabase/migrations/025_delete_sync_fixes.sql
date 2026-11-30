-- Keep Communication QA and ticket-compliance KPIs accurate after records are deleted.
-- QA reviews may be assigned to a KPI Matrix month different from their review date.

create or replace function public.refresh_monthly_communication_qa(
  target_profile uuid,
  target_month date
)
returns void language plpgsql security definer set search_path=public as $$
declare
  monthly_qa numeric(5,2);
  normalized_month date := date_trunc('month', target_month)::date;
begin
  if target_profile is null or normalized_month is null then
    return;
  end if;

  select round(avg(total_score), 2)
  into monthly_qa
  from public.communication_qa_reviews
  where profile_id = target_profile
    and date_trunc('month', coalesce(kpi_month, review_date))::date = normalized_month;

  insert into public.kpi_scores (profile_id, score_month, communication_qa)
  values (target_profile, normalized_month, coalesce(monthly_qa, 0))
  on conflict (profile_id, score_month)
  do update set communication_qa = case
    when kpi_scores.manual_overrides ? 'communication_qa' then kpi_scores.communication_qa
    else excluded.communication_qa
  end;
end;
$$;

create or replace function public.sync_communication_qa_to_kpi()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  new_month date;
  old_month date;
begin
  if tg_op = 'DELETE' then
    perform public.refresh_monthly_communication_qa(
      old.profile_id,
      date_trunc('month', coalesce(old.kpi_month, old.review_date))::date
    );
    return old;
  end if;

  new_month := date_trunc('month', coalesce(new.kpi_month, new.review_date))::date;
  perform public.refresh_monthly_communication_qa(new.profile_id, new_month);

  if tg_op = 'UPDATE' then
    old_month := date_trunc('month', coalesce(old.kpi_month, old.review_date))::date;
    if old.profile_id <> new.profile_id or old_month <> new_month then
      perform public.refresh_monthly_communication_qa(old.profile_id, old_month);
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists communication_qa_updates_monthly_kpi on public.communication_qa_reviews;
create trigger communication_qa_updates_monthly_kpi
after insert or update or delete on public.communication_qa_reviews
for each row execute function public.sync_communication_qa_to_kpi();

-- Delete uploaded ticket data through one admin-only operation. Database-side
-- month matching avoids client-side timestamp range and RLS count inconsistencies.
create or replace function public.admin_delete_ticket_compliance_months(
  p_months date[],
  p_profile_id uuid default null
)
returns integer language plpgsql security definer set search_path=public as $$
declare
  deleted_count integer;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.';
  end if;

  if coalesce(array_length(p_months, 1), 0) = 0 then
    return 0;
  end if;

  delete from public.ticket_compliance_records
  where opened_at is not null
    and date_trunc('month', opened_at at time zone 'UTC')::date = any (
      select date_trunc('month', selected_month)::date
      from unnest(p_months) as selected_month
    )
    and (p_profile_id is null or profile_id = p_profile_id);

  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

grant execute on function public.admin_delete_ticket_compliance_months(date[], uuid) to authenticated;
