import { NextResponse } from 'next/server';
import { supabaseServer } from '@/lib/supabase/server';

/**
 * Data export for an institute owner (section 13: data portability).
 *
 * Authorisation is not performed here: the RPC is SECURITY DEFINER and
 * begins by checking that the caller is an owner of this institute, so a
 * request for someone else's institute id returns an error from the
 * database rather than data. This route only streams the result.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ instituteId: string }> },
) {
  const { instituteId } = await params;
  const supabase = await supabaseServer();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Sign in to export your data.' }, { status: 401 });
  }

  const { data, error } = await supabase.rpc('export_institute_data', {
    p_institute: instituteId,
  });

  if (error) {
    return NextResponse.json(
      { error: 'This export is not available to your account.' },
      { status: 403 },
    );
  }

  const stamp = new Date().toISOString().slice(0, 10);
  const name =
    ((data as { institute?: { code?: string } })?.institute?.code ?? 'institute') + `-${stamp}`;

  return new NextResponse(JSON.stringify(data, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="edudesk-${name}.json"`,
      'Cache-Control': 'no-store',
    },
  });
}
