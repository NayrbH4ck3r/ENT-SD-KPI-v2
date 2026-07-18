import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';

type IncomingUser = {
  full_name: string;
  job_title: 'Service Desk Agent' | 'Sr. Service Desk Agent' | 'Shift Supervisor' | 'Head';
  role: 'admin' | 'standard';
  email: string;
  password: string;
};

type RowResult = { email: string; success: boolean; error?: string };

const VALID_JOB_TITLES = ['Service Desk Agent', 'Sr. Service Desk Agent', 'Shift Supervisor', 'Head'];
const VALID_ROLES = ['admin', 'standard'];

export async function POST(request: NextRequest) {
  // 1. Only a signed-in admin may call this route.
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Not authenticated.' }, { status: 401 });
  }
  const { data: callerProfile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  if (callerProfile?.role !== 'admin') {
    return NextResponse.json({ error: 'Admin access required.' }, { status: 403 });
  }

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json(
      { error: 'Server is missing SUPABASE_SERVICE_ROLE_KEY. Add it to your environment variables (see README) and redeploy.' },
      { status: 500 }
    );
  }

  let body: { users?: IncomingUser[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const users = Array.isArray(body.users) ? body.users : [];
  if (!users.length) {
    return NextResponse.json({ error: 'No users provided.' }, { status: 400 });
  }
  if (users.length > 50) {
    return NextResponse.json({ error: 'Please add at most 50 users per submission.' }, { status: 400 });
  }

  // Service-role client: bypasses RLS and can create auth users. Never expose this key to the browser.
  const admin = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );

  const results: RowResult[] = [];

  for (const raw of users) {
    const full_name = (raw.full_name || '').trim();
    const email = (raw.email || '').trim().toLowerCase();
    const password = raw.password || '';
    const job_title = raw.job_title;
    const role = raw.role;

    if (!full_name || !email || !password || !job_title || !role) {
      results.push({ email: email || '(missing email)', success: false, error: 'Missing required field(s).' });
      continue;
    }
    if (!VALID_JOB_TITLES.includes(job_title)) {
      results.push({ email, success: false, error: 'Invalid job title.' });
      continue;
    }
    if (!VALID_ROLES.includes(role)) {
      results.push({ email, success: false, error: 'Invalid account role.' });
      continue;
    }
    if (password.length < 6) {
      results.push({ email, success: false, error: 'Password must be at least 6 characters.' });
      continue;
    }

    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true
    });

    if (createErr || !created?.user) {
      results.push({ email, success: false, error: createErr?.message || 'Failed to create auth user.' });
      continue;
    }

    const { error: profileErr } = await admin.from('profiles').insert({
      id: created.user.id,
      full_name,
      job_title,
      role
    });

    if (profileErr) {
      // Don't leave an orphaned auth user with no profile.
      await admin.auth.admin.deleteUser(created.user.id);
      results.push({ email, success: false, error: profileErr.message });
      continue;
    }

    results.push({ email, success: true });
  }

  return NextResponse.json({ results });
}
