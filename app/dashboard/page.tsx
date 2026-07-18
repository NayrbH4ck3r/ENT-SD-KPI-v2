import { createClient } from '@/lib/supabase/server';
import Dashboard from './ui';

export default async function DashboardPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = user ? await supabase.from('profiles').select('*').eq('id', user.id).single() : { data: null };
  const admin = profile?.role === 'admin';
  const [scores, members, schedules, tickets, exams] = await Promise.all([
    supabase.from('kpi_scores').select('*, profiles(full_name, job_title)').order('score_month', { ascending: false }),
    admin ? supabase.from('profiles').select('*').order('full_name') : Promise.resolve({ data: profile ? [profile] : [] }),
    supabase.from('schedules').select('*, profiles(full_name)').order('shift_date', { ascending: true }).limit(40),
    supabase.from('ticket_records').select('*, profiles(full_name)').order('created_at', { ascending: false }).limit(50),
    supabase.from('knowledge_exams').select('*').order('created_at', { ascending: false })
  ]);
  return <Dashboard user={profile} scores={scores.data ?? []} members={members.data ?? []} schedules={schedules.data ?? []} tickets={tickets.data ?? []} exams={exams.data ?? []}/>;
}
