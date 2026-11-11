'use client';
import { Fragment, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CalendarDays, CheckCircle2, ClipboardCheck, FileDown, FileUp, LayoutDashboard, LogOut, Menu, MessageSquareText, Plus, ShieldCheck, Sparkles, TicketCheck, Trash2, Trophy, UserPlus, Users, X, type LucideIcon } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useRouter } from 'next/navigation';

type Profile={id:string;full_name:string;job_title:string;role:'admin'|'standard'}|null;
type Score={id:string;profile_id:string;score_month:string;reliability:number;knowledge_check:number;ticket_compliance:number;communication_qa:number;mttr:number;first_response_time:number;avg_response_minutes?:number|null;kpi_score:number;kpi_grade:number|null;manual_overrides?:Record<string,boolean>|null;profiles?:{full_name:string;job_title:string}};
type Schedule={id:string;profile_id:string;shift_date:string;shift_name:string;start_time?:string;end_time?:string;attendance_code?:string;profiles?:{full_name:string}};
// Unified ticket record — one row backs both the Ticket Monitoring and Ticket Reported
// tabs. A single "Ticket Compliance" upload populates every field here; Monitoring
// filters by ticket_state (open states only), Reported looks at compliance_count.
type TicketRecord={id:string;profile_id:string;ticket_number:string;ticket_state:string;opened_at:string;reported_at?:string|null;compliance_count?:string|null;remarks:string;channel?:string|null;configuration_item?:string|null;account_name?:string|null;classification?:string|null;category?:string|null;short_description?:string|null;assignment_group?:string|null;parent_ticket?:string|null;response_time?:string|null;resolution_code?:string|null;proactive_case?:string|null;profiles?:{full_name:string}};
type Exam={id:string;title:string;description?:string;is_published:boolean;exam_month:string;created_at:string};
type ExamQuestion={id:string;exam_id:string;question:string;choices:string[];correct_answer:string;points:number};
type ExamQuestionPublic={id:string;exam_id:string;question:string;choices:string[];points:number};
type ExamAttempt={id:string;exam_id:string;profile_id:string;earned_points:number;total_points:number;score_percentage:number;answers:Record<string,string>;completed_at:string;profiles?:{full_name:string}};
type QaReview={id:string;profile_id:string;review_date:string;kpi_month?:string|null;channel:string;reference_number?:string;documentation:number;resolution:number;ticket_state:number;data_privacy:number;courtesy:number;remarks?:string;rubric_remarks?:Record<string,string>|null;total_score:number;profiles?:{full_name:string}};
type CoachingLog={id:string;employee_id:string;qa_review_id?:string|null;coach_id?:string;head_id?:string|null;coaching_date:string;performance_category:string;incident_observation?:string;reality?:string;smart_goal?:string;action_plan?:string;wrap_up?:string;employee_acknowledged:boolean;profiles?:{full_name:string}};
type AgentTeam={id:string;team_name:string;created_at:string};
type AgentTeamMember={id:string;team_id:string;profile_id:string;profiles?:{full_name:string;job_title:string}};
type Attendance={id:string;profile_id:string;work_date:string;login_at?:string|null;logout_at?:string|null;source_file?:string|null};
type AdminNotification={id:string;title:string;message:string;category:string;created_at:string;is_read:boolean};
type KpiContest={id:string;profile_id:string;score_month:string;message:string;status:'Pending'|'Accepted'|'Declined';admin_response?:string|null;reviewed_at?:string|null;created_at:string;profiles?:{full_name:string}};
type JobScore={id:string;profile_id:string;score_month:string;escalation_support_responsiveness?:number;service_level_responsiveness?:number;service_level_minutes?:number|null;reliability?:number;knowledge_check?:number;ticket_quality_resolution?:number;team_attendance_reliability?:number;coaching_monitoring_compliance?:number;ticket_handling_quality?:number;mttr?:number;kpi_score?:number;profiles?:{full_name:string;job_title:string}};
// Per job-title metric list: [label, field key, weight label]. Field keys map 1:1 to columns
// on kpi_scores (Service Desk Agent) or job_kpi_scores (everyone else).
// Time-based metrics store two columns: a 0-100 "score" (weighted into kpi_score,
// via target/actual*100 capped at 100 — same formula the SQL response-time trigger
// uses) and the raw minutes (feeds the 1-5 rating bands, e.g. ratingFirstResponseMinutes).
const TIME_BASED_FIELDS: Record<string,{minutesField:string;targetMinutes:number}> = {
  first_response_time:{minutesField:'avg_response_minutes',targetMinutes:15},
  service_level_responsiveness:{minutesField:'service_level_minutes',targetMinutes:15},
};
function durationToMinutes(hhmmss:string):number|null{
  const parts=hhmmss.split(':').map(Number);
  if(parts.some(n=>isNaN(n))) return null;
  let h=0,m=0,s=0;
  if(parts.length===3)[h,m,s]=parts;
  else if(parts.length===2)[m,s]=parts;
  else return null;
  return h*60+m+s/60;
}
function minutesToScore(minutes:number,targetMinutes:number):number{
  if(minutes<=0) return 100;
  return Math.round(Math.min(100,(targetMinutes/minutes)*100)*100)/100;
}
function monthLabelFull(monthKey:string):string{
  return new Date(`${monthKey}-01T00:00:00`).toLocaleDateString('en-PH',{month:'long',year:'numeric'});
}
function monthFromQuestion(question:string):string|null{
  const normalized=question.toLowerCase();
  const numeric=normalized.match(/\b(20\d{2})[-/](0?[1-9]|1[0-2])\b/);
  if(numeric) return `${numeric[1]}-${numeric[2].padStart(2,'0')}`;
  const names=['january','february','march','april','may','june','july','august','september','october','november','december'];
  const named=names.findIndex(name=>new RegExp(`\\b${name.slice(0,3)}(?:${name.slice(3)})?\\b`).test(normalized));
  const year=normalized.match(/\b(20\d{2})\b/);
  return named>=0&&year?`${year[1]}-${String(named+1).padStart(2,'0')}`:null;
}
function yearFromQuestion(question:string):string|null{
  if(/\bthis year\b/i.test(question)) return String(new Date().getFullYear());
  return question.match(/\b(20\d{2})\b/)?.[1]||null;
}
function rangeFromQuestion(question:string):{start:string;end:string;label:string}|null{
  const normalized=question.toLowerCase();
  const names=['january','february','march','april','may','june','july','august','september','october','november','december'];
  const found=[...normalized.matchAll(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/g)].map(match=>names.findIndex(name=>name.startsWith(match[1].slice(0,3))));
  const year=yearFromQuestion(question);
  if(found.length>=2&&year){const first=Math.min(found[0],found[1]),last=Math.max(found[0],found[1]);return {start:`${year}-${String(first+1).padStart(2,'0')}`,end:`${year}-${String(last+1).padStart(2,'0')}`,label:`${monthLabelFull(`${year}-${String(first+1).padStart(2,'0')}`)} – ${monthLabelFull(`${year}-${String(last+1).padStart(2,'0')}`)}`}}
  const numeric=[...normalized.matchAll(/\b(20\d{2})[-/](0?[1-9]|1[0-2])\b/g)];
  if(numeric.length>=2){const dates=numeric.slice(0,2).map(match=>`${match[1]}-${match[2].padStart(2,'0')}`).sort();return {start:dates[0],end:dates[1],label:`${monthLabelFull(dates[0])} – ${monthLabelFull(dates[1])}`}}
  return null;
}
const JOB_METRIC_CONFIG: Record<string,[string,string,string][]> = {
  'Service Desk Agent': [['Reliability','reliability','30% weight'],['Knowledge check','knowledge_check','10% weight'],['Ticket compliance','ticket_compliance','20% weight'],['Communication QA','communication_qa','10% weight'],['MTTR','mttr','10% weight'],['First response','first_response_time','20% weight']],
  'Sr. Service Desk Agent': [['Escalation support responsiveness','escalation_support_responsiveness','20% weight'],['Service level & responsiveness','service_level_responsiveness','20% weight'],['Reliability','reliability','30% weight'],['Knowledge check','knowledge_check','10% weight'],['Ticket quality / resolution time','ticket_quality_resolution','10% weight'],['MTTR','mttr','10% weight']],
  'Shift Supervisor': [['Escalation support responsiveness','escalation_support_responsiveness','15% weight'],['Service level & responsiveness','service_level_responsiveness','25% weight'],['Reliability','team_attendance_reliability','20% weight'],['Coaching monitoring compliance','coaching_monitoring_compliance','20% weight'],['MTTR','mttr','10% weight'],['Ticket quality / resolution time','ticket_quality_resolution','10% weight']],
  'Head': [['Ticket handling & quality','ticket_handling_quality','30% weight'],['Service level & responsiveness','service_level_responsiveness','30% weight'],['Reliability','team_attendance_reliability','25% weight'],['MTTR','mttr','15% weight']]
};
function metricValue(row:Record<string,unknown>|undefined, field:string):number{return Number((row as Record<string,unknown>|undefined)?.[field] ?? 0)}
type RankRow={id:string;profile_id:string;full_name:string;job_title:string;kpi_score:number;kpi_grade:number|null;response_minutes:number|null;score_month:string};
function combinedRanking(scores:Score[], jobScores:JobScore[], month?:string):RankRow[]{
  const filt=<T extends {score_month:string}>(arr:T[])=>month?arr.filter(s=>s.score_month?.slice(0,7)===month):arr;
  const sd=filt(scores).map(s=>{
    const jobTitle=s.profiles?.job_title||'Service Desk Agent';
    const metricConfig=JOB_METRIC_CONFIG[jobTitle]||JOB_METRIC_CONFIG['Service Desk Agent'];
    return {id:s.id,profile_id:s.profile_id,full_name:s.profiles?.full_name||'Unassigned',job_title:jobTitle,kpi_score:Number(s.kpi_score)||0,kpi_grade:computeKpiGrade(jobTitle,metricConfig,s as unknown as Record<string,unknown>),response_minutes:s.avg_response_minutes??null,score_month:s.score_month};
  });
  const jb=filt(jobScores).map(s=>{
    const jobTitle=s.profiles?.job_title||'';
    const metricConfig=JOB_METRIC_CONFIG[jobTitle]||JOB_METRIC_CONFIG['Service Desk Agent'];
    return {id:s.id,profile_id:s.profile_id,full_name:s.profiles?.full_name||'Unassigned',job_title:jobTitle,kpi_score:Number(s.kpi_score)||0,kpi_grade:computeKpiGrade(jobTitle,metricConfig,s as unknown as Record<string,unknown>),response_minutes:s.service_level_minutes??null,score_month:s.score_month};
  });
  return [...sd,...jb].sort((a,b)=>b.kpi_score-a.kpi_score);
}
function liveQaTotal(){const values=[...document.querySelectorAll<HTMLInputElement>('[data-qa-score]')].map(i=>Math.min(100,Math.max(0,Number(i.value)||0)));const weights=[.5,.2,.1,.1,.1];const total=values.reduce((sum,v,i)=>sum+v*weights[i],0);const rating=ratingCommunicationQA(total);const totalEl=document.getElementById('qa-total');const ratingEl=document.getElementById('qa-rating');if(totalEl)totalEl.textContent=`${total.toFixed(2)}%`;if(ratingEl)ratingEl.textContent=`${rating} — ${RATING_LABELS[rating]}`;}
const nav: [string, LucideIcon][]=[['Overview',LayoutDashboard],['Agent Ranking',Trophy],['Quarterly KPI',ClipboardCheck],['Reliability',CheckCircle2],['Knowledge check',ShieldCheck],['Communication QA',Users]];
const ticketComplianceNav: [string, LucideIcon][]=[['Ticket compliance',TicketCheck]];
const ticketStates=['New','Open','Endorsed - FSM','In Progress','On Hold','Awaiting Client','Awaiting 3rd Party','Awaiting FSM','PERMIT - TPMO','PERMIT - RTA','PERMIT - LGU','For Continuation'];

// Real ServiceNow exports sometimes use slightly different wording for the same
// state (e.g. "Open" instead of "Opened", "Endorsed - FSM" instead of "Endorsed to
// FSM"). This maps any known variant to the canonical label above so counts aren't
// silently missed just because of wording differences.
function stateKey(s:string):string{
  return s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');
}
const OPEN_STATE_ALIAS_KEYS: Record<string,string> = {
  'new': 'New',
  'open': 'Open',
  'opened': 'Open',
  'endorsed fsm': 'Endorsed - FSM',
  'endorsed to fsm': 'Endorsed - FSM',
  'endorsed - fsm': 'Endorsed - FSM',
  'in progress': 'In Progress',
  'on hold': 'On Hold',
  'awaiting client': 'Awaiting Client',
  'awaiting 3rd party': 'Awaiting 3rd Party',
  'awaiting fsm': 'Awaiting FSM',
  'permit tpmo': 'PERMIT - TPMO',
  'permit - tpmo': 'PERMIT - TPMO',
  'permit rta': 'PERMIT - RTA',
  'permit - rta': 'PERMIT - RTA',
  'permit lgu': 'PERMIT - LGU',
  'permit - lgu': 'PERMIT - LGU',
  'for continuation': 'For Continuation'
};
// Returns the canonical open-state label for a raw ticket_state value, or null if
// the ticket isn't in an open state at all (e.g. Closed, Resolved, Cancelled).
function canonicalOpenState(raw:string):string|null{
  return OPEN_STATE_ALIAS_KEYS[stateKey(raw)] ?? null;
}
const shiftOptions=['06:00 — 15:00','07:00 — 16:00','08:00 — 17:00','09:00 — 18:00','10:00 — 19:00','11:00 — 20:00','12:00 — 21:00','13:00 — 22:00','14:00 — 23:00','21:00 — 06:00','22:00 — 07:00','23:00 — 08:00'];
const weekdayOptions=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const pct=(v:number)=>`${Number(v??0).toFixed(1)}%`;
const isBlankComplianceCount=(value?:string|null)=>!value?.trim();
const normalizeTicketNumber=(value:unknown)=>String(value??'').replace(/\s+/g,'').toUpperCase();

const RATING_LABELS: Record<number,string> = {1:'Exceptional',2:'Exceeds Expectation',3:'Meets Expectation',4:'Needs Improvement',5:'Unsatisfactory'};

function ratingReliability(pct:number):number{ if(pct>=100)return 1; if(pct>=97)return 2; if(pct>=95)return 3; if(pct>=90)return 4; return 5; }
function ratingHeadReliability(pct:number):number{ if(pct>=98)return 1; if(pct>=97)return 2; if(pct>=95)return 3; if(pct>=90)return 4; return 5; }
function ratingFirstResponseMinutes(min:number):number{ if(min<=5)return 1; if(min<=10)return 2; if(min<=20)return 3; if(min<=30)return 4; return 5; }
function ratingServiceLevelMinutes(min:number):number{ if(min<=15)return 1; if(min<=20)return 2; if(min<=30)return 3; if(min<=45)return 4; return 5; }
function ratingCompliancePct(pct:number):number{ if(pct>=100)return 1; if(pct>96)return 2; if(pct>=95)return 3; if(pct>=91)return 4; return 5; }
function ratingKnowledgeCheck(pct:number):number{ if(pct>=100)return 1; if(pct>=90)return 2; if(pct>=80)return 3; if(pct>=70)return 4; return 5; }
function ratingCommunicationQA(pct:number):number{ if(pct>=100)return 1; if(pct>=90)return 2; if(pct>=80)return 3; if(pct>=70)return 4; return 5; }
function ratingMTTR(pct:number):number{ if(pct>=90)return 1; if(pct>=85)return 2; if(pct>=80)return 3; if(pct>=75)return 4; return 5; }
function ratingEscalationSupport(pct:number):number{ if(pct>=100)return 1; if(pct>=98)return 2; if(pct>=95)return 3; if(pct>=90)return 4; return 5; }
function ratingCoachingCompliance(pct:number):number{ if(pct>=100)return 1; if(pct>=96)return 2; if(pct>=95)return 3; if(pct>=90)return 4; return 5; }

// Status label for the 1-5 scale kpi_grade column (Service Desk Agent only), mirroring
// the reference app's statusFor(): lower grade = better performance.
function gradeStatus(grade: number | null): { text: string; className: string } {
  if (grade == null) return { text: 'Needs Data', className: '' };
  if (grade <= 1.5) return { text: 'Top', className: 'status good' };
  if (grade <= 2.5) return { text: 'Passing', className: 'status good' };
  if (grade <= 3.5) return { text: 'Watchlist', className: 'status risk' };
  return { text: 'Needs Coaching', className: 'status risk' };
}
function previousMonthKey(month:string):string{
  const [year,monthNumber]=month.split('-').map(Number);
  const previous=new Date(Date.UTC(year,monthNumber-2,1));
  return `${previous.getUTCFullYear()}-${String(previous.getUTCMonth()+1).padStart(2,'0')}`;
}
function computeKpiGrade(jobTitle:string, metricConfig:[string,string,string][], raw:Record<string,unknown>|undefined):number|null{
  if(!raw) return null;
  let weightedSum=0;
  for(const [,field,weightLabel] of metricConfig){
    const rating=getMetricRating(jobTitle,field,raw);
    if(!rating) return null;
    const weight=parseFloat(weightLabel)/100;
    weightedSum+=rating.rating*weight;
  }
  return Math.round(weightedSum*100)/100;
}
function getMetricRating(jobTitle:string, field:string, row:Record<string,unknown>|undefined):{rating:number;label:string}|null{
  if(!row) return null; // no scorecard for this month yet — don't fabricate a rating
  const num=(k:string)=>Number((row as Record<string,unknown>|undefined)?.[k] ?? NaN);
  let rating:number|null=null;
  if(field==='reliability') rating = jobTitle==='Head' ? ratingHeadReliability(num('reliability')) : ratingReliability(num('reliability'));
  else if(field==='team_attendance_reliability'){
    const v=num('team_attendance_reliability');
    if(!isNaN(v)) rating = jobTitle==='Head' ? ratingHeadReliability(v) : ratingReliability(v);
  }
  else if(field==='first_response_time'){ const min=num('avg_response_minutes'); if(!isNaN(min)) rating=ratingFirstResponseMinutes(min); }
  else if(field==='service_level_responsiveness'){ const min=num('service_level_minutes'); if(!isNaN(min)) rating=ratingServiceLevelMinutes(min); }
  else if(field==='ticket_compliance'||field==='ticket_quality_resolution'||field==='ticket_handling_quality'){ const v=num(field); if(!isNaN(v)) rating=ratingCompliancePct(v); }
  else if(field==='knowledge_check'){ const v=num(field); if(!isNaN(v)) rating=ratingKnowledgeCheck(v); }
  else if(field==='communication_qa'){ const v=num(field); if(!isNaN(v)) rating=ratingCommunicationQA(v); }
  else if(field==='mttr'){ const v=num(field); if(!isNaN(v)) rating=ratingMTTR(v); }
  else if(field==='escalation_support_responsiveness'){ const v=num(field); if(!isNaN(v)) rating=ratingEscalationSupport(v); }
  else if(field==='coaching_monitoring_compliance'){ const v=num(field); if(!isNaN(v)) rating=ratingCoachingCompliance(v); }
  if(rating==null) return null;
  return {rating,label:RATING_LABELS[rating]};
}
function computeRunningReliability(schedules:Schedule[], attendance:Attendance[], profileId:string, month:string):{score:number;scheduledDays:number}{
  // Excused / rest-day codes — none of these count toward reliability at all:
  // not scheduled hours, not worked hours, not the scheduled-day count.
  const excused=['RD','VL','ML','MDL','APE','HO','LWOP'];
  const affected=['SL','EL','ABS'];
  const monthSchedules=schedules.filter(s=>s.profile_id===profileId && s.shift_date.slice(0,7)===month);
  if(!monthSchedules.length) return {score:100,scheduledDays:0};

  let scheduledHours=0, workedHours=0, scheduledDays=0;
  for(const s of monthSchedules){
    const code=s.attendance_code||'';
    if(excused.includes(code)){
      continue; // skipped entirely — doesn't count as a scheduled day
    }
    scheduledDays++;
    const isHalfDay = code==='HD EL' || code==='HD SL';

    // Half-day leave is four scheduled, fully credited hours.  This mirrors
    // the database formula so the tab and KPI scorecard cannot diverge.
    if(isHalfDay){ scheduledHours+=4; workedHours+=4; continue }
    scheduledHours += 8;
    if(affected.includes(code)){ continue } // SL/EL/ABS = 0 credit, but still a scheduled day

    const att=attendance.find(a=>a.profile_id===profileId && a.work_date===s.shift_date);
    if(!att?.login_at||!att?.logout_at) continue;
    const loginAt=new Date(att.login_at);
    let logoutAt=new Date(att.logout_at);
    // Attendance imports sometimes contain a GY logout clock time (for example,
    // 22:04) on the shift date.  The date, not the clock value, determines which
    // overnight shift it belongs to.  Normalise it to the following day before
    // calculating hours so it cannot be read as a one-hour shift.
    const isOvernight=!!s.start_time&&!!s.end_time&&s.end_time<=s.start_time;
    if(isOvernight&&logoutAt.toISOString().slice(0,10)===s.shift_date){
      logoutAt=new Date(logoutAt.getTime()+24*3600000);
    }else if(logoutAt<=loginAt){
      logoutAt=new Date(logoutAt.getTime()+24*3600000);
    }
    // Each scheduled shift contains a one-hour unpaid break. The elapsed
    // time already includes any late arrival, so subtracting lateness again
    // would penalize it twice.
    const hrs=(logoutAt.getTime()-loginAt.getTime())/3600000-1;
    workedHours+=Math.max(0,Math.min(8,hrs));
  }
  return {score:scheduledHours>0?Math.round(Math.min(100,workedHours/scheduledHours*100)*100)/100:100, scheduledDays};
}

export default function Dashboard({user,scores,jobScores,members,schedules,ticketRecords,exams,examQuestions,examQuestionsPublic,examAttempts,qaReviews,coachingLogs,attendance,agentTeams,agentTeamMembers,notifications,kpiContests}:{user:Profile;scores:Score[];jobScores:JobScore[];members:Exclude<Profile,null>[];schedules:Schedule[];ticketRecords:TicketRecord[];exams:Exam[];examQuestions:ExamQuestion[];examQuestionsPublic:ExamQuestionPublic[];examAttempts:ExamAttempt[];qaReviews:QaReview[];coachingLogs:CoachingLog[];attendance:Attendance[];agentTeams:AgentTeam[];agentTeamMembers:AgentTeamMember[];notifications:AdminNotification[];kpiContests:KpiContest[]}) { const [tab,setTab]=useState('Overview'),[open,setOpen]=useState(false),[month,setMonth]=useState(new Date().toISOString().slice(0,7)); const router=useRouter();const role=user?.role||'standard';const isAdmin=role==='admin';const name=user?.full_name||'User';
 const [deviceMode,setDeviceMode]=useState<'mobile'|'desktop'>('desktop');
 useEffect(()=>{
   // Viewport and input capability are more reliable than browser-name detection:
   // this also responds when a desktop browser is resized or a phone is rotated.
   const query=window.matchMedia('(max-width: 700px), (max-width: 1024px) and (pointer: coarse)');
   const sync=()=>setDeviceMode(query.matches?'mobile':'desktop');
   sync();query.addEventListener('change',sync);window.addEventListener('orientationchange',sync);
   return ()=>{query.removeEventListener('change',sync);window.removeEventListener('orientationchange',sync)};
 },[]);
  useEffect(()=>{
    if(!open) return;
   const dismiss=(event:PointerEvent)=>{
     const target=event.target as Element;
     if(!target.closest('.sidebar')&&!target.closest('.menu-btn')&&!target.closest('.mobile-tabbar .more')) setOpen(false);
   };
   const dismissOnEscape=(event:KeyboardEvent)=>{if(event.key==='Escape') setOpen(false)};
   document.addEventListener('pointerdown',dismiss);
   document.addEventListener('keydown',dismissOnEscape);
    return ()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('keydown',dismissOnEscape)};
  },[open]);
 useEffect(()=>{
    const heartbeat=()=>void createClient().rpc('update_my_presence');
    heartbeat();
    const timer=window.setInterval(heartbeat,45000);
    document.addEventListener('visibilitychange',heartbeat);
    return ()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',heartbeat)};
  },[]);
  useEffect(()=>{
    if('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(()=>undefined);
  },[]);
  useEffect(()=>{
    const avatar=document.querySelector<HTMLElement>('.header-right > .avatar');
    const host=avatar?.parentElement;
    if(!avatar||!host) return;
    avatar.classList.add('account-avatar-button');
    avatar.tabIndex=0;
    avatar.setAttribute('role','button');
    avatar.setAttribute('aria-label','Open account menu');
    let menu:HTMLDivElement|null=null;
    const close=()=>{menu?.remove();menu=null;avatar.setAttribute('aria-expanded','false')};
    const show=()=>{
      if(menu){close();return;}
      menu=document.createElement('div');
      menu.className='account-avatar-menu';
      const account=document.createElement('button');account.type='button';account.textContent='My account';
      account.onclick=()=>{close();setTab('Account settings')};
      const signOut=document.createElement('button');signOut.type='button';signOut.className='account-avatar-logout';signOut.textContent='Log out';
      signOut.onclick=async()=>{await createClient().auth.signOut();router.replace('/login')};
      menu.append(account,signOut);host.append(menu);avatar.setAttribute('aria-expanded','true');
    };
    const onClick=()=>show();
    const onKeyDown=(event:KeyboardEvent)=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();show()}};
    const outside=(event:PointerEvent)=>{if(menu&&!host.contains(event.target as Node))close()};
    avatar.addEventListener('click',onClick);avatar.addEventListener('keydown',onKeyDown);document.addEventListener('pointerdown',outside);
    return ()=>{avatar.removeEventListener('click',onClick);avatar.removeEventListener('keydown',onKeyDown);document.removeEventListener('pointerdown',outside);close();avatar.classList.remove('account-avatar-button');avatar.removeAttribute('tabindex');avatar.removeAttribute('role');avatar.removeAttribute('aria-label')};
  },[router]);
 const [takeExamId,setTakeExamId]=useState<string|null>(null);
 const [dismissedExamIds,setDismissedExamIds]=useState<string[]>([]);
 // Notification source: any published exam this agent hasn't completed yet.
 const pendingExams=useMemo(()=>{
   if(isAdmin) return [];
   const attempted=new Set(examAttempts.filter(a=>a.profile_id===user?.id).map(a=>a.exam_id));
   return exams.filter(x=>x.is_published && !attempted.has(x.id));
 },[exams,examAttempts,isAdmin,user]);
 const visiblePendingExams=pendingExams.filter(x=>!dismissedExamIds.includes(x.id));
 async function logout(){await createClient().auth.signOut();router.replace('/login')}
 const notificationTab=(category:string)=>({
   'kpi-scorecard':'Overview','communication-qa':'Communication QA','coaching-log':'Communication QA',
   'ticket-compliance':'Ticket compliance','ticket-monitoring':'Ticket monitoring','ticket-reported':'Ticket reported','kpi-contest':'KPI contests','kpi-contest-submitted':'Contest my KPI','kpi-contest-result':'Contest my KPI',
   'exam':'Knowledge check','reliability':'Reliability'
 }[category]||'Overview');
   return <div className={`app-shell device-${deviceMode}`}><aside className={open?'sidebar open':'sidebar'}><div className="side-head"><div className="side-logo"><span>◈</span><span className="side-text"> ENT <i>KPI</i></span></div><button className="mobile-close" onClick={()=>setOpen(false)}><X/></button></div><p className="nav-label side-text">WORKSPACE</p><nav>{nav.map(([label,Icon])=><button key={label} className={tab===label?'nav-active':''} onClick={()=>{setTab(label);setOpen(false)}} title={label}><Icon size={18}/><span className="side-text">{label}</span></button>)}</nav><p className="nav-label side-text">TICKET COMPLIANCE</p><nav>{ticketComplianceNav.map(([label,Icon])=><button key={label} className={tab===label?'nav-active':''} onClick={()=>{setTab(label);setOpen(false)}} title={label}><Icon size={18}/><span className="side-text">{label}</span></button>)}</nav>{!isAdmin&&<><p className="nav-label side-text">SUPPORT</p><nav><button className={tab==='Contest my KPI'?'nav-active':''} onClick={()=>{setTab('Contest my KPI');setOpen(false)}} title="Contest my KPI"><ClipboardCheck size={18}/><span className="side-text">Contest my KPI</span></button></nav></>}{isAdmin&&<><p className="nav-label side-text">ADMINISTRATION</p><nav><button className={tab==='All KPI Scorecards'?'nav-active':''} onClick={()=>setTab('All KPI Scorecards')} title="All KPI Scorecards"><ClipboardCheck size={18}/><span className="side-text">All KPI Scorecards</span></button><button className={tab==='KPI contests'?'nav-active':''} onClick={()=>setTab('KPI contests')} title="KPI contests"><ClipboardCheck size={18}/><span className="side-text">KPI contests</span></button><button className={tab==='Account settings'?'nav-active':''} onClick={()=>setTab('Account settings')} title="Account settings"><Users size={18}/><span className="side-text">Account settings</span></button><button className={tab==='Data Extraction'?'nav-active':''} onClick={()=>setTab('Data Extraction')} title="Data Extraction"><FileUp size={18}/><span className="side-text">Data Extraction</span></button></nav></>}<div className="side-user"><span className="avatar">{name.slice(0,2).toUpperCase()}</span><button type="button" className="side-account side-text" onClick={()=>{setTab('Account settings');setOpen(false)}} title="My account"><b>{name}</b><small>{user?.job_title||'ServiceDesk Agent'}</small></button><button onClick={logout}><LogOut size={17}/></button></div></aside><main className="workspace"><header><button className="menu-btn" onClick={()=>setOpen(true)}><Menu/></button><div><p className="crumb">SERVICE DESK / <b>{tab.toUpperCase()}</b></p><h1>{tab}</h1></div><div className="header-right"><div className="date"><CalendarDays size={16}/>{new Intl.DateTimeFormat('en-PH',{dateStyle:'full'}).format(new Date())}</div><ExamBell notifications={notifications} pendingExams={visiblePendingExams} onTake={(id)=>{setTakeExamId(id);setTab('Knowledge check')}} onLater={(id)=>setDismissedExamIds(d=>[...d,id])} onNavigate={category=>{setTab(notificationTab(category));setOpen(false)}}/><span className="avatar">{name.slice(0,2).toUpperCase()}</span></div></header>{tab==='Overview'?<Overview user={user} scores={scores} jobScores={jobScores} members={members} month={month} setMonth={setMonth}/>:<Workspace tab={tab} admin={isAdmin} user={user} scores={scores} jobScores={jobScores} members={members} schedules={schedules} ticketRecords={ticketRecords} exams={exams} examQuestions={examQuestions} examQuestionsPublic={examQuestionsPublic} examAttempts={examAttempts} qaReviews={qaReviews} coachingLogs={coachingLogs} attendance={attendance} agentTeams={agentTeams} agentTeamMembers={agentTeamMembers} kpiContests={kpiContests} takeExamId={takeExamId} setTakeExamId={setTakeExamId}/>}</main><KpiAiChat floating admin={isAdmin} user={user} scores={scores} jobScores={jobScores} ticketRecords={ticketRecords} agentTeams={agentTeams} agentTeamMembers={agentTeamMembers} members={members} exams={exams} examAttempts={examAttempts}/><nav className="mobile-tabbar" aria-label="Quick navigation"><button className={tab==='Overview'?'active':''} onClick={()=>setTab('Overview')}><LayoutDashboard size={19}/><span>Home</span></button><button className={tab==='Reliability'?'active':''} onClick={()=>setTab('Reliability')}><CheckCircle2 size={19}/><span>Reliability</span></button><button className={tab==='Ticket compliance'?'active':''} onClick={()=>setTab('Ticket compliance')}><TicketCheck size={19}/><span>Tickets</span></button><button className={tab==='Knowledge check'?'active':''} onClick={()=>setTab('Knowledge check')}><ClipboardCheck size={19}/><span>Knowledge</span></button><button className="more" onClick={()=>setOpen(true)}><Menu size={20}/><span>More</span></button></nav></div>
}

