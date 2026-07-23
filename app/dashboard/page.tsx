import { createClient } from '@/lib/supabase/server';
import Dashboard from './ui';

export default async function DashboardPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = user ? await supabase.from('profiles').select('*').eq('id', user.id).single() : { data: null };
  const admin = profile?.role === 'admin';
  const [scores, jobScores, members, schedules, monitoringTickets, reportedTickets, exams, examQuestions, examQuestionsPublic, examAttempts, qaReviews, coachingLogs, attendance] = await Promise.all([
    supabase.from('kpi_scores').select('*, profiles(full_name, job_title)').order('score_month', { ascending: false }),
    supabase.from('job_kpi_scores').select('*, profiles(full_name, job_title)').order('score_month', { ascending: false }),
    admin ? supabase.from('profiles').select('*').order('full_name') : Promise.resolve({ data: profile ? [profile] : [] }),
    supabase.from('schedules').select('*, profiles(full_name)').order('shift_date', { ascending: true }).limit(40),
    supabase.from('ticket_monitoring_records').select('*, profiles(full_name)').order('created_at', { ascending: false }).limit(50),
    supabase.from('ticket_reported_records').select('*, profiles(full_name)').order('created_at', { ascending: false }).limit(50),
    supabase.from('knowledge_exams').select('*').order('created_at', { ascending: false }),
    admin ? supabase.from('exam_questions').select('*').order('created_at', { ascending: true }) : Promise.resolve({ data: [] }),
    supabase.from('exam_questions_public').select('*').order('created_at', { ascending: true }),
    admin
      ? supabase.from('exam_attempts').select('*, profiles(full_name)').order('completed_at', { ascending: false })
      : (user ? supabase.from('exam_attempts').select('*').eq('profile_id', user.id) : Promise.resolve({ data: [] })),
    supabase.from('communication_qa_reviews').select('*, profiles!communication_qa_reviews_profile_id_fkey(full_name)').order('review_date', { ascending: false }).limit(50),
    supabase.from('coaching_logs').select('*, profiles!coaching_logs_employee_id_fkey(full_name)').order('coaching_date', { ascending: false }).limit(50),
    admin ? supabase.from('attendance_logs').select('*').order('work_date', { ascending: false }).limit(500) : (user ? supabase.from('attendance_logs').select('*').eq('profile_id', user.id).order('work_date', { ascending: false }).limit(200) : Promise.resolve({ data: [] }))
  ]);
  return <Dashboard
    user={profile}
    scores={scores.data ?? []}
    jobScores={jobScores.data ?? []}
    members={members.data ?? []}
    schedules={schedules.data ?? []}
    monitoringTickets={monitoringTickets.data ?? []}
    reportedTickets={reportedTickets.data ?? []}
    exams={exams.data ?? []}
    examQuestions={examQuestions.data ?? []}
    examQuestionsPublic={examQuestionsPublic.data ?? []}
    examAttempts={examAttempts.data ?? []}
    qaReviews={qaReviews.data ?? []}
    coachingLogs={coachingLogs.data ?? []}
    attendance={attendance.data ?? []}
  />;
}
