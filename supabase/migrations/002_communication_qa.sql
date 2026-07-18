-- Communication QA rubric and coaching workflow based on the supplied template.
create table public.communication_qa_reviews (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  reviewed_by uuid not null references public.profiles(id),
  review_date date not null default current_date,
  channel text not null default 'Phone',
  reference_number text,
  documentation numeric(5,2) not null check (documentation between 0 and 100),
  resolution numeric(5,2) not null check (resolution between 0 and 100),
  ticket_state numeric(5,2) not null check (ticket_state between 0 and 100),
  data_privacy numeric(5,2) not null check (data_privacy between 0 and 100),
  courtesy numeric(5,2) not null check (courtesy between 0 and 100),
  remarks text,
  total_score numeric(5,2) generated always as ((documentation * .50) + (resolution * .20) + (ticket_state * .10) + (data_privacy * .10) + (courtesy * .10)) stored,
  created_at timestamptz not null default now()
);

create table public.coaching_logs (
  id uuid primary key default gen_random_uuid(),
  qa_review_id uuid references public.communication_qa_reviews(id) on delete set null,
  employee_id uuid not null references public.profiles(id) on delete cascade,
  coach_id uuid not null references public.profiles(id),
  head_id uuid references public.profiles(id),
  coaching_date date not null default current_date,
  performance_category text not null default 'Communication QA',
  incident_observation text,
  reality text,
  smart_goal text,
  action_plan text,
  wrap_up text,
  employee_acknowledged boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.communication_qa_reviews enable row level security;
alter table public.coaching_logs enable row level security;
create policy "users view own qa reviews or admins view all" on public.communication_qa_reviews for select to authenticated using (profile_id = auth.uid() or public.is_admin());
create policy "admins manage qa reviews" on public.communication_qa_reviews for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "users view own coaching or admins view all" on public.coaching_logs for select to authenticated using (employee_id = auth.uid() or public.is_admin());
create policy "admins manage coaching" on public.coaching_logs for all to authenticated using (public.is_admin()) with check (public.is_admin());