// Bell dropdown: shows every published exam the signed-in agent hasn't completed yet.
// "Take exam" jumps straight to the Knowledge Check tab and opens that exam. "Later"
// just dismisses it for this browser session — it reappears next time they sign in,
// since it's still genuinely pending.
function ExamBell({notifications,pendingExams,onTake,onLater,onNavigate}:{notifications:AdminNotification[];pendingExams:Exam[];onTake:(id:	string)=>void;onLater:(id:string)=>void;onNavigate:(category:string)=>void}){
  const [open,setOpen]=useState(false);
  const [items,setItems]=useState(notifications);
  const unread=items.filter(n=>!n.is_read);
  const unreadCount=unread.length+pendingExams.length;
  useEffect(()=>setItems(notifications),[notifications]);
  useEffect(()=>{
    const refresh=async()=>{
      const {data}=await createClient().rpc('get_my_admin_notifications',{p_limit:30});
      if(data) setItems(data as AdminNotification[]);
    };
    const timer=window.setInterval(()=>void refresh(),30000);
    return ()=>window.clearInterval(timer);
  },[]);
  async function markNoticesRead(){
    if(!unread.length) return;
    setItems(all=>all.map(n=>({...n,is_read:true})));
    const {error}=await createClient().rpc('mark_admin_notifications_read',{p_notification_ids:unread.map(n=>n.id)});
    if(error) setItems(notifications);
  }
  function openBell(){
    setOpen(o=>{
      const next=!o;
      if(next) void markNoticesRead();
      return next;
    });
  }
  const timeLabel=(date:string)=>new Intl.DateTimeFormat('en-PH',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(date));
  return <div style={{position:'relative'}}>
    <button className="bell" onClick={openBell} aria-label={`Notifications${unreadCount?`: ${unreadCount} unread`:''}`}>
      <Bell size={19}/>
      {unreadCount>0&&<i/>}
    </button>
    {open&&<div className="panel notification-popover" style={{position:'absolute',right:0,top:42,width:330,zIndex:20,padding:14,boxShadow:'0 10px 30px #14244a22'}}>
      <div className="notification-popover-head"><b>Notifications</b>{unreadCount>0&&<span>{unreadCount} new</span>}</div>
      {items.length?items.map(n=><button type="button" key={n.id} className={`notification-item notification-link ${n.is_read?'':'unread'}`} onClick={()=>{onNavigate(n.category);setOpen(false)}}>
        <div className="notification-item-title"><b>{n.title}</b>{n.category!=='admin-update'&&<span>{n.category.replace(/-/g,' ')}</span>}</div><p>{n.message}</p><small>{timeLabel(n.created_at)}</small>
      </button>):null}
      {pendingExams.length>0&&<b className="notification-section-label">Knowledge checks</b>}
      {pendingExams.length?pendingExams.map(x=>
        <div className="notification-item" key={x.id}>
          <b style={{display:'block',fontSize:13}}>{x.title}</b>
          <p style={{margin:'4px 0 8px',fontSize:12,color:'#77849a'}}>{x.description||'A new knowledge check has been published.'}</p>
          <div style={{display:'flex',gap:8}}>
            <button className="small-button" style={{color:'#2564bf',borderColor:'#a8c7ff',background:'#eaf2ff'}} onClick={()=>{onTake(x.id);setOpen(false)}}>Take exam</button>
            <button className="small-button" onClick={()=>onLater(x.id)}>Later</button>
          </div>
        </div>
      ):null}
      {!items.length&&!pendingExams.length&&<p className="notification-empty">You&apos;re all caught up.</p>}
    </div>}
  </div>
}
function Overview({user,scores,jobScores,members,month,setMonth}:{user:Profile;scores:Score[];jobScores:JobScore[];members:Exclude<Profile,null>[];month:string;setMonth:(x:string)=>void}){
  const router=useRouter();
  const isAdmin=user?.role==='admin';
  const combined=combinedRanking(scores,jobScores,month);

  const [selectedAgentId,setSelectedAgentId]=useState<string>(isAdmin?(members[0]?.id||''):(user?.id||''));
  const [overrideMessage,setOverrideMessage]=useState('');

  // Keep the selection valid if the team list changes (e.g. a member is removed).
  useEffect(()=>{
    if(isAdmin && members.length && !members.some(m=>m.id===selectedAgentId)){
      setSelectedAgentId(members[0].id);
    }
  },[members,isAdmin,selectedAgentId]);

  const currentProfileId=isAdmin?selectedAgentId:user?.id;
  const selectedMember=members.find(m=>m.id===currentProfileId);
  const current=combined.find(s=>s.profile_id===currentProfileId);
  const currentJobTitle=current?.job_title||selectedMember?.job_title||user?.job_title||'Service Desk Agent';

  // Job-title-scoped ranking for the summary cards below: same rank order used on
  // the KPI ranking tab (grade first, response time as the tiebreaker).
  const jobTitleGroup=combined.filter(s=>s.job_title===currentJobTitle);
  const jobTitleRanked=sortByGradeThenResponse(jobTitleGroup);
  const gradedRows=jobTitleRanked.filter((s):s is typeof s & {kpi_grade:number}=>s.kpi_grade!=null);
  const teamGradeAvg=gradedRows.length?Math.round((gradedRows.reduce((a,s)=>a+s.kpi_grade,0)/gradedRows.length)*100)/100:null;
  const myRank=jobTitleRanked.findIndex(s=>s.profile_id===currentProfileId)+1;
  const topPerformerRow=jobTitleRanked[0];

  // Scorecard automatically switches source table AND metric config based on
  // the selected agent's job title (kpi_scores for Service Desk Agent, job_kpi_scores
  // for Sr. Agent / Shift Supervisor / Head).
  const storedCurrentRaw:Record<string,unknown>|undefined = currentJobTitle==='Service Desk Agent'
    ? scores.find(s=>s.profile_id===currentProfileId&&s.score_month?.slice(0,7)===month)
    : jobScores.find(s=>s.profile_id===currentProfileId&&s.score_month?.slice(0,7)===month);

  // Every KPI surface must use the same persisted monthly scorecard.  Reliability
  // is refreshed into this record by the schedule/attendance database triggers;
  // replacing it with a client-side calculation here caused Overview to show a
  // different grade from Agent Ranking for the very same employee and month.
  const currentRaw:Record<string,unknown>|undefined = storedCurrentRaw;

  const metricConfig=JOB_METRIC_CONFIG[currentJobTitle]||JOB_METRIC_CONFIG['Service Desk Agent'];
  const kpiGrade=computeKpiGrade(currentJobTitle,metricConfig,currentRaw);
  const priorMonth=previousMonthKey(month);
  const priorRaw:Record<string,unknown>|undefined = currentJobTitle==='Service Desk Agent'
    ? scores.find(s=>s.profile_id===currentProfileId&&s.score_month?.slice(0,7)===priorMonth)
    : jobScores.find(s=>s.profile_id===currentProfileId&&s.score_month?.slice(0,7)===priorMonth);
  const priorGrade=computeKpiGrade(currentJobTitle,metricConfig,priorRaw);
  const currentScore=Number(currentRaw?.kpi_score??0);
  const priorScore=Number(priorRaw?.kpi_score??0);
  const scoreChange=currentScore-priorScore;
  const metricChanges=metricConfig.map(([label,field])=>{
    const currentValue=Number(metricValue(currentRaw,field)??0);
    const priorValue=Number(metricValue(priorRaw,field)??0);
    return {label,currentValue,priorValue,change:currentValue-priorValue};
  }).sort((a,b)=>a.change-b.change);
  const declines=metricChanges.filter(item=>item.change<=-1).slice(0,3);
  const lowestMetrics=[...metricChanges].sort((a,b)=>a.currentValue-b.currentValue).filter(item=>item.currentValue<90).slice(0,3);
  const briefActions=declines.length
    ? declines.map(item=>`Address ${item.label}: down ${Math.abs(item.change).toFixed(1)} pts from ${pct(item.priorValue)} to ${pct(item.currentValue)}.`)
    : lowestMetrics.length
      ? lowestMetrics.map(item=>`Strengthen ${item.label}: currently ${pct(item.currentValue)}${item.change>0?`, despite a ${item.change.toFixed(1)}-pt improvement`:''}.`)
      : ['No metric declined by 1 point or more. Maintain the current operating standard and monitor for early slippage.'];
  const scoreDirection=scoreChange>=1?`up ${scoreChange.toFixed(1)} points`:scoreChange<=-1?`down ${Math.abs(scoreChange).toFixed(1)} points`:'unchanged';
  const briefSummary=!currentRaw
    ? `No KPI scorecard is available for ${new Date(`${month}-01T00:00:00`).toLocaleDateString('en-PH',{month:'long',year:'numeric'})}. Record this month’s measures to create a comparison.`
    : !priorRaw
      ? `This is the first available scorecard for this view. ${new Date(`${month}-01T00:00:00`).toLocaleDateString('en-PH',{month:'long',year:'numeric'})} establishes the baseline for next month’s trend review.`
      : `Compared with ${new Date(`${priorMonth}-01T00:00:00`).toLocaleDateString('en-PH',{month:'long',year:'numeric'})}, KPI score is ${scoreDirection} (${pct(priorScore)} → ${pct(currentScore)})${kpiGrade!=null&&priorGrade!=null?`. KPI grade moved from ${priorGrade.toFixed(2)} to ${kpiGrade.toFixed(2)}`:''}.`;

  // Manual-override lock state (Service Desk Agent only — job_kpi_scores has no
  // override column). Surfacing this here means a locked metric can never again
  // silently sit at a stale value without an admin seeing it on this exact screen.
  const overrides=(currentRaw as {manual_overrides?:Record<string,boolean>}|undefined)?.manual_overrides||{};

  async function resetOverride(field:string){
    if(!currentProfileId) return;
    setOverrideMessage('');
    const {error}=await createClient().rpc('admin_reset_kpi_override',{p_profile_id:currentProfileId,p_score_month:`${month}-01`,p_field:field});
    if(error){ setOverrideMessage(error.message); return; }
    setOverrideMessage(`${field.replace(/_/g,' ')} reset — now auto-syncing from real activity.`);
    router.refresh();
  }

  return <div className="content">
    <div className="welcome">
      <div>
        <p className="eyebrow">{isAdmin?'TEAM PERFORMANCE':'PERSONAL PERFORMANCE'}</p>
        <h2>{isAdmin?'ServiceDesk KPI command center':'Your monthly KPI scorecard'}</h2>
        <p>Monitor performance, identify risks, and take action.</p>
      </div>
      <div style={{display:'flex',gap:12,flexWrap:'wrap'}}>
        {isAdmin&&<label className="month-select">Agent name
          <select value={selectedAgentId} onChange={e=>setSelectedAgentId(e.target.value)}>
            {members.map(m=><option key={m.id} value={m.id}>{m.full_name}</option>)}
          </select>
        </label>}
        <label className="month-select">Job title
          <input value={currentJobTitle} disabled/>
        </label>
        <label className="month-select">Reporting month<input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>
      </div>
    </div>
    <section className="summary-grid">
      <Card title="Team KPI grade average" value={teamGradeAvg!=null?teamGradeAvg.toFixed(2):'—'} note="Entire job title KPI grade average" tone="purple"/>
      <Card title="Rank" value={myRank>0?`#${myRank}`:'—'} note={`of ${jobTitleRanked.length} — ${currentJobTitle}`} tone="blue"/>
      <Card title="KPI grade" value={kpiGrade!=null?kpiGrade.toFixed(2):'—'} note={gradeStatus(kpiGrade).text} tone="purple"/>
      <Card title="Top performer" value={topPerformerRow?.full_name?.split(' ')[0]||'—'} note={topPerformerRow?.kpi_grade!=null?`Grade ${topPerformerRow.kpi_grade.toFixed(2)}`:'No scores yet'} tone="green"/>
    </section>
    <section className="grid-two">
      <article className="panel">
        <div className="panel-head">
          <div>
            <h3>KPI scorecard</h3>
            <p>{currentJobTitle} — monthly measure breakdown{isAdmin&&selectedMember?` — ${selectedMember.full_name}`:''}</p>
          </div>
          <span className="status good">On track</span>
        </div>
        <div className="metric-list">
          {metricConfig.map(([l,field,w])=>{
            const v=metricValue(currentRaw,field);
            const rating=getMetricRating(currentJobTitle,field,currentRaw);
            const isOverridden=currentJobTitle==='Service Desk Agent'&&!!overrides[field];
            const timeMetric=TIME_BASED_FIELDS[field];
            const averageMinutes=timeMetric?Number(currentRaw?.[timeMetric.minutesField]):null;
            const metricDisplay=timeMetric&&averageMinutes!=null&&!isNaN(averageMinutes)
              ? `${formatMinutesToDuration(averageMinutes)} average · ${pct(Number(v??0))} KPI score`
              : pct(Number(v??0));
            return <div className="metric" key={String(l)}>
				  <div>
					<b>{l}</b><small>{w}</small>
					{isOverridden&&<small style={{color:'#c15a25',display:'block'}}>Manual override — not auto-syncing</small>}
				  </div>
              <div className="bar"><i style={{width:`${Number(v??0)}%`}}/></div>
              <strong>{metricDisplay}{rating?` · ${rating.rating} — ${rating.label}`:''}</strong>
            </div>
          })}
        </div>
        {overrideMessage&&<p className="form-message">{overrideMessage}</p>}
      </article>
      <article className="panel ai-panel">
        <div className="ai-badge">AI</div>
        <p className="eyebrow">INTELLIGENCE BRIEF</p>
        <h3>Performance summary</h3>
        <p>{briefSummary}</p>
        <p className="brief-label">What needs attention</p>
        <ul>{briefActions.map((action,index)=><li key={index}>{action}</li>)}</ul>
      </article>
    </section>
  </div>
}
function Ranking({scores}:{scores:RankRow[]}){return <section className="panel ranking"><div className="panel-head"><div><h3>Team ranking</h3><p>Ranked by weighted KPI score</p></div></div><div className="rank-table"><div className="table-row table-header"><span>Rank</span><span>Team member</span><span>Job title</span><span>Score</span><span>Status</span></div>{scores.length?scores.map((s,i)=><div className="table-row" key={s.id}><b>0{i+1}</b><span><span className="avatar small">{s.full_name?.slice(0,2).toUpperCase()}</span>{s.full_name||'Unassigned'}</span><span>{s.job_title||'ServiceDesk Agent'}</span><b>{pct(s.kpi_score)}</b><span className={s.kpi_score>=90?'status good':'status risk'}>{s.kpi_score>=90?'On track':'Review'}</span></div>):<p className="empty">No KPI scores recorded for this period.</p>}</div></section>}
function AgentRankingWorkspace({admin,scores,jobScores,members,agentTeams,agentTeamMembers}:{admin:boolean;scores:Score[];jobScores:JobScore[];members:Exclude<Profile,null>[];agentTeams:AgentTeam[];agentTeamMembers:AgentTeamMember[]}){
  const [view,setView]=useState<'individual'|'team'>('individual');
  return <>
    <div className="content" style={{paddingBottom:0}}>
      <div className="template-toolbar" style={{marginBottom:0}}>
        <div><p className="eyebrow">AGENT RANKING</p><h2>Agent Ranking</h2><p style={{margin:'6px 0 0',color:'#748197'}}>Individual performance versus paired team performance.</p></div>
        <div style={{display:'flex',gap:8}}>
          <button type="button" className={`settings-tab-btn ${view==='individual'?'active':''}`} onClick={()=>setView('individual')}><Trophy size={14}/> Individual Rank</button>
          <button type="button" className={`settings-tab-btn ${view==='team'?'active':''}`} onClick={()=>setView('team')}><Users size={14}/> Team Rank</button>
        </div>
      </div>
    </div>
    {view==='individual'
      ? <RankingByRole scores={scores} jobScores={jobScores}/>
      : <TeamRanking admin={admin} members={members} scores={scores} agentTeams={agentTeams} agentTeamMembers={agentTeamMembers}/>}
  </>
}

function TeamRanking({admin,members,scores,agentTeams,agentTeamMembers}:{admin:boolean;members:Exclude<Profile,null>[];scores:Score[];agentTeams:AgentTeam[];agentTeamMembers:AgentTeamMember[]}){
  const router=useRouter();
  const [month,setMonth]=useState(new Date().toISOString().slice(0,7));
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [agentA,setAgentA]=useState('');
  const [agentB,setAgentB]=useState('');
  const [teamName,setTeamName]=useState('');
  const [editingTeamId,setEditingTeamId]=useState<string|null>(null);
  const [editingTeamName,setEditingTeamName]=useState('');

  const serviceDeskAgents=members.filter(m=>m.job_title==='Service Desk Agent');
  const assignedIds=new Set(agentTeamMembers.map(t=>t.profile_id));
  const unassigned=serviceDeskAgents.filter(m=>!assignedIds.has(m.id));

  const combined=combinedRanking(scores,[],month).filter(r=>r.job_title==='Service Desk Agent');

  const teamRows=agentTeams.map(team=>{
    const teamMembers=agentTeamMembers.filter(m=>m.team_id===team.id);
    const memberRows=teamMembers.map(tm=>({
      profile_id:tm.profile_id,
      full_name:tm.profiles?.full_name||members.find(m=>m.id===tm.profile_id)?.full_name||'Unassigned',
      rank:combined.find(r=>r.profile_id===tm.profile_id)
    }));
    const grades=memberRows.map(m=>m.rank?.kpi_grade).filter((g):g is number=>g!=null);
    const responses=memberRows.map(m=>m.rank?.response_minutes).filter((r):r is number=>r!=null);
    const avgGrade=grades.length?Math.round((grades.reduce((a,b)=>a+b,0)/grades.length)*100)/100:null;
    const avgResponse=responses.length?Math.round((responses.reduce((a,b)=>a+b,0)/responses.length)*100)/100:null;
    return {team,memberRows,avgGrade,avgResponse};
  }).sort((a,b)=>{
    const ag=a.avgGrade??Infinity, bg=b.avgGrade??Infinity;
    if(ag!==bg) return ag-bg;
    const ar=a.avgResponse??Infinity, br=b.avgResponse??Infinity;
    return ar-br;
  });

  async function createTeam(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(!agentA||!agentB||agentA===agentB){setMessage('Pick two different Service Desk Agents.');return}
    setBusy(true);setMessage('');
    const client=createClient();
    const {data:team,error:teamErr}=await client.from('agent_teams').insert({team_name:teamName||`Team ${agentTeams.length+1}`}).select().single();
    if(teamErr||!team){setBusy(false);setMessage(teamErr?.message||'Failed to create team.');return}
    const {error:memberErr}=await client.from('agent_team_members').insert([
      {team_id:team.id,profile_id:agentA},
      {team_id:team.id,profile_id:agentB}
    ]);
    setBusy(false);
    if(memberErr){setMessage(memberErr.message);return}
    setMessage('Team created.');
    setAgentA('');setAgentB('');setTeamName('');
    router.refresh();
  }

  async function deleteTeam(teamId:string,name:string){
    if(!window.confirm(`Delete "${name}"? Both agents become unassigned.`)) return;
    setBusy(true);
    const {error}=await createClient().from('agent_teams').delete().eq('id',teamId);
    setBusy(false);
    setMessage(error?error.message:`"${name}" deleted.`);
    if(!error)router.refresh();
  }
  async function saveTeamName(teamId:string){
    const name=editingTeamName.trim();
    if(!name){setMessage('Enter a team name before saving.');return}
    setBusy(true);
    const {error}=await createClient().from('agent_teams').update({team_name:name}).eq('id',teamId);
    setBusy(false);
    if(error){setMessage(error.message);return}
    setEditingTeamId(null);setEditingTeamName('');setMessage('Team name updated.');router.refresh();
  }

  return <div className="content" style={{paddingTop:20}}>
    {admin&&<section className="panel team-assign-panel">
      <div className="panel-head"><div><h3>Assign teams</h3><p>Pair up Service Desk Agents. Ranking is the pair's average KPI grade.</p></div></div>
      <form className="entry-form" onSubmit={createTeam}>
        <input placeholder="Team name (optional)" value={teamName} onChange={e=>setTeamName(e.target.value)}/>
        <select value={agentA} onChange={e=>setAgentA(e.target.value)} required>
          <option value="">Agent 1</option>
          {unassigned.map(m=><option key={m.id} value={m.id}>{m.full_name}</option>)}
        </select>
        <select value={agentB} onChange={e=>setAgentB(e.target.value)} required>
          <option value="">Agent 2</option>
          {unassigned.filter(m=>m.id!==agentA).map(m=><option key={m.id} value={m.id}>{m.full_name}</option>)}
        </select>
        <button className="primary compact" disabled={busy||unassigned.length<2}>{busy?'Saving…':'Create team'}</button>
      </form>
      {unassigned.length<2&&<p className="form-hint">Need at least two unassigned Service Desk Agents to form a new team.</p>}
      {message&&<p className="form-message">{message}</p>}
    </section>}

    <section className="panel">
      <div className="panel-head">
        <div><h3>Team ranking</h3><p>Average KPI grade per team — ties broken by average First Response time</p></div>
        <label className="month-select">Reporting month<input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>
      </div>
      <div className="rank-table">
        <div className="table-row table-header"><span>Rank</span><span>Team</span><span>Members</span><span>Avg Grade</span><span>Status</span></div>
        {teamRows.length?teamRows.map((t,i)=>{
          const status=gradeStatus(t.avgGrade);
          return <div className="table-row team-rank-row" key={t.team.id}>
            <b>0{i+1}</b>
            <span>{admin&&editingTeamId===t.team.id?<span className="team-name-edit"><input value={editingTeamName} onChange={event=>setEditingTeamName(event.target.value)} aria-label="Team name"/><button className="small-button" disabled={busy} onClick={()=>void saveTeamName(t.team.id)}>Save</button><button className="text-button" disabled={busy} onClick={()=>{setEditingTeamId(null);setEditingTeamName('')}}>Cancel</button></span>:<span className="team-name-display"><b>{t.team.team_name}</b>{admin&&<button className="text-button" disabled={busy} onClick={()=>{setEditingTeamId(t.team.id);setEditingTeamName(t.team.team_name)}}>Edit</button>}</span>}</span>
            <span>{t.memberRows.map(m=>m.full_name).join(' & ')||'No members'}</span>
            <b>{t.avgGrade!=null?t.avgGrade.toFixed(2):'—'} <small style={{fontWeight:400,color:'#8c98aa'}}>({formatMinutesToDuration(t.avgResponse)})</small></b>
            <span className={status.className||'status risk'}>{status.text}</span>
            {admin&&<button className="small-button team-delete-btn" onClick={()=>deleteTeam(t.team.id,t.team.team_name)}><Trash2 size={13}/></button>}
          </div>
        }):<p className="empty">No teams created yet.</p>}
      </div>
    </section>
  </div>
}
function RankingByRole({scores,jobScores}:{scores:Score[];jobScores:JobScore[]}){
  const [month,setMonth]=useState(new Date().toISOString().slice(0,7));
  const all=combinedRanking(scores,jobScores,month);
  const jobTitles=['Service Desk Agent','Sr. Service Desk Agent','Shift Supervisor','Head'];
  return <div className="content">
    <div className="roster-title">
      <div><p className="eyebrow">KPI RANKING</p><h2>Team ranking by role</h2><p>Ranked by weighted KPI score, grouped by job title.</p></div>
      <label className="month-select">Reporting month<input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>
    </div>
    {jobTitles.map(title=>{
      const rows=sortByGradeThenResponse(all.filter(r=>r.job_title===title));
      return <RoleRanking key={title} title={title} rows={rows}/>;
    })}
  </div>
}

function RoleRanking({title,rows}:{title:string;rows:RankRow[]}){
  return <section className="panel ranking">
    <div className="panel-head"><div><h3>{title}</h3><p>Ranked by KPI grade — ties broken by lowest response time</p></div></div>
    <div className="rank-table">
      <div className="table-row table-header"><span>Rank</span><span>Team member</span><span>Job title</span><span>KPI Grade</span><span>Status</span></div>
      {rows.length?rows.map((s,i)=>{
        const status=gradeStatus(s.kpi_grade);
        return <div className="table-row" key={s.id}>
          <b>0{i+1}</b>
          <span><span className="avatar small">{s.full_name?.slice(0,2).toUpperCase()}</span>{s.full_name||'Unassigned'}</span>
          <span>{s.job_title}</span>
          <b>{s.kpi_grade!=null?s.kpi_grade.toFixed(2):'—'} <small style={{fontWeight:400,color:'#8c98aa'}}>({formatMinutesToDuration(s.response_minutes)})</small></b>
          <span className={status.className||'status risk'}>{status.text}</span>
        </div>
      }):<p className="empty">No KPI scores recorded for this period.</p>}
    </div>
  </section>
}
function Workspace(p:{tab:string;admin:boolean;user:Profile;scores:Score[];jobScores:JobScore[];members:Exclude<Profile,null>[];schedules:Schedule[];ticketRecords:TicketRecord[];exams:Exam[];examQuestions:ExamQuestion[];examQuestionsPublic:ExamQuestionPublic[];examAttempts:ExamAttempt[];qaReviews:QaReview[];coachingLogs:CoachingLog[];attendance:Attendance[];agentTeams:AgentTeam[];agentTeamMembers:AgentTeamMember[];kpiContests:KpiContest[];takeExamId:string|null;setTakeExamId:(id:string|null)=>void}){
  if(p.tab==='KPI AI Chat')return <KpiAiChat admin={p.admin} user={p.user} scores={p.scores} jobScores={p.jobScores} ticketRecords={p.ticketRecords} agentTeams={p.agentTeams} agentTeamMembers={p.agentTeamMembers} members={p.members} exams={p.exams} examAttempts={p.examAttempts}/>;
  if(p.tab==='Account settings')return <AccountSettings members={p.members} user={p.user}/>;
  if(p.tab==='All KPI Scorecards')return p.admin?<AllScorecards members={p.members} scores={p.scores} jobScores={p.jobScores}/>:null;
  if(p.tab==='Contest my KPI')return !p.admin?<ContestMyKpi contests={p.kpiContests}/>:null;
  if(p.tab==='KPI contests')return p.admin?<KpiContestReview contests={p.kpiContests}/>:null;
  if(p.tab==='Agent Ranking')return <AgentRankingWorkspace admin={p.admin} scores={p.scores} jobScores={p.jobScores} members={p.members} agentTeams={p.agentTeams} agentTeamMembers={p.agentTeamMembers}/>;
  if(p.tab==='Quarterly KPI')return <QuarterlyByRole scores={p.scores} jobScores={p.jobScores} members={p.members} agentTeams={p.agentTeams} agentTeamMembers={p.agentTeamMembers}/>;
  if(p.tab==='Reliability')return <ReliabilityHub admin={p.admin} user={p.user} members={p.members} scores={p.scores} schedules={p.schedules} attendance={p.attendance}/>;
  if(p.tab==='Ticket compliance')return <TicketComplianceHub admin={p.admin} user={p.user} members={p.members} ticketRecords={p.ticketRecords}/>;
  if(p.tab==='Ticket monitoring')return <TicketComplianceHub key="monitoring" defaultView="monitoring" admin={p.admin} user={p.user} members={p.members} ticketRecords={p.ticketRecords}/>;
  if(p.tab==='Ticket reported')return <TicketComplianceHub key="reported" defaultView="reported" admin={p.admin} user={p.user} members={p.members} ticketRecords={p.ticketRecords}/>;
  if(p.tab==='Knowledge check')return <Exams admin={p.admin} user={p.user} exams={p.exams} examQuestions={p.examQuestions} examQuestionsPublic={p.examQuestionsPublic} examAttempts={p.examAttempts} takeExamId={p.takeExamId} setTakeExamId={p.setTakeExamId}/>;
  if(p.tab==='Communication QA')return <CoachingConnectedTemplate {...p}/>;
  if(p.tab==='Data Extraction')return <DataExtraction admin={p.admin} members={p.members} scores={p.scores} jobScores={p.jobScores} agentTeams={p.agentTeams} agentTeamMembers={p.agentTeamMembers}/>;
  return <KpiForm {...p}/>
}

type ChatMessage={role:'assistant'|'user';text:string};
function KpiAiChat({admin,user,scores,jobScores,ticketRecords,agentTeams,agentTeamMembers,members,exams,examAttempts,floating=false}:{admin:boolean;user:Profile;scores:Score[];jobScores:JobScore[];ticketRecords:TicketRecord[];agentTeams:AgentTeam[];agentTeamMembers:AgentTeamMember[];members:Exclude<Profile,null>[];exams:Exam[];examAttempts:ExamAttempt[];floating?:boolean}){
  const [question,setQuestion]=useState('');
  const [asking,setAsking]=useState(false);
  const [messages,setMessages]=useState<ChatMessage[]>([{role:'assistant',text:'Ask about any KPI data in your dashboard. Include a month or year when needed (for example, “Who needed coaching in September 2026?”); otherwise I will use all available data.'}]);
  const scopedScores=useMemo(()=>admin?scores:scores.filter(row=>row.profile_id===user?.id),[admin,scores,user]);
  const scopedJobScores=useMemo(()=>admin?jobScores:jobScores.filter(row=>row.profile_id===user?.id),[admin,jobScores,user]);
  const scopedTickets=useMemo(()=>admin?ticketRecords:ticketRecords.filter(row=>row.profile_id===user?.id),[admin,ticketRecords,user]);
  const scopedMembers=useMemo(()=>admin?members:members.filter(member=>member.id===user?.id),[admin,members,user]);
  const allRows=useMemo(()=>combinedRanking(scopedScores,scopedJobScores),[scopedScores,scopedJobScores]);
  const kpiContext=useMemo(()=>({
    scope:admin?'team dashboard':'signed-in user dashboard',
    scorecards:allRows.slice(0,100).map(row=>({employee:row.full_name,job_title:row.job_title,month:row.score_month?.slice(0,7),kpi_score:row.kpi_score,kpi_grade:row.kpi_grade,response_minutes:row.response_minutes})),
    tickets:scopedTickets.slice(0,80).map(ticket=>({employee:ticket.profiles?.full_name||'Unassigned',opened_at:ticket.opened_at,ticket_state:ticket.ticket_state,compliance_count:ticket.compliance_count,response_time:ticket.response_time})),
    team_members:scopedMembers.map(member=>({employee:member.full_name,job_title:member.job_title})),
    knowledge_exams:exams.map(exam=>({exam_id:exam.id,title:exam.title,month:exam.exam_month?.slice(0,7),published:exam.is_published})),
    knowledge_check_attempts:examAttempts.slice(0,100).map(attempt=>({exam_id:attempt.exam_id,employee:attempt.profiles?.full_name||scopedMembers.find(member=>member.id===attempt.profile_id)?.full_name||'Current user',completed_at:attempt.completed_at,score_percentage:attempt.score_percentage})),
    teams:agentTeams.map(team=>({team_name:team.team_name,members:agentTeamMembers.filter(member=>member.team_id===team.id).map(member=>member.profiles?.full_name||'Unassigned')}))
  }),[admin,allRows,scopedTickets,scopedMembers,exams,examAttempts,agentTeams,agentTeamMembers]);
  const contextForQuestion=(prompt:string)=>{
    const range=rangeFromQuestion(prompt), selectedMonth=monthFromQuestion(prompt), selectedYear=yearFromQuestion(prompt);
    const matchesPeriod=(value?:string)=>{
      const key=value?.slice(0,7)||'';
      return range?key>=range.start&&key<=range.end:selectedMonth?key===selectedMonth:selectedYear?key.startsWith(selectedYear):true;
    };
    const lower=prompt.toLowerCase();
    // Filter the complete KPI data first. A user selected by the requested date
    // must never be excluded merely because an all-period payload was capped.
    const exactGrades=allRows.filter(row=>matchesPeriod(row.score_month)).map(row=>({employee:row.full_name,job_title:row.job_title,month:row.score_month?.slice(0,7),kpi_grade:row.kpi_grade})).filter((row):row is {employee:string;job_title:string;month:string;kpi_grade:number}=>row.kpi_grade!=null&&Boolean(row.month)).sort((a,b)=>a.month.localeCompare(b.month)||a.kpi_grade-b.kpi_grade||a.employee.localeCompare(b.employee));
    return {
      ...kpiContext,
      data_scope:`Complete requested-period KPI grade records: ${exactGrades.length}.`,
      scorecards:exactGrades.slice(0,150),
      kpi_grade_records:exactGrades.slice(0,150),
      tickets:lower.includes('ticket')?kpiContext.tickets.filter(row=>matchesPeriod(row.opened_at)).slice(0,50):[],
      knowledge_exams:lower.includes('knowledge')||lower.includes('exam')?kpiContext.knowledge_exams.filter(exam=>matchesPeriod(exam.month)):[],
      knowledge_check_attempts:lower.includes('knowledge')||lower.includes('exam')?kpiContext.knowledge_check_attempts.slice(0,60):[]
    };
  };
  const report=(rows:RankRow[],ticketRows:TicketRecord[],period:string)=>{
    if(!rows.length) return `EXECUTIVE SUMMARY\nNo KPI scorecards are available for ${period} in this dashboard scope.\n\nKEY FINDINGS\nTicket records: ${ticketRows.length}.\n\nWATCHLIST\nNo KPI grade data is available to identify a watchlist.\n\nRECOMMENDED ACTIONS\nUpload or record the monthly KPI scorecards, then regenerate this report.`;
    const graded=rows.filter(row=>row.kpi_grade!=null);
    const average=graded.length?graded.reduce((sum,row)=>sum+(row.kpi_grade||0),0)/graded.length:null;
    const best=[...graded].sort((a,b)=>(a.kpi_grade||99)-(b.kpi_grade||99))[0];
    const watch=[...graded].sort((a,b)=>(b.kpi_grade||0)-(a.kpi_grade||0)).filter(row=>(row.kpi_grade||0)>3).slice(0,3);
    const scoresAbove90=rows.filter(row=>row.kpi_score>=90).length;
    return `EXECUTIVE SUMMARY\n${rows.length} scorecard${rows.length===1?'':'s'} available for ${period}.${average!=null?` Average KPI grade is ${average.toFixed(2)} (lower is better).`:''}\n\nKEY FINDINGS\n${scoresAbove90} of ${rows.length} scored 90% or higher. ${best?`Best KPI grade: ${best.full_name} at ${best.kpi_grade?.toFixed(2)}.`:'No calculated KPI grades are available.'} ${ticketRows.length?`${ticketRows.length} ticket record${ticketRows.length===1?'':'s'} opened in this period.`:'No ticket records opened in this period.'}\n\nWATCHLIST\n${watch.length?watch.map(row=>`${row.full_name}: grade ${row.kpi_grade?.toFixed(2)} (${pct(row.kpi_score)} score).`).join('\n'):'No team member has a KPI grade above 3.00 in the available scorecards.'}\n\nRECOMMENDED ACTIONS\nReview the lowest-scoring KPI measures for each watchlist member, confirm the underlying data, and set a focused coaching action before the next reporting cycle.`;
  };
  const answer=(raw:string)=>{
    const q=raw.toLowerCase();
    const requestedRange=rangeFromQuestion(raw);
    const requestedMonth=monthFromQuestion(raw);
    const requestedYear=yearFromQuestion(raw);
    const rows=requestedRange?allRows.filter(row=>{const key=row.score_month?.slice(0,7);return key>=requestedRange.start&&key<=requestedRange.end}):requestedMonth?allRows.filter(row=>row.score_month?.slice(0,7)===requestedMonth):requestedYear?allRows.filter(row=>row.score_month?.slice(0,4)===requestedYear):allRows;
    const ticketRows=requestedRange?scopedTickets.filter(ticket=>{const key=ticket.opened_at?.slice(0,7);return key>=requestedRange.start&&key<=requestedRange.end}):requestedMonth?scopedTickets.filter(ticket=>ticket.opened_at?.slice(0,7)===requestedMonth):requestedYear?scopedTickets.filter(ticket=>ticket.opened_at?.slice(0,4)===requestedYear):scopedTickets;
    const period=requestedRange?requestedRange.label:requestedMonth?monthLabelFull(requestedMonth):requestedYear?requestedYear:'all available periods';
    if(q.includes('rank')){
      const individual=[...rows.reduce((byPerson,row)=>{const entry=byPerson.get(row.profile_id)||{name:row.full_name,grades:[] as number[],scores:[] as number[]};if(row.kpi_grade!=null)entry.grades.push(row.kpi_grade);entry.scores.push(row.kpi_score);byPerson.set(row.profile_id,entry);return byPerson},new Map<string,{name:string;grades:number[];scores:number[]}>()).entries()].map(([profileId,entry])=>({profileId,...entry,grade:entry.grades.length?entry.grades.reduce((a,b)=>a+b,0)/entry.grades.length:null,score:entry.scores.reduce((a,b)=>a+b,0)/entry.scores.length})).filter(entry=>entry.grade!=null).sort((a,b)=>(a.grade||99)-(b.grade||99));
      const individualText=individual.length?individual.map((entry,index)=>`${index+1}. ${entry.name} — average grade ${entry.grade?.toFixed(2)}, average score ${pct(entry.score)}.`).join('\n'):'No calculated KPI grades are available.';
      if(q.includes('team')){
        const gradesByPerson=new Map(individual.map(entry=>[entry.profileId,entry.grade!]));
        const teams=agentTeams.map(team=>{const memberIds=agentTeamMembers.filter(member=>member.team_id===team.id).map(member=>member.profile_id);const grades=memberIds.map(id=>gradesByPerson.get(id)).filter((grade):grade is number=>grade!=null);return {name:team.team_name,grades,average:grades.length?grades.reduce((a,b)=>a+b,0)/grades.length:null}}).filter(team=>team.average!=null).sort((a,b)=>(a.average||99)-(b.average||99));
        const teamText=teams.length?teams.map((team,index)=>`${index+1}. ${team.name} — average grade ${team.average?.toFixed(2)} (${team.grades.length} scored member${team.grades.length===1?'':'s'}).`).join('\n'):'No configured teams have KPI grade data for this period.';
        return `KPI RANKING — ${period}\n\nINDIVIDUAL RANKING\n${individualText}\n\nTEAM RANKING\n${teamText}`;
      }
      return `${period.toUpperCase()} INDIVIDUAL RANKING\n\n${individual.length?individual.map((entry,index)=>`${index+1}. ${entry.name.toUpperCase()} - ${entry.grade?.toFixed(2)}`).join('\n'):'No calculated KPI grades are available.'}`;
    }
    if(q.includes('summary')||q.includes('report')||q.includes('executive')) return report(rows,ticketRows,period);
    if(!rows.length) return `There are no KPI scorecards for ${period} in your current dashboard scope.`;
    const graded=rows.filter(row=>row.kpi_grade!=null);
    const average=graded.length?graded.reduce((sum,row)=>sum+(row.kpi_grade||0),0)/graded.length:null;
    if(q.includes('average')||q.includes('overall')) return `For ${period}, ${rows.length} scorecards are available.${average!=null?` The average KPI grade is ${average.toFixed(2)} (lower is better).`:''} ${rows.filter(row=>row.kpi_score>=90).length} scorecard(s) have a KPI score of 90% or higher.`;
    if(q.includes('grade')){
      const byPerson=[...rows.reduce((result,row)=>{const item=result.get(row.profile_id)||{name:row.full_name,grades:[] as number[]};if(row.kpi_grade!=null)item.grades.push(row.kpi_grade);result.set(row.profile_id,item);return result},new Map<string,{name:string;grades:number[]}>()).values()].map(item=>({name:item.name,grade:item.grades.reduce((sum,grade)=>sum+grade,0)/item.grades.length})).filter(item=>!isNaN(item.grade)).sort((a,b)=>a.grade-b.grade||a.name.localeCompare(b.name));
      return `${period.toUpperCase()} KPI GRADE RESULTS\n\n${byPerson.map((item,index)=>`${index+1}. ${item.name.toUpperCase()} - ${item.grade.toFixed(2)}`).join('\n')||'No calculated KPI grades are available.'}`;
    }
    if(q.includes('top')||q.includes('best')||q.includes('perform')){const best=[...graded].sort((a,b)=>(a.kpi_grade||99)-(b.kpi_grade||99)).slice(0,3);return best.length?`Top performers for ${period} by KPI grade (lower is better):\n${best.map((row,index)=>`${index+1}. ${row.full_name} — ${monthLabelFull(row.score_month.slice(0,7))}, grade ${row.kpi_grade?.toFixed(2)}, score ${pct(row.kpi_score)}.`).join('\n')}`:'No calculated KPI grades are available.'}
    if(q.includes('watch')||q.includes('low')||q.includes('risk')){const watch=[...graded].sort((a,b)=>(b.kpi_grade||0)-(a.kpi_grade||0)).filter(row=>(row.kpi_grade||0)>3);return watch.length?`Watchlist for ${period}:\n${watch.map(row=>`${row.full_name} — ${monthLabelFull(row.score_month.slice(0,7))}, grade ${row.kpi_grade?.toFixed(2)}, score ${pct(row.kpi_score)}.`).join('\n')}`:'No KPI grades above 3.00 were found.'}
    if(q.includes('ticket')) return `For ${period}, there are ${ticketRows.length} ticket record(s) in your dashboard scope. ${ticketRows.filter(ticket=>canonicalOpenState(ticket.ticket_state)).length} are in an open state, and ${ticketRows.filter(ticket=>!isBlankComplianceCount(ticket.compliance_count)).length} are marked non-compliant.`;
    const person=rows.find(row=>q.includes(row.full_name.toLowerCase()));
    if(person) return `${person.full_name} — ${monthLabelFull(person.score_month.slice(0,7))} KPI score: ${pct(person.kpi_score)}${person.kpi_grade!=null?`, KPI grade: ${person.kpi_grade.toFixed(2)} (lower is better)`:''}, job title: ${person.job_title}.`;
    return `I can answer from all available KPI data, or a period you state in your message. Try “Who are the top performers in September 2026?”, “Show ticket compliance for 2026-09”, or “Generate a summary report for 2026-09”.`;
  };
  const ask=async(prompt:string)=>{
    const clean=prompt.trim();if(!clean||asking)return;
    setQuestion('');setAsking(true);setMessages(current=>[...current,{role:'user',text:clean}]);
    // Rankings are deterministic calculations. Returning them locally avoids an
    // unnecessary model round-trip and guarantees every scored agent is listed.
    if(/\brank(?:ing)?\b|\bkpi\s+grade\b/i.test(clean)){
      setMessages(current=>[...current,{role:'assistant',text:answer(clean)}]);
      setAsking(false);
      return;
    }
    try{
      const response=await fetch('/api/admin/kpi-ai-report',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:clean,kpiContext:contextForQuestion(clean)})});
      const payload=await response.json() as {answer?:string;error?:string};
      if(!response.ok||!payload.answer) throw new Error(payload.error||'Groq could not answer this question.');
      setMessages(current=>[...current,{role:'assistant',text:payload.answer!}]);
    }catch(error){
      const detail=error instanceof Error?error.message:'Groq is unavailable.';
      setMessages(current=>[...current,{role:'assistant',text:`${detail}\n\nLocal KPI answer:\n${answer(clean)}`}]);
    }finally{setAsking(false)};
  };
  const assistant=<>
    {!floating&&<div className="welcome"><div><p className="eyebrow">KPI DATA ASSISTANT</p><h2>Ask your KPI data</h2><p>Write the person, month, or year in your message. Without a period, answers use all available dashboard data.</p></div></div>}
    <section className="panel ai-chat-panel"><div className="ai-chat-head"><div className="ai-chat-icon"><MessageSquareText size={22}/></div><div><h3>KPI assistant</h3><p>{admin?'Team KPI and ticket data':'Your KPI and ticket data'} · message-driven scope</p></div><span className="status good">Groq AI</span></div><div className="ai-suggestions"><button disabled={asking} onClick={()=>void ask('Generate a summary report')}><Sparkles size={14}/> Generate summary report</button><button disabled={asking} onClick={()=>void ask('Who are the top performers?')}>Top performers</button><button disabled={asking} onClick={()=>void ask('Who is on the watchlist?')}>Watchlist</button><button disabled={asking} onClick={()=>void ask('What is the average KPI grade?')}>Average KPI grade</button></div><div className="ai-chat-history" aria-live="polite">{messages.map((message,index)=><div className={`ai-message ${message.role}`} key={index}><b>{message.role==='assistant'?'KPI assistant':'You'}</b><p>{message.text}</p></div>)}{asking&&<div className="ai-message assistant"><b>KPI assistant</b><p>Reviewing the KPI data…</p></div>}</div><form className="ai-chat-form" onSubmit={event=>{event.preventDefault();void ask(question)}}><input value={question} disabled={asking} onChange={event=>setQuestion(event.target.value)} placeholder="Example: Who needed coaching in September 2026?" aria-label="Ask a KPI question"/><button className="primary" disabled={asking} type="submit">{asking?'Thinking…':'Ask question'}</button></form></section>
  </>;
  return floating
    ? <aside className="ai-chat-float" aria-label="KPI AI Chat"><div className="ai-chat-float-handle"><MessageSquareText size={22}/><span>KPI AI Chat</span></div><div className="ai-chat-float-content">{assistant}</div></aside>
    : <div className="content ai-chat-page">{assistant}</div>
}

