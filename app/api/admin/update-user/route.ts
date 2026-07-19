import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';

const VALID_ROLES = ['admin', 'standard'];

export async function POST(request: NextRequest) {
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
    return NextResponse.json({ error: 'Server is missing SUPABASE_SERVICE_ROLE_KEY.' }, { status: 500 });
  }

  let body: { userId?: string; role?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const userId = body.userId;
  if (!userId) return NextResponse.json({ error: 'Missing userId.' }, { status: 400 });
  if (body.role && !VALID_ROLES.includes(body.role)) {
    return NextResponse.json({ error: 'Invalid role.' }, { status: 400 });
  }
  if (body.password && body.password.length < 6) {
    return NextResponse.json({ error: 'Password must be at least 6 characters.' }, { status: 400 });
  }
  if (!body.role && !body.password) {
    return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 });
  }
  // Prevent an admin from locking themselves out.
  if (body.role && userId === user.id) {
    return NextResponse.json({ error: 'You cannot change your own role.' }, { status: 400 });
  }

  const admin = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );

  if (body.password) {
    const { error } = await admin.auth.admin.updateUserById(userId, { password: body.password });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  }
  if (body.role) {
    const { error } = await admin.from('profiles').update({ role: body.role }).eq('id', userId);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ success: true });
}
