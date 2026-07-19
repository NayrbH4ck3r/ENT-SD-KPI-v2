-- Adds exam attempts (agent results), locks down correct_answer from ever reaching
-- standard users, and syncs completed exams into the Knowledge Check KPI.

alter table public.exam_questions add column if not exists created_at timestamptz not null default now();

-- Standard users must never SELECT the base exam_questions table directly (it contains
-- correct_answer). They read from the exam_questions_public view instead. Admins still
-- use the base table for the exam builder.
drop policy if exists "questions follow exam access" on public.exam_questions;
create policy "admins select exam questions" on public.exam_questions for select to authenticated using (public.is_admin());

-- Safe, answer-free view for agents taking a published exam.
create or replace view public.exam_questions_public as
select eq.id, eq.exam_id, eq.question, eq.choices, eq.points, eq.created_at
from public.exam_questions eq
join public.knowledge_exams e on e.id = eq.exam_id
where e.is_published = true;

grant select on public.exam_questions_public to authenticated;

create table public.exam_attempts (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.knowledge_exams(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  earned_points numeric(6,2) not null default 0,
  total_points numeric(6,2) not null default 0,
  score_percentage numeric(5,2) generated always as (
    case when total_points > 0 then round(earned_points/total_points*100, 2) else 0 end
  ) stored,
  answers jsonb not null default '{}',
  completed_at timestamptz not null default now(),
  unique(exam_id, profile_id)
);

alter table public.exam_attempts enable row level security;
create policy "users view own attempts or admin all" on public.exam_attempts for select to authenticated using (profile_id = auth.uid() or public.is_admin());
create policy "admins manage attempts" on public.exam_attempts for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Grading happens only inside this security definer function, so correct_answer never
-- has to be sent to the browser at any point in the taking flow.
create or replace function public.submit_exam_attempt(p_exam_id uuid, p_answers jsonb)
returns public.exam_attempts language plpgsql security definer set search_path=public as $$
declare
  earned numeric(6,2) := 0;
  total numeric(6,2) := 0;
  q record;
  given text;
  result public.exam_attempts;
begin
  for q in select id, points, correct_answer from public.exam_questions where exam_id = p_exam_id loop
    total := total + coalesce(q.points, 1);
    given := p_answers ->> q.id::text;
    if given is not null and given = q.correct_answer then
      earned := earned + coalesce(q.points, 1);
    end if;
  end loop;

  if total = 0 then
    raise exception 'This exam has no questions yet.';
  end if;

  insert into public.exam_attempts(exam_id, profile_id, earned_points, total_points, answers, completed_at)
  values (p_exam_id, auth.uid(), earned, total, p_answers, now())
  on conflict (exam_id, profile_id) do update
    set earned_points = excluded.earned_points,
        total_points = excluded.total_points,
        answers = excluded.answers,
        completed_at = excluded.completed_at
  returning * into result;

  return result;
end; $$;

grant execute on function public.submit_exam_attempt(uuid, jsonb) to authenticated;

-- Sync each completed attempt into the employee's monthly Knowledge Check KPI (10% weight).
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
  do update set knowledge_check = excluded.knowledge_check;
  return new;
end;
$$;

create trigger exam_attempts_update_monthly_kpi
after insert or update on public.exam_attempts
for each row execute function public.sync_knowledge_check_to_kpi();