function ContestMyKpi({contests}:{contests:KpiContest[]}){
  const router=useRouter();
  const [month,setMonth]=useState(new Date().toISOString().slice(0,7));
  const [message,setMessage]=useState('');
  const [saving,setSaving]=useState(false);
  const [notice,setNotice]=useState('');
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    setSaving(true);setNotice('');
    const {error}=await createClient().rpc('submit_kpi_contest',{p_score_month:`${month}-01`,p_message:message});
    setSaving(false);
    if(error){setNotice(error.message);return;}
    setMessage('');setNotice('Your KPI contest was submitted to the administrators for review.');router.refresh();
  }
  return <div className="content contest-page">
    <section className="panel contest-form-panel">
      <div className="panel-head"><div><p className="eyebrow">KPI REVIEW REQUEST</p><h3>Contest my KPI</h3><p>Select the scorecard month and explain the item you would like an administrator to review.</p></div></div>
      <form className="contest-form" onSubmit={submit}>
        <label>Reporting month<input type="month" value={month} onChange={e=>setMonth(e.target.value)} required/></label>
        <label>Message<textarea value={message} onChange={e=>setMessage(e.target.value)} placeholder="Explain the KPI result you are contesting and include any relevant details." minLength={5} maxLength={2000} required/></label>
        <button className="primary" disabled={saving}>{saving?'Submitting…':'Submit KPI contest'}</button>
      </form>
      {notice&&<p className="form-message">{notice}</p>}
    </section>
    <section className="panel"><div className="panel-head"><div><h3>Your contest requests</h3><p>Accepted or declined results will also appear in your notifications.</p></div></div><ContestList contests={contests}/></section>
  </div>
}

function KpiContestReview({contests}:{contests:KpiContest[]}){
  const router=useRouter();
  const [response,setResponse]=useState<Record<string,string>>({});
  const [working,setWorking]=useState<string|null>(null);
  const [notice,setNotice]=useState('');
  async function review(contest:KpiContest,status:'Accepted'|'Declined'){
    const text=(response[contest.id]||'').trim();
    if(!text){setNotice('Add a response before accepting or declining this contest.');return;}
    setWorking(contest.id);setNotice('');
    const {error}=await createClient().rpc('review_kpi_contest',{p_contest_id:contest.id,p_status:status,p_response:text});
    setWorking(null);
    if(error){setNotice(error.message);return;}
    setResponse(old=>({...old,[contest.id]:''}));setNotice(`Contest ${status.toLowerCase()} and the employee has been notified.`);router.refresh();
  }
  const pending=contests.filter(c=>c.status==='Pending');
  const resolved=contests.filter(c=>c.status!=='Pending');
  return <div className="content contest-page">
    <section className="panel"><div className="panel-head"><div><p className="eyebrow">ADMIN REVIEW</p><h3>KPI contests</h3><p>{pending.length} request{pending.length===1?'':'s'} awaiting review.</p></div></div>
      {notice&&<p className="form-message">{notice}</p>}
      {pending.length?pending.map(c=><article className="contest-card" key={c.id}><div className="contest-card-head"><div><b>{c.profiles?.full_name||'Employee'}</b><span>{monthLabelFull(c.score_month.slice(0,7))}</span></div><em className="contest-status pending">Pending</em></div><p>{c.message}</p><label>Response to employee<textarea value={response[c.id]||''} onChange={e=>setResponse(old=>({...old,[c.id]:e.target.value}))} placeholder="Explain the review outcome and next steps." maxLength={2000}/></label><div className="contest-actions"><button className="primary" disabled={working===c.id} onClick={()=>void review(c,'Accepted')}>{working===c.id?'Saving…':'Accept contest'}</button><button className="secondary" disabled={working===c.id} onClick={()=>void review(c,'Declined')}>Decline contest</button></div></article>):<p className="empty">No KPI contests are waiting for review.</p>}
    </section>
    {resolved.length>0&&<section className="panel"><div className="panel-head"><div><h3>Reviewed contests</h3></div></div><ContestList contests={resolved} adminView/></section>}
  </div>
}

function ContestList({contests,adminView=false}:{contests:KpiContest[];adminView?:boolean}){
  return <div className="contest-list">{contests.length?contests.map(c=><article className="contest-card" key={c.id}><div className="contest-card-head"><div><b>{adminView&&c.profiles?.full_name?`${c.profiles.full_name} · `:''}{monthLabelFull(c.score_month.slice(0,7))}</b><span>Submitted {new Date(c.created_at).toLocaleDateString('en-PH',{month:'short',day:'numeric',year:'numeric'})}</span></div><em className={`contest-status ${c.status.toLowerCase()}`}>{c.status}</em></div><p>{c.message}</p>{c.admin_response&&<div className="contest-response"><small>Administrator response</small><p>{c.admin_response}</p></div>}</article>):<p className="empty">You have not submitted any KPI contests.</p>}</div>
}
function Quarterly({scores}:{scores:RankRow[]}){const q=useMemo(()=>{const result:Record<string,number[]>={};scores.forEach(s=>{const d=new Date(s.score_month);const k=`${d.getFullYear()} Q${Math.floor(d.getMonth()/3)+1}`;(result[k]??=[]).push(s.kpi_score)});return Object.entries(result).map(([period,v])=>({period,score:v.reduce((a,b)=>a+b,0)/v.length,records:v.length}))},[scores]);return <div className="content"><section className="panel"><div className="panel-head"><div><h3>Quarterly KPI review</h3><p>Average of published monthly scorecards</p></div></div><div className="data-table">{q.length?q.map(x=><div className="data-row" key={x.period}><b>{x.period}</b><span>{x.records} scorecards</span><strong>{pct(x.score)}</strong></div>):<p className="empty">No quarterly KPI records available yet.</p>}</div></section></div>} 
function AllTicketsExplorer({admin,user,members}:{admin:boolean;user:Profile;members:Exclude<Profile,null>[]}){
  const [rows,setRows]=useState<TicketRecord[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [agentId,setAgentId]=useState('');
  const [search,setSearch]=useState('');

  useEffect(()=>{
    let cancelled=false;
    setLoading(true);
    (async()=>{
      const pageSize=1000;
      let all:TicketRecord[]=[];
      let from=0;
      const client=createClient();
      try{
        while(true){
          const {data,error}=await client
            .from('ticket_compliance_records')
            .select('*, profiles(full_name)')
            .order('opened_at',{ascending:false})
            .range(from,from+pageSize-1);
          if(error) throw error;
          if(!data||data.length===0) break;
          all=all.concat(data as unknown as TicketRecord[]);
          if(data.length<pageSize) break;
          from+=pageSize;
          if(all.length>=20000) break;
        }
        // Do not render a ticket more than once if legacy duplicate rows exist.
        const uniqueRows=[...new Map(all.map(ticket=>[normalizeTicketNumber(ticket.ticket_number),ticket])).values()];
        if(!cancelled){setRows(uniqueRows);setLoading(false)}
      }catch(err){
        if(!cancelled){setError(err instanceof Error?err.message:'Failed to load tickets.');setLoading(false)}
      }
    })();
    return ()=>{cancelled=true};
  },[]);

  const roleScoped=admin?rows:rows.filter(t=>t.profile_id===user?.id);
  const agentScoped=admin&&agentId?roleScoped.filter(t=>t.profile_id===agentId):roleScoped;
  const q=search.trim().toLowerCase();
  const searched=q
    ? agentScoped.filter(t=>t.ticket_number.toLowerCase().includes(q)||(t.short_description||'').toLowerCase().includes(q))
    : agentScoped;

  async function updateRemarks(id:string,value:string){
    const {error}=await createClient().from('ticket_compliance_records').update({remarks:value}).eq('id',id);
    if(!error) setRows(rs=>rs.map(r=>r.id===id?{...r,remarks:value}:r));
  }

  return <div className="content">
    <section className="ticket-kpis">
      <Card title="Total tickets loaded" value={String(rows.length)} note={loading?'Loading…':'All records, unfiltered by month'} tone="blue"/>
      <Card title="Matching filter" value={String(searched.length)} note={agentId||search?'Filtered view':'All tickets'} tone="purple"/>
    </section>
    <section className="reliability-calendar-controls" style={{marginBottom:4}}>
      {admin&&<label className="field-label">Agent
        <select value={agentId} onChange={e=>setAgentId(e.target.value)}>
          <option value="">All agents</option>
          {members.map(m=><option key={m.id} value={m.id}>{m.full_name}</option>)}
        </select>
      </label>}
      <label className="field-label">Search
        <input type="text" placeholder="Ticket # or description" value={search} onChange={e=>setSearch(e.target.value)}/>
      </label>
    </section>
    {error&&<p className="form-message">{error}</p>}
    <section className="panel">
      <div className="panel-head">
        <div><h3>All tickets</h3><p>Every ticket record, independent of reporting month.</p></div>
      </div>
      {loading
        ? <p className="empty">Loading tickets…</p>
        : searched.length
          ? <FullTicketTable rows={searched} admin={admin} updateRemarks={updateRemarks}/>
          : <p className="empty">No tickets match the current filters.</p>}
    </section>
  </div>
}
function QuarterlyByRole({scores,jobScores,members,agentTeams,agentTeamMembers}:{scores:Score[];jobScores:JobScore[];members:Exclude<Profile,null>[];agentTeams:AgentTeam[];agentTeamMembers:AgentTeamMember[]}){
  const all=combinedRanking(scores,jobScores);
  const jobTitles=['Service Desk Agent','Sr. Service Desk Agent','Shift Supervisor','Head'];

  const availableQuarters=useMemo(()=>{
    const keys=new Set(all.map(r=>getQuarterKey(r.score_month)));
    return [...keys].sort((a,b)=>b.localeCompare(a));
  },[all]);

  const [quarter,setQuarter]=useState(availableQuarters[0]||getQuarterKey(new Date().toISOString()));

  return <div className="content">
    <div className="roster-title">
      <div><p className="eyebrow">QUARTERLY KPI</p><h2>Quarterly KPI review by role</h2><p>Monthly KPI grades per agent for the selected quarter, grouped by job title.</p></div>
      <label className="month-select">Quarter
        <select value={quarter} onChange={e=>setQuarter(e.target.value)}>
          {availableQuarters.length
            ? availableQuarters.map(q=><option key={q} value={q}>{q.replace('-',' ')}</option>)
            : <option value={quarter}>{quarter.replace('-',' ')}</option>}
        </select>
      </label>
    </div>
    {jobTitles.map(title=>{
      const rows=all.filter(r=>r.job_title===title);
      return <RoleQuarterly key={title} title={title} rows={rows} quarter={quarter}/>;
    })}
    <QuarterlyTeamRanking quarter={quarter} members={members} scores={scores} agentTeams={agentTeams} agentTeamMembers={agentTeamMembers}/>
  </div>
}	

function RoleQuarterly({title,rows,quarter}:{title:string;rows:RankRow[];quarter:string}){
  const months=quarterMonths(quarter);

  const agents=useMemo(()=>{
    const byAgent:Record<string,{full_name:string;byMonth:Record<string,number|null>}>={};
    months.forEach(m=>{
      rows.filter(r=>r.score_month?.slice(0,7)===m).forEach(r=>{
        if(!byAgent[r.profile_id]) byAgent[r.profile_id]={full_name:r.full_name,byMonth:{}};
        byAgent[r.profile_id].byMonth[m]=r.kpi_grade;
      });
    });
    return Object.entries(byAgent).map(([profile_id,v])=>{
      const grades=months.map(m=>v.byMonth[m]).filter((g):g is number=>g!=null);
      const average=grades.length?Math.round((grades.reduce((a,b)=>a+b,0)/grades.length)*100)/100:null;
      return {profile_id,full_name:v.full_name,byMonth:v.byMonth,average};
    }).sort((a,b)=>(a.average??Infinity)-(b.average??Infinity)||a.full_name.localeCompare(b.full_name));
  },[rows,months]);

  return <section className="panel">
    <div className="panel-head"><div><h3>{title}</h3><p>{quarter.replace('-',' ')} — KPI grade per month, lower is better</p></div></div>
    {agents.length
      ? <div className="ticket-table-wrap">
          <table className="quarterly-table">
            <thead>
              <tr>
                <th>Rank</th><th>Agent</th>
                {months.map(m=><th key={m}>{monthLabel(m)}</th>)}
                <th>Average</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {agents.map((a,index)=>{
                const status=gradeStatus(a.average);
                return <tr key={a.profile_id}>
                  <td className="rank-cell"><span className={`rank-badge rank-${Math.min(index+1,4)}`}>{index+1}</span></td><td><b>{a.full_name}</b></td>
                  {months.map(m=><td key={m}>{a.byMonth[m]!=null?a.byMonth[m]!.toFixed(2):'—'}</td>)}
                  <td><b>{a.average!=null?a.average.toFixed(2):'—'}</b></td>
                  <td className={a.average!=null&&a.average<=2.5?'tt-status-valid':a.average!=null?'tt-status-invalid':''}>{status.text}</td>
                </tr>
              })}
            </tbody>
          </table>
        </div>
      : <p className="empty">No KPI grades recorded for {title} in {quarter.replace('-',' ')}.</p>}
  </section>
}
function QuarterlyTeamRanking({quarter,members,scores,agentTeams,agentTeamMembers}:{quarter:string;members:Exclude<Profile,null>[];scores:Score[];agentTeams:AgentTeam[];agentTeamMembers:AgentTeamMember[]}){
  const months=quarterMonths(quarter);
  const gradeByMemberMonth=new Map<string,Record<string,number>>();
  members.filter(member=>member.job_title==='Service Desk Agent').forEach(member=>{
    const byMonth:Record<string,number>={};
    months.forEach(month=>{
      const raw=scores.find(score=>score.profile_id===member.id&&score.score_month?.slice(0,7)===month);
      const grade=raw?computeKpiGrade('Service Desk Agent',JOB_METRIC_CONFIG['Service Desk Agent'],raw as unknown as Record<string,unknown>):null;
      if(grade!=null) byMonth[month]=grade;
    });
    if(Object.keys(byMonth).length) gradeByMemberMonth.set(member.id,byMonth);
  });
  const teams=agentTeams.map(team=>{
    const teamMembers=agentTeamMembers.filter(member=>member.team_id===team.id);
    const byMonth:Record<string,number|null>={};
    months.forEach(month=>{const grades=teamMembers.map(member=>gradeByMemberMonth.get(member.profile_id)?.[month]).filter((grade):grade is number=>grade!=null);byMonth[month]=grades.length?grades.reduce((sum,grade)=>sum+grade,0)/grades.length:null});
    const grades=Object.values(byMonth).filter((grade):grade is number=>grade!=null);
    return {team,memberNames:teamMembers.map(member=>member.profiles?.full_name||members.find(profile=>profile.id===member.profile_id)?.full_name||'Unassigned'),byMonth,average:grades.length?grades.reduce((sum,grade)=>sum+grade,0)/grades.length:null};
  }).filter(team=>team.average!=null).sort((a,b)=>(a.average??Infinity)-(b.average??Infinity));
  return <section className="panel"><div className="panel-head"><div><p className="eyebrow">QUARTERLY PER TEAM</p><h3>Team KPI ranking</h3><p>{quarter.replace('-',' ')} — monthly and quarterly average KPI grades, lower is better</p></div></div>{teams.length?<div className="ticket-table-wrap"><table className="quarterly-table"><thead><tr><th>Rank</th><th>Team</th><th>Members</th>{months.map(month=><th key={month}>{monthLabel(month)}</th>)}<th>Quarterly grade</th><th>Status</th></tr></thead><tbody>{teams.map((team,index)=>{const status=gradeStatus(team.average);return <tr key={team.team.id}><td className="rank-cell"><span className={`rank-badge rank-${Math.min(index+1,4)}`}>{index+1}</span></td><td><b>{team.team.team_name}</b></td><td>{team.memberNames.join(' & ')}</td>{months.map(month=><td key={month}>{team.byMonth[month]!=null?team.byMonth[month]!.toFixed(2):'—'}</td>)}<td><b>{team.average?.toFixed(2)}</b></td><td className={team.average!=null&&team.average<=2.5?'tt-status-valid':'tt-status-invalid'}>{status.text}</td></tr>})}</tbody></table></div>:<p className="empty">No configured teams have KPI grades for {quarter.replace('-',' ')}.</p>}</section>
}
function Schedules({admin,user,members,schedules}:{admin:boolean;user:Profile;members:Exclude<Profile,null>[];schedules:Schedule[]}){const router=useRouter();const [message,setMessage]=useState('');const visible=admin?schedules:schedules.filter(s=>s.profile_id===user?.id);async function add(e:FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget);const profile_id=String(f.get('profile_id')||user?.id);const shift=String(f.get('shift_name'));const [start,end]=shift.split(' — ');const {error}=await createClient().from('schedules').upsert({profile_id,shift_date:f.get('shift_date'),shift_name:shift,start_time:start,end_time:end,attendance_code:f.get('attendance_code')||null},{onConflict:'profile_id,shift_date'});setMessage(error?error.message:'Schedule saved.');if(!error){e.currentTarget.reset();router.refresh()}}return <div className="content"><section className="panel"><div className="panel-head"><div><h3>Weekly schedule</h3><p>{admin?'Manage shifts and attendance codes.':'Your allocated shifts and attendance status.'}</p></div></div>{admin&&<form className="entry-form" onSubmit={add}><select name="profile_id" required><option value="">Select team member</option>{members.map(m=><option key={m.id} value={m.id}>{m.full_name}</option>)}</select><input name="shift_date" type="date" required/><select name="shift_name">{shiftOptions.map(s=><option key={s}>{s}</option>)}</select><select name="attendance_code"><option value="">Present</option><option>VL</option><option>SL</option><option>EL</option><option>ABS</option><option>RD</option><option>HO</option></select><button className="primary compact">Save shift</button></form>}{message&&<p className="form-message">{message}</p>}<div className="data-table">{visible.length?visible.map(s=><div className="data-row" key={s.id}><b>{s.shift_date}</b><span>{s.profiles?.full_name||'My schedule'}</span><span>{s.shift_name}</span><strong>{s.attendance_code||'Present'}</strong></div>):<p className="empty">No schedules recorded.</p>}</div></section></div>}

/* ---------- TICKET COMPLIANCE (shared table, two filtered views) ---------- */
function normalizeState(s:string):string{
  return s.trim().toLowerCase().replace(/\s+/g,' ');
}
function normalizeHeader(h:string){return h.toLowerCase().replace(/[^a-z]/g,'')}
function getField(row:Record<string,unknown>, name:string){
  const target=normalizeHeader(name);
  const key=Object.keys(row).find(k=>normalizeHeader(k)===target);
  return key?row[key]:null;
}
function extractErrorMessage(err:unknown):string{
  if(err instanceof Error) return err.message;
  if(err && typeof err==='object'){
    const e=err as Record<string,unknown>;
    const parts=[e.message,e.details,e.hint].filter((x):x is string=>typeof x==='string'&&x.length>0);
    if(parts.length) return parts.join(' — ');
    try{return JSON.stringify(err)}catch{/* fall through */}
  }
  return String(err);
}
function nameWords(s:string):string[]{
  return s
    .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .toLowerCase()
    .replace(/[^a-z\s]/g,' ')
    .split(/\s+/)
    .filter(Boolean);
}
function excelNameToWords(raw:string):string[]{
  if(raw.includes(',')){
    const [last,first]=raw.split(',').map(s=>s.trim());
    return nameWords(`${first} ${last}`);
  }
  return nameWords(raw);
}
function findMemberMatch(excelWords:string[], members:Exclude<Profile,null>[]):Exclude<Profile,null>|undefined{
  if(!excelWords.length) return undefined;
  const excelSorted=[...excelWords].sort();

  // 1. Exact match (same words, same count) — safest, try this first.
  const exactMatches=members.filter(m=>{
    const pw=nameWords(m.full_name);
    if(pw.length!==excelSorted.length) return false;
    const psorted=[...pw].sort();
    return psorted.every((w,i)=>w===excelSorted[i]);
  });
  if(exactMatches.length===1) return exactMatches[0];
  if(exactMatches.length>1) return undefined; // genuinely ambiguous — needs manual review

  // 2. Fallback: subset match either direction (handles a missing middle name,
  // suffix, etc.) — only trust it if exactly one candidate qualifies.
  const excelSet=new Set(excelWords);
  const subsetMatches=members.filter(m=>{
    const pw=nameWords(m.full_name);
    if(!pw.length) return false;
    const profileSet=new Set(pw);
    const profileSubsetOfExcel=pw.every(w=>excelSet.has(w));
    const excelSubsetOfProfile=excelWords.every(w=>profileSet.has(w));
    return profileSubsetOfExcel||excelSubsetOfProfile;
  });
  return subsetMatches.length===1?subsetMatches[0]:undefined;
}
// Shared Ticket Compliance upload: reads one workbook containing both the Monitoring
// columns (State, Opened) and the Reported columns (Reported Time, Compliance Count),
// and upserts into the single ticket_compliance_records table. Available from either
// tab — both write to the same rows (upsert on ticket_number), so uploading from either
// tab keeps Monitoring and Reported in sync.
// Parses a stored response_time string like "0:16:09" or "16:09" into total seconds.
function parseDurationToSeconds(v?:string|null):number|null{
  if(!v) return null;
  const parts=v.split(':').map(Number);
  if(parts.some(n=>isNaN(n))) return null;
  if(parts.length===3){const [h,m,s]=parts; return h*3600+m*60+s;}
  if(parts.length===2){const [m,s]=parts; return m*60+s;}
  return null;
}
function getQuarterKey(scoreMonth:string):string{
  const d=new Date(scoreMonth);
  return `${d.getFullYear()}-Q${Math.floor(d.getMonth()/3)+1}`;
}
function quarterMonths(quarterKey:string):string[]{
  const [yearStr,qStr]=quarterKey.split('-Q');
  const year=Number(yearStr), q=Number(qStr);
  const startMonth=(q-1)*3;
  return [0,1,2].map(i=>`${year}-${String(startMonth+i+1).padStart(2,'0')}`);
}
function monthLabel(monthKey:string):string{
  return new Date(`${monthKey}-01T00:00:00`).toLocaleDateString('en-PH',{month:'short'});
}
function formatMinutesToDuration(min:number|null|undefined):string{
  if(min==null||isNaN(min)) return '—';
  return formatSecondsToDuration(min*60);
}

