-- supabase/migrations/010_exam_questions_created_at.sql
alter table public.exam_questions add column if not exists created_at timestamptz not null default now();
