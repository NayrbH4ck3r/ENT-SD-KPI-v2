-- Enterprise ServiceDesk KPI Monitoring System
create type public.account_role as enum ('admin', 'standard');
create type public.job_title as enum ('Service Desk Agent', 'Sr. Service Desk Agent', 'Shift Supervisor', 'Head');
create type public.ticket_state as enum ('Opened', 'In Progress', 'On Hold', 'Awaiting Client', 'Awaiting 3rd Party', 'Awaiting FSM');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  job_title public.job_title not null default 'Service Desk Agent',
  role public.account_role not null default 'standard',
  created_at timestamptz not null default now()
);

create table public.kpi_scores (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  score_month date not null,
  reliability numeric(5,2) not null default 0 check (reliability between 0 and 100),
  knowledge_check numeric(5,2) not null default 0 check (knowledge_check between 0 and 100),
  ticket_compliance numeric(5,2) not null default 0 check (ticket_compliance between 0 and 100),
  communication_qa numeric(5,2) not null default 0 check (communication_qa between 0 and 100),
  mttr numeric(5,2) not null default 90 check (mttr between 0 and 100),
  first_response_time numeric(5,2) not null default 0 check (first_response_time between 0 and 100),
  kpi_score numeric(5,2) generated always as ((reliability * .30) + (knowledge_check * .10) + (ticket_compliance * .20) + (communication_qa * .10) + (mttr * .10) + (first_response_time * .20)) stored,
  created_at timestamptz not null default now(),
  unique(profile_id, score_month)
);

create table public.schedules (
  id uuid primary key default gen_random_uuid(), profile_id uuid not null references public.profiles(id) on delete cascade,
  shift_date date not null, shift_name text not null, start_time time, end_time time, attendance_code text,
  created_at timestamptz not null default now(), unique(profile_id, shift_date)
);
create table public.ticket_records (
 id uuid primary key default gen_random_uuid(), profile_id uuid not null references public.profiles(id) on delete cascade,
 ticket_number text not null unique, ticket_state public.ticket_state not null, opened_at timestamptz, first_response_at timestamptz,
 reported_at timestamptz, is_monitoring_invalid boolean not null default false, created_at timestamptz not null default now()
);
create table public.knowledge_exams (
 id uuid primary key default gen_random_uuid(), title text not null, description text, is_published boolean not null default false, created_by uuid references public.profiles(id), created_at timestamptz not null default now()
);
create table public.exam_questions (
 id uuid primary key default gen_random_uuid(), exam_id uuid not null references public.knowledge_exams(id) on delete cascade, question text not null, choices jsonb not null default '[]', correct_answer text, points integer not null default 1
);

alter table public.profiles enable row level security;
alter table public.kpi_scores enable row level security;
alter table public.schedules enable row level security;
alter table public.ticket_records enable row level security;
alter table public.knowledge_exams enable row level security;
alter table public.exam_questions enable row level security;
create function public.is_admin() returns boolean language sql stable security definer set search_path=public as $$ select exists(select 1 from public.profiles where id=auth.uid() and role='admin') $$;
create policy "profiles readable by signed in users" on public.profiles for select to authenticated using (true);
create policy "admins manage profiles" on public.profiles for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "users view own or admin view all kpis" on public.kpi_scores for select to authenticated using (profile_id=auth.uid() or public.is_admin());
create policy "admins manage kpis" on public.kpi_scores for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "users view own or admin schedules" on public.schedules for select to authenticated using (profile_id=auth.uid() or public.is_admin());
create policy "admins manage schedules" on public.schedules for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "users view own or admin tickets" on public.ticket_records for select to authenticated using (profile_id=auth.uid() or public.is_admin());
create policy "admins manage tickets" on public.ticket_records for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "published exams readable" on public.knowledge_exams for select to authenticated using (is_published or public.is_admin());
create policy "admins manage exams" on public.knowledge_exams for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "questions follow exam access" on public.exam_questions for select to authenticated using (exists(select 1 from public.knowledge_exams e where e.id=exam_id and (e.is_published or public.is_admin())));
create policy "admins manage questions" on public.exam_questions for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Run this after creating your first auth user; replace USER_UUID with its UUID.
-- insert into public.profiles (id, full_name, job_title, role) values ('USER_UUID', 'System Administrator', 'Head', 'admin');