// KPI ranking sort: lower grade wins; ties broken by lower response time.
// Rows with no grade/response time yet sort to the bottom.
function sortByGradeThenResponse(rows:RankRow[]):RankRow[]{
  return [...rows].sort((a,b)=>{
    const ag=a.kpi_grade??Infinity, bg=b.kpi_grade??Infinity;
    if(ag!==bg) return ag-bg;
    const ar=a.response_minutes??Infinity, br=b.response_minutes??Infinity;
    return ar-br;
  });
}
function formatSecondsToDuration(sec:number):string{
  const total=Math.round(sec);
  const h=Math.floor(total/3600);
  const m=Math.floor((total%3600)/60);
  const s=total%60;
  return `${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
}
// TICKET COMPLIANCE HUB — single sidebar entry, internal toggle between the three
// views. Same pattern as AccountSettings / DataExtraction. Nothing about the
// underlying components changes: TicketCompliance still owns the upload, and
// Monitoring/Reported still read the same shared ticket_compliance_records data —
// this just controls which one is visible at a time.
function TicketComplianceHub({admin,user,members,ticketRecords,defaultView='compliance'}:{admin:boolean;user:Profile;members:Exclude<Profile,null>[];ticketRecords:TicketRecord[];defaultView?:'compliance'|'monitoring'|'reported'}){
  const [view,setView]=useState<'compliance'|'monitoring'|'reported'>(defaultView);
  return <>
    <div className="content" style={{paddingBottom:0}}>
      <div className="template-toolbar" style={{marginBottom:0}}>
        <div><p className="eyebrow">TICKET COMPLIANCE</p><h2>Ticket Compliance</h2><p style={{margin:'6px 0 0',color:'#748197'}}>One upload feeds all three views below.</p></div>
        <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
          <button type="button" className={`settings-tab-btn ${view==='compliance'?'active':''}`} onClick={()=>setView('compliance')}><TicketCheck size={14}/> Ticket Compliance</button>
          <button type="button" className={`settings-tab-btn ${view==='monitoring'?'active':''}`} onClick={()=>setView('monitoring')}><TicketCheck size={14}/> Ticket Monitoring</button>
          <button type="button" className={`settings-tab-btn ${view==='reported'?'active':''}`} onClick={()=>setView('reported')}><TicketCheck size={14}/> Ticket Reported</button>
        </div>
      </div>
    </div>
    {view==='compliance'&&<TicketCompliance admin={admin} user={user} members={members} ticketRecords={ticketRecords}/>}
    {view==='monitoring'&&<TicketMonitoring admin={admin} user={user} members={members} ticketRecords={ticketRecords}/>}
    {view==='reported'&&<TicketReported admin={admin} user={user} members={members} ticketRecords={ticketRecords}/>}
  </>
}
// TICKET COMPLIANCE — parent dashboard: upload happens here only. Shows every
// uploaded ticket for the month in full detail, plus KPI cards for creation volume,
// open-state breakdown, Monitoring/Reported grades, their averaged Compliance grade,
// and the average Response Time across all agents. Ticket Monitoring and Ticket
// Reported below are read-only filtered views of this same uploaded data.
function TicketCompliance({admin,user,members,ticketRecords}:{admin:boolean;user:Profile;members:Exclude<Profile,null>[];ticketRecords:TicketRecord[]}){
  const router=useRouter();
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [deleting,setDeleting]=useState(false);
  const [deleteMonths,setDeleteMonths]=useState<string[]>([]);

  const [month,setMonth]=useState(new Date().toISOString().slice(0,7));
  const [agentId,setAgentId]=useState('');
  const [stateFilter,setStateFilter]=useState('');

  const roleScoped=admin?ticketRecords:ticketRecords.filter(t=>t.profile_id===user?.id);
  const ownScoped=admin&&agentId?roleScoped.filter(t=>t.profile_id===agentId):roleScoped;

  // Scoped to the selected reporting month, then narrowed further by ticket
  // state if one is selected. Month + Agent + State all apply together.
  const monthScoped=ownScoped.filter(t=>t.opened_at&&t.opened_at.slice(0,7)===month);
  const availableDeleteMonths=[...new Set(ownScoped.map(t=>t.opened_at?.slice(0,7)).filter((value):value is string=>Boolean(value)))].sort().reverse();
  const stateScoped = stateFilter
    ? monthScoped.filter(t=>canonicalOpenState(t.ticket_state)===stateFilter)
    : monthScoped;

  const total=stateScoped.length;
  const stillOpened=stateScoped.filter(t=>canonicalOpenState(t.ticket_state)!==null).length;

  // Ticket Monitoring: tickets tagged Invalid are the compliance exceptions.
  // Grade = (total tickets - Invalid tags) / total tickets.
  const invalidTagged=stateScoped.filter(t=>t.remarks==='Invalid').length;
  const monitoringSum=total-invalidTagged;
  const monitoringGrade=total>0?(monitoringSum/total)*100:100;

  // Ticket Reported: a blank Compliance Count is automatically compliant.
  const reportedCompliant=stateScoped.filter(t=>isBlankComplianceCount(t.compliance_count)).length;
  const reportedNonCompliant=total-reportedCompliant;
  // Grade = (total tickets - compliance-tagged tickets) / total tickets.
  const reportedSum=reportedNonCompliant;
  const reportedGrade=total>0?(reportedSum/total)*100:100;

  // Ticket Compliance grade: average of the Monitoring and Reported grades.
  const complianceGrade=(monitoringGrade+reportedGrade)/2;

  // Response Time: average of every ticket's recorded Response Time this month.
  const responseSeconds=stateScoped.map(t=>parseDurationToSeconds(t.response_time)).filter((n):n is number=>n!==null);
  const avgResponseSeconds=responseSeconds.length?responseSeconds.reduce((a,b)=>a+b,0)/responseSeconds.length:null;

  // 1-5 KPI rating for the Ticket Compliance grade (same bands used on Overview's
  // scorecard): 100→1, >96→2, >=95→3, >=91→4, else 5.
  const complianceRating=total>0?ratingCompliancePct(complianceGrade):null;

  // 1-5 KPI rating for First Response, based on the average response time in minutes.
  const avgResponseMinutes=avgResponseSeconds!=null?avgResponseSeconds/60:null;
  const responseRating=avgResponseMinutes!=null?ratingFirstResponseMinutes(avgResponseMinutes):null;

  async function updateRemarks(id:string,value:string){
    const {error}=await createClient().from('ticket_compliance_records').update({remarks:value}).eq('id',id);
    setMessage(error?error.message:`Remarks updated to "${value}".`);
    if(!error)router.refresh();
  }
  async function deleteUploadedTickets(){
    const agentName=agentId?members.find(member=>member.id===agentId)?.full_name:'all agents';
    const scope=agentId?` for ${agentName}`:' for all agents';
    if(!deleteMonths.length){setMessage('Select at least one month to delete.');return;}
    if(!window.confirm(`Delete every uploaded ticket for ${deleteMonths.join(', ')}${scope}? This cannot be undone.`))return;
    setDeleting(true);
    setMessage('Deleting uploaded tickets…');
    let deleted=0;
    try{
      for(const deleteMonth of deleteMonths){
        const [year,monthNumber]=deleteMonth.split('-').map(Number);
        const nextMonth=`${monthNumber===12?year+1:year}-${String(monthNumber===12?1:monthNumber+1).padStart(2,'0')}`;
        let request=createClient()
          .from('ticket_compliance_records')
          .delete()
          .gte('opened_at',`${deleteMonth}-01T00:00:00.000Z`)
          .lt('opened_at',`${nextMonth}-01T00:00:00.000Z`);
        if(agentId)request=request.eq('profile_id',agentId);
        const {data,error}=await request.select('id');
        if(error)throw error;
        deleted+=(data?.length??0);
      }
      setMessage(`Deleted ${deleted} uploaded ticket(s) for ${deleteMonths.join(', ')}${scope}.`);
      setDeleteMonths([]);
      router.refresh();
    }catch(error){
      setMessage(extractErrorMessage(error));
    }finally{
      setDeleting(false);
    }
  }
 function TicketComplianceUpload({members,month,setMonth,busy,setBusy,message,setMessage}:{members:Exclude<Profile,null>[];month:string;setMonth:(v:string)=>void;busy:boolean;setBusy:(v:boolean)=>void;message:string;setMessage:(v:string)=>void}){
  const router=useRouter();

  async function uploadExcel(e:React.ChangeEvent<HTMLInputElement>){
    const file=e.target.files?.[0];
    if(!file)return;
    setBusy(true);
    setMessage('Reading workbook…');
    try{
      const XLSX=await import('xlsx');
      const wb=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true});
      const rows=XLSX.utils.sheet_to_json<Record<string,unknown>>(wb.Sheets[wb.SheetNames[0]],{defval:null});

      if(!rows.length){
        setMessage('The workbook has no data rows. Check that the first sheet contains your ticket data with a header row.');
        setBusy(false);
        return;
      }

      const toISODateTime=(v:unknown):string|null=>{
        if(v instanceof Date && !isNaN(v.getTime())) return v.toISOString();
        if(v==null||v==='') return null;
        const d=new Date(String(v).trim());
        return isNaN(d.getTime())?null:d.toISOString();
      };
      const toDurationText=(v:unknown):string|null=>{
        if(v==null||v==='') return null;
        if(v instanceof Date && !isNaN(v.getTime())){
          const h=v.getHours(), m=v.getMinutes(), s=v.getSeconds();
          return `${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
        }
        if(typeof v==='number'){
          const totalSeconds=Math.round(v*24*3600);
          const h=Math.floor(totalSeconds/3600), m=Math.floor((totalSeconds%3600)/60), s=totalSeconds%60;
          return `${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
        }
        return String(v).trim();
      };
      const str=(v:unknown):string|null=>v==null||v===''?null:String(v).trim();

      let noMatch=0, noNumber=0, noOpened=0;
      const unmatchedNames=new Set<string>();

      const records=rows.map(r=>{
        const name=String(getField(r,'Created by')||getField(r,'Employee')||getField(r,'Assigned to')||getField(r,'Name')||'');
        const excelWords=name?excelNameToWords(name):[];
        const found=findMemberMatch(excelWords,members);
        const ticket_number=normalizeTicketNumber(getField(r,'Number')||getField(r,'Ticket Number'));
        const opened_at=toISODateTime(getField(r,'Opened'));
        if(!found){noMatch++; if(name) unmatchedNames.add(name);}
        if(!ticket_number) noNumber++;
        if(!opened_at) noOpened++;
        return {
          profile_id:found?.id,
          ticket_number,
          ticket_state:String(getField(r,'State')||'Opened').trim(),
          opened_at,
          reported_at:toISODateTime(getField(r,'Reported Time')||getField(r,'Reported')),
          compliance_count:str(getField(r,'Compliance Count')),
          channel:str(getField(r,'Channel')),
          configuration_item:str(getField(r,'Configuration Item')),
          account_name:str(getField(r,'Account')),
          classification:str(getField(r,'Classification')),
          category:str(getField(r,'Category')),
          short_description:str(getField(r,'Short Description')),
          assignment_group:str(getField(r,'Assignment Group')),
          parent_ticket:str(getField(r,'Parent')),
          response_time:toDurationText(getField(r,'Response Time')),
          resolution_code:str(getField(r,'Resolution Code')),
          proactive_case:str(getField(r,'Proactive Case')),
        };
      }).filter(r=>r.profile_id&&r.ticket_number&&r.opened_at);

      if(!records.length){
        const sampleNames=[...unmatchedNames].slice(0,3).join(', ');
        setMessage(
          `No rows imported out of ${rows.length} read. `+
          `Unmatched employee: ${noMatch}, missing ticket number: ${noNumber}, missing opened date: ${noOpened}. `+
          `Make sure the sheet has columns named "Number", "Created by", and "Opened".`+
          (sampleNames?` Example unmatched name(s): ${sampleNames}.`:'')
        );
        setBusy(false);
        return;
      }

      // A workbook can contain the same ticket more than once. Keep its last row so
      // one upload can never create/display duplicate ticket records.
      const uniqueRecords=[...new Map(records.map(record=>[normalizeTicketNumber(record.ticket_number),record])).values()];
      const duplicateCount=records.length-uniqueRecords.length;
      // Smaller requests avoid Supabase statement timeouts on large workbooks.
      // The database refreshes KPI values once per batch instead of once per ticket.
      const uploadBatchSize=25;
      for(let start=0;start<uniqueRecords.length;start+=uploadBatchSize){
        const batch=uniqueRecords.slice(start,start+uploadBatchSize);
        const {error}=await createClient().from('ticket_compliance_records').upsert(batch,{onConflict:'ticket_number'});
        if(error)throw error;
        if(uniqueRecords.length>uploadBatchSize)setMessage(`Importing tickets… ${Math.min(start+batch.length,uniqueRecords.length)} of ${uniqueRecords.length}.`);
      }

      const skipped=rows.length-records.length;
      setMessage(
        `${uniqueRecords.length} of ${rows.length} ticket(s) imported successfully.`+
        (duplicateCount?` ${duplicateCount} duplicate ticket row(s) consolidated.`:'')+
        (skipped?` ${skipped} row(s) skipped (unmatched employee, missing ticket number, or missing opened date).`:'')
      );
      router.refresh();
    }catch(err){
      setMessage(`Import failed: ${extractErrorMessage(err)}`);
    }finally{
      setBusy(false);
      e.target.value='';
    }
  }

  return <label className={`ticket-upload-dropzone${busy?' is-busy':''}`} style={{display:'grid',gridTemplateColumns:'auto minmax(0, 1fr) auto',alignItems:'center',gap:16,width:'100%',minHeight:174,padding:22,border:'1.5px dashed #93b8ef',borderRadius:12,background:'linear-gradient(135deg,#edf5ff,#fafdff 60%)',cursor:busy?'wait':'pointer',position:'relative'}}>
    <span className="ticket-upload-icon" style={{width:46,height:46,borderRadius:12,background:'#dceaff',color:'#1e62c5',display:'grid',placeItems:'center'}}><FileUp size={22}/></span>
    <span className="ticket-upload-copy" style={{display:'grid',gap:5,minWidth:0}}><b style={{color:'#174c9d',fontSize:14,lineHeight:1.3}}>{busy?'Importing workbook…':'Upload Ticket Compliance workbook'}</b><small style={{color:'#6380a7',fontSize:11.5,lineHeight:1.5}}>Excel files only (.xlsx or .xls). Ticket number, employee, state, opened date, and compliance data are mapped automatically.</small></span>
    <span className="ticket-upload-action" style={{border:'1px solid #2461bf',background:'#2868d9',color:'#fff',borderRadius:8,padding:'10px 13px',fontSize:12,fontWeight:800,whiteSpace:'nowrap'}}>{busy?'Please wait':'Choose file'}</span>
    <input className="ticket-upload-input" style={{position:'absolute',width:1,height:1,opacity:0,pointerEvents:'none'}} type="file" accept=".xlsx,.xls" onChange={uploadExcel} disabled={busy}/>
  </label>
}

  return <div className="content">
	<section className="ticket-kpis">
      <Card title="Total tickets created" value={String(total)} note={`Opened in ${month}${stateFilter?` · ${stateFilter}`:''}`} tone="blue"/>
      <Card title="Total open tickets" value={String(stillOpened)} note="New, Open, Endorsed - FSM, In Progress, On Hold, Awaiting Client/3rd Party/FSM, PERMIT - TPMO/RTA/LGU, For Continuation" tone="purple"/>
      <Card title="Ticket monitoring grade" value={pct(monitoringGrade)} note={`${monitoringSum} not compliant / ${total} created; ${invalidTagged} tagged as compliance`} tone="orange"/>
      <Card title="Ticket reported grade" value={pct(reportedGrade)} note={`(${total} total created − ${reportedCompliant} compliance tagged) ÷ ${total}`} tone="orange"/>
      <Card title="Ticket compliance grade" value={pct(complianceGrade)} note={complianceRating!=null?`${complianceRating} — ${RATING_LABELS[complianceRating]} · Average of Monitoring and Reported grades`:'Average of Monitoring and Reported grades'} tone="green"/>
      <Card title="Response time" value={avgResponseSeconds!=null?formatSecondsToDuration(avgResponseSeconds):'—'} note={responseRating!=null?`${responseRating} — ${RATING_LABELS[responseRating]} · Average across ${responseSeconds.length} ticket(s) with a recorded time`:`Average across ${responseSeconds.length} ticket(s) with a recorded time`} tone="blue"/>
    </section>
    <TicketFilters admin={admin} members={members} month={month} setMonth={setMonth} agentId={agentId} setAgentId={setAgentId} stateFilter={stateFilter} setStateFilter={setStateFilter}/>
    {admin&&<section className="ticket-management-panel">
      <div className="ticket-management-head">
        <div><p className="eyebrow">ADMINISTRATION</p><h3>Manage ticket uploads</h3><p>Upload a workbook or permanently remove uploaded tickets by reporting month.</p></div>
      </div>
      <div className="ticket-management-grid">
        <div className="ticket-management-upload">
          <TicketComplianceUpload members={members} month={month} setMonth={setMonth} busy={busy} setBusy={setBusy} message={message} setMessage={setMessage}/>
        </div>
        <div className="ticket-delete-controls" style={{display:'grid',gridTemplateColumns:'minmax(0,1fr) auto',gap:'13px 14px',padding:20,border:'1px solid #f0c7c7',borderRadius:12,background:'linear-gradient(145deg,#fffafa,#fff5f5)'}}>
          <div className="ticket-delete-copy" style={{gridColumn:'1 / -1',display:'flex',alignItems:'flex-start',gap:10}}><span className="ticket-delete-icon" style={{width:30,height:30,flex:'0 0 30px',display:'grid',placeItems:'center',borderRadius:8,background:'#ffe4e4',color:'#bb3e3e'}}><Trash2 size={16}/></span><div style={{display:'grid',gap:4}}><b style={{color:'#a53434',fontSize:14}}>Delete uploaded tickets</b><small style={{color:'#8d6060',fontSize:11.5,lineHeight:1.5}}>Choose one or more months. This permanently deletes matching database tickets{agentId?' for the selected agent':''}.</small></div></div>
          <label className="field-label">Months to delete
            <select multiple value={deleteMonths} onChange={event=>setDeleteMonths(Array.from(event.currentTarget.selectedOptions,option=>option.value))} disabled={deleting||busy}>
              {availableDeleteMonths.map(value=><option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <button type="button" className="small-button" onClick={deleteUploadedTickets} disabled={deleting||busy||deleteMonths.length===0}>
            {deleting?'Deleting…':'Delete selected months'}
          </button>
          <small className="ticket-delete-help">Tip: use Ctrl/Cmd-click to select multiple months.</small>
        </div>
      </div>
    </section>}
    {message&&<p className="form-message">{message}</p>}
    <section className="panel">
      <div className="panel-head">
        <div>
          <h3>Ticket compliance data</h3>
          <p>Every ticket uploaded for {month}{agentId?` — ${members.find(m=>m.id===agentId)?.full_name}`:''}{stateFilter?` in state "${stateFilter}"`:''}, matching every column from the uploaded Excel file.</p>
        </div>
      </div>
      {stateScoped.length
        ? <FullTicketTable rows={stateScoped} admin={admin} updateRemarks={updateRemarks}/>
        : <p className="empty">No ticket data uploaded for {month}{agentId?` for the selected agent`:''}{stateFilter?` in state "${stateFilter}"`:''}.</p>}
    </section>
  </div>
}
// Full-detail table for the "Ticket compliance data" panel — mirrors every column
// captured from the uploaded Excel workbook (Channels, Created by, Number,
// Configuration item, Account, Classification, Category, Short description,
// Assignment group, State, Opened, Reported Time, Parent, Response Time,
// Compliance Count, Resolution code, Proactive Case), plus the app-managed Remarks.
function FullTicketTable({rows,admin,updateRemarks}:{rows:TicketRecord[];admin:boolean;updateRemarks:(id:string,value:string)=>void}){
  return <div className="ticket-table-wrap ticket-compliance-wrap">
    <table className="ticket-table ticket-compliance-table">
      <thead>
        <tr>
          <th>Ticket</th><th>Request details</th><th>Workflow &amp; compliance</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(t => (
          <tr key={t.id}>
            <td>
              <div className="ticket-summary"><b>{t.ticket_number}</b><span>{t.profiles?.full_name || 'My ticket'}</span></div>
              <div className="ticket-detail-grid">
                <span><small>Channel</small>{t.channel || '—'}</span>
                <span><small>Configuration item</small>{t.configuration_item || '—'}</span>
                <span><small>Account</small>{t.account_name || '—'}</span>
              </div>
            </td>
            <td>
              <div className="ticket-detail-grid">
                <span><small>Classification</small>{t.classification || '—'}</span>
                <span><small>Category</small>{t.category || '—'}</span>
                <span className="ticket-detail-wide"><small>Short description</small>{t.short_description || '—'}</span>
                <span><small>Assignment group</small>{t.assignment_group || '—'}</span>
              </div>
            </td>
            <td>
              <div className="ticket-detail-grid">
                <span><small>State</small>{t.ticket_state}</span>
                <span><small>Opened</small>{t.opened_at ? new Date(t.opened_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</span>
                <span><small>Reported time</small>{t.reported_at ? new Date(t.reported_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</span>
                <span><small>Parent</small>{t.parent_ticket || '—'}</span>
                <span><small>Response time</small>{t.response_time || '—'}</span>
                <span className={isBlankComplianceCount(t.compliance_count) ? 'tt-status-valid' : 'tt-status-invalid'}><small>Compliance count</small>{isBlankComplianceCount(t.compliance_count) ? 'Compliant' : `Non-compliant (${t.compliance_count})`}</span>
                <span><small>Resolution code</small>{t.resolution_code || '—'}</span>
                <span><small>Proactive case</small>{t.proactive_case || '—'}</span>
                <span><small>Remarks</small>{admin ? <select value={t.remarks} onChange={e => updateRemarks(t.id, e.target.value)}><option value="For Validation">For Validation</option><option value="Valid">Valid</option><option value="Invalid">Invalid</option></select> : t.remarks}</span>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
}
// TICKET MONITORING — 4 KPI cards (Total Created, Total Open by state, Total
// Invalid Remarks, Grade %), all scoped to the selected month + agent. Table below
// lists every ticket tagged Invalid on Ticket Compliance.
function TicketMonitoring({admin,user,members,ticketRecords}:{admin:boolean;user:Profile;members:Exclude<Profile,null>[];ticketRecords:TicketRecord[]}){
  const router=useRouter();
  const [message,setMessage]=useState('');

  const [month,setMonth]=useState(new Date().toISOString().slice(0,7));
  const [agentId,setAgentId]=useState('');
  const [stateFilter,setStateFilter]=useState('');

  const roleScoped=admin?ticketRecords:ticketRecords.filter(t=>t.profile_id===user?.id);
  const ownScoped=admin&&agentId?roleScoped.filter(t=>t.profile_id===agentId):roleScoped;
  const monthScoped=ownScoped.filter(t=>t.opened_at&&t.opened_at.slice(0,7)===month);

  const total=monthScoped.length;
  const stillOpened=monthScoped.filter(t=>canonicalOpenState(t.ticket_state)!==null).length;
  const invalidTagged=monthScoped.filter(t=>t.remarks==='Invalid').length;
  // Grade = tickets not tagged Invalid / total tickets created.
  // Example: (132 total - 2 tagged as compliance) / 132 = 98.5%.
  const sum=total-invalidTagged;
  const monitoring=total>0?(sum/total)*100:100;

  // Table pool: every ticket tagged Invalid this month (optionally narrowed by state).
  const invalidPool=monthScoped.filter(t=>t.remarks==='Invalid');
  const monitorPool=stateFilter?invalidPool.filter(t=>canonicalOpenState(t.ticket_state)===stateFilter):invalidPool;

  async function updateRemarks(id:string,value:string){
     const {error}=await createClient().from('ticket_compliance_records').update({remarks:value}).eq('id',id);
     setMessage(error?error.message:`Remarks updated to "${value}".`);
     if(!error)router.refresh();
  }

  return <div className="content">
    <section className="ticket-kpis">
      <Card title="Total tickets created" value={String(total)} note={`Opened in ${month}`} tone="blue"/>
      <Card title="Total open tickets" value={String(stillOpened)} note="New, Open, Endorsed - FSM, In Progress, On Hold, Awaiting Client/3rd Party/FSM, PERMIT - TPMO/RTA/LGU, For Continuation" tone="purple"/>
      <Card title="Total compliance tagged as Invalid" value={String(invalidTagged)} note="Tickets tagged Invalid on Ticket Compliance" tone="orange"/>
      <Card title="Ticket monitoring grade" value={pct(monitoring)} note={`(${total} total created − ${invalidTagged} compliance tagged Invalid) ÷ ${total}`} tone="green"/>
    </section>
	<TicketFilters admin={admin} members={members} month={month} setMonth={setMonth} agentId={agentId} setAgentId={setAgentId} stateFilter={stateFilter} setStateFilter={setStateFilter}/>
		{message&&<p className="form-message">{message}</p>}
		<section className="panel">
		  <div className="panel-head">
			<div>
			  <h3>Ticket monitoring</h3>
          <p>Tickets tagged Invalid on Ticket Compliance for {month}{agentId?` — ${members.find(m=>m.id===agentId)?.full_name}`:''}{stateFilter?` in state "${stateFilter}"`:''}.</p>
        </div>
      </div>
      {monitorPool.length
        ? <MonitoringTable rows={monitorPool} admin={admin} updateRemarks={updateRemarks}/>
        : <p className="empty">No tickets tagged Invalid for {month}{agentId?` for the selected agent`:''}{stateFilter?` in state "${stateFilter}"`:''}.</p>}
    </section>
  </div>
}
function MonitoringTable({rows,admin,updateRemarks}:{rows:TicketRecord[];admin:boolean;updateRemarks:(id:string,value:string)=>void}){
  return <div className="ticket-table-wrap">
    <table className="ticket-table">
      <thead>
        <tr>
          <th>Ticket #</th><th>Agent</th><th>Channel</th><th>Account</th><th>Classification</th>
          <th>Category</th><th>Short Description</th><th>Assignment Group</th><th>State</th>
          <th>Opened</th><th>Parent</th><th>Response Time</th><th>Resolution Code</th><th>Proactive Case</th><th>Remarks</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(t => (
          <tr key={t.id}>
            <td><b>{t.ticket_number}</b></td>
            <td>{t.profiles?.full_name || 'My ticket'}</td>
            <td>{t.channel || '—'}</td>
            <td>{t.account_name || '—'}</td>
            <td>{t.classification || '—'}</td>
            <td>{t.category || '—'}</td>
            <td>{t.short_description || '—'}</td>
            <td>{t.assignment_group || '—'}</td>
            <td>{t.ticket_state}</td>
            <td>{t.opened_at ? new Date(t.opened_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</td>
            <td>{t.parent_ticket || '—'}</td>
            <td>{t.response_time || '—'}</td>
            <td>{t.resolution_code || '—'}</td>
            <td>{t.proactive_case || '—'}</td>
            <td>
              {admin ? (
                <select value={t.remarks} onChange={e => updateRemarks(t.id, e.target.value)}>
                  <option value="For Validation">For Validation</option>
                  <option value="Valid">Valid</option>
                  <option value="Invalid">Invalid</option>
                </select>
              ) : (
                t.remarks
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
}

// TICKET REPORTED — every record for the month from the same shared table, judged by
// compliance_count instead of ticket_state. No upload here; use Ticket Monitoring's
// Ticket Compliance upload, which feeds this tab automatically.
// TICKET REPORTED — every record for the month from the shared table, judged by
// whether Compliance Count is blank. A blank Compliance Count is tagged as
// Compliance. No upload here; use Ticket Compliance's upload, which feeds this
// tab automatically.
function TicketReported({admin,user,members,ticketRecords}:{admin:boolean;user:Profile;members:Exclude<Profile,null>[];ticketRecords:TicketRecord[]}){
  const [month,setMonth]=useState(new Date().toISOString().slice(0,7));
  const [agentId,setAgentId]=useState('');

  const roleScoped=admin?ticketRecords:ticketRecords.filter(t=>t.profile_id===user?.id);
  const ownScoped=admin&&agentId?roleScoped.filter(t=>t.profile_id===agentId):roleScoped;
  const monthScoped=ownScoped.filter(t=>t.opened_at&&t.opened_at.slice(0,7)===month);

  const total=monthScoped.length;
  // A blank Compliance Count automatically means the ticket is compliant.
  const compliantData=monthScoped.filter(t=>isBlankComplianceCount(t.compliance_count));
  const compliantCount=compliantData.length;
  const nonCompliantCount=total-compliantCount;
  // Ticket reported grade = (total created - compliance tagged) / total created.
  const sum=nonCompliantCount;
  const reported=total>0?(sum/total)*100:100;

  // Table only shows the tickets that actually qualify as compliant.
  const noReportedData=compliantData;

  return <div className="content">
    <section className="ticket-kpis">
      <Card title="Total tickets created" value={String(total)} note={`Opened in ${month}`} tone="blue"/>
      <Card title="Total compliance tagged as compliant" value={String(compliantCount)} note="Blank Compliance Count" tone="green"/>
      <Card title="Ticket reported grade" value={pct(reported)} note={`(${total} total created − ${compliantCount} compliance tagged) ÷ ${total}`} tone="purple"/>
    </section>
    {admin&&<p className="form-hint">Data comes from the Ticket Compliance upload on the Ticket Compliance tab — upload there to update this view.</p>}
    <TicketFilters admin={admin} members={members} month={month} setMonth={setMonth} agentId={agentId} setAgentId={setAgentId}/>
    <section className="panel">
      <div className="panel-head">
        <div>
          <h3>Ticket reported</h3>
          <p>Tickets with a blank Compliance Count (tagged Compliance), for {month}{agentId?` — ${members.find(m=>m.id===agentId)?.full_name}`:''}.</p>
        </div>
      </div>
      {noReportedData.length
        ? <ReportedTable rows={noReportedData}/>
        : <p className="empty">No compliant tickets (blank Compliance Count) found for {month}{agentId?` for the selected agent`:''}.</p>}
    </section>
  </div>
}

function ReportedTable({rows}:{rows:TicketRecord[]}){
  return <div className="ticket-table-wrap">
    <table className="ticket-table">
      <thead>
        <tr>
          <th>Ticket #</th><th>Agent</th><th>Channel</th><th>Account</th><th>Classification</th>
          <th>Category</th><th>Short Description</th><th>Assignment Group</th>
          <th>Opened</th><th>Reported Time</th><th>Parent</th><th>Response Time</th>
          <th>Compliance Count</th><th>Resolution Code</th><th>Proactive Case</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(t => (
          <tr key={t.id}>
            <td><b>{t.ticket_number}</b></td>
            <td>{t.profiles?.full_name || 'My ticket'}</td>
            <td>{t.channel || '—'}</td>
            <td>{t.account_name || '—'}</td>
            <td>{t.classification || '—'}</td>
            <td>{t.category || '—'}</td>
            <td>{t.short_description || '—'}</td>
            <td>{t.assignment_group || '—'}</td>
            <td>{t.opened_at ? new Date(t.opened_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</td>
            <td>{t.reported_at ? new Date(t.reported_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</td>
            <td>{t.parent_ticket || '—'}</td>
            <td>{t.response_time || '—'}</td>
            <td className={isBlankComplianceCount(t.compliance_count) ? 'tt-status-valid' : 'tt-status-invalid'}>{isBlankComplianceCount(t.compliance_count) ? 'Compliant' : `Non-compliant (${t.compliance_count})`}</td>
            <td>{t.resolution_code || '—'}</td>
            <td>{t.proactive_case || '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
}
function TicketFilters({admin,members,month,setMonth,agentId,setAgentId,stateFilter,setStateFilter}:{admin:boolean;members:Exclude<Profile,null>[];month:string;setMonth:(v:string)=>void;agentId:string;setAgentId:(v:string)=>void;stateFilter?:string;setStateFilter?:(v:string)=>void}){
  return <section className="reliability-calendar-controls" style={{marginBottom:4}}>
    <label className="field-label">Reporting month
      <input type="month" value={month} onChange={e=>setMonth(e.target.value)}/>
    </label>
    {admin&&<label className="field-label">Agent
      <select value={agentId} onChange={e=>setAgentId(e.target.value)}>
        <option value="">All agents</option>
        {members.map(m=><option key={m.id} value={m.id}>{m.full_name}</option>)}
      </select>
    </label>}
    {admin&&setStateFilter&&<label className="field-label">Ticket state
      <select value={stateFilter||''} onChange={e=>setStateFilter(e.target.value)}>
        <option value="">All states</option>
        {ticketStates.map(s=><option key={s} value={s}>{s}</option>)}
      </select>
    </label>}
  </section>
}
function AllScorecards({members,scores,jobScores}:{members:Exclude<Profile,null>[];scores:Score[];jobScores:JobScore[]}){
  const router=useRouter();
  const [month,setMonth]=useState(new Date().toISOString().slice(0,7));
  const [resetMessage,setResetMessage]=useState('');
  const rows=useMemo(()=>combinedRanking(scores,jobScores,month),[scores,jobScores,month]);

  async function resetOverride(profileId:string,field:string){
    setResetMessage('');
    const {error}=await createClient().rpc('admin_reset_kpi_override',{p_profile_id:profileId,p_score_month:`${month}-01`,p_field:field});
    if(error){ setResetMessage(error.message); return; }
    setResetMessage(`${field.replace(/_/g,' ')} reset — now auto-syncing.`);
    router.refresh();
  }

  return <div className="content">
    <div className="roster-title">
      <div><p className="eyebrow">ADMIN VIEW</p><h2>All team KPI scorecards</h2><p>Full metric breakdown for every team member, by reporting month.</p></div>
      <label className="month-select">Reporting month<input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>
    </div>
    {resetMessage&&<p className="form-message">{resetMessage}</p>}
    <section className="scorecards-grid">
      {members.map(m=>{
        const row=rows.find(r=>r.profile_id===m.id);
        const jobTitle=m.job_title;
        const raw:Record<string,unknown>|undefined = jobTitle==='Service Desk Agent'
          ? scores.find(s=>s.profile_id===m.id&&s.score_month.slice(0,7)===month)
          : jobScores.find(s=>s.profile_id===m.id&&s.score_month.slice(0,7)===month);
        const metricConfig=JOB_METRIC_CONFIG[jobTitle]||JOB_METRIC_CONFIG['Service Desk Agent'];
        const kpiGrade=computeKpiGrade(jobTitle,metricConfig,raw);
        const overrides=(raw as {manual_overrides?:Record<string,boolean>}|undefined)?.manual_overrides||{};
        const metrics=metricConfig.map(([l,field,w])=>[l,metricValue(raw,field),w,field] as [string,number,string,string]);
        const kpi=Number(row?.kpi_score??0);
        return <article className="panel" key={m.id}>
          <div className="panel-head">
            <div><h3>{m.full_name}</h3><p>{jobTitle}</p></div>
            <span className={raw&&kpi>=90?'status good':raw?'status risk':''}>{raw?pct(kpi):'No score'}</span>
          </div>
          {raw&&<p style={{margin:'-4px 0 14px',fontSize:12,color:'#8c98aa'}}>KPI grade: <b style={{color:'#26344c'}}>{kpiGrade!=null?kpiGrade.toFixed(2):'—'}</b> · {gradeStatus(kpiGrade).text}</p>}
          <div className="metric-list">
            {raw?metrics.map(([l,v,w,field])=>{
              const isOverridden=jobTitle==='Service Desk Agent'&&!!overrides[field];
              return <div className="metric" key={String(l)}>
				 <div>
					 <b>{l}</b><small>{w}</small>
				 </div>
                <div className="bar"><i style={{width:`${Number(v??0)}%`}}/></div>
                <strong>{pct(Number(v??0))}</strong>
              </div>
            }):<p className="empty">No KPI scorecard recorded for {month}.</p>}
          </div>
        </article>
      })}
      {!members.length&&<p className="empty">No team members yet.</p>}
    </section>
  </div>
}
// RELIABILITY HUB — single sidebar entry, internal toggle between Attendance &
// Reliability and Weekly Schedule. Same pattern as TicketComplianceHub. Neither
// ReliabilityWorkspace nor WeeklyRoster change at all — this only controls which
// one is visible.
function ReliabilityHub({admin,user,members,scores,schedules,attendance}:{admin:boolean;user:Profile;members:Exclude<Profile,null>[];scores:Score[];schedules:Schedule[];attendance:Attendance[]}){
  const [view,setView]=useState<'reliability'|'schedule'>('reliability');
  return <>
    <div className="content" style={{paddingBottom:0}}>
      <div className="template-toolbar" style={{marginBottom:0}}>
        <div><p className="eyebrow">RELIABILITY</p><h2>Reliability</h2><p style={{margin:'6px 0 0',color:'#748197'}}>Attendance tracking and the weekly staffing roster, together.</p></div>
        <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
          <button type="button" className={`settings-tab-btn ${view==='reliability'?'active':''}`} onClick={()=>setView('reliability')}><CheckCircle2 size={14}/> Attendance & Reliability</button>
          <button type="button" className={`settings-tab-btn ${view==='schedule'?'active':''}`} onClick={()=>setView('schedule')}><CalendarDays size={14}/> Weekly Schedule</button>
        </div>
      </div>
    </div>
    {view==='reliability'&&<ReliabilityWorkspace admin={admin} user={user} members={members} scores={scores} schedules={schedules} attendance={attendance}/>}
    {view==='schedule'&&<WeeklyRoster user={user} members={members} schedules={schedules}/>}
  </>
}

/* ---------- MERGED RELIABILITY PANEL ---------- */
function ReliabilityWorkspace({admin,user,members,scores,schedules,attendance}:{admin:boolean;user:Profile;members:Exclude<Profile,null>[];scores:Score[];schedules:Schedule[];attendance:Attendance[]}){
  const router=useRouter();
  const [month,setMonth]=useState(new Date().toISOString().slice(0,7));
  const [person,setPerson]=useState(admin?'':(user?.id||''));
  const [shift,setShift]=useState(shiftOptions[0]);
  const [code,setCode]=useState('SHIFT');
  const [selected,setSelected]=useState<number[]>([]);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [autoShift,setAutoShift]=useState(shiftOptions[0]);
  const [restDay1,setRestDay1]=useState(0);
  const [restDay2,setRestDay2]=useState(6);

  const [justApplied,setJustApplied]=useState<Schedule[]>([]);

  useEffect(()=>{
    setJustApplied(j=>j.filter(ja=>{
      const match=schedules.find(s=>s.profile_id===ja.profile_id&&s.shift_date===ja.shift_date);
      return !(match && match.shift_name===ja.shift_name && match.attendance_code===ja.attendance_code);
    }));
  },[schedules]);

   const mergedSchedules=useMemo(()=>{
    const map=new Map<string,Schedule>();
    schedules.forEach(s=>map.set(`${s.profile_id}_${s.shift_date}`,s));
    justApplied.forEach(s=>map.set(`${s.profile_id}_${s.shift_date}`,s));
    return Array.from(map.values());
  },[schedules,justApplied]);

  const excused=['RD','VL','ML','MDL','APE','HO','LWOP'];
  const affected=['SL','EL','ABS'];

  const first=new Date(`${month}-01T00:00:00`);
  const days=new Date(first.getFullYear(),first.getMonth()+1,0).getDate();
  const start=first.getDay();
  const visible=mergedSchedules.filter(s=>s.profile_id===person&&s.shift_date.startsWith(month));
  const visibleAttendance=attendance.filter(a=>a.profile_id===person&&a.work_date.startsWith(month));
  const running=useMemo(()=>computeRunningReliability(mergedSchedules,attendance,person,month),[mergedSchedules,attendance,person,month]);
  // The saved KPI row is the authoritative calculation. Showing it here keeps
  // this card and the KPI scorecard exactly synchronized after each refresh.
  const savedReliability=scores.find(s=>s.profile_id===person&&s.score_month.slice(0,7)===month)?.reliability;
  const displayedReliability=savedReliability??running.score;

   async function applyCalendar(){
    if(!person||!selected.length){setMessage('Select a team member and one or more calendar dates.');return}
    const parts=shift.split(' — ');
    const rows=selected.map(day=>({profile_id:person,shift_date:`${month}-${String(day).padStart(2,'0')}`,shift_name:code==='SHIFT'?shift:code,start_time:code==='SHIFT'?parts[0]:null,end_time:code==='SHIFT'?parts[1]:null,attendance_code:code==='SHIFT'?null:code}));
    const {error}=await createClient().from('schedules').upsert(rows,{onConflict:'profile_id,shift_date'});
    setMessage(error?error.message:`Applied ${code==='SHIFT'?shift:code} to ${selected.length} date(s).`);
    if(!error){
      setJustApplied(j=>{
        const map=new Map(j.map(s=>[`${s.profile_id}_${s.shift_date}`,s]));
        rows.forEach(r=>map.set(`${r.profile_id}_${r.shift_date}`,{...r,id:`optimistic-${r.profile_id}-${r.shift_date}`} as Schedule));
        return Array.from(map.values());
      });
      setSelected([]);
      router.refresh();
    }
  }
  function toggleDay(day:number){
    setSelected(x=>{
      const next=x.includes(day)?x.filter(d=>d!==day):[...x,day];
      // When exactly one day is selected, pre-fill the editor with its current values
      // so admins are editing what's actually there instead of setting it blind.
      if(next.length===1){
        const dateStr=`${month}-${String(next[0]).padStart(2,'0')}`;
        const rec=mergedSchedules.find(s=>s.profile_id===person&&s.shift_date===dateStr);
        if(rec?.attendance_code){
          setCode(rec.attendance_code);
        }else if(rec?.shift_name && shiftOptions.includes(rec.shift_name)){
          setCode('SHIFT');
          setShift(rec.shift_name);
        }
      }
      return next;
    });
  }

  async function generateMonthlySchedule(){
    if(!person){setMessage('Select a team member first.');return}
    if(restDay1===restDay2){setMessage('Pick two different rest days.');return}
    setBusy(true);
    const parts=autoShift.split(' — ');
    const firstOfMonth=new Date(`${month}-01T00:00:00`);
    const daysInMonth=new Date(firstOfMonth.getFullYear(),firstOfMonth.getMonth()+1,0).getDate();

    const rows=Array.from({length:daysInMonth},(_,i)=>{
      const day=i+1;
      const weekday=new Date(firstOfMonth.getFullYear(),firstOfMonth.getMonth(),day).getDay();
      const isRest=weekday===restDay1||weekday===restDay2;
      return {
        profile_id:person,
        shift_date:`${month}-${String(day).padStart(2,'0')}`,
        shift_name:isRest?'RD':autoShift,
        start_time:isRest?null:parts[0],
        end_time:isRest?null:parts[1],
        attendance_code:isRest?'RD':null
      };
    });

    const {error}=await createClient().from('schedules').upsert(rows,{onConflict:'profile_id,shift_date'});
    setBusy(false);
    const restCount=rows.filter(r=>r.attendance_code==='RD').length;
    setMessage(error?error.message:`Generated ${daysInMonth}-day schedule: ${autoShift} on working days, RD on ${restCount} day(s).`);
    if(!error){
      setJustApplied(j=>{
        const map=new Map(j.map(s=>[`${s.profile_id}_${s.shift_date}`,s]));
        rows.forEach(r=>map.set(`${r.profile_id}_${r.shift_date}`,{...r,id:`optimistic-${r.profile_id}-${r.shift_date}`} as Schedule));
        return Array.from(map.values());
      });
      router.refresh();
    }
  }

  async function saveManual(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const form=e.currentTarget;
    const f=new FormData(form);
    const profile_id=person;
    const work_date=String(f.get('work_date')||'');
    const timeIn=String(f.get('login_time')||'');
    const timeOut=String(f.get('logout_time')||'');
    if(!profile_id||!work_date||!timeIn||!timeOut){setMessage('Select a team member above, then fill in date, time in, and time out.');return}
	const loginAtDate=new Date(`${work_date}T${timeIn}:00Z`);
	let logoutAtDate=new Date(`${work_date}T${timeOut}:00Z`);
	const scheduledShift=mergedSchedules.find(s=>s.profile_id===profile_id&&s.shift_date===work_date);
	const isOvernight=!!scheduledShift?.start_time&&!!scheduledShift?.end_time&&scheduledShift.end_time<=scheduledShift.start_time;
	if(isOvernight||logoutAtDate<=loginAtDate) logoutAtDate=new Date(logoutAtDate.getTime()+24*3600*1000); // overnight shift crossed midnight
	const login_at=loginAtDate.toISOString();
	const logout_at=logoutAtDate.toISOString();
    const {error}=await createClient().from('attendance_logs').upsert({profile_id,work_date,login_at,logout_at,source_file:'manual'},{onConflict:'profile_id,work_date'});
    setMessage(error?error.message:'Attendance log saved. Reliability will update automatically.');
    if(!error){form.reset();router.refresh()}
  }

  async function uploadExcel(e:React.ChangeEvent<HTMLInputElement>){
    const file=e.target.files?.[0];
    if(!file)return;
    setBusy(true);
    setMessage('Reading workbook…');
    try{
      const XLSX=await import('xlsx');
      const wb=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true});
      const rows=XLSX.utils.sheet_to_json<Record<string,unknown>>(wb.Sheets[wb.SheetNames[0]],{defval:null});

      if(!rows.length){
        setMessage('The workbook has no data rows. Check that the first sheet contains your attendance data with a header row.');
        setBusy(false);
        return;
      }

		const toDatePart=(v:unknown):string|null=>{
		  if(v instanceof Date && !isNaN(v.getTime())) return `${v.getFullYear()}-${String(v.getMonth()+1).padStart(2,'0')}-${String(v.getDate()).padStart(2,'0')}`;
		  if(v==null||v==='') return null;
		  const s=String(v).trim();
		  const iso=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
		  if(iso) return `${iso[1]}-${iso[2].padStart(2,'0')}-${iso[3].padStart(2,'0')}`;
		  const mdy=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
		  if(mdy) return `${mdy[3]}-${mdy[1].padStart(2,'0')}-${mdy[2].padStart(2,'0')}`;
		  // NEW: handle DD-MM-YYYY (dash-separated, day first) — this is what your
		  // "All Attendance Punches" export uses, e.g. "01-06-2026" = June 1, 2026.
		  const dmy=s.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
		  if(dmy) return `${dmy[3]}-${dmy[2].padStart(2,'0')}-${dmy[1].padStart(2,'0')}`;
		  const d=new Date(s);
		  return isNaN(d.getTime())?null:`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
		};
      const toTimeString=(v:unknown):string|null=>{
        if(v instanceof Date && !isNaN(v.getTime())){
          const h=String(v.getHours()).padStart(2,'0');
          const m=String(v.getMinutes()).padStart(2,'0');
          const sec=String(v.getSeconds()).padStart(2,'0');
          return `${h}:${m}:${sec}`;
        }
        if(v==null||v==='') return null;
        const s=String(v).trim();
        const match=s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?$/);
        if(match){
          let h=Number(match[1]);
          const m=Number(match[2]);
          const sec=Number(match[3]||0);
          const suffix=match[4]?.toLowerCase();
          if(suffix==='pm'&&h<12) h+=12;
          if(suffix==='am'&&h===12) h=0;
          return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
        }
        return null;
      };

      let noMatch=0, noDate=0, noTime=0;
      const unmatchedNames=new Set<string>();

      const records=rows.map(r=>{
        const name=String(getField(r,'Employee')||getField(r,'Name')||getField(r,'Created by')||'');
        const excelWords=name?excelNameToWords(name):[];
        const found=findMemberMatch(excelWords,members);
        const work_date=toDatePart(getField(r,'Date')||getField(r,'Work Date'));
        const inTime=toTimeString(getField(r,'Time In')||getField(r,'Login')||getField(r,'Time-In'));
        const outTime=toTimeString(getField(r,'Time Out')||getField(r,'Logout')||getField(r,'Time-Out'));
        if(!found){noMatch++; if(name) unmatchedNames.add(name);}
        if(!work_date) noDate++;
        if(!inTime||!outTime) noTime++;
		let login_at:string|null=null, logout_at:string|null=null;
		if(work_date&&inTime){
		  const loginAtDate=new Date(`${work_date}T${inTime}Z`);
		  login_at=loginAtDate.toISOString();
		  if(outTime){
			let logoutAtDate=new Date(`${work_date}T${outTime}Z`);
			const scheduledShift=schedules.find(s=>s.profile_id===found?.id&&s.shift_date===work_date);
			const isOvernight=!!scheduledShift?.start_time&&!!scheduledShift?.end_time&&scheduledShift.end_time<=scheduledShift.start_time;
			if(isOvernight||logoutAtDate<=loginAtDate) logoutAtDate=new Date(logoutAtDate.getTime()+24*3600*1000); // overnight shift crossed midnight
			logout_at=logoutAtDate.toISOString();
		  }
		}
		return {
		  profile_id:found?.id,
		  work_date,
		  login_at,
		  logout_at,
		  source_file:file.name
		};
      }).filter(r=>r.profile_id&&r.work_date&&r.login_at&&r.logout_at);

      if(!records.length){
        const sampleNames=[...unmatchedNames].slice(0,3).join(', ');
        setMessage(
          `No rows imported out of ${rows.length} read. `+
          `Unmatched employee: ${noMatch}, missing/invalid date: ${noDate}, missing/invalid time: ${noTime}. `+
          `Make sure the sheet has columns named "Employee", "Date", "Time In", "Time Out".`+
          (sampleNames?` Example unmatched name(s): ${sampleNames}.`:'')
        );
        setBusy(false);
        return;
      }

      // attendance_logs permits one row per agent per work date. A Time In / Time Out
      // export can include multiple punches for the same agent/day; Postgres rejects an
      // upsert batch containing that duplicate conflict key. Keep the earliest login and
      // latest logout so the imported record represents the complete work day.
      const attendanceByDay=new Map<string,typeof records[number]>();
      for(const record of records){
        const key=`${record.profile_id}:${record.work_date}`;
        const existing=attendanceByDay.get(key);
        if(!existing){attendanceByDay.set(key,record);continue}
        attendanceByDay.set(key,{
          ...existing,
          login_at:record.login_at!<existing.login_at!?record.login_at:existing.login_at,
          logout_at:record.logout_at!>existing.logout_at!?record.logout_at:existing.logout_at,
          source_file:file.name,
        });
      }
      const uniqueRecords=[...attendanceByDay.values()];
      const duplicateCount=records.length-uniqueRecords.length;
      const {error}=await createClient().from('attendance_logs').upsert(uniqueRecords,{onConflict:'profile_id,work_date'});
      if(error)throw error;

      const skipped=rows.length-records.length;
      setMessage(
        `${uniqueRecords.length} of ${rows.length} attendance log(s) imported successfully.`+
        (duplicateCount?` ${duplicateCount} duplicate punch row(s) consolidated by employee and date.`:'')+
        (skipped?` ${skipped} row(s) skipped (unmatched employee, missing date, or missing time).`:'')+
        ' Reliability will update automatically.'
      );
      router.refresh();
    }catch(err){
      setMessage(`Import failed: ${extractErrorMessage(err)}`);
    }finally{
      setBusy(false);
      e.target.value='';
    }
  }

  return <div className="content">
    <section className="panel reliability-unified">
      <div className="panel-head">
        <div>
          <p className="eyebrow">{admin?'ADMIN RELIABILITY CONTROL':'RELIABILITY'}</p>
          <h3>Attendance &amp; monthly shift calendar</h3>
          <p>Working shift: 9 hours total, 1-hour break, 8 working hours.</p>
        </div>
		<div className="reliability-controls">
		  <input type="month" value={month} onChange={e=>{setMonth(e.target.value);setSelected([])}}/>
		  {admin ? (
			<select value={person} onChange={e=>setPerson(e.target.value)}>
			  <option value="">Select team member</option>
			  {members.map(m=><option key={m.id} value={m.id}>{m.full_name} — {m.job_title}</option>)}
			</select>
		  ) : (
			<input value={`${user?.full_name||''} — ${user?.job_title||''}`} disabled/>
		  )}
		</div>
      </div>

      {admin&&<div className="reliability-attendance-entry">
        <p className="calendar-controls-title">Attendance</p>
        <form className="entry-form" onSubmit={saveManual} key={person}>
          <label className="field-label">Date
            <input name="work_date" type="date" required/>
          </label>
          <label className="field-label">Time In
            <input name="login_time" type="text" inputMode="numeric" placeholder="HH:MM" pattern="^([01]\d|2[0-3]):[0-5]\d$" title="24-hour time, e.g. 14:30" required/>
          </label>
          <label className="field-label">Time Out
            <input name="logout_time" type="text" inputMode="numeric" placeholder="HH:MM" pattern="^([01]\d|2[0-3]):[0-5]\d$" title="24-hour time, e.g. 14:30" required/>
          </label>
          <button className="primary compact" disabled={!person}>Save attendance</button>
        </form>
        {!person&&<p className="form-hint">Select a team member above to enable attendance entry.</p>}
        <div className="upload-attendance">
          <FileUp/>
          <div>
            <b>Upload Time In / Time Out Excel</b>
            <small>Mapped from: Employee (or Name), Date, Time In, Time Out.</small>
          </div>
          <input type="file" accept=".xlsx,.xls" onChange={uploadExcel} disabled={busy}/>
        </div>
      </div>}

      {message&&<p className="form-message">{message}</p>}

      {admin&&<div className="reliability-calendar-controls" style={{borderBottom:'1px solid var(--line)',paddingBottom:16,marginBottom:4}}>
        <p className="calendar-controls-title">Auto-generate monthly schedule</p>
        <label className="field-label">Shift time
          <select value={autoShift} onChange={e=>setAutoShift(e.target.value)}>
            {shiftOptions.map(s=><option key={s}>{s}</option>)}
          </select>
        </label>
        <label className="field-label">Rest day 1
          <select value={restDay1} onChange={e=>setRestDay1(Number(e.target.value))}>
            {weekdayOptions.map((d,i)=><option key={d} value={i}>{d}</option>)}
          </select>
        </label>
        <label className="field-label">Rest day 2
          <select value={restDay2} onChange={e=>setRestDay2(Number(e.target.value))}>
            {weekdayOptions.map((d,i)=><option key={d} value={i}>{d}</option>)}
          </select>
        </label>
        <button className="primary compact" disabled={!person||busy} onClick={generateMonthlySchedule}>
          {busy?'Generating…':`Generate ${monthLabelFull(month)} schedule`}
        </button>
        {!person&&<p className="form-hint" style={{width:'100%'}}>Select a team member above first.</p>}
      </div>}

      {admin&&<div className="reliability-calendar-controls">
        <p className="calendar-controls-title">Monthly Shift Scheduled</p>
        <label className="field-label">Shift Type
          <select value={code} onChange={e=>setCode(e.target.value)}>
            <option value="SHIFT">Scheduled shift</option>
            <optgroup label="No reliability impact">{excused.map(x=><option key={x}>{x}</option>)}</optgroup>
            <optgroup label="Reliability affected">{affected.map(x=><option key={x}>{x}</option>)}</optgroup>
          </select>
        </label>
        {code==='SHIFT'&&<label className="field-label">Shift time
          <select value={shift} onChange={e=>setShift(e.target.value)}>{shiftOptions.map(s=><option key={s}>{s}</option>)}</select>
        </label>}
        <button className="primary compact" onClick={applyCalendar}>Apply to {selected.length} date(s)</button>
      </div>}

      {person&&<div style={{maxWidth:300,margin:'18px 0'}}>
        <Card title="Running reliability" value={pct(displayedReliability)} note={running.scheduledDays?`${running.scheduledDays} scheduled day(s) in ${month} — synced with the KPI scorecard`:`No shifts scheduled for ${month} yet`} tone={displayedReliability>=90?'green':'orange'}/>
      </div>}

      <div className="reliability-legend">
        <span className="legend-shift">Shift (8 work hours)</span>
        <span className="legend-excused">No impact: {excused.join(', ')}</span>
        <span className="legend-affected">Affected: {affected.join(', ')}</span>
      </div>

	<div className="calendar-panel">
			<div className="calendar-weekdays">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d=><b key={d}>{d}</b>)}</div>
			<div className="calendar-grid">
			  {Array.from({length:start},(_,i)=><span key={`empty${i}`}/>)}
				{Array.from({length:days},(_,i)=>{
				  const day=i+1,dateStr=`${month}-${String(day).padStart(2,'0')}`,rec=visible.find(s=>s.shift_date===dateStr),tag=rec?.attendance_code,att=visibleAttendance.find(a=>a.work_date===dateStr);
				  const isExcused=!!tag&&excused.includes(tag);
				  const timeIn=att?.login_at?formatClock(att.login_at):null;
				  const timeOut=att?.logout_at?formatClock(att.logout_at):null;
				  return <button key={day} className={`calendar-day ${selected.includes(day)?'selected':''} ${isExcused?'excused':''} ${tag&&affected.includes(tag)?'affected':''} ${rec&&!tag?'assigned':''}`} disabled={!admin} onClick={()=>toggleDay(day)}>
					<b>{day}</b>
					<div className="cd-fields">
					  <small className="cd-scheduled">Scheduled: <span>{tag||rec?.shift_name||'—'}</span></small>
					  {!isExcused&&<>
						<small className="cd-timein">Time In: <span>{timeIn||'—'}</span></small>
						<small className="cd-timeout">Time Out: <span>{timeOut||'—'}</span></small>
					  </>}
					</div>
				  </button>
				})}
			</div>
		  </div>
    </section>
  </div>
}
/* ---------- KNOWLEDGE CHECK: builder (admin) + take-exam flow (agents) ---------- */
function Exams({admin,user,exams,examQuestions,examQuestionsPublic,examAttempts,takeExamId,setTakeExamId}:{admin:boolean;user:Profile;exams:Exam[];examQuestions:ExamQuestion[];examQuestionsPublic:ExamQuestionPublic[];examAttempts:ExamAttempt[];takeExamId:string|null;setTakeExamId:(id:string|null)=>void}){
  return admin
    ? <AdminExams exams={exams} examQuestions={examQuestions} examAttempts={examAttempts} user={user}/>
    : <AgentExams exams={exams} examQuestionsPublic={examQuestionsPublic} examAttempts={examAttempts} user={user} takeExamId={takeExamId} setTakeExamId={setTakeExamId}/>;
}

