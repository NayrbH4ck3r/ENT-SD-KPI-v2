import { createClient } from '@/lib/supabase/server';
import Dashboard from './ui';

// ServiceNow ticket numbers are case-insensitive identifiers. Remove all spacing
// too, so legacy rows that differ only by an invisible space cannot display twice.
const ticketKey = (value: unknown) => String(value ?? '').replace(/\s+/g, '').toUpperCase();

async function fetchAllTicketRecords(supabase: Awaited<ReturnType<typeof createClient>>) {
  const pageSize = 1000;
  let all: any[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await supabase
      .from('ticket_compliance_records')
      .select('*, profiles(full_name)')
      .order('created_at', { ascending: false })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    all = all.concat(data);
    if (data.length < pageSize) break;
    from += pageSize;
    if (all.length >= 20000) break;
  }
  // Keep the newest row for each ticket number. This safeguards the dashboard
  // against any legacy duplicate data while the database unique constraint
  // prevents new duplicates.
  return [...new Map(all.map(record => [ticketKey(record.ticket_number), record])).values()];
}

// NEW: schedules need the same treatment — .limit(40) was silently truncating
// the table to its oldest 40 rows, so anything scheduled after that point
// (i.e. basically all current-month schedules) never reached the browser.
async function fetchAllSchedules(supabase: Awaited<ReturnType<typeof createClient>>) {
  const pageSize = 1000;
  let all: any[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await supabase
      .from('schedules')
      .select('*, profiles(full_name)')
      .order('shift_date', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    all = all.concat(data);
    if (data.length < pageSize) break;
    from += pageSize;
    if (all.length >= 20000) break;
  }
  return all;
}

// Reliability is calculated in the browser for the selected agent and month.
// A fixed row limit silently drops older attendance and makes that preview
// disagree with the database scorecard, so page through the full accessible set.
async function fetchAllAttendance(supabase: Awaited<ReturnType<typeof createClient>>, profileId?: string) {
  const pageSize = 1000;
  let all: any[] = [];
  let from = 0;
  while (true) {
    let query = supabase.from('attendance_logs').select('*').order('work_date', { ascending: false });
    if (profileId) query = query.eq('profile_id', profileId);
    const { data, error } = await query.range(from, from + pageSize - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    all = all.concat(data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

export default async function DashboardPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = user ? await supabase.from('profiles').select('*').eq('id', user.id).single() : { data: null };
  const admin = profile?.role === 'admin';
  const [scores, jobScores, members, schedules, ticketRecordsArray, exams, examQuestions, examQuestionsPublic, examAttempts, qaReviews, coachingLogs, attendance, agentTeams, agentTeamMembers, notifications, kpiContests] = await Promise.all([
    supabase.from('kpi_scores').select('*, profiles(full_name, job_title)').order('score_month', { ascending: false }),
    supabase.from('job_kpi_scores').select('*, profiles(full_name, job_title)').order('score_month', { ascending: false }),
    supabase.from('profiles').select('*').order('full_name'),
    fetchAllSchedules(supabase), // <-- was: supabase.from('schedules')...limit(40)
    fetchAllTicketRecords(supabase),
    supabase.from('knowledge_exams').select('*').order('created_at', { ascending: false }),
    admin ? supabase.from('exam_questions').select('*').order('created_at', { ascending: true }) : Promise.resolve({ data: [] }),
    supabase.from('exam_questions_public').select('*').order('created_at', { ascending: true }),
    admin
      ? supabase.from('exam_attempts').select('*, profiles(full_name)').order('completed_at', { ascending: false })
      : (user ? supabase.from('exam_attempts').select('*').eq('profile_id', user.id) : Promise.resolve({ data: [] })),
    supabase.from('communication_qa_reviews').select('*, profiles!communication_qa_reviews_profile_id_fkey(full_name)').order('review_date', { ascending: false }).limit(50),
    supabase.from('coaching_logs').select('*, profiles!coaching_logs_employee_id_fkey(full_name)').order('coaching_date', { ascending: false }).limit(50),
    admin ? fetchAllAttendance(supabase) : (user ? fetchAllAttendance(supabase, user.id) : Promise.resolve([])),
    supabase.from('agent_teams').select('*').order('created_at', { ascending: true }),
    supabase.from('agent_team_members').select('*, profiles(full_name, job_title)'),
    user ? supabase.rpc('get_my_admin_notifications', { p_limit: 30 }) : Promise.resolve({ data: [] }),
    user ? supabase.from('kpi_contests').select('*, profiles(full_name)').order('created_at', { ascending: false }) : Promise.resolve({ data: [] })
  ]);
return <Dashboard
    user={profile}
    scores={scores.data ?? []}
    jobScores={jobScores.data ?? []}
    members={members.data ?? []}
    schedules={schedules}
    ticketRecords={ticketRecordsArray}
    exams={exams.data ?? []}
    examQuestions={examQuestions.data ?? []}
    examQuestionsPublic={examQuestionsPublic.data ?? []}
    examAttempts={examAttempts.data ?? []}
    qaReviews={qaReviews.data ?? []}
    coachingLogs={coachingLogs.data ?? []}
    attendance={attendance ?? []}
    agentTeams={agentTeams.data ?? []}
    agentTeamMembers={agentTeamMembers.data ?? []}
    notifications={notifications.data ?? []}
    kpiContests={kpiContests.data ?? []}
  />;
}
