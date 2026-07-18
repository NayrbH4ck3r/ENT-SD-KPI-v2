import { createClient } from '@/lib/supabase/server';
import Dashboard from './ui';
export default async function DashboardPage() { const supabase=await createClient(); const {data:{user}}=await supabase.auth.getUser(); const {data:profile}=user?await supabase.from('profiles').select('*').eq('id',user.id).single():{data:null}; const {data:scores}=await supabase.from('kpi_scores').select('*, profiles(full_name, job_title)').order('score_month',{ascending:false}); return <Dashboard user={profile} scores={scores??[]}/>; }