function AdminExams({exams,examQuestions,examAttempts,user}:{exams:Exam[];examQuestions:ExamQuestion[];examAttempts:ExamAttempt[];user:Profile}){
  const router=useRouter();
  const [message,setMessage]=useState('');
  const [activeExamId,setActiveExamId]=useState<string|null>(null);
  const [month,setMonth]=useState(new Date().toISOString().slice(0,7));
  const [deletingId,setDeletingId]=useState<string|null>(null);
  const [creating,setCreating]=useState(false);

  // Optimistic local copies so a just-created exam is available to render
  // on the SAME click — before router.refresh() has re-fetched exams from the server.
  const [justCreated,setJustCreated]=useState<Exam[]>([]);
  const [justDeletedIds,setJustDeletedIds]=useState<string[]>([]);
  const [editingExamId,setEditingExamId]=useState<string|null>(null);
  const [editExamValues,setEditExamValues]=useState<{title:string;description:string}|null>(null);
  const [savingExamEdit,setSavingExamEdit]=useState(false);
  const [localExamUpdates,setLocalExamUpdates]=useState<Record<string,{title:string;description:string|null}>>({});

  const allExams=[...exams,...justCreated.filter(je=>!exams.some(x=>x.id===je.id))]
    .filter(x=>!justDeletedIds.includes(x.id))
    .map(x=>{
      const u=localExamUpdates[x.id];
      return u?{...x,title:u.title,description:u.description??undefined}:x;
    });

async function add(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    setCreating(true);
    setMessage('');
    const form=e.currentTarget;
    const f=new FormData(form);
    const {data,error}=await createClient().from('knowledge_exams').insert({
      title:f.get('title'),
      description:f.get('description')||null,
      is_published:f.get('is_published')==='on',
      exam_month:`${month}-01`,
      created_by:user?.id
    }).select().single();
    setCreating(false);
    if(error){
      setMessage(error.message);
      return;
    }
    // This is the part that makes the builder show immediately:
    // data.id becomes activeExamId, and data itself goes into justCreated so
    // allExams.find(...) finds it on this very render — no refresh needed.
    setMessage(`Knowledge exam created under ${monthLabelFull(month)}. Add questions below.`);
    setJustCreated(j=>[...j,data as Exam]);
    setActiveExamId(data.id);
    form.reset();
    router.refresh();
  }

  async function togglePublish(examId:string,current:boolean){
    const {error}=await createClient().from('knowledge_exams').update({is_published:!current}).eq('id',examId);
    setMessage(error?error.message:`Exam ${!current?'published':'unpublished'}. Agents will ${!current?'now':'no longer'} see it in their notifications.`);
    if(!error)router.refresh();
  }

  async function deleteExam(examId:string,title:string){
    if(!window.confirm(`Delete "${title}"? This also deletes its questions and any agent results. This cannot be undone.`)) return;
    setDeletingId(examId);
    const {error}=await createClient().from('knowledge_exams').delete().eq('id',examId);
    setDeletingId(null);
    if(error){
      setMessage(error.message);
      return;
    }
    setMessage(`"${title}" deleted.`);
    setJustDeletedIds(d=>[...d,examId]);
    setJustCreated(j=>j.filter(x=>x.id!==examId));
    if(activeExamId===examId) setActiveExamId(null);
    router.refresh();
  }
  function startEditExam(x:Exam){
    setMessage('');
    setEditingExamId(x.id);
    setEditExamValues({title:x.title,description:x.description||''});
  }

  function cancelEditExam(){
    setEditingExamId(null);
    setEditExamValues(null);
  }

  async function saveExamEdit(id:string){
    if(!editExamValues) return;
    const title=editExamValues.title.trim();
    if(!title){setMessage('Exam title cannot be empty.');return}
    setSavingExamEdit(true);
    const description=editExamValues.description.trim()||null;
    const {error}=await createClient().from('knowledge_exams').update({title,description}).eq('id',id);
    setSavingExamEdit(false);
    if(error){setMessage(error.message);return}
    setMessage('Exam updated.');
    setLocalExamUpdates(u=>({...u,[id]:{title,description}}));
    setEditingExamId(null);
    setEditExamValues(null);
    router.refresh();
  }

  const monthExams=allExams.filter(x=>x.exam_month?.slice(0,7)===month);
  const activeExam=allExams.find(x=>x.id===activeExamId);
  const activeQuestions=examQuestions.filter(q=>q.exam_id===activeExamId);
  const activeAttempts=examAttempts.filter(a=>a.exam_id===activeExamId);

  return <div className="content">
    <section className="panel">
      <div className="panel-head">
        <div><h3>Knowledge checks</h3><p>Create assessments for a specific month and publish them to the team.</p></div>
        <label className="month-select">Reporting month<input type="month" value={month} onChange={e=>{setMonth(e.target.value);setActiveExamId(null)}}/></label>
      </div>
		<form className="entry-form" onSubmit={add}>
				<input name="title" placeholder="Exam title" required/>
				<input name="description" placeholder="Short description"/>
				<label className="check"><input type="checkbox" name="is_published"/>Publish now</label>
				<button className="primary compact" disabled={creating}>{creating?'Creating…':'Create exam'}</button>
			  </form>
			  <p className="exam-builder-hint">Creates the exam under <b>{monthLabelFull(month)}</b> — change the Reporting month above to create for a different month.</p>
			  {message&&<p className="form-message">{message}</p>}
			<div className="exam-card-grid">
						  {monthExams.length?monthExams.map(x=>{
							const qs=examQuestions.filter(q=>q.exam_id===x.id);
							const totalPoints=qs.reduce((s,q)=>s+(Number(q.points)||0),0);
							const attempts=examAttempts.filter(a=>a.exam_id===x.id);
							const isActive=x.id===activeExamId;
							return <Fragment key={x.id}>
							  <article className={`exam-card ${isActive?'active':''}`}>
								<div className="exam-card-top">
								  <span className={x.is_published?'published':'draft'}>{x.is_published?'Published':'Draft'}</span>
								  <span className="exam-card-questions">{qs.length} question{qs.length===1?'':'s'} · {totalPoints} pt{totalPoints===1?'':'s'}</span>
								</div>
								{editingExamId===x.id&&editExamValues ? <div style={{display:'grid',gap:8}}>
								  <label className="field-label">Title
									<input value={editExamValues.title} onChange={e=>setEditExamValues(v=>v&&({...v,title:e.target.value}))}/>
								  </label>
								  <label className="field-label">Short description
									<input value={editExamValues.description} onChange={e=>setEditExamValues(v=>v&&({...v,description:e.target.value}))}/>
								  </label>
								  <div style={{display:'flex',gap:8}}>
									<button type="button" className="primary compact" disabled={savingExamEdit} onClick={()=>saveExamEdit(x.id)}>{savingExamEdit?'Saving…':'Save'}</button>
									<button type="button" className="small-button" onClick={cancelEditExam}>Cancel</button>
								  </div>
								</div> : <>
								  <h4>{x.title}</h4>
								  <p>{x.description||'No description'}</p>
								</>}
								<div className="exam-card-meta"><Users size={13}/> {attempts.length} agent{attempts.length===1?'':'s'} completed</div>
								<div className="exam-card-actions">
								  <button className="small-button" onClick={()=>setActiveExamId(isActive?null:x.id)}>{isActive?'Close':'Manage questions'}</button>
								  {editingExamId!==x.id&&<button className="small-button" onClick={()=>startEditExam(x)}>Edit</button>}
								  <button className="small-button" onClick={()=>togglePublish(x.id,x.is_published)}>{x.is_published?'Unpublish':'Publish'}</button>
								  <button className="small-button" style={{color:'#c85f32',borderColor:'#f0b294'}} disabled={deletingId===x.id} onClick={()=>deleteExam(x.id,x.title)}>{deletingId===x.id?'Deleting…':'Delete'}</button>
								</div>
							  </article>
							  {attempts.length>0&&<ExamResultsCard exam={x} attempts={attempts} questions={qs}/>}
							</Fragment>
						  }):<p className="empty">No knowledge exams created for {monthLabelFull(month)} yet.</p>}
						</div>
				</section>
				{activeExam&&<ExamBuilder exam={activeExam} questions={activeQuestions} attempts={activeAttempts}/>}
			  </div>
}

