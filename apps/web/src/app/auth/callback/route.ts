// The link in the confirmation email lands here with a one-time code, which becomes a session.
import { NextResponse, type NextRequest } from 'next/server';
import { supabaseServer } from '@/lib/supabase';

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  if (code) {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL('/app', request.url));
  }
  return NextResponse.redirect(new URL('/login?m=confirm_failed', request.url));
}
