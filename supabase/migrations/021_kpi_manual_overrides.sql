-- Lets an admin manually edit Service Desk Agent metrics that are normally
-- auto-synced from real activity (Reliability, Knowledge Check, Ticket
-- Compliance, Communication QA, First Response). A manual edit is tracked
-- per-field in manual_overrides; the sync triggers skip any field that's
-- been manually overridden, so a later real-world event (new ticket, new QA
-- review, etc.) can no longer silently overwrite the admin's correction.

alter table public.kpi_scores add column if not exists manual_overrides jsonb not null default '{}'::jsonb;

-- 1. Communication QA sync — respects override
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
  do update set communication_qa = case when kpi_scores.manual_overrides ? 'communication_qa' then kpi_scores.communication_qa else excluded.communication_qa end;
  return new;
end;
$$;

-- 2. Knowledge Check sync — respects override
create or replace function public.sync_knowledge_check_to_kpi()
returns trigger language plpgsql security definer set search_path=public as $$
declare month_start date := date_trunc('month', new.completed_at)::date;
declare monthly_avg numeric(5,2);
begin
  select round(avg(score_percentage), 2) into monthly_avg
  from public.exam_attempts
  where profile_id = new.profile_id and date_trunc('month', completed_at) = date_trunc('month', new.completed_at);

  insert into public.kpi_scores (profile_id, score_month, knowledge_check)
  values (new.profile_id, month_start, monthly_avg)
  on conflict (profile_id, score_month)
  do update set knowledge_check = case when kpi_scores.manual_overrides ? 'knowledge_check' then kpi_scores.knowledge_check else excluded.knowledge_check end;
  return new;
end;
$$;

-- 3. Ticket Compliance sync — respects override
create or replace function public.refresh_monthly_ticket_compliance(target_profile uuid, target_month date)
returns void language plpgsql security definer set search_path=public as $$
declare
  total_tickets numeric := 0;
  invalid_tagged numeric := 0;
  has_compliance_count numeric := 0;
  monitoring_score numeric := 100;
  reported_score numeric := 100;
begin
  if target_profile is null or target_month is null then
    return;
  end if;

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
  on conflict (profile_id, score_month) do update set ticket_compliance = case when kpi_scores.manual_overrides ? 'ticket_compliance' then kpi_scores.ticket_compliance else excluded.ticket_compliance end;
end; $$;

-- 4. First Response sync — respects override (both columns)
create or replace function public.refresh_monthly_response_time(target_profile uuid, target_month date)
returns void language plpgsql security definer set search_path=public as $$
declare
  avg_seconds numeric;
  score numeric := 100;
  target_seconds numeric := 900;
begin
  select avg(extract(epoch from response_time::interval))
  into avg_seconds
  from public.ticket_records
  where profile_id = target_profile
    and date_trunc('month', opened_at) = date_trunc('month', target_month)
    and response_time is not null
    and response_time ~ '^[0-9]{1,3}:[0-5][0-9](:[0-5][0-9])?$';

  if avg_seconds is not null and avg_seconds > 0 then
    score := round(least(100, (target_seconds / avg_seconds) * 100), 2);
  end if;

  insert into public.kpi_scores(profile_id, score_month, first_response_time, avg_response_minutes)
  values (
    target_profile,
    date_trunc('month', target_month)::date,
    score,
    case when avg_seconds is not null then round(avg_seconds / 60, 2) else null end
  )
  on conflict (profile_id, score_month)
  do update set
    first_response_time = case when kpi_scores.manual_overrides ? 'first_response_time' then kpi_scores.first_response_time else excluded.first_response_time end,
    avg_response_minutes = case when kpi_scores.manual_overrides ? 'avg_response_minutes' then kpi_scores.avg_response_minutes else excluded.avg_response_minutes end;
end; $$;

-- 5. Reliability sync — respects override
create or replace function public.refresh_monthly_reliability(target_profile uuid, target_month date)
returns void language plpgsql security definer set search_path=public as $$
declare
  scheduled_hours numeric := 0;
  worked_hours numeric := 0;
  result numeric := 100;
begin
  select coalesce(sum(
    case
      when coalesce(attendance_code,'') in ('VL','ML','MDL','APE','HO','RD','LWOP') then 8
      when coalesce(attendance_code,'') = 'HD EL' then 4
      else 8
    end
  ),0) into scheduled_hours
  from schedules
  where profile_id=target_profile and date_trunc('month',shift_date)=date_trunc('month',target_month);

  select coalesce(sum(
    case
      when coalesce(s.attendance_code,'') in ('VL','ML','MDL','APE','HO','RD','LWOP') then 8
      when coalesce(s.attendance_code,'') = 'HD EL' then 4
      when coalesce(s.attendance_code,'') in ('SL','EL','ABS') then 0
      else greatest(0, least(8,
        extract(epoch from (
          (case when a.logout_at < a.login_at then a.logout_at + interval '1 day' else a.logout_at end)
          - a.login_at
        )) / 3600
        - greatest(0, extract(epoch from (a.login_at::time - s.start_time)) / 3600)
      ))
    end
  ),0) into worked_hours
  from schedules s
  left join attendance_logs a on a.profile_id = s.profile_id and a.work_date = s.shift_date
  where s.profile_id=target_profile and date_trunc('month',s.shift_date)=date_trunc('month',target_month);

  if scheduled_hours > 0 then
    result := round(least(100, worked_hours/scheduled_hours*100), 2);
  end if;

  insert into kpi_scores(profile_id,score_month,reliability)
  values(target_profile,date_trunc('month',target_month)::date,result)
  on conflict(profile_id,score_month) do update set reliability = case when kpi_scores.manual_overrides ? 'reliability' then kpi_scores.reliability else excluded.reliability end;