type DraftQuestion = { question: string; choices: string[]; correct_answer: string; points: number };
function QuestionChoices({choices,correct}:{choices:string[];correct:string}){
  return <div className="exam-choice-pills">
    {choices.map((c,ci)=><span key={ci} className={`exam-choice-pill ${c===correct?'correct':''}`}>{String.fromCharCode(65+ci)}. {c}{c===correct?' ✓':''}</span>)}
  </div>
}
function ExamResultsCard({exam,attempts,questions}:{exam:Exam;attempts:ExamAttempt[];questions:ExamQuestion[]}){
  const [expandedAttemptId,setExpandedAttemptId]=useState<string|null>(null);
  return <article className="exam-card">
    <div className="exam-card-top">
      <span className="exam-card-questions" style={{fontWeight:700,color:'#2564bf'}}>AGENT RESULTS</span>
      <span className="exam-card-questions">{attempts.length} agent{attempts.length===1?'':'s'}</span>
    </div>
    <h4 style={{fontSize:13,color:'#8c98aa',textTransform:'uppercase',letterSpacing:.4,margin:'0 0 6px'}}>{exam.title}</h4>
    <div>
      {attempts.map(a=>{
        const isPerfect=a.score_percentage>=100;
        const isOpen=expandedAttemptId===a.id;
        return <div key={a.id} style={{borderTop:'1px solid #f0f3f7',padding:'10px 0'}}>
          <div style={{display:'flex',alignItems:'center',gap:10,flexWrap:'wrap'}}>
            <b style={{flex:'1 1 120px',fontSize:13}}>{a.profiles?.full_name||'Agent'}</b>
            <span style={{fontSize:11,color:'#77849a'}}>{new Date(a.completed_at).toLocaleString()}</span>
          </div>
          <div style={{display:'flex',alignItems:'center',gap:10,marginTop:4,flexWrap:'wrap'}}>
            <strong className={a.score_percentage>=90?'published':'invalid'} style={{fontSize:12}}>{a.score_percentage}% ({a.earned_points}/{a.total_points})</strong>
            {isPerfect
              ? <span style={{fontSize:11,color:'#8c98aa'}}>Perfect score</span>
              : <button type="button" className="small-button" onClick={()=>setExpandedAttemptId(isOpen?null:a.id)}>{isOpen?'Hide answers':'View answers'}</button>}
          </div>
          {isOpen&&!isPerfect&&<AgentAttemptReview attempt={a} questions={questions}/>}
        </div>
      })}
    </div>
  </article>
}
function AgentAttemptReview({attempt,questions}:{attempt:ExamAttempt;questions:ExamQuestion[]}){
  return <div className="exam-question-list" style={{marginTop:10}}>
    {questions.map((q,i)=>{
      const given=attempt.answers?.[q.id];
      const isCorrect=given===q.correct_answer;
      return <div className="exam-question-card" style={{borderColor:isCorrect?'#b8e6cf':'#f0b8b8',background:isCorrect?'#fbfefc':'#fffaf9'}} key={q.id}>
        <div className="exam-question-card-head">
          <span className="exam-question-num">Q{i+1}</span>
          <span className="exam-question-points" style={{background:isCorrect?'#e6f7f0':'#fff0f0',color:isCorrect?'#14825d':'#c24143'}}>{isCorrect?'Correct':'Incorrect'}</span>
        </div>
        <p className="exam-question-text">{q.question}</p>
        <div className="exam-choice-pills">
          {q.choices.map((c,ci)=>{
            const isGiven=c===given;
            const isAnswerKey=c===q.correct_answer;
            const style=isGiven&&!isAnswerKey?{background:'#fff0f0',color:'#c24143',border:'1px solid #f0b8b8',fontWeight:700}:undefined;
            return <span key={ci} className={`exam-choice-pill ${isAnswerKey?'correct':''}`} style={style}>
              {String.fromCharCode(65+ci)}. {c}{isAnswerKey?' ✓ correct answer':''}{isGiven&&!isAnswerKey?' ✗ their answer':''}
            </span>
          })}
        </div>
        {given==null&&<p style={{fontSize:11,color:'#c24143',margin:'6px 0 0'}}>No answer recorded for this question.</p>}
      </div>
    })}
  </div>
}
function ExamBuilder({exam,questions,attempts}:{exam:Exam;questions:ExamQuestion[];attempts:ExamAttempt[]}){
  const router=useRouter();
  const [message,setMessage]=useState('');
  const [draft,setDraft]=useState<DraftQuestion[]>([]);
  const [saving,setSaving]=useState(false);
  const [expandedAttemptId,setExpandedAttemptId]=useState<string|null>(null);
  const [justSaved,setJustSaved]=useState<ExamQuestion[]>([]); // optimistic, until parent props catch up

  // Edit-in-place state for an existing saved question.
  const [editingId,setEditingId]=useState<string|null>(null);
  const [editValues,setEditValues]=useState<{question:string;choice_a:string;choice_b:string;choice_c:string;choice_d:string;correct_answer:string;points:number}|null>(null);
  const [savingEdit,setSavingEdit]=useState(false);
  // Optimistic edits, keyed by question id, applied on top of `questions`/`justSaved`
  // until the parent's props catch up after router.refresh().
  const [localUpdates,setLocalUpdates]=useState<Record<string,ExamQuestion>>({});

  // Merge server-confirmed questions with anything we just saved that the parent
  // hasn't refreshed into props yet (deduped by id once it does), then apply any
  // in-flight edits on top.
  const allQuestions = [...questions, ...justSaved.filter(js=>!questions.some(q=>q.id===js.id))]
    .map(q=>localUpdates[q.id]||q);
  const totalPoints=allQuestions.reduce((s,q)=>s+(Number(q.points)||0),0);
  const draftPoints=draft.reduce((s,q)=>s+(Number(q.points)||0),0);

  function addQuestion(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    const choices=['choice_a','choice_b','choice_c','choice_d'].map(k=>String(f.get(k)||'').trim()).filter(Boolean);
    if(choices.length<2){setMessage('Enter at least two choices.');return}
    const correctLetter=String(f.get('correct_answer')||'');
    const letterIndex=({A:0,B:1,C:2,D:3} as Record<string,number>)[correctLetter];
    const correct_answer=letterIndex!=null?choices[letterIndex]:null;
    if(!correct_answer){setMessage('Pick a correct answer that matches a filled-in choice.');return}
    setDraft(d=>[...d,{question:String(f.get('question')||''),choices,correct_answer,points:Number(f.get('points')||1)}]);
    setMessage('Added to draft below. Keep adding, then click "Save Questions" when done.');
    e.currentTarget.reset();
  }

  function removeDraft(index:number){
    setDraft(d=>d.filter((_,i)=>i!==index));
  }

  async function saveQuestions(){
    if(!draft.length) return;
    setSaving(true);
    const {data,error}=await createClient().from('exam_questions').insert(
      draft.map(d=>({exam_id:exam.id,question:d.question,choices:d.choices,correct_answer:d.correct_answer,points:d.points}))
    ).select();
    setSaving(false);
    if(error){
      setMessage(error.message);
      return;
    }
    setMessage(`${data?.length ?? draft.length} question(s) saved.`);
    setJustSaved(j=>[...j,...(data as ExamQuestion[] ?? [])]);
    setDraft([]);
    router.refresh();
  }

  async function removeQuestion(id:string){
    const {error}=await createClient().from('exam_questions').delete().eq('id',id);
    setMessage(error?error.message:'Question removed.');
    if(!error){
      setJustSaved(j=>j.filter(q=>q.id!==id));
      setLocalUpdates(u=>{const n={...u};delete n[id];return n});
      if(editingId===id){setEditingId(null);setEditValues(null)}
      router.refresh();
    }
  }

  // Opens the edit form for a saved question, pre-filled with its current values.
  function startEdit(q:ExamQuestion){
    setMessage('');
    const choices=[q.choices[0]||'',q.choices[1]||'',q.choices[2]||'',q.choices[3]||''];
    const correctIndex=q.choices.indexOf(q.correct_answer);
    const correctLetter=correctIndex>=0?['A','B','C','D'][correctIndex]:'A';
    setEditingId(q.id);
    setEditValues({question:q.question,choice_a:choices[0],choice_b:choices[1],choice_c:choices[2],choice_d:choices[3],correct_answer:correctLetter,points:q.points});
  }

  function cancelEdit(){
    setEditingId(null);
    setEditValues(null);
  }

  async function saveEdit(id:string){
    if(!editValues) return;
    const choices=[editValues.choice_a,editValues.choice_b,editValues.choice_c,editValues.choice_d].map(s=>s.trim()).filter(Boolean);
    if(choices.length<2){setMessage('Enter at least two choices.');return}
    const letterIndex=({A:0,B:1,C:2,D:3} as Record<string,number>)[editValues.correct_answer];
    const correct_answer=letterIndex!=null?choices[letterIndex]:null;
    if(!correct_answer){setMessage('Pick a correct answer that matches a filled-in choice.');return}
    const questionText=editValues.question.trim();
    if(!questionText){setMessage('Question text cannot be empty.');return}
    const points=Number(editValues.points);
    if(!points||points<1){setMessage('Points must be at least 1.');return}

    setSavingEdit(true);
    const {data,error}=await createClient().from('exam_questions')
      .update({question:questionText,choices,correct_answer,points})
      .eq('id',id)
      .select()
      .single();
    setSavingEdit(false);
    if(error){
      setMessage(error.message);
      return;
    }
    setMessage('Question updated.');
    setLocalUpdates(u=>({...u,[id]:data as ExamQuestion}));
    setEditingId(null);
    setEditValues(null);
    router.refresh();
  }

  return <section className="panel exam-builder">
    <div className="panel-head">
      <div><h3>Exam builder — {exam.title}</h3><p>Add multiple-choice questions, assign points, and mark the correct answer.</p></div>
      <span className="status good">Exam total: {totalPoints} pt(s)</span>
    </div>

    <form onSubmit={addQuestion} className="exam-question-form">
      <label className="field-label">Questions
        <textarea name="question" placeholder="Enter question text" required/>
      </label>
      <label className="field-label exam-points-field">Points
        <input name="points" type="number" min="1" placeholder="1" defaultValue={1} required/>
      </label>
      <div className="exam-choices-block">
        <p className="calendar-controls-title">Choices</p>
        <div className="exam-choices-grid">
          <label className="field-label">A.<input name="choice_a" placeholder="Choice A" required/></label>
          <label className="field-label">B.<input name="choice_b" placeholder="Choice B" required/></label>
          <label className="field-label">C.<input name="choice_c" placeholder="Choice C"/></label>
          <label className="field-label">D.<input name="choice_d" placeholder="Choice D"/></label>
        </div>
      </div>
      <label className="field-label exam-correct-answer">Correct Answer
        <select name="correct_answer" required defaultValue="">
          <option value="" disabled>Select correct answer</option>
          <option value="A">A</option><option value="B">B</option><option value="C">C</option><option value="D">D</option>
        </select>
      </label>
      <button className="primary compact exam-add-question-btn">Add New Question</button>
    </form>

    {message&&<p className="form-message">{message}</p>}

    {draft.length>0&&<div style={{marginTop:16}}>
      <p className="calendar-controls-title">Drafted questions — not yet saved ({draftPoints} pt{draftPoints===1?'':'s'})</p>
      <div className="exam-question-list">
        {draft.map((q,i)=>
          <div className="exam-question-card draft" key={i}>
            <div className="exam-question-card-head">
              <span className="exam-question-num">Draft {i+1}</span>
              <span className="exam-question-points">{q.points} pt{q.points===1?'':'s'}</span>
            </div>
            <p className="exam-question-text">{q.question}</p>
            <QuestionChoices choices={q.choices} correct={q.correct_answer}/>
            <button className="small-button" onClick={()=>removeDraft(i)}>Remove</button>
          </div>
        )}
      </div>
      <button className="primary compact" style={{marginTop:10}} onClick={saveQuestions} disabled={saving}>
        {saving?'Saving…':`Save Questions (${draft.length})`}
      </button>
    </div>}

    <div style={{marginTop:16}}>
      <p className="calendar-controls-title">Saved questions</p>
      {allQuestions.length?<div className="exam-question-list">
        {allQuestions.map((q,i)=>{
          const isEditing=editingId===q.id;
          return <div className={`exam-question-card ${isEditing?'draft':''}`} key={q.id}>
            <div className="exam-question-card-head">
              <span className="exam-question-num">Q{i+1}</span>
              {!isEditing&&<span className="exam-question-points">{q.points} pt{q.points===1?'':'s'}</span>}
            </div>

            {isEditing&&editValues ? <div style={{display:'grid',gap:10}}>
              <label className="field-label">Question
                <textarea value={editValues.question} onChange={e=>setEditValues(v=>v&&({...v,question:e.target.value}))}/>
              </label>
              <div className="exam-choices-block">
                <p className="calendar-controls-title">Choices</p>
                <div className="exam-choices-grid">
                  <label className="field-label">A.<input value={editValues.choice_a} onChange={e=>setEditValues(v=>v&&({...v,choice_a:e.target.value}))}/></label>
                  <label className="field-label">B.<input value={editValues.choice_b} onChange={e=>setEditValues(v=>v&&({...v,choice_b:e.target.value}))}/></label>
                  <label className="field-label">C.<input value={editValues.choice_c} onChange={e=>setEditValues(v=>v&&({...v,choice_c:e.target.value}))}/></label>
                  <label className="field-label">D.<input value={editValues.choice_d} onChange={e=>setEditValues(v=>v&&({...v,choice_d:e.target.value}))}/></label>
                </div>
              </div>
              <div style={{display:'flex',gap:10,flexWrap:'wrap'}}>
                <label className="field-label exam-points-field">Points
                  <input type="number" min="1" value={editValues.points} onChange={e=>setEditValues(v=>v&&({...v,points:Number(e.target.value)}))}/>
                </label>
                <label className="field-label exam-correct-answer">Correct answer
                  <select value={editValues.correct_answer} onChange={e=>setEditValues(v=>v&&({...v,correct_answer:e.target.value}))}>
                    <option value="A">A</option><option value="B">B</option><option value="C">C</option><option value="D">D</option>
                  </select>
                </label>
              </div>
              <div style={{display:'flex',gap:8}}>
                <button type="button" className="primary compact" disabled={savingEdit} onClick={()=>saveEdit(q.id)}>{savingEdit?'Saving…':'Save changes'}</button>
                <button type="button" className="small-button" onClick={cancelEdit}>Cancel</button>
              </div>
            </div> : <>
              <p className="exam-question-text">{q.question}</p>
              <QuestionChoices choices={q.choices} correct={q.correct_answer}/>
              <div style={{display:'flex',gap:8}}>
                <button type="button" className="small-button" onClick={()=>startEdit(q)}>Edit</button>
                <button type="button" className="small-button" onClick={()=>removeQuestion(q.id)}>Remove</button>
              </div>
            </>}
          </div>
        })}
      </div>:<p className="empty">No questions saved yet. Add some above, then click "Save Questions".</p>}
    </div>
    <p className="form-hint">Exam Results Points — maximum score a team member can earn: {totalPoints}.</p>
	{attempts.length>0&&<div style={{marginTop:14}}>
		  <p className="calendar-controls-title">Agent results</p>
		  {attempts.map(a=>{
			const isPerfect=a.score_percentage>=100;
			const isOpen=expandedAttemptId===a.id;
			return <div key={a.id} style={{borderBottom:'1px solid #f0f3f7',padding:'10px 2px'}}>
			  <div style={{display:'flex',alignItems:'center',gap:12,flexWrap:'wrap'}}>
				<b style={{flex:'1 1 160px'}}>{a.profiles?.full_name||'Agent'}</b>
				<span style={{fontSize:12,color:'#77849a'}}>{new Date(a.completed_at).toLocaleString()}</span>
				<strong className={a.score_percentage>=90?'published':'invalid'}>{a.score_percentage}% ({a.earned_points}/{a.total_points})</strong>
				{isPerfect
				  ? <span style={{fontSize:11,color:'#8c98aa'}}>Perfect score</span>
				  : <button type="button" className="small-button" onClick={()=>setExpandedAttemptId(isOpen?null:a.id)}>{isOpen?'Hide answers':'View answers'}</button>}
			  </div>
			  {isOpen&&!isPerfect&&<AgentAttemptReview attempt={a} questions={allQuestions}/>}
			</div>
		  })}
		</div>}
	  </section>
}

// Agent-facing list: shows every published exam, whether it's been completed, and lets
// the agent open the exam-taking form. Pairs with the bell notification in the header.
function AgentExams({exams,examQuestionsPublic,examAttempts,user,takeExamId,setTakeExamId}:{exams:Exam[];examQuestionsPublic:ExamQuestionPublic[];examAttempts:ExamAttempt[];user:Profile;takeExamId:string|null;setTakeExamId:(id:string|null)=>void}){
  const published=exams.filter(x=>x.is_published);
  const myAttempts=examAttempts.filter(a=>a.profile_id===user?.id);
  const activeExam=published.find(x=>x.id===takeExamId);
  const activeQuestions=examQuestionsPublic.filter(q=>q.exam_id===takeExamId);

  return <div className="content">
    <section className="panel">
      <div className="panel-head"><div><h3>Knowledge checks</h3><p>Published learning assessments.</p></div></div>
      <div className="data-table">
        {published.length?published.map(x=>{
          const attempt=myAttempts.find(a=>a.exam_id===x.id);
          return <div className="data-row ticket-row" key={x.id}>
				<b>{x.title}</b>
				<span>{x.description||'No description'} · {x.exam_month?.slice(0,7)}</span>
            <span>{attempt?`Completed — ${attempt.score_percentage}% (${attempt.earned_points}/${attempt.total_points} pts)`:'Not yet taken'}</span>
            <strong className={attempt?'published':'draft'}>{attempt?'Done':'Pending'}</strong>
            {!attempt&&<button className="small-button" onClick={()=>setTakeExamId(x.id===takeExamId?null:x.id)}>{x.id===takeExamId?'Close':'Take exam'}</button>}
          </div>
        }):<p className="empty">No published knowledge checks yet.</p>}
      </div>
    </section>
    {activeExam&&<ExamTaker exam={activeExam} questions={activeQuestions} onDone={()=>setTakeExamId(null)}/>}
  </div>
}

function ExamTaker({exam,questions,onDone}:{exam:Exam;questions:ExamQuestionPublic[];onDone:()=>void}){
  const router=useRouter();
  const [answers,setAnswers]=useState<Record<string,string>>({});
  const [selectedIndex,setSelectedIndex]=useState<Record<string,number>>({});
  const [submitting,setSubmitting]=useState(false);
  const [message,setMessage]=useState('');
  const [result,setResult]=useState<{earned_points:number;total_points:number;score_percentage:number}|null>(null);

  const answeredCount=Object.keys(answers).length;
  const totalPoints=questions.reduce((s,q)=>s+(Number(q.points)||0),0);
  const allAnswered=answeredCount>=questions.length && questions.length>0;

  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(!allAnswered){setMessage('Answer every question before submitting.');return}
    setSubmitting(true);setMessage('');
    const {data,error}=await createClient().rpc('submit_exam_attempt',{p_exam_id:exam.id,p_answers:answers});
    setSubmitting(false);
    if(error){setMessage(error.message);return}
    setResult(data);
    setMessage('Exam submitted.');
    router.refresh();
  }

  if(result){
    return <section className="panel exam-builder exam-result-panel">
      <div className="panel-head"><div><h3>{exam.title} — Results</h3><p>Your submitted attempt has been recorded.</p></div></div>
      <div className="score-result">
        <div><small>SCORE</small><strong>{result.score_percentage}%</strong></div>
        <div><small>POINTS EARNED</small><strong>{result.earned_points} / {result.total_points}</strong></div>
        <div className={result.score_percentage>=90?'pass':'fail'}><small>RESULT</small><strong>{result.score_percentage>=90?'PASS':'FOR REVIEW'}</strong></div>
      </div>
      <button className="primary compact" onClick={onDone}>Close</button>
    </section>
  }

  return <section className="panel exam-builder exam-taker">
    <div className="panel-head">
      <div>
        <h3>Taking: {exam.title}</h3>
        <p>{exam.description||'Answer every question, then submit.'}</p>
      </div>
      <span className="exam-taker-points">{totalPoints} pt{totalPoints===1?'':'s'} total</span>
    </div>

    <div className="exam-taker-progress">
      <div className="exam-taker-progress-bar">
        <i style={{width:questions.length?`${(answeredCount/questions.length)*100}%`:'0%'}}/>
      </div>
      <span>{answeredCount} of {questions.length} answered</span>
    </div>

    <form onSubmit={submit}>
      {questions.length?questions.map((q,i)=>{
        const isAnswered=answers[q.id]!=null;
        return <div className={`exam-taker-question ${isAnswered?'answered':''}`} key={q.id}>
          <div className="exam-taker-question-head">
            <span className="exam-taker-qnum">Q{i+1}</span>
            <b>{q.question}</b>
            <span className="exam-question-points">{q.points} pt{q.points===1?'':'s'}</span>
            {isAnswered&&<CheckCircle2 size={16} className="exam-taker-check"/>}
          </div>
          <div className="exam-taker-choices">
            {q.choices.map((c,ci)=>
              <label key={ci} className={`exam-taker-choice ${selectedIndex[q.id]===ci?'picked':''}`}>
                <input
                  type="radio"
                  name={`q_${q.id}`}
                  value={c}
                  checked={selectedIndex[q.id]===ci}
                  onChange={()=>{
                    setSelectedIndex(s=>({...s,[q.id]:ci}));
                    setAnswers(a=>({...a,[q.id]:c}));
                  }}
                />
                <span className="exam-taker-letter">{String.fromCharCode(65+ci)}</span>
                <span>{c}</span>
              </label>
            )}
          </div>
        </div>
      }):<p className="empty">This exam has no questions yet.</p>}

      {message&&<p className="form-message">{message}</p>}

      <div className="exam-taker-footer">
        <button className="primary compact" disabled={submitting||!allAnswered}>
          {submitting?'Submitting…':allAnswered?'Submit exam':`Answer all questions (${answeredCount}/${questions.length})`}
        </button>
        <button type="button" className="secondary" onClick={onDone}>Take later</button>
      </div>
    </form>
  </section>
}
/* ---------- END KNOWLEDGE CHECK ---------- */

function CommunicationTemplate({admin,user,members,qaReviews,coachingLogs}:{admin:boolean;user:Profile;members:Exclude<Profile,null>[];qaReviews:QaReview[];coachingLogs:CoachingLog[]}){const router=useRouter();const [message,setMessage]=useState('');async function save(e:FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget),n=(x:string)=>Number(f.get(x));const {error}=await createClient().from('communication_qa_reviews').insert({profile_id:f.get('profile_id'),reviewed_by:user?.id,review_date:f.get('review_date'),channel:f.get('channel'),reference_number:f.get('reference_number')||null,documentation:n('documentation'),resolution:n('resolution'),ticket_state:n('ticket_state'),data_privacy:n('data_privacy'),courtesy:n('courtesy'),remarks:f.get('remarks')||null});setMessage(error?error.message:'QA form saved.');if(!error){e.currentTarget.reset();router.refresh()}}return <div className="content qa-page"><div className="template-toolbar"><div><p className="eyebrow">COMMUNICATION QUALITY ASSURANCE</p><h2>QA Form</h2></div><button className="secondary" onClick={()=>window.print()}>Print form</button></div>{admin?<form className="qa-paper" onSubmit={save}><div className="qa-paper-title">COMMUNICATION QA FORM</div><div className="qa-meta"><label>Employee<select name="profile_id" required><option value="">Select employee</option>{members.map(m=><option value={m.id} key={m.id}>{m.full_name}</option>)}</select></label><label>Date<input name="review_date" type="date" required/></label><label>Channel<select name="channel"><option>Phone</option><option>Email</option><option>Chat</option><option>Messaging</option><option>Web</option></select></label><label>Ticket / Case No.<input name="reference_number"/></label></div><div className="qa-rubric"><div className="rubric-head"><b>Category</b><b>Criteria & Description</b><b>Weight</b><b>Score<br/><small>Passing: 90%</small></b><b>Remarks</b></div><Rubric name="Documentation" weight="50%" field="documentation" text="Clear and complete ticket details: accurate concern probing, case details, investigation, work notes, action taken, reference number, and correct format."/><Rubric name="Resolution" weight="20%" field="resolution" text="Effective troubleshooting, action, and recommendation based on the investigation and support feedback."/><Rubric name="Ticket State" weight="10%" field="ticket_state" text="Accurate status updates, proper categorization, correct escalation, and complete ticket information up to closing."/><Rubric name="Data Privacy" weight="10%" field="data_privacy" text="Compliance with security and privacy guidelines. No sensitive customer, node, address, or system data disclosed."/><Rubric name="Courtesy" weight="10%" field="courtesy" text="Courteous, accommodating, and professional communication. No rude language, sarcasm, or call avoidance."/></div><div className="qa-remarks"><label>Overall remarks<textarea name="remarks" placeholder="Document the QA findings, strengths, and improvement opportunities."/></label><div className="rating"><b>Rating scale</b><span>1 Exceptional — 100</span><span>2 Exceeds Expectation — 95</span><span>3 Meets Expectation — 90</span><span>4 Needs Improvement — 85</span><span>5 Unsatisfactory — below 85</span></div></div><button className="primary qa-save">Save QA form</button></form>:<QAResults qaReviews={qaReviews.filter(q=>q.profile_id===user?.id)}/>}<section className="panel qa-history"><h3>Completed QA reviews</h3><QAResults qaReviews={admin?qaReviews:qaReviews.filter(q=>q.profile_id===user?.id)}/></section><section className="coaching-paper"><div className="coach-title">C O A C H I N G &nbsp; L O G &nbsp; F O R M</div><p>This workspace uses the same coaching structure from your template: Reality, SMART Goal, Action Plan, Wrap, and Agreements.</p><div className="coach-history">{coachingLogs.map(c=><div key={c.id}><b>{c.profiles?.full_name||'Employee'}</b><span>{c.coaching_date}</span><p><strong>Goal:</strong> {c.smart_goal||'Not recorded'}</p></div>)}{!coachingLogs.length&&<p>No coaching logs yet. Coaching records can be added in the standard workflow.</p>}</div></section>{message&&<p className="form-message">{message}</p>}</div>}
function EnhancedTemplate({admin,user,members,qaReviews,coachingLogs}:{admin:boolean;user:Profile;members:Exclude<Profile,null>[];qaReviews:QaReview[];coachingLogs:CoachingLog[]}){const router=useRouter();const [v,setV]=useState([0,0,0,0,0]);const [rowRemarks,setRowRemarks]=useState(['','','','','']);const [message,setMessage]=useState('');const total=v.reduce((s,x,i)=>s+x*[.5,.2,.1,.1,.1][i],0);const ratingNumber=ratingCommunicationQA(total);const rating=[String(ratingNumber),RATING_LABELS[ratingNumber]];const fields=[['Documentation','Clear and complete ticket details, investigation, work notes, action taken, and correct format.','50%'],['Resolution','Effective troubleshooting, action, and resolution recommendation.','20%'],['Ticket State','Accurate status updates, categorization, escalation, and closing details.','10%'],['Data Privacy','Security and privacy compliance; no sensitive information disclosed.','10%'],['Courtesy','Courteous, professional communication without call avoidance.','10%']];async function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  const f=new FormData(e.currentTarget);
  // Combine the per-category remarks (typed next to each score) with the
  // Overall QA remarks box at the bottom — both used to exist on the form,
  // but only the overall one was ever actually saved. This was silently
  // dropping whatever an admin typed into the per-category boxes.
  const overall=String(f.get('remarks')||'').trim();
  const perCategory=fields.map(([name],i)=>rowRemarks[i]?.trim()?`${name}: ${rowRemarks[i].trim()}`:null).filter(Boolean).join('\n');
  const combinedRemarks=[perCategory,overall].filter(Boolean).join('\n\n')||null;
  const {error}=await createClient().from('communication_qa_reviews').insert({profile_id:f.get('profile_id'),reviewed_by:user?.id,review_date:f.get('review_date'),channel:f.get('channel'),reference_number:f.get('reference_number')||null,documentation:v[0],resolution:v[1],ticket_state:v[2],data_privacy:v[3],courtesy:v[4],remarks:combinedRemarks});
  setMessage(error?error.message:'QA form saved.');
  if(!error){setV([0,0,0,0,0]);setRowRemarks(['','','','','']);router.refresh()}
}return <div className="content qa-page"><div className="template-toolbar"><div><p className="eyebrow">COMMUNICATION QUALITY ASSURANCE</p><h2>QA & Coaching Form</h2></div><button className="secondary" onClick={()=>window.print()}>Print form</button></div>{admin&&<form className="qa-paper enhanced-paper" onSubmit={save}><div className="qa-paper-title">COMMUNICATION QA FORM</div><div className="qa-meta"><label>Employee<select name="profile_id" required><option value="">Select employee</option>{members.map(m=><option value={m.id} key={m.id}>{m.full_name}</option>)}</select></label><label>Date<input name="review_date" type="date" required/></label><label>Channel<select name="channel"><option>Phone</option><option>Email</option><option>Chat</option><option>Messaging</option><option>Web</option></select></label><label>Ticket / Case No.<input name="reference_number"/></label></div><div className="qa-rubric"><div className="rubric-head"><b>Category</b><b>Criteria & Description</b><b>Weight</b><b>Score</b><b>Remarks</b></div>{fields.map(([name,text,weight],i)=><div className="rubric-row" key={name}><b>{name}</b><p>{text}</p><span>{weight}</span><input type="number" min="0" max="100" value={v[i]} onChange={e=>setV(v.map((x,n)=>n===i?Number(e.target.value):x))} placeholder="0–100" required/><textarea value={rowRemarks[i]} onChange={e=>setRowRemarks(r=>r.map((x,n)=>n===i?e.target.value:x))} placeholder="Remarks / observations"/></div>)}</div><div className="score-result"><div><small>TOTAL SCORE</small><strong>{total.toFixed(2)}%</strong></div><div><small>ACTUAL RATING SCORE</small><strong>{rating[0]} — {rating[1]}</strong></div><div className={total>=90?'pass':'fail'}><small>RESULT</small><strong>{total>=90?'PASS':'FOR COACHING'}</strong></div></div><label className="overall-remarks">Overall QA remarks<textarea name="remarks" placeholder="Summarize strengths, opportunities, and specific feedback."/></label><button className="primary qa-save">Save QA form</button></form>}<section className="coaching-paper complete-coaching"><div className="coach-title">C O A C H I N G &nbsp; L O G &nbsp; F O R M</div><div className="coach-meta"><b>Employee Name</b><span>________________________</span><b>Coach</b><span>________________________</span><b>Group/Campaign</b><span>ENT SDL1</span><b>Date</b><span>________________</span></div><div className="coach-block"><b>PERFORMANCE CATEGORY</b><span>Communication QA</span><b>NATURE OF INCIDENT, EVENT AND OBSERVATION</b><textarea placeholder="Attach or describe relevant ticket, call, chat, or supporting evidence."/></div><div className="coach-columns"><label><b>Reality</b><textarea placeholder="What is currently happening? Include facts, impact, and root cause."/></label><label><b>Goal (S.M.A.R.T)</b><textarea placeholder="Specific, measurable, achievable, relevant, time-bound goal."/></label><label><b>Action Plan</b><textarea placeholder="Actions, owner, support needed, and due date."/></label><label><b>Wrap</b><textarea placeholder="Summary, follow-up, and employee commitment."/></label></div><div className="agreements"><b>AGREEMENTS</b><p>I have read and acknowledge the information and agreements contained in this document.</p><span>EMPLOYEE SIGNATURE / PRINTED NAME</span><span>COACH</span><span>HEAD</span></div></section><section className="panel qa-history"><h3>Completed QA reviews</h3><QAResults qaReviews={admin?qaReviews:qaReviews.filter(q=>q.profile_id===user?.id)}/></section>{message&&<p className="form-message">{message}</p>}</div>}
function CoachingAwareTemplate(p:{admin:boolean;user:Profile;members:Exclude<Profile,null>[];qaReviews:QaReview[];coachingLogs:CoachingLog[]}){const latest=p.qaReviews[0];return <><EnhancedTemplate {...p}/><div className="content auto-coach-wrap"><section className="coaching-paper auto-coach"><div className="coach-title">C O A C H I N G &nbsp; L O G &nbsp; F O R M</div>{latest?<><div className="coach-meta"><b>Employee Name</b><span>{latest.profiles?.full_name||'Employee'}</span><b>Coach</b><span>{p.user?.full_name||'Administrator'}</span><b>Group/Campaign</b><span>ENT SDL1</span><b>Date</b><span>{latest.review_date}</span></div><div className="coach-block"><b>PERFORMANCE CATEGORY</b><span>Communication QA — {latest.total_score.toFixed(2)}% ({latest.total_score>=90?'Pass':'For coaching'})</span><b>NATURE OF INCIDENT, EVENT AND OBSERVATION</b><textarea defaultValue={latest.remarks||''} placeholder="QA remarks automatically carried from the employee review. Add coaching observation here."/></div><div className="coach-columns"><label><b>Reality</b><textarea placeholder="Current QA performance facts and impact."/></label><label><b>Goal (S.M.A.R.T)</b><textarea placeholder="Specific, measurable improvement goal."/></label><label><b>Action Plan</b><textarea placeholder="Actions, owner, support, and due date."/></label><label><b>Wrap</b><textarea placeholder="Summary, follow-up, and commitment."/></label></div><div className="agreements"><b>AGREEMENTS</b><p>I have read and acknowledge the information and agreements contained in this document.</p><span>{latest.profiles?.full_name||'EMPLOYEE'}<br/>SIGNATURE / PRINTED NAME</span><span>{p.user?.full_name||'COACH'}<br/>COACH</span><span>HEAD</span></div></>:<p className="empty">Complete a Communication QA review first. The employee name and date will then appear here automatically.</p>}</section></div></>}
function WeeklyRoster({user,members,schedules}:{user:Profile;members:Exclude<Profile,null>[];schedules:Schedule[]}){const [date,setDate]=useState(new Date().toISOString().slice(0,10));const seed=new Date(`${date}T00:00:00`);const monday=new Date(seed);monday.setDate(seed.getDate()-(seed.getDay()+6)%7);const week=Array.from({length:7},(_,i)=>{const d=new Date(monday);d.setDate(monday.getDate()+i);return d});const iso=(d:Date)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;const people=members;const agent=people.filter(p=>p.job_title==='Service Desk Agent'||p.job_title==='Sr. Service Desk Agent'),support=people.filter(p=>!agent.includes(p));const cell=(p:Exclude<Profile,null>,d:Date)=>schedules.find(s=>s.profile_id===p.id&&s.shift_date===iso(d));const codes=['RD','VL','SL','EL','ABS','HO'];const summary=[...shiftOptions,'RD','VL','SL','EL','ABS','HO'].map(label=>({label,counts:week.map(d=>people.filter(p=>{const x=cell(p,d);return label.includes('—')?x?.shift_name===label:x?.attendance_code===label}).length)}));return <div className="content roster-page"><section className="roster-title"><div><p className="eyebrow">WORKFORCE PLANNING</p><h2>Weekly ServiceDesk Schedule</h2><p>View staffing allocation, rest days, leave codes, and daily shift coverage.</p></div><input type="date" value={date} onChange={e=>setDate(e.target.value)}/></section><section className="roster-sheet"><div className="roster-header"><span>AGENT</span>{week.map(d=><span key={iso(d)}>{d.toLocaleDateString('en-PH',{day:'numeric',month:'short'})}<small>{d.toLocaleDateString('en-PH',{weekday:'long'})}</small></span>)}<span>Count on RD</span></div><RosterGroup title="SERVICE DESK" people={agent} week={week} cell={cell}/><RosterGroup title="SUPPORT / LEADERSHIP" people={support} week={week} cell={cell}/><div className="roster-summary"><div className="summary-header">SHIFT COVERAGE</div>{summary.map(s=><div className="summary-row" key={s.label}><b>{s.label}</b>{s.counts.map((n,i)=><span key={i}>{n}</span>)}</div>)}<div className="summary-row total"><b>SCHEDULED / ON DUTY</b>{week.map((_,i)=><span key={i}>{people.length-summary.find(s=>s.label==='RD')!.counts[i]-summary.find(s=>s.label==='VL')!.counts[i]-summary.find(s=>s.label==='HO')!.counts[i]}</span>)}</div><div className="summary-row total"><b>HEADCOUNT</b>{week.map((_,i)=><span key={i}>{people.length}</span>)}</div></div></section></div>}
function RosterGroup({title,people,week,cell}:{title:string;people:Exclude<Profile,null>[];week:Date[];cell:(p:Exclude<Profile,null>,d:Date)=>Schedule|undefined}){return <><div className="roster-group">{title}</div>{people.length?people.map(p=>{const rest=week.filter(d=>cell(p,d)?.attendance_code==='RD').length;return <div className="roster-row" key={p.id}><b>{p.full_name}</b>{week.map(d=>{const x=cell(p,d),v=x?.attendance_code||x?.shift_name||'—';return <span className={`roster-cell ${x?.attendance_code?.toLowerCase()||x?'shift':''}`} key={d.toISOString()}>{v}</span>})}<span>{rest}</span></div>}):<div className="roster-empty">No team members available.</div>}</>}
function formatClock(iso:string):string{const d=new Date(iso);return `${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`}
// Standard-role read-only view: their own Communication QA form and Coaching Log,
// filtered by the exact QA date, with a Print form button. Standard users can't submit
// these (that stays admin-only, matching the RLS policies) — this is view + print only.
function MonthlyQaCoachingView({user,qaReviews,coachingLogs}:{user:Profile;qaReviews:QaReview[];coachingLogs:CoachingLog[]}){
  const mine=qaReviews.filter(q=>q.profile_id===user?.id);
  const myCoaching=coachingLogs.filter(c=>c.employee_id===user?.id);
  const dates=useMemo(()=>{
    const keys=new Set([...mine.map(q=>q.review_date),...myCoaching.map(c=>c.coaching_date)].filter(Boolean) as string[]);
    return [...keys].sort((a,b)=>b.localeCompare(a));
  },[mine,myCoaching]);
  const [selectedDate,setSelectedDate]=useState(dates[0]||new Date().toISOString().slice(0,10));
  const review=mine.find(q=>q.review_date===selectedDate);
  const coaching=myCoaching.find(c=>c.qa_review_id===review?.id)||myCoaching.find(c=>!review&&c.coaching_date===selectedDate);

  const fields:[string,string,string,'documentation'|'resolution'|'ticket_state'|'data_privacy'|'courtesy'][]=[
    ['Documentation','Clear and complete ticket details, investigation, work notes, action taken, and correct format.','50%','documentation'],
    ['Resolution','Effective troubleshooting, action, and resolution recommendation.','20%','resolution'],
    ['Ticket State','Accurate status updates, categorization, escalation, and closing details.','10%','ticket_state'],
    ['Data Privacy','Security and privacy compliance; no sensitive information disclosed.','10%','data_privacy'],
    ['Courtesy','Courteous, professional communication without call avoidance.','10%','courtesy'],
  ];
  const total=review?Number(review.total_score):0;
const ratingNumber=ratingCommunicationQA(total);const rating=[String(ratingNumber),RATING_LABELS[ratingNumber]];

  return <div className="content qa-page">
    <div className="template-toolbar">
      <div><p className="eyebrow">MY PERFORMANCE RECORDS</p><h2>Communication QA &amp; Coaching</h2></div>
      <div style={{display:'flex',gap:10,alignItems:'end'}}>
        <label className="month-select">QA / coaching date
          <select value={selectedDate} onChange={e=>setSelectedDate(e.target.value)}>
            {dates.length?dates.map(date=><option key={date} value={date}>{new Date(`${date}T00:00:00`).toLocaleDateString('en-PH',{year:'numeric',month:'long',day:'numeric'})}</option>):<option value={selectedDate}>{selectedDate}</option>}
          </select>
        </label>
        <button type="button" className="secondary" onClick={()=>window.print()}>Print form</button>
      </div>
    </div>

    <section className="qa-paper">
      <div className="qa-paper-title">COMMUNICATION QA FORM</div>
      {review?<>
        <div className="qa-meta">
          <label>Employee<input value={user?.full_name||''} disabled/></label>
          <label>Date<input value={review.review_date} disabled/></label>
          <label>Channel<input value={review.channel} disabled/></label>
          <label>Ticket / Case No.<input value={review.reference_number||'—'} disabled/></label>
        </div>
        <div className="qa-rubric">
          <div className="rubric-head"><b>Category</b><b>Criteria &amp; Description</b><b>Weight</b><b>Score<br/><small>Passing: 90%</small></b><b>Remarks</b></div>
          {fields.map(([name,text,weight,field])=>
            <div className="rubric-row" key={name}>
              <b>{name}</b>
              <p>{text}</p>
              <span>{weight}</span>
              <span className="rubric-score-readonly">{Number(review[field]).toFixed(0)}</span>
              <span className="rubric-remarks-readonly">{review.rubric_remarks?.[field]||'—'}</span>
            </div>
          )}
        </div>
		<div className="score-result">
          <div><small>TOTAL SCORE</small><strong>{total.toFixed(2)}%</strong></div>
          <div><small>ACTUAL RATING SCORE</small><strong>{rating[0]} — {rating[1]}</strong></div>
          <div className={total>=90?'pass':'fail'}><small>RESULT</small><strong>{total>=90?'PASS':'FOR COACHING'}</strong></div>
        </div>
        <div className="coach-columns" style={{gridTemplateColumns:'1fr',marginTop:15}}>
          <label><b>Overall QA Remarks</b><p>{review.remarks||'No remarks recorded.'}</p></label>
        </div>
      </>:<p className="empty">No Communication QA review recorded for {selectedDate}.</p>}
    </section>

    <section className="coaching-paper">
      <div className="coach-title">COACHING &nbsp; LOG &nbsp; FORM</div>
		{coaching?<>
			<div className="coach-meta"><b>Employee Name</b><span>{user?.full_name}</span><b>Group/Campaign</b><span>ENT SDL1</span><b>Date</b><span>{coaching.coaching_date}</span></div>
			<div className="coach-block"><b>PERFORMANCE CATEGORY</b><span>{coaching.performance_category}</span></div>
			<div className="coach-block"><b>NATURE OF INCIDENT, EVENT AND OBSERVATION</b><p style={{margin:0,fontSize:12,color:'#3a4a63',lineHeight:1.5}}>{coaching.incident_observation||'—'}</p></div>
			<div className="coach-columns">
			  <label><b>Reality</b><p>{coaching.reality||'—'}</p></label>
			  <label><b>Goal (S.M.A.R.T)</b><p>{coaching.smart_goal||'—'}</p></label>
			  <label><b>Action Plan</b><p>{coaching.action_plan||'—'}</p></label>
			  <label><b>Wrap</b><p>{coaching.wrap_up||'—'}</p></label>
			</div>
		</>:<p className="empty">No coaching log recorded for the selected QA review.</p>}
    </section>
  </div>
}

