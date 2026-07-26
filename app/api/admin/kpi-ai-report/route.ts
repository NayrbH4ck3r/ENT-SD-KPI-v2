import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';

export async function POST(request: NextRequest) {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not authenticated.' }, { status: 401 });

  const { data: callerProfile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  if (callerProfile?.role !== 'admin') return NextResponse.json({ error: 'Admin access required.' }, { status: 403 });

  if (!process.env.GROQ_API_KEY) {
    return NextResponse.json(
      { error: 'Server is missing GROQ_API_KEY. Add it to your environment variables (Vercel/​.env.local) and redeploy.' },
      { status: 500 }
    );
  }

  let body: { month?: string; summary?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
  if (!body.month || !body.summary) {
    return NextResponse.json({ error: 'Missing month or summary data.' }, { status: 400 });
  }

  const prompt = `You are preparing a concise management committee (mancom) performance report for a ServiceDesk KPI monitoring system, for reporting month: ${body.month}.

Below is the raw KPI scorecard data for every team member, grouped by job title. Each line already includes the actual value, weight, 1-5 rating, and computed KPI score/grade — do not recompute or invent any numbers, only reference what is given:

${body.summary}

Write a clear, professional mancom report with these exact sections, in plain text (no markdown symbols like # or **):
1. EXECUTIVE SUMMARY (2-3 sentences)
2. TOP PERFORMERS (up to 3 per job title, with their KPI grade)
3. NEEDS COACHING / AT RISK (anyone with KPI grade 4 or 5, or "No Data" — name the specific metric dragging them down)
4. TRENDS & OBSERVATIONS PER JOB TITLE
5. RECOMMENDATIONS FOR NEXT MONTH

Stay strictly grounded in the data provided.`;

  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`
      },
      body: JSON.stringify({
        // Check your Groq console for the model IDs currently available on your
        // account — Groq's lineup changes; swap this if it's been renamed/retired.
        model: 'llama-3.3-70b-versatile',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.4,
        max_tokens: 2000
      })
    });
    const data = await res.json();
    if (!res.ok) {
      return NextResponse.json({ error: data?.error?.message || 'Groq request failed.' }, { status: 502 });
    }
    const report = data?.choices?.[0]?.message?.content || 'No report generated.';
    return NextResponse.json({ report });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Groq request failed.' }, { status: 500 });
  }
}