end; $$;

-- 6. RPC the admin form calls to save an edit AND mark those fields overridden
create or replace function public.admin_set_kpi_scores(p_profile_id uuid, p_score_month date, p_values jsonb)
returns public.kpi_scores language plpgsql security definer set search_path=public as $$
declare
  result public.kpi_scores;
  new_overrides jsonb;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.';
  end if;

  select coalesce(
    (select manual_overrides from public.kpi_scores where profile_id=p_profile_id and score_month=p_score_month),
    '{}'::jsonb
  ) into new_overrides;

  select new_overrides || coalesce(jsonb_object_agg(key, to_jsonb(true)), '{}'::jsonb)
  into new_overrides
  from jsonb_object_keys(p_values) as key;

  insert into public.kpi_scores (
    profile_id, score_month,
    reliability, knowledge_check, ticket_compliance, communication_qa, mttr, first_response_time,
    avg_response_minutes, manual_overrides
  )
  values (
    p_profile_id, p_score_month,
    coalesce((p_values->>'reliability')::numeric, 0),
    coalesce((p_values->>'knowledge_check')::numeric, 0),
    coalesce((p_values->>'ticket_compliance')::numeric, 0),
    coalesce((p_values->>'communication_qa')::numeric, 0),
    coalesce((p_values->>'mttr')::numeric, 90),
    coalesce((p_values->>'first_response_time')::numeric, 0),
    (p_values->>'avg_response_minutes')::numeric,
    new_overrides
  )
  on conflict (profile_id, score_month) do update set
    reliability = case when p_values ? 'reliability' then (p_values->>'reliability')::numeric else kpi_scores.reliability end,
    knowledge_check = case when p_values ? 'knowledge_check' then (p_values->>'knowledge_check')::numeric else kpi_scores.knowledge_check end,
    ticket_compliance = case when p_values ? 'ticket_compliance' then (p_values->>'ticket_compliance')::numeric else kpi_scores.ticket_compliance end,
    communication_qa = case when p_values ? 'communication_qa' then (p_values->>'communication_qa')::numeric else kpi_scores.communication_qa end,
    mttr = case when p_values ? 'mttr' then (p_values->>'mttr')::numeric else kpi_scores.mttr end,
    first_response_time = case when p_values ? 'first_response_time' then (p_values->>'first_response_time')::numeric else kpi_scores.first_response_time end,
    avg_response_minutes = case when p_values ? 'avg_response_minutes' then (p_values->>'avg_response_minutes')::numeric else kpi_scores.avg_response_minutes end,
    manual_overrides = new_overrides
  returning * into result;

  return result;
end; $$;

grant execute on function public.admin_set_kpi_scores(uuid, date, jsonb) to authenticated;

-- 7. RPC to remove an override and put a field back under auto-sync, recomputing it immediately
create or replace function public.admin_reset_kpi_override(p_profile_id uuid, p_score_month date, p_field text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_admin() then
    raise exception 'Admin access required.';
  end if;

  update public.kpi_scores
  set manual_overrides = manual_overrides - p_field
  where profile_id = p_profile_id and score_month = date_trunc('month', p_score_month)::date;

  if p_field = 'reliability' then
    perform public.refresh_monthly_reliability(p_profile_id, p_score_month);
  elsif p_field = 'ticket_compliance' then
    perform public.refresh_monthly_ticket_compliance(p_profile_id, p_score_month);
  elsif p_field in ('first_response_time','avg_response_minutes') then
    perform public.refresh_monthly_response_time(p_profile_id, p_score_month);
  elsif p_field = 'knowledge_check' then
    update public.kpi_scores k set knowledge_check = sub.avg
    from (select round(avg(score_percentage),2) as avg from public.exam_attempts where profile_id=p_profile_id and date_trunc('month',completed_at)=date_trunc('month',p_score_month)) sub
    where k.profile_id=p_profile_id and k.score_month=date_trunc('month',p_score_month)::date;
  elsif p_field = 'communication_qa' then
    update public.kpi_scores k set communication_qa = sub.avg
    from (select round(avg(total_score),2) as avg from public.communication_qa_reviews where profile_id=p_profile_id and date_trunc('month',review_date)=date_trunc('month',p_score_month)) sub
    where k.profile_id=p_profile_id and k.score_month=date_trunc('month',p_score_month)::date;
  end if;
end; $$;

grant execute on function public.admin_reset_kpi_override(uuid, date, text) to authenticated;