function QaCompletionDashboard({members,qaReviews,onSelectReview,onDeleteReview}:{members:Exclude<Profile,null>[];qaReviews:QaReview[];onSelectReview:(review:QaReview)=>void;onDeleteReview:(review:QaReview)=>void}){
  const availableMonths=useMemo(()=>[...new Set(qaReviews.map(review=>review.review_date.slice(0,7)))].sort((a,b)=>b.localeCompare(a)),[qaReviews]);
  const [month,setMonth]=useState(availableMonths[0]||new Date().toISOString().slice(0,7));
  const agents=members.filter(member=>member.job_title==='Service Desk Agent');
  const completedReviews=qaReviews.filter(review=>review.review_date.slice(0,7)===month&&agents.some(agent=>agent.id===review.profile_id));
  const completedIds=new Set(completedReviews.map(review=>review.profile_id));
  const completed=agents.filter(agent=>completedIds.has(agent.id)).length;
  const remaining=Math.max(agents.length-completed,0);
  const completionRate=agents.length?Math.round(completed/agents.length*100):0;
  return <section className="panel qa-completion-dashboard"><div className="panel-head"><div><p className="eyebrow">MONTHLY QA DASHBOARD</p><h3>QA &amp; Coaching completion</h3><p>Communication QA forms completed for Service Desk Agents.</p></div><label className="month-select">Review month<select value={month} onChange={event=>setMonth(event.target.value)}>{availableMonths.length?availableMonths.map(value=><option key={value} value={value}>{monthLabelFull(value)}</option>):<option value={month}>{monthLabelFull(month)}</option>}</select></label></div><div className="summary-grid" style={{marginBottom:18}}><div className="stat-card blue"><p>Completed QA reviews</p><h3>{completed} / {agents.length}</h3><small>Service Desk Agents completed</small></div><div className="stat-card green"><p>Completion rate</p><h3>{completionRate}%</h3><small>{completionRate===100?'All assigned QA reviews are complete.':'Monthly QA completion progress.'}</small></div><div className="stat-card orange"><p>Still pending</p><h3>{remaining}</h3><small>Service Desk Agents awaiting QA review</small></div></div><div className="qa-completed-list"><div><b>Completed QA forms</b><small>Select an agent to edit the saved QA form and date.</small></div>{completedReviews.length?<div className="qa-completed-grid">{completedReviews.map(review=><div className="qa-review-actions" key={review.id}><button type="button" className="qa-completed-review" onClick={()=>onSelectReview(review)}><span><b>{review.profiles?.full_name||members.find(member=>member.id===review.profile_id)?.full_name||'Service Desk Agent'}</b><small>Completed {new Date(`${review.review_date}T00:00:00`).toLocaleDateString('en-PH',{month:'long',day:'numeric',year:'numeric'})}</small></span><strong>{pct(review.total_score)} <em>Edit QA</em></strong></button><button type="button" className="danger-button" onClick={()=>onDeleteReview(review)}>Delete</button></div>)}</div>:<p className="empty">No completed QA forms for {monthLabelFull(month)}.</p>}</div></section>
}

function QaEditorForm({user,members,qaReviews}:{user:Profile;members:Exclude<Profile,null>[];qaReviews:QaReview[]}){
  const router=useRouter();
  const formRef=useRef<HTMLFormElement>(null);
  const fields:[string,string,string,'documentation'|'resolution'|'ticket_state'|'data_privacy'|'courtesy'][]=[
    ['Documentation','Clear and complete ticket details, investigation, work notes, action taken, and correct format.','50%','documentation'],
    ['Resolution','Effective troubleshooting, action, and resolution recommendation.','20%','resolution'],
    ['Ticket State','Accurate status updates, categorization, escalation, and closing details.','10%','ticket_state'],
    ['Data Privacy','Security and privacy compliance; no sensitive information disclosed.','10%','data_privacy'],
    ['Courtesy','Courteous, professional communication without call avoidance.','10%','courtesy'],
  ];
  const [profileId,setProfileId]=useState(''); const [reviewDate,setReviewDate]=useState(''); const [selectedQaId,setSelectedQaId]=useState(''); const [kpiMonth,setKpiMonth]=useState(new Date().toISOString().slice(0,7));
  const [channel,setChannel]=useState('Phone'); const [reference,setReference]=useState('');
  const [scores,setScores]=useState([0,0,0,0,0]); const [rowRemarks,setRowRemarks]=useState(['','','','','']); const [remarks,setRemarks]=useState(''); const [message,setMessage]=useState('');
  const saved=qaReviews.find(q=>q.id===selectedQaId)||qaReviews.find(q=>q.profile_id===profileId&&q.review_date===reviewDate);
  useEffect(()=>{
    if(saved){setKpiMonth((saved.kpi_month||saved.review_date).slice(0,7));setChannel(saved.channel||'Phone');setReference(saved.reference_number||'');setScores([saved.documentation,saved.resolution,saved.ticket_state,saved.data_privacy,saved.courtesy]);setRowRemarks(fields.map(([, , ,field])=>saved.rubric_remarks?.[field]||''));setRemarks(saved.remarks||'')}
    else {setChannel('Phone');setReference('');setScores([0,0,0,0,0]);setRowRemarks(['','','','','']);setRemarks('')}
  },[saved?.id,profileId,reviewDate]);
  const total=scores.reduce((sum,value,index)=>sum+value*[.5,.2,.1,.1,.1][index],0);
  const ratingNumber=ratingCommunicationQA(total);
  const rating=[String(ratingNumber),RATING_LABELS[ratingNumber]];
  function openSavedReview(review:QaReview){setSelectedQaId(review.id);setProfileId(review.profile_id);setReviewDate(review.review_date);requestAnimationFrame(()=>formRef.current?.scrollIntoView({behavior:'smooth',block:'start'}));}
  async function deleteSavedReview(review:QaReview){if(!window.confirm(`Delete the QA review for ${review.profiles?.full_name||'this agent'} dated ${review.review_date}? This cannot be undone.`))return;const {error}=await createClient().from('communication_qa_reviews').delete().eq('id',review.id);setMessage(error?error.message:'QA form deleted.');if(!error){setSelectedQaId('');setProfileId('');setReviewDate('');router.refresh()}}
  async function save(e:FormEvent){e.preventDefault(); const rubric_remarks=Object.fromEntries(fields.map(([, , ,field],index)=>[field,rowRemarks[index].trim()])); const record={profile_id:profileId,reviewed_by:user?.id,review_date:reviewDate,kpi_month:`${kpiMonth}-01`,channel,reference_number:reference||null,documentation:scores[0],resolution:scores[1],ticket_state:scores[2],data_privacy:scores[3],courtesy:scores[4],rubric_remarks,remarks:remarks||null}; const client=createClient(); const {error}=saved?await client.from('communication_qa_reviews').update(record).eq('id',saved.id):await client.from('communication_qa_reviews').insert(record); setMessage(error?error.message:saved?'QA form updated.':'QA form saved.'); if(!error)router.refresh()}
  return <div className="content qa-page"><div className="template-toolbar"><div><p className="eyebrow">COMMUNICATION QUALITY ASSURANCE</p><h2>QA &amp; Coaching Form</h2></div><button className="secondary" onClick={()=>window.print()}>Print form</button></div><QaCompletionDashboard members={members} qaReviews={qaReviews} onSelectReview={openSavedReview} onDeleteReview={deleteSavedReview}/><form ref={formRef} className="qa-paper enhanced-paper" onSubmit={save}><div className="qa-paper-title">COMMUNICATION QA FORM</div><div className="qa-meta qa-meta-kpi"><label>Employee<select required value={profileId} onChange={e=>{setSelectedQaId('');setProfileId(e.target.value)}}><option value="">Select employee</option>{members.map(m=><option value={m.id} key={m.id}>{m.full_name}</option>)}</select></label><label>QA date<input required type="date" value={reviewDate} onChange={e=>{setSelectedQaId('');setReviewDate(e.target.value)}}/></label><label>KPI Matrix month<input required type="month" value={kpiMonth} onChange={e=>setKpiMonth(e.target.value)}/></label><label>Channel<select value={channel} onChange={e=>setChannel(e.target.value)}><option>Phone</option><option>Email</option><option>Chat</option><option>Messaging</option><option>Web</option></select></label><label>Ticket / Case No.<input value={reference} onChange={e=>setReference(e.target.value)}/></label></div><p className="form-hint">The QA score will reflect in the selected KPI Matrix month. Coaching records document follow-up only and do not change the KPI score.</p>{saved&&<p className="form-message">Loaded saved QA form. Changes will update this record.</p>}<div className="qa-rubric"><div className="rubric-head"><b>Category</b><b>Criteria &amp; Description</b><b>Weight</b><b>Score</b><b>Remarks</b></div>{fields.map(([name,text,weight],index)=><div className="rubric-row" key={name}><b>{name}</b><p>{text}</p><span>{weight}</span><input required type="number" min="0" max="100" value={scores[index]} onChange={e=>setScores(old=>old.map((x,i)=>i===index?Number(e.target.value):x))}/><textarea value={rowRemarks[index]} onChange={e=>setRowRemarks(old=>old.map((value,i)=>i===index?e.target.value:value))} placeholder="Enter remarks" aria-label={`${name} remarks`}/></div>)}</div><div className="score-result"><div><small>TOTAL SCORE</small><strong>{total.toFixed(2)}%</strong></div><div><small>ACTUAL RATING SCORE</small><strong>{rating[0]} — {rating[1]}</strong></div><div className={total>=90?'pass':'fail'}><small>RESULT</small><strong>{total>=90?'PASS':'FOR COACHING'}</strong></div></div><label className="overall-remarks">Overall QA remarks<textarea value={remarks} onChange={e=>setRemarks(e.target.value)} placeholder="Summarize strengths, opportunities, and specific feedback."/></label><button className="primary qa-save">{saved?'Update QA form':'Save QA form'}</button>{message&&<p className="form-message">{message}</p>}</form></div>
}

function CoachingConnectedTemplate(p:{admin:boolean;user:Profile;members:Exclude<Profile,null>[];qaReviews:QaReview[];coachingLogs:CoachingLog[]}){
  if(!p.admin) return <MonthlyQaCoachingView user={p.user} qaReviews={p.qaReviews} coachingLogs={p.coachingLogs}/>;
  return <><QaEditorForm user={p.user} members={p.members} qaReviews={p.qaReviews}/><CoachingLogForm user={p.user} members={p.members} qaReviews={p.qaReviews} coachingLogs={p.coachingLogs}/></>;
}
function CoachingLogForm({user,members,qaReviews,coachingLogs}:{user:Profile;members:Exclude<Profile,null>[];qaReviews:QaReview[];coachingLogs:CoachingLog[]}){
  const router=useRouter();
  const [message,setMessage]=useState('');
  const coaches=members.filter(m=>m.job_title==='Shift Supervisor'||m.job_title==='Head');

  // Track the three dropdowns so the AGREEMENTS signature line can show the
  // actual selected names instead of static "EMPLOYEE / COACH / HEAD" labels.
  const [qaReviewId,setQaReviewId]=useState('');
  const [coachId,setCoachId]=useState(user?.id||'');
  const [headId,setHeadId]=useState('');
  const [coachingDate,setCoachingDate]=useState('');
  const [savedCoachingId,setSavedCoachingId]=useState('');
  const [incident,setIncident]=useState('');
  const [reality,setReality]=useState('');
  const [smartGoal,setSmartGoal]=useState('');
  const [actionPlan,setActionPlan]=useState('');
  const [wrapUp,setWrapUp]=useState('');

  const selectedReview=qaReviews.find(q=>q.id===qaReviewId);
  const savedCoaching=coachingLogs.find(log=>log.id===savedCoachingId);
  const employeeName=selectedReview?.profiles?.full_name||'EMPLOYEE SIGNATURE / PRINTED NAME';
  const coachName=coaches.find(c=>c.id===coachId)?.full_name||'COACH';
  const headName=members.find(m=>m.id===headId)?.full_name||'HEAD';
  useEffect(()=>{if(selectedReview&&!savedCoaching)setCoachingDate(selectedReview.review_date)},[selectedReview?.id,savedCoaching?.id]);
  useEffect(()=>{if(savedCoaching){setQaReviewId(savedCoaching.qa_review_id||'');setCoachId(savedCoaching.coach_id||user?.id||'');setHeadId(savedCoaching.head_id||'');setCoachingDate(savedCoaching.coaching_date);setIncident(savedCoaching.incident_observation||'');setReality(savedCoaching.reality||'');setSmartGoal(savedCoaching.smart_goal||'');setActionPlan(savedCoaching.action_plan||'');setWrapUp(savedCoaching.wrap_up||'')}},[savedCoaching?.id]);
  function startNew(){setSavedCoachingId('');setQaReviewId('');setCoachId(user?.id||'');setHeadId('');setCoachingDate('');setIncident('');setReality('');setSmartGoal('');setActionPlan('');setWrapUp('');setMessage('')}
  async function deleteSavedCoaching(){if(!savedCoaching||!window.confirm(`Delete the coaching log dated ${savedCoaching.coaching_date}? This cannot be undone.`))return;const {error}=await createClient().from('coaching_logs').delete().eq('id',savedCoaching.id);setMessage(error?error.message:'Coaching Log deleted.');if(!error){startNew();router.refresh()}}

  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    const review=qaReviews.find(q=>q.id===f.get('qa_review_id'));
    const record={qa_review_id:f.get('qa_review_id'),employee_id:review?.profile_id,coach_id:f.get('coach_id'),head_id:f.get('head_id')||null,coaching_date:f.get('coaching_date'),performance_category:'Communication QA',incident_observation:incident||null,reality:reality||null,smart_goal:smartGoal||null,action_plan:actionPlan||null,wrap_up:wrapUp||null};
    const {error}=savedCoaching?await createClient().from('coaching_logs').update(record).eq('id',savedCoaching.id):await createClient().from('coaching_logs').insert(record);
    setMessage(error?error.message:savedCoaching?'Coaching Log updated.':'Coaching Log saved.');
    if(!error){if(!savedCoaching)startNew();router.refresh()}
  }

  return <div className="content coach-save-wrap">
    <div className="template-toolbar"><div><p className="eyebrow">COACHING</p><h2>Coaching Log Form</h2></div><button type="button" className="secondary" onClick={()=>window.print()}>Print form</button></div>
    <form className="coaching-paper auto-coach" onSubmit={save}>
      <div className="coach-title">C O A C H I N G &nbsp; L O G &nbsp; F O R M</div>
      <div className="coaching-load-control"><label>Saved coaching log<select value={savedCoachingId} onChange={e=>{const id=e.target.value;if(!id)startNew();else setSavedCoachingId(id)}}><option value="">New coaching log</option>{coachingLogs.map(log=><option value={log.id} key={log.id}>{log.profiles?.full_name||'Employee'} — {log.coaching_date}</option>)}</select></label>{savedCoaching&&<><span className="edit-ready">Editing saved coaching log</span><button type="button" className="secondary" onClick={startNew}>Create new coaching log</button><button type="button" className="danger-button" onClick={deleteSavedCoaching}>Delete</button></>}</div>
      <div className="coach-meta">
        <label>Communication QA review
          <select name="qa_review_id" required value={qaReviewId} onChange={e=>{const review=qaReviews.find(item=>item.id===e.target.value);setSavedCoachingId('');setQaReviewId(e.target.value);setIncident(review?.remarks||'')}}>
            <option value="">Select completed QA</option>
            {qaReviews.map(q=><option key={q.id} value={q.id}>{q.profiles?.full_name||'Employee'} — QA {q.review_date} · KPI {monthLabelFull((q.kpi_month||q.review_date).slice(0,7))} ({q.total_score.toFixed(2)}%)</option>)}
          </select>
        </label>
        <label>Coach
          <select name="coach_id" required value={coachId} onChange={e=>setCoachId(e.target.value)}>
            <option value="">Select Shift Supervisor / Head</option>
            {coaches.map(c=><option key={c.id} value={c.id}>{c.full_name} — {c.job_title}</option>)}
          </select>
        </label>
        <label>Head
          <select name="head_id" value={headId} onChange={e=>setHeadId(e.target.value)}>
            <option value="">Select Head (optional)</option>
            {members.filter(m=>m.job_title==='Head').map(h=><option key={h.id} value={h.id}>{h.full_name} — Head</option>)}
          </select>
        </label>
        <label>QA date<input value={selectedReview?.review_date||''} readOnly placeholder="Select a completed QA"/></label>
        <label>Coaching date<input name="coaching_date" type="date" required value={coachingDate} onChange={e=>setCoachingDate(e.target.value)}/></label>
        <label>KPI Matrix month<input value={selectedReview?monthLabelFull((selectedReview.kpi_month||selectedReview.review_date).slice(0,7)):''} readOnly placeholder="Select a completed QA"/></label>
      </div>
      <div className="coach-block"><b>NATURE OF INCIDENT, EVENT AND OBSERVATION</b><textarea name="incident_observation" value={incident} onChange={e=>setIncident(e.target.value)} placeholder="Describe the incident, QA findings, and supporting evidence."/></div>
      <div className="coach-columns">
        <label><b>Reality</b><textarea name="reality" value={reality} onChange={e=>setReality(e.target.value)} placeholder="Current performance facts and impact."/></label>
        <label><b>Goal (S.M.A.R.T)</b><textarea name="smart_goal" value={smartGoal} onChange={e=>setSmartGoal(e.target.value)} placeholder="Specific, measurable improvement goal."/></label>
        <label><b>Action Plan</b><textarea name="action_plan" value={actionPlan} onChange={e=>setActionPlan(e.target.value)} placeholder="Actions, owner, support required, and due date."/></label>
        <label><b>Wrap</b><textarea name="wrap_up" value={wrapUp} onChange={e=>setWrapUp(e.target.value)} placeholder="Summary, follow-up, and employee commitment."/></label>
      </div>
      <div className="agreements">
        <b>AGREEMENTS</b>
        <p>I have read and acknowledge the information and agreements contained in this document.</p>
        <span>{employeeName}<br/>EMPLOYEE SIGNATURE / PRINTED NAME</span>
        <span>{coachName}<br/>COACH</span>
        <span>{headName}<br/>HEAD</span>
      </div>
      <button className="primary qa-save">{savedCoaching?'Update Coaching Log':'Save Coaching Log'}</button>
      {message&&<p className="form-message">{message}</p>}
    </form>
  </div>
}
function Rubric({name,weight,field,text}:{name:string;weight:string;field:string;text:string}){return <div className="rubric-row"><b>{name}</b><p><strong>{name==='Documentation'?'Clear and complete ticket details':name}</strong><br/>{text}</p><span>{weight}</span><input name={field} type="number" min="0" max="100" placeholder="0–100" required/><span className="rubric-note">Rate this category</span></div>}
function QAResults({qaReviews}:{qaReviews:QaReview[]}){return <div className="data-table">{qaReviews.length?qaReviews.map(q=><div className="data-row qa-row" key={q.id}><b>{q.profiles?.full_name||'My review'}<small>{q.review_date} · {q.channel}</small></b><span>{q.reference_number||'No reference'}</span><span>Doc {pct(q.documentation)} · Resolution {pct(q.resolution)} · State {pct(q.ticket_state)}</span><strong className={q.total_score>=90?'published':'invalid'}>{pct(q.total_score)}</strong></div>):<p className="empty">No Communication QA reviews yet.</p>}</div>}
function CommunicationQA({admin,user,members,qaReviews,coachingLogs}:{admin:boolean;user:Profile;members:Exclude<Profile,null>[];qaReviews:QaReview[];coachingLogs:CoachingLog[]}){return <CommunicationTemplate admin={admin} user={user} members={members} qaReviews={qaReviews} coachingLogs={coachingLogs}/>}
const jobTitleOptions=['Service Desk Agent','Sr. Service Desk Agent','Shift Supervisor','Head'] as const;
type NewUserRow={full_name:string;job_title:typeof jobTitleOptions[number];role:'admin'|'standard';email:string;password:string};
function emptyUserRow():NewUserRow{return {full_name:'',job_title:'Service Desk Agent',role:'standard',email:'',password:''}}
// Combined admin page: both "Add team members" and "Team accounts" live here now,
// switched via an internal toggle. Same underlying functions, one sidebar entry.
function AccountSettings({members,user}:{members:Exclude<Profile,null>[];user:Profile}){
  if(user?.role!=='admin') return <PersonalAccount user={user}/>;
  const [view,setView]=useState<'accounts'|'presence'|'add'>('accounts');
  return <div className="content">
    <div className="template-toolbar">
      <div><p className="eyebrow">ADMINISTRATION</p><h2>Account settings</h2></div>
      <div style={{display:'flex',gap:8}}>
        <button type="button" className={`settings-tab-btn ${view==='accounts'?'active':''}`} onClick={()=>setView('accounts')}><Users size={14}/> Team accounts</button>
        <button type="button" className={`settings-tab-btn ${view==='presence'?'active':''}`} onClick={()=>setView('presence')}><CheckCircle2 size={14}/> Active users</button>
        <button type="button" className={`settings-tab-btn ${view==='add'?'active':''}`} onClick={()=>setView('add')}><UserPlus size={14}/> Add team members</button>
      </div>
    </div>
    {view==='accounts'?<Accounts members={members} user={user}/>:view==='presence'?<PresencePanel members={members}/>:<AddUsersForm/>}
  </div>
}
type PresenceUser={profile_id:string;full_name:string;job_title:string;role:string;last_seen_at:string|null;is_online:boolean};
function PresencePanel({members}:{members:Exclude<Profile,null>[]}){
  const [users,setUsers]=useState<PresenceUser[]>(()=>members.map(member=>({profile_id:member.id,full_name:member.full_name,job_title:member.job_title,role:member.role,last_seen_at:null,is_online:false})));
  const [loading,setLoading]=useState(true);
  useEffect(()=>{
    let active=true;
    const load=async()=>{
      const client=createClient();
      await client.rpc('update_my_presence');
      const {data,error:presenceError}=await client.rpc('get_user_presence');
      if(!active) return;
      if(!presenceError&&data) setUsers((data as PresenceUser[]));
      setLoading(false);
    };
    void load();const timer=window.setInterval(()=>void load(),30000);
    return ()=>{active=false;window.clearInterval(timer)};
  },[]);
  const allUsers=members.map(member=>{
    const stored=users.find(person=>person.profile_id===member.id);
    return {profile_id:member.id,full_name:member.full_name,job_title:member.job_title,role:member.role,last_seen_at:stored?.last_seen_at||null,is_online:Boolean(stored?.is_online)};
  });
  const online=allUsers.filter(person=>person.is_online).length;
  const lastSeen=(value:string|null)=>value?new Intl.DateTimeFormat('en-PH',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(value)):'No activity recorded';
  return <section className="panel presence-panel"><div className="panel-head"><div><p className="eyebrow">LIVE PRESENCE</p><h3>Active users</h3><p>{loading?'Checking user activity…':`${online} of ${allUsers.length} users currently online. Refreshes every 30 seconds.`}</p></div><span className="presence-total"><i/>{online} online</span></div><div className="presence-list">{allUsers.map(person=><div className="presence-user" key={person.profile_id}><span className={`presence-dot ${person.is_online?'online':'offline'}`}/><div><b>{person.full_name}</b><small>{person.job_title} · {person.role}</small></div><time>{person.is_online?'Online now':lastSeen(person.last_seen_at)}</time></div>)}{!loading&&!allUsers.length&&<p className="empty">No user accounts found.</p>}</div></section>
}
function PersonalAccount({user}:{user:Profile}){
  const [password,setPassword]=useState('');
  const [confirmPassword,setConfirmPassword]=useState('');
  const [message,setMessage]=useState('');
  const [saving,setSaving]=useState(false);
  async function savePassword(e:FormEvent){
    e.preventDefault();setMessage('');
    if(password.length<6){setMessage('Password must be at least 6 characters.');return}
    if(password!==confirmPassword){setMessage('New password and confirmation do not match.');return}
    setSaving(true);
    const {error}=await createClient().auth.updateUser({password});
    setSaving(false);
    if(error){setMessage(error.message);return}
    setPassword('');setConfirmPassword('');setMessage('Password updated successfully. Use the new password the next time you sign in.');
  }
  return <div className="content"><section className="panel" style={{maxWidth:560}}><div className="panel-head"><div><p className="eyebrow">MY ACCOUNT</p><h3>{user?.full_name||'My account'}</h3><p>{user?.job_title||'Standard user'} · Standard role</p></div></div><form className="coaching-form" onSubmit={savePassword}><label className="field-label">New password<input required type="password" minLength={6} value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 6 characters" autoComplete="new-password"/></label><label className="field-label">Confirm new password<input required type="password" minLength={6} value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} placeholder="Enter the new password again" autoComplete="new-password"/></label><button className="primary" disabled={saving}>{saving?'Saving…':'Update password'}</button></form>{message&&<p className="form-message">{message}</p>}</section></div>
}
function AddUsersForm(){
  const router=useRouter();
  const [rows,setRows]=useState<NewUserRow[]>([emptyUserRow()]);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [results,setResults]=useState<{email:string;success:boolean;error?:string}[]|null>(null);

  function updateRow(i:number,patch:Partial<NewUserRow>){setRows(rs=>rs.map((r,n)=>n===i?{...r,...patch}:r))}
  function addRow(){setRows(rs=>[...rs,emptyUserRow()])}
  function removeRow(i:number){setRows(rs=>rs.length>1?rs.filter((_,n)=>n!==i):rs)}

  async function submit(e:FormEvent){
    e.preventDefault();
    setBusy(true);setMessage('');setResults(null);
    try{
      const res=await fetch('/api/admin/create-users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({users:rows})});
      const data=await res.json();
      if(!res.ok){
        setMessage(data.error||'Failed to create accounts.');
      }else{
        setResults(data.results);
        const succeeded=data.results.filter((r:{success:boolean})=>r.success).length;
        setMessage(`${succeeded} of ${data.results.length} account(s) created.`+(succeeded<data.results.length?' See details below for what to fix.':''));
        if(succeeded){setRows([emptyUserRow()]);router.refresh()}
      }
    }catch(err){
      setMessage(err instanceof Error?err.message:'Request failed. Check your connection and try again.');
    }finally{
      setBusy(false);
    }
  }

  return <div className="content">
    <section className="panel">
      <div className="panel-head">
        <div><h3>Add team members</h3><p>Create one or more accounts at once. Each row creates a sign-in account and a linked profile.</p></div>
      </div>
      <form onSubmit={submit} className="bulk-user-form">
        <div className="bulk-user-head">
          <span>Agent name</span><span>Job title</span><span>Account role</span><span>Email</span><span>Password</span><span/>
        </div>
        {rows.map((r,i)=>
          <div className="bulk-user-row" key={i}>
            <input required placeholder="Full name" value={r.full_name} onChange={e=>updateRow(i,{full_name:e.target.value})}/>
            <select value={r.job_title} onChange={e=>updateRow(i,{job_title:e.target.value as NewUserRow['job_title']})}>
              {jobTitleOptions.map(j=><option key={j}>{j}</option>)}
            </select>
            <select value={r.role} onChange={e=>updateRow(i,{role:e.target.value as NewUserRow['role']})}>
              <option value="standard">standard</option>
              <option value="admin">admin</option>
            </select>
            <input required type="email" placeholder="name@company.com" value={r.email} onChange={e=>updateRow(i,{email:e.target.value})}/>
            <input required type="password" placeholder="Temporary password" minLength={6} value={r.password} onChange={e=>updateRow(i,{password:e.target.value})}/>
            <button type="button" className="small-button" onClick={()=>removeRow(i)} disabled={rows.length===1} title="Remove row"><Trash2 size={14}/></button>
          </div>
        )}
        <div className="bulk-user-actions">
          <button type="button" className="secondary" onClick={addRow}><Plus size={14}/> Add another row</button>
          <button className="primary compact" disabled={busy}>{busy?'Creating…':'Create accounts'}</button>
        </div>
      </form>
      {message&&<p className="form-message">{message}</p>}
      {results&&<div className="data-table">
        {results.map((r,i)=>
          <div className="data-row" key={i}>
            <b>{r.email}</b>
            <span>{r.success?'Account created.':r.error}</span>
            <strong className={r.success?'published':'invalid'}>{r.success?'Success':'Failed'}</strong>
          </div>
        )}
      </div>}
    </section>
  </div>
}
function Accounts({members,user}:{members:Exclude<Profile,null>[];user:Profile}){
  const router=useRouter();
  const [busyId,setBusyId]=useState<string|null>(null);
  const [message,setMessage]=useState('');
  const [passwords,setPasswords]=useState<Record<string,string>>({});

  async function updateRole(id:string,role:string){
    setBusyId(id);setMessage('');
    try{
      const res=await fetch('/api/admin/update-user',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId:id,role})});
      const data=await res.json();
      setMessage(res.ok?'Role updated.':data.error||'Failed to update role.');
      if(res.ok)router.refresh();
    }catch(err){
      setMessage(err instanceof Error?err.message:'Request failed.');
    }finally{
      setBusyId(null);
    }
  }

  async function updatePassword(id:string){
    const password=passwords[id]||'';
    if(password.length<6){setMessage('Password must be at least 6 characters.');return}
    setBusyId(id);setMessage('');
    try{
      const res=await fetch('/api/admin/update-user',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId:id,password})});
      const data=await res.json();
      setMessage(res.ok?'Password updated.':data.error||'Failed to update password.');
      if(res.ok)setPasswords(p=>({...p,[id]:''}));
    }catch(err){
      setMessage(err instanceof Error?err.message:'Request failed.');
    }finally{
      setBusyId(null);
    }
  }

  return <div className="content">
    <section className="panel">
      <div className="panel-head"><div><h3>Team accounts</h3><p>Change a team member&apos;s role or reset their password. Changes apply immediately.</p></div></div>
      {message&&<p className="form-message">{message}</p>}
      <div className="data-table">
        {members.map(m=>
          <div className="bulk-user-row" key={m.id}>
            <b>{m.full_name}</b>
            <span>{m.job_title}</span>
            <select value={m.role} disabled={busyId===m.id||m.id===user?.id} onChange={e=>updateRole(m.id,e.target.value)}>
              <option value="standard">standard</option>
              <option value="admin">admin</option>
            </select>
            <input type="password" placeholder="New password" minLength={6} value={passwords[m.id]||''} onChange={e=>setPasswords(p=>({...p,[m.id]:e.target.value}))}/>
            <button className="small-button" disabled={busyId===m.id||(passwords[m.id]||'').length<6} onClick={()=>updatePassword(m.id)}>{busyId===m.id?'Saving…':'Set password'}</button>
          </div>
        )}
        {!members.length&&<p className="empty">No team members yet.</p>}
      </div>
    </section>
  </div>
}

function buildJobTitleAoa(month:string, jobTitle:string, members:Exclude<Profile,null>[], scores:Score[], jobScores:JobScore[]):unknown[][]{
  const metricConfig=JOB_METRIC_CONFIG[jobTitle]||JOB_METRIC_CONFIG['Service Desk Agent'];
  const isSDA=jobTitle==='Service Desk Agent';
  const teamMembers=members.filter(m=>m.job_title===jobTitle);
  if(!teamMembers.length) return [];

  const header:unknown[]=['Rank','Employee','KPI Grade (1–5)'];

  type Built={cells:unknown[];kpiGrade:number|null;name:string};
  const built:Built[]=teamMembers.map(m=>{
    const raw:Record<string,unknown>|undefined = isSDA
      ? (scores.find(s=>s.profile_id===m.id && s.score_month?.slice(0,7)===month) as unknown as Record<string,unknown>|undefined)
      : (jobScores.find(s=>s.profile_id===m.id && s.score_month?.slice(0,7)===month) as unknown as Record<string,unknown>|undefined);

    const kpiGrade:number|null = raw ? computeKpiGrade(jobTitle,metricConfig,raw) : null;
    const cells:unknown[]=[m.full_name,kpiGrade!=null?kpiGrade.toFixed(2):'—'];

    return {cells,kpiGrade,name:m.full_name};
  });

  // Best-to-worst by KPI grade, matching the ranking tabs.
  built.sort((a,b)=>{
    const ag=a.kpiGrade??Infinity, bg=b.kpiGrade??Infinity;
    if(ag!==bg) return ag-bg;
    return a.name.localeCompare(b.name);
  });

  return [
    [`${jobTitle.toUpperCase()} — ${monthLabelFull(month)}`],
    header,
    ...built.map((b,index)=>[index+1,...b.cells]),
    [] // spacer row before the next job title's section
  ];
}

// Builds the scorecard: for each metric — its 1-5 rating, its weight, and the
// weighted score (rating × weight) that feeds the KPI Rating Grade — followed by
// the overall KPI Score Grade (0-100%, from kpi_score) and KPI Rating Grade (1-5).
function buildKpiGradeScorecardAoa(month:string, jobTitle:string, members:Exclude<Profile,null>[], scores:Score[], jobScores:JobScore[]):unknown[][]{
  const metricConfig=JOB_METRIC_CONFIG[jobTitle]||JOB_METRIC_CONFIG['Service Desk Agent'];
  const isSDA=jobTitle==='Service Desk Agent';
  const teamMembers=members.filter(m=>m.job_title===jobTitle);
  if(!teamMembers.length) return [];

  const built=teamMembers.map(m=>{
    const raw:Record<string,unknown>|undefined=isSDA
      ? (scores.find(s=>s.profile_id===m.id&&s.score_month?.slice(0,7)===month) as unknown as Record<string,unknown>|undefined)
      : (jobScores.find(s=>s.profile_id===m.id&&s.score_month?.slice(0,7)===month) as unknown as Record<string,unknown>|undefined);
    const kpiGrade=raw?computeKpiGrade(jobTitle,metricConfig,raw):null;
    const kpiScore=raw?Number((raw as Record<string,unknown>).kpi_score??0):null;
    const metricCells=metricConfig.flatMap(([,field,weightLabel])=>{
      const rating=raw?getMetricRating(jobTitle,field,raw):null;
      const weight=parseFloat(weightLabel)/100;
      const weightedScore=rating?Math.round(rating.rating*weight*100)/100:'—';
      return [rating?rating.rating:'—', weightLabel, weightedScore];
    });
    return {name:m.full_name,metricCells,kpiGrade,kpiScore};
  }).sort((a,b)=>{
    const ag=a.kpiGrade??Infinity, bg=b.kpiGrade??Infinity;
    return ag!==bg?ag-bg:a.name.localeCompare(b.name);
  });

  return [
    [`${jobTitle.toUpperCase()} — KPI GRADE SCORECARD — ${monthLabelFull(month)}`],
    ['Employee',...metricConfig.flatMap(([label])=>[`${label} Rating`,`${label} Weight`,`${label} Weighted Score`]),'KPI Score Grade (%)','KPI Rating Grade (1–5)'],
    ...built.map(row=>[row.name,...row.metricCells,row.kpiScore!=null?row.kpiScore.toFixed(2):'—',row.kpiGrade!=null?row.kpiGrade.toFixed(2):'—']),
    []
  ];
}

type OverviewKpiRow={month:string;employee:string;kpiGrade:number};
function buildExecutiveHighlightsAoa(months:string[],members:Exclude<Profile,null>[],scores:Score[],jobScores:JobScore[],agentTeams:AgentTeam[],agentTeamMembers:AgentTeamMember[]):unknown[][]{
  const selected=new Set(months);
  const combined=combinedRanking(scores,jobScores).filter(row=>selected.has(row.score_month?.slice(0,7))&&row.kpi_grade!=null);
  const byAgent=new Map<string,{name:string;grades:number[];scores:number[]}>();
  combined.forEach(row=>{const item=byAgent.get(row.profile_id)||{name:row.full_name,grades:[],scores:[]};item.grades.push(row.kpi_grade!);item.scores.push(row.kpi_score);byAgent.set(row.profile_id,item)});
  const agentSummary=[...byAgent.entries()].map(([id,item])=>({id,name:item.name,grade:item.grades.reduce((sum,value)=>sum+value,0)/item.grades.length,score:item.scores.reduce((sum,value)=>sum+value,0)/item.scores.length}));
  const topAgent=[...agentSummary].sort((a,b)=>a.grade-b.grade||b.score-a.score)[0];
  const reliabilityByAgent=new Map<string,number[]>();
  [...scores,...jobScores].filter(row=>selected.has(row.score_month?.slice(0,7))).forEach(row=>{const raw=row as unknown as Record<string,unknown>;const reliability=Number(raw.reliability??raw.team_attendance_reliability??NaN);if(!isNaN(reliability)){const list=reliabilityByAgent.get(row.profile_id)||[];list.push(reliability);reliabilityByAgent.set(row.profile_id,list)}});
  const topReliability=[...reliabilityByAgent.entries()].map(([id,values])=>{const agent=agentSummary.find(item=>item.id===id);return agent?{...agent,reliability:values.reduce((sum,value)=>sum+value,0)/values.length}:null}).filter((item):item is {id:string;name:string;grade:number;score:number;reliability:number}=>item!=null).sort((a,b)=>b.reliability-a.reliability||a.grade-b.grade)[0];
  const responseByAgent=new Map<string,number[]>();
  [...scores,...jobScores].filter(row=>selected.has(row.score_month?.slice(0,7))).forEach(row=>{const raw=row as unknown as Record<string,unknown>;const response=Number(raw.avg_response_minutes??raw.service_level_minutes??NaN);if(!isNaN(response)&&response>=0){const list=responseByAgent.get(row.profile_id)||[];list.push(response);responseByAgent.set(row.profile_id,list)}});
  const topResponse=[...responseByAgent.entries()].map(([id,values])=>{const agent=agentSummary.find(item=>item.id===id);return agent?{...agent,response:values.reduce((sum,value)=>sum+value,0)/values.length}:null}).filter((item):item is {id:string;name:string;grade:number;score:number;response:number}=>item!=null).sort((a,b)=>a.response-b.response||a.grade-b.grade)[0];
  const teamRows=agentTeams.map(team=>{const ids=agentTeamMembers.filter(member=>member.team_id===team.id).map(member=>member.profile_id);const membersInTeam=agentSummary.filter(agent=>ids.includes(agent.id));return {name:team.team_name,grade:membersInTeam.length?membersInTeam.reduce((sum,item)=>sum+item.grade,0)/membersInTeam.length:null,score:membersInTeam.length?membersInTeam.reduce((sum,item)=>sum+item.score,0)/membersInTeam.length:null}}).filter((team):team is {name:string;grade:number;score:number}=>team.grade!=null&&team.score!=null).sort((a,b)=>a.grade-b.grade||b.score-a.score);
  const topTeam=teamRows[0];
  const line=(name:string|undefined,grade:number|undefined,score:number|undefined,detail?:string)=>name?`${name}${detail?` · ${detail}`:''}`:'No KPI data';
  return [
    ['EXECUTIVE KPI HIGHLIGHTS'],
    ['Category','Top performer / team','KPI Grade (1–5)','KPI Score (%)','Supporting metric'],
    ['Overall top agent',line(topAgent?.name,topAgent?.grade,topAgent?.score),topAgent?.grade?.toFixed(2)||'—',topAgent?.score!=null?pct(topAgent.score):'—','Best average KPI grade'],
    ['Top reliability',line(topReliability?.name,topReliability?.grade,topReliability?.score),topReliability?.grade?.toFixed(2)||'—',topReliability?.score!=null?pct(topReliability.score):'—',topReliability?`${pct(topReliability.reliability)} reliability`:'—'],
    ['Top response time',line(topResponse?.name,topResponse?.grade,topResponse?.score),topResponse?.grade?.toFixed(2)||'—',topResponse?.score!=null?pct(topResponse.score):'—',topResponse?`${formatMinutesToDuration(topResponse.response)} average`:'—'],
    ['Top team',line(topTeam?.name,topTeam?.grade,topTeam?.score),topTeam?.grade?.toFixed(2)||'—',topTeam?.score!=null?pct(topTeam.score):'—','Best average team KPI grade'],
    []
  ];
}
function buildServiceDeskOverview(months:string[], members:Exclude<Profile,null>[], scores:Score[],jobScores:JobScore[],agentTeams:AgentTeam[],agentTeamMembers:AgentTeamMember[]):{aoa:unknown[][];rows:OverviewKpiRow[]}{
  const serviceDeskAgents=members.filter(m=>m.job_title==='Service Desk Agent');
  const metricConfig=JOB_METRIC_CONFIG['Service Desk Agent'];
  const rows=months.flatMap(month=>serviceDeskAgents.map(agent=>{
    const raw=scores.find(score=>score.profile_id===agent.id&&score.score_month?.slice(0,7)===month) as unknown as Record<string,unknown>|undefined;
    const kpiGrade=raw?computeKpiGrade('Service Desk Agent',metricConfig,raw):null;
    return kpiGrade!=null?{month,employee:agent.full_name,kpiGrade}:null;
  }).filter((row):row is OverviewKpiRow=>row!=null)).sort((a,b)=>a.month.localeCompare(b.month)||a.kpiGrade-b.kpiGrade||a.employee.localeCompare(b.employee));

  return {
    aoa:[
      ...buildExecutiveHighlightsAoa(months,members,scores,jobScores,agentTeams,agentTeamMembers),
      ['SERVICE DESK AGENT — KPI GRADE OVERVIEW'],
       ['Reporting Month','Rank','Employee','KPI Grade (1–5)'],
       ...rows.map((row,index)=>[monthLabelFull(row.month),1+rows.slice(0,index).filter(previous=>previous.month===row.month).length,row.employee,row.kpiGrade.toFixed(2)])
    ],
    rows
  };
}

// Builds a quarterly grade view for one job title. The quarterly grade is the
// average of available monthly grades, matching the Quarterly KPI screen.
function buildQuarterlyGradeAoa(quarter:string, jobTitle:string, members:Exclude<Profile,null>[], scores:Score[], jobScores:JobScore[]):unknown[][]{
  const metricConfig=JOB_METRIC_CONFIG[jobTitle]||JOB_METRIC_CONFIG['Service Desk Agent'];
  const isSDA=jobTitle==='Service Desk Agent';
  const months=quarterMonths(quarter);
  const teamMembers=members.filter(m=>m.job_title===jobTitle);
  if(!teamMembers.length) return [];

  const built=teamMembers.map(m=>{
    const byMonth=months.map(month=>{
      const raw:Record<string,unknown>|undefined=isSDA
        ? (scores.find(s=>s.profile_id===m.id&&s.score_month?.slice(0,7)===month) as unknown as Record<string,unknown>|undefined)
        : (jobScores.find(s=>s.profile_id===m.id&&s.score_month?.slice(0,7)===month) as unknown as Record<string,unknown>|undefined);
      return raw?computeKpiGrade(jobTitle,metricConfig,raw):null;
    });
    const grades=byMonth.filter((grade):grade is number=>grade!=null);
    const average=grades.length?Math.round((grades.reduce((sum,grade)=>sum+grade,0)/grades.length)*100)/100:null;
    return {name:m.full_name,byMonth,average};
  }).filter(row=>row.average!=null).sort((a,b)=>(a.average??Infinity)-(b.average??Infinity)||a.name.localeCompare(b.name));

  return [
    [`${jobTitle.toUpperCase()} — ${quarter.replace('-',' ')}`],
    ['Rank','Employee',...months.map(monthLabel),'Quarterly KPI Grade (1–5)'],
    ...built.map((row,index)=>[index+1,row.name,...row.byMonth.map(grade=>grade!=null?grade.toFixed(2):'—'),row.average!.toFixed(2)]),
    []
  ];
}

function buildQuarterlyTeamRankingAoa(quarter:string,members:Exclude<Profile,null>[],scores:Score[],agentTeams:AgentTeam[],agentTeamMembers:AgentTeamMember[]):unknown[][]{
  const months=quarterMonths(quarter);
  const gradesByMember=new Map<string,number>();
  members.filter(member=>member.job_title==='Service Desk Agent').forEach(member=>{
    const grades=months.map(month=>{
      const raw=scores.find(score=>score.profile_id===member.id&&score.score_month?.slice(0,7)===month);
      return raw?computeKpiGrade('Service Desk Agent',JOB_METRIC_CONFIG['Service Desk Agent'],raw as unknown as Record<string,unknown>):null;
    }).filter((grade):grade is number=>grade!=null);
    if(grades.length) gradesByMember.set(member.id,grades.reduce((sum,grade)=>sum+grade,0)/grades.length);
  });
  const teams=agentTeams.map(team=>{
    const teamMembers=agentTeamMembers.filter(member=>member.team_id===team.id);
    const grades=teamMembers.map(member=>gradesByMember.get(member.profile_id)).filter((grade):grade is number=>grade!=null);
    return {name:team.team_name,members:teamMembers.map(member=>member.profiles?.full_name||members.find(profile=>profile.id===member.profile_id)?.full_name||'Unassigned').join(' & '),average:grades.length?grades.reduce((sum,grade)=>sum+grade,0)/grades.length:null};
  }).filter(team=>team.average!=null).sort((a,b)=>(a.average??Infinity)-(b.average??Infinity));
  return teams.length?[[`TEAM RANKING — ${quarter.replace('-',' ')}`],['Rank','Team','Members','Quarterly KPI Grade (1–5)'],...teams.map((team,index)=>[index+1,team.name,team.members,team.average!.toFixed(2)]),[]]:[];
}

function buildMonthlyTeamRankingAoa(month:string,members:Exclude<Profile,null>[],scores:Score[],agentTeams:AgentTeam[],agentTeamMembers:AgentTeamMember[]):unknown[][]{
  const gradeByMember=new Map<string,number>();
  members.filter(member=>member.job_title==='Service Desk Agent').forEach(member=>{
    const raw=scores.find(score=>score.profile_id===member.id&&score.score_month?.slice(0,7)===month);
    const grade=raw?computeKpiGrade('Service Desk Agent',JOB_METRIC_CONFIG['Service Desk Agent'],raw as unknown as Record<string,unknown>):null;
    if(grade!=null) gradeByMember.set(member.id,grade);
  });
  const teams=agentTeams.map(team=>{
    const teamMembers=agentTeamMembers.filter(member=>member.team_id===team.id);
    const grades=teamMembers.map(member=>gradeByMember.get(member.profile_id)).filter((grade):grade is number=>grade!=null);
    return {name:team.team_name,members:teamMembers.map(member=>member.profiles?.full_name||members.find(profile=>profile.id===member.profile_id)?.full_name||'Unassigned').join(' & '),grade:grades.length?grades.reduce((sum,grade)=>sum+grade,0)/grades.length:null};
  }).filter(team=>team.grade!=null).sort((a,b)=>(a.grade??Infinity)-(b.grade??Infinity));
  return teams.length?[[`MONTHLY TEAM RANKING — ${monthLabelFull(month)}`],['Rank','Team','Members','KPI Grade (1–5)'],...teams.map((team,index)=>[index+1,team.name,team.members,team.grade!.toFixed(2)]),[]]:[];
}

// Short, sheet-name-safe month label, e.g. "Jan 2026".
function monthShortLabel(monthKey:string):string{
  return new Date(`${monthKey}-01T00:00:00`).toLocaleDateString('en-PH',{month:'short',year:'numeric'});
}
function applyExecutiveReportStyle(XLSX:any, ws:Record<string,any>, overview=false){
  const range=XLSX.utils.decode_range(ws['!ref']||'A1');
  ws['!rows']=ws['!rows']||[];
  for(let row=range.s.r;row<=range.e.r;row++){
    const firstCell=ws[XLSX.utils.encode_cell({r:row,c:0})];
    const firstValue=String(firstCell?.v??'');
    const isTitle=firstValue.includes('KPI GRADE')||firstValue.includes(' Q')||firstValue==='EXECUTIVE KPI HIGHLIGHTS';
    const isHeader=firstValue==='Employee'||firstValue==='Reporting Month'||firstValue==='Category';
    ws['!rows'][row]={hpt:isTitle?25:isHeader?22:19};
  }
  if(overview) ws['!autofilter']={ref:XLSX.utils.encode_range({s:{r:1,c:0},e:range.e})};
  ws['!sheetViews']=[{showGridLines:false}];
}

// Combined admin page: Import KPI data (unchanged) and the new Export KPI data,
// switched via an internal toggle under one "Data Extraction" sidebar entry.
function DataExtraction({admin,members,scores,jobScores,agentTeams,agentTeamMembers}:{admin:boolean;members:Exclude<Profile,null>[];scores:Score[];jobScores:JobScore[];agentTeams:AgentTeam[];agentTeamMembers:AgentTeamMember[]}){
  const [view,setView]=useState<'import'|'export'>('import');
  return <div className="content data-extraction-page">
    <div className="template-toolbar">
      <div><p className="eyebrow">ADMINISTRATION</p><h2>Data extraction</h2></div>
      <div style={{display:'flex',gap:8}}>
        <button type="button" className={`settings-tab-btn ${view==='import'?'active':''}`} onClick={()=>setView('import')}><FileUp size={14}/> Import KPI data</button>
        <button type="button" className={`settings-tab-btn ${view==='export'?'active':''}`} onClick={()=>setView('export')}><FileDown size={14}/> Export KPI data</button>
      </div>
    </div>
    {view==='import'?<ImportKpiData admin={admin} members={members}/>:<ExportKpiData members={members} scores={scores} jobScores={jobScores} agentTeams={agentTeams} agentTeamMembers={agentTeamMembers}/>} 
  </div>
}

function ExportKpiData({members,scores,jobScores,agentTeams,agentTeamMembers}:{members:Exclude<Profile,null>[];scores:Score[];jobScores:JobScore[];agentTeams:AgentTeam[];agentTeamMembers:AgentTeamMember[]}){
  const [range,setRange]=useState<'all'|'single'>('all');
  const [singleMonth,setSingleMonth]=useState(new Date().toISOString().slice(0,7));
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');

  const allMonths=useMemo(()=>{
    const keys=new Set([...scores.map(s=>s.score_month?.slice(0,7)),...jobScores.map(s=>s.score_month?.slice(0,7))].filter(Boolean) as string[]);
    return [...keys].sort();
  },[scores,jobScores]);

  const jobTitleOrder=['Service Desk Agent','Sr. Service Desk Agent','Shift Supervisor','Head'];
  const activeJobTitles=useMemo(()=>jobTitleOrder.filter(jt=>members.some(m=>m.job_title===jt)),[members]);

  async function handleExport(){
    setBusy(true);setMessage('Preparing workbook…');
    try{
      const XLSX=await import('xlsx');
      const monthsToExport = range==='all' ? allMonths : [singleMonth];
      if(!monthsToExport.length){setMessage('No KPI data available to export.');setBusy(false);return}
      if(!activeJobTitles.length){setMessage('No team members found to export.');setBusy(false);return}

      const wb=XLSX.utils.book_new();

       const overview=buildServiceDeskOverview(monthsToExport,members,scores,jobScores,agentTeams,agentTeamMembers);
      const overviewWs=XLSX.utils.aoa_to_sheet(overview.aoa);
       overviewWs['!cols']=[{wch:22},{wch:30},{wch:18},{wch:18},{wch:28}];
      applyExecutiveReportStyle(XLSX,overviewWs,true);
      XLSX.utils.book_append_sheet(wb,overviewWs,'Overview');

       let monthlyTeamAoa:unknown[][]=[];
       monthsToExport.forEach(month=>{monthlyTeamAoa=monthlyTeamAoa.concat(buildMonthlyTeamRankingAoa(month,members,scores,agentTeams,agentTeamMembers))});
       if(monthlyTeamAoa.length){
         const monthlyTeamWs=XLSX.utils.aoa_to_sheet(monthlyTeamAoa);
         monthlyTeamWs['!cols']=[{wch:10},{wch:24},{wch:42},{wch:22}];
         applyExecutiveReportStyle(XLSX,monthlyTeamWs);
         XLSX.utils.book_append_sheet(wb,monthlyTeamWs,'Monthly Team Ranking');
       }

      for(const month of monthsToExport){
        // One management-ready scorecard per month, grouped by job title.
        let scorecardAoa:unknown[][]=[];
        activeJobTitles.forEach(jobTitle=>{
          scorecardAoa=scorecardAoa.concat(buildKpiGradeScorecardAoa(month,jobTitle,members,scores,jobScores));
        });
        const scorecardWs=XLSX.utils.aoa_to_sheet(scorecardAoa);
		scorecardWs['!cols']=[{wch:26},...Array.from({length:18},()=>({wch:16})),{wch:18},{wch:20}];
        applyExecutiveReportStyle(XLSX,scorecardWs);
        const scorecardName=`${monthShortLabel(month)} Scorecard`.replace(/[\\/?*\[\]:]/g,'').slice(0,31);
        XLSX.utils.book_append_sheet(wb,scorecardWs,scorecardName);
      }

      const quartersToExport=[...new Set(monthsToExport.map(getQuarterKey))].sort();
      let quarterlyAoa:unknown[][]=[];
      quartersToExport.forEach(quarter=>{
        quarterlyAoa=quarterlyAoa.concat(buildQuarterlyGradeAoa(quarter,'Service Desk Agent',members,scores,jobScores));
        quarterlyAoa=quarterlyAoa.concat(buildQuarterlyTeamRankingAoa(quarter,members,scores,agentTeams,agentTeamMembers));
      });
      const quarterlyWs=XLSX.utils.aoa_to_sheet(quarterlyAoa);
      quarterlyWs['!cols']=[{wch:30},{wch:14},{wch:14},{wch:14},{wch:25}];
      applyExecutiveReportStyle(XLSX,quarterlyWs);
      XLSX.utils.book_append_sheet(wb,quarterlyWs,'Quarterly KPI Data');

      const filename= range==='all' ? 'KPI_Export_All_Months.xlsx' : `KPI_Export_${singleMonth}.xlsx`;
      XLSX.writeFile(wb,filename);
      setMessage(`Exported KPI-grade ranked reports, monthly and quarterly team rankings, and ${monthsToExport.length} KPI Grade Scorecard sheet(s) to "${filename}".`);
    }catch(err){
      setMessage(`Export failed: ${err instanceof Error?err.message:'Unknown error'}`);
    }finally{
      setBusy(false);
    }
  }

  return <section className="panel">
    <div className="panel-head">
      <div><h3>Export KPI data</h3><p>Export KPI-grade ranked scorecards with individual and team quarterly rankings.</p></div>
    </div>
    <div className="export-kpi-controls">
      <label className="field-label">Range
        <select value={range} onChange={e=>setRange(e.target.value as 'all'|'single')}>
          <option value="all">All months ({allMonths.length} sheet{allMonths.length===1?'':'s'})</option>
          <option value="single">Specific month</option>
        </select>
      </label>
      {range==='single'&&<label className="field-label">Reporting month
        <input type="month" value={singleMonth} onChange={e=>setSingleMonth(e.target.value)}/>
      </label>}
      <button className="primary compact" disabled={busy} onClick={handleExport}>{busy?'Preparing…':'Export to Excel'}</button>
    </div>
    {message&&<p className="form-message">{message}</p>}
	<p className="form-hint">The workbook ranks agents and configured Service Desk teams by KPI grade (lower is better). It includes a Monthly Team Ranking sheet, Quarterly KPI Data with individual and team rankings, and detailed monthly scorecards.</p>  </section>
}
// These Service Desk Agent metrics already have SQL triggers computing them from
// real data (attendance, tickets, exams, QA reviews). Letting the manual import
// form also write to them causes exactly the drift bug we hit: whichever path
// wrote last silently overwrites the other, with no warning.

function ImportKpiData({admin,members}:{admin:boolean;members:Exclude<Profile,null>[]}){
  const router=useRouter();
  const [message,setMessage]=useState('');
  const [profileId,setProfileId]=useState('');
  const [scoreMonth,setScoreMonth]=useState(new Date().toISOString().slice(0,7));
  const [values,setValues]=useState<Record<string,string>>({});
  const [overrides,setOverrides]=useState<Set<string>>(new Set());
  const [saving,setSaving]=useState(false);
  const [resettingField,setResettingField]=useState<string|null>(null);
  const [loading,setLoading]=useState(false);

  const member=members.find(m=>m.id===profileId);
  const jobTitle=member?.job_title||'';
  const metricConfig=jobTitle?(JOB_METRIC_CONFIG[jobTitle]||[]):[];
  const isSDA=jobTitle==='Service Desk Agent';

  // Load the current stored row whenever the selected agent or month changes,
  // so the admin edits real current values instead of a blank form.
  useEffect(()=>{
    if(!profileId||!jobTitle){setValues({});setOverrides(new Set());return}
    let cancelled=false;
    setLoading(true);
    (async()=>{
      const table=isSDA?'kpi_scores':'job_kpi_scores';
      const {data}=await createClient().from(table).select('*').eq('profile_id',profileId).eq('score_month',`${scoreMonth}-01`).maybeSingle();
      if(cancelled) return;
      const nextValues:Record<string,string>={};
      metricConfig.forEach(([,field])=>{
        const timeConf=TIME_BASED_FIELDS[field];
        if(timeConf){
          const min=(data as Record<string,unknown>|null)?.[timeConf.minutesField];
          if(typeof min==='number') nextValues[field]=formatSecondsToDuration(min*60);
        }else{
          const v=(data as Record<string,unknown>|null)?.[field];
          if(typeof v==='number') nextValues[field]=String(v);
        }
      });
      setValues(nextValues);
      const ov=(data as Record<string,unknown>|null)?.manual_overrides;
      setOverrides(new Set(ov&&typeof ov==='object'?Object.keys(ov as object):[]));
      setLoading(false);
    })();
    return ()=>{cancelled=true};
  },[profileId,scoreMonth,jobTitle,isSDA]); // eslint-disable-line react-hooks/exhaustive-deps

  function updateValue(field:string,v:string){
    setValues(x=>({...x,[field]:v}));
  }

  function buildLiveRow():Record<string,unknown>{
    const row:Record<string,unknown>={};
    metricConfig.forEach(([,field])=>{
      const timeConf=TIME_BASED_FIELDS[field];
      if(timeConf){
        const minutes=durationToMinutes(values[field]||'');
        if(minutes!=null){
          row[field]=minutesToScore(minutes,timeConf.targetMinutes);
          row[timeConf.minutesField]=minutes;
        }
      }else{
        const v=Number(values[field]);
        if(values[field]!==''&&!isNaN(v)) row[field]=v;
      }
    });
    return row;
  }
  const liveRow=buildLiveRow();

  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(!profileId||!jobTitle){setMessage('Select a team member first.');return}
    setSaving(true);setMessage('');

    const fieldValues:Record<string,unknown>={};
    let hasError=false;
    metricConfig.forEach(([,field])=>{
      const timeConf=TIME_BASED_FIELDS[field];
      if(timeConf){
        const minutes=durationToMinutes(values[field]||'');
        if(minutes==null){hasError=true;return}
        fieldValues[field]=minutesToScore(minutes,timeConf.targetMinutes);
        fieldValues[timeConf.minutesField]=minutes;
      }else{
        const v=Number(values[field]);
        if(values[field]===''||isNaN(v)){hasError=true;return}
        fieldValues[field]=v;
      }
    });
    if(hasError){
      setSaving(false);
      setMessage('Fill in every metric — use HH:MM:SS for time-based fields, and 0–100 for percentage fields.');
      return;
    }

    if(isSDA){
      const {error}=await createClient().rpc('admin_set_kpi_scores',{p_profile_id:profileId,p_score_month:`${scoreMonth}-01`,p_values:fieldValues});
      setSaving(false);
      setMessage(error?error.message:`Saved — posted to ${member?.full_name}'s ${monthLabelFull(scoreMonth)} scorecard. Edited fields are now locked to this manual value until reset.`);
      if(!error){
        await createClient().rpc('publish_admin_notification',{p_title:'KPI scorecard updated',p_message:`An administrator updated your KPI scorecard for ${monthLabelFull(scoreMonth)}.`,p_category:'kpi',p_recipient_profile_id:profileId});
        router.refresh();
      }
    }else{
      const payload:Record<string,unknown>={profile_id:profileId,score_month:`${scoreMonth}-01`,...fieldValues};
      const {error}=await createClient().from('job_kpi_scores').upsert(payload,{onConflict:'profile_id,score_month'});
      setSaving(false);
      setMessage(error?error.message:`Saved — posted to ${member?.full_name}'s ${monthLabelFull(scoreMonth)} scorecard.`);
      if(!error){
        await createClient().rpc('publish_admin_notification',{p_title:'KPI scorecard updated',p_message:`An administrator updated your KPI scorecard for ${monthLabelFull(scoreMonth)}.`,p_category:'kpi',p_recipient_profile_id:profileId});
        router.refresh();
      }
    }
  }

  async function resetField(field:string){
    if(!profileId) return;
    setResettingField(field);
    const {error}=await createClient().rpc('admin_reset_kpi_override',{p_profile_id:profileId,p_score_month:`${scoreMonth}-01`,p_field:field});
    setResettingField(null);
    setMessage(error?error.message:`${field.replace(/_/g,' ')} reset — now auto-syncing from real activity again.`);
    if(!error){
      setOverrides(o=>{const n=new Set(o);n.delete(field);return n});
      await createClient().rpc('publish_admin_notification',{p_title:'KPI auto-sync restored',p_message:`An administrator reset ${field.replace(/_/g,' ')} for your ${monthLabelFull(scoreMonth)} KPI scorecard.`,p_category:'kpi',p_recipient_profile_id:profileId});
      router.refresh();
    }
  }

  return <div className="content">
    <section className="panel">
      <div className="panel-head">
        <div><h3>Import KPI data</h3><p>Fields automatically switch to match the selected agent's job title, and post straight to their KPI scorecard with the 1–5 rating scale applied.</p></div>
      </div>
      {!admin?<p className="empty">Your role has view-only access. Contact an administrator to import KPI data.</p>:
  <form onSubmit={submit} style={{display:'grid',gap:20}}>
        <div className="import-kpi-select-row">
          <label className="field-label" style={{flex:'1 1 260px'}}>Team member
            <select value={profileId} onChange={e=>{setProfileId(e.target.value)}} required>
              <option value="">Select team member</option>
              {members.map(m=><option key={m.id} value={m.id}>{m.full_name} — {m.job_title}</option>)}
            </select>
          </label>
          <label className="field-label" style={{flex:'0 0 180px'}}>Reporting month
            <input type="month" value={scoreMonth} onChange={e=>setScoreMonth(e.target.value)} required/>
          </label>
        </div>

        {isSDA&&<p className="form-hint" style={{margin:0}}>Reliability, Knowledge check, Ticket compliance, Communication QA, and First response normally auto-sync from real activity. Editing a field here overrides it with your manual value — it stays locked to that value (won&apos;t be overwritten by new tickets, QA reviews, etc.) until you click &quot;Reset to auto-sync.&quot;</p>}

        {loading&&<p className="form-hint">Loading current values…</p>}

        {jobTitle&&<div>
          {metricConfig.map(([label,field,weight])=>{
            const timeConf=TIME_BASED_FIELDS[field];
            const rating=getMetricRating(jobTitle,field,liveRow);
            const isOverridden=overrides.has(field);
            return <div key={field} className="import-kpi-row">
              <div className="import-kpi-label">
                <b>{label}</b><small>{weight}</small>
                {isOverridden&&<small style={{color:'#c15a25',display:'block',marginTop:2}}>Manually overridden</small>}
              </div>
              {timeConf
                ? <input type="text" placeholder="HH:MM:SS" pattern="^\d{1,2}:[0-5]\d:[0-5]\d$" title="e.g. 00:05:00" value={values[field]||''} onChange={e=>updateValue(field,e.target.value)} required/>
                : <input type="number" min="0" max="100" step="0.01" placeholder="0–100" value={values[field]||''} onChange={e=>updateValue(field,e.target.value)} required/>}
              <div style={{display:'flex',gap:8,alignItems:'center'}}>
                <span className={`import-kpi-rating ${rating?'r'+rating.rating:'empty'}`}>
                  {rating?<><b>{rating.rating}</b>{' — '+rating.label}</>:'Enter a value to see rating'}
                </span>
                {isSDA&&isOverridden&&<button type="button" className="small-button" disabled={resettingField===field} onClick={()=>resetField(field)}>{resettingField===field?'Resetting…':'Reset to auto-sync'}</button>}
              </div>
            </div>
          })}
        </div>}

        {jobTitle&&<button className="primary compact import-kpi-save" disabled={saving}>{saving?'Saving…':'Save & post to scorecard'}</button>}
      </form>}
      {message&&<p className="form-message">{message}</p>}
    </section>
  </div>
}
function KpiForm({admin,user,members,tab}:{admin:boolean;user:Profile;members:Exclude<Profile,null>[];tab:string}){const router=useRouter();const [message,setMessage]=useState('');async function add(e:FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget);const n=(x:string)=>Number(f.get(x)||0);const {error}=await createClient().from('kpi_scores').upsert({profile_id:f.get('profile_id'),score_month:`${f.get('score_month')}-01`,reliability:n('reliability'),knowledge_check:n('knowledge_check'),ticket_compliance:n('ticket_compliance'),communication_qa:n('communication_qa'),mttr:n('mttr'),first_response_time:n('first_response_time')},{onConflict:'profile_id,score_month'});setMessage(error?error.message:'KPI scorecard saved.');if(!error){e.currentTarget.reset();router.refresh()}}return <div className="content"><section className="panel"><div className="panel-head"><div><h3>{tab}</h3><p>{admin?'Add or update the monthly KPI scorecard for a team member.':'Your KPI results are displayed in the Overview page.'}</p></div></div>{admin?<form className="entry-form score-form" onSubmit={add}><select name="profile_id" required><option value="">Team member</option>{members.map(m=><option key={m.id} value={m.id}>{m.full_name}</option>)}</select><input type="month" name="score_month" required/><input type="number" min="0" max="100" name="reliability" placeholder="Reliability %" required/><input type="number" min="0" max="100" name="knowledge_check" placeholder="Knowledge %" required/><input type="number" min="0" max="100" name="ticket_compliance" placeholder="Ticket compliance %" required/><input type="number" min="0" max="100" name="communication_qa" placeholder="Communication QA %" required/><input type="number" min="0" max="100" name="mttr" placeholder="MTTR %" required/><input type="number" min="0" max="100" name="first_response_time" placeholder="First response %" required/><button className="primary compact">Save KPI scorecard</button></form>:<p className="empty">Your role has view-only access. Contact an administrator to update your KPI records.</p>}{message&&<p className="form-message">{message}</p>}</section></div>}
function Card({title,value,note,tone}:{title:string;value:string;note:string;tone:string}){return <article className={`stat-card ${tone}`}><p>{title}</p><h3>{value}</h3><small>{note}</small></article>}
