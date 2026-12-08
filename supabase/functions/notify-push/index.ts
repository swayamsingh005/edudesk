// supabase/functions/notify-push/index.ts
//
// Receives a Supabase Database Webhook payload (configured in the
// dashboard — see supabase/functions/notify-push/README.md) for three
// tables and turns each into a push notification via Expo's push API:
//
//   attendance_records  INSERT         -> that student's parent(s)
//   examinations        UPDATE         -> parents of every student in that batch, once
//                                         published_at goes from null to set
//   announcements       INSERT/UPDATE  -> parents (and/or teachers) in the
//                                         institute, once published_at is set
//
// Uses the service-role key (auto-provided to every Edge Function) to
// read across users — the one deliberate bypass of RLS in this whole
// project, scoped to exactly this read-only notification fan-out.

import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// Only needed if "enhanced push security" is turned on in the Expo
// dashboard. Leave unset otherwise — Expo's push API works without it.
const EXPO_ACCESS_TOKEN = Deno.env.get('EXPO_ACCESS_TOKEN');

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

interface WebhookPayload {
  type: 'INSERT' | 'UPDATE' | 'DELETE';
  table: string;
  schema: string;
  record: Record<string, unknown>;
  old_record: Record<string, unknown> | null;
}

interface PushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

async function tokensForUsers(userIds: string[]): Promise<string[]> {
  if (userIds.length === 0) return [];
  const { data, error } = await admin
    .from('device_push_tokens')
    .select('expo_push_token')
    .in('user_id', userIds);
  if (error) {
    console.error('tokensForUsers failed', error);
    return [];
  }
  return (data ?? []).map((r) => r.expo_push_token as string);
}

async function parentsOfStudents(studentIds: string[]): Promise<string[]> {
  if (studentIds.length === 0) return [];
  const { data, error } = await admin
    .from('parent_student_links')
    .select('parent_user_id')
    .in('student_id', studentIds);
  if (error) {
    console.error('parentsOfStudents failed', error);
    return [];
  }
  return [...new Set((data ?? []).map((r) => r.parent_user_id as string))];
}

async function parentsOfInstitute(instituteId: string, batchId?: string | null): Promise<string[]> {
  let studentIds: string[] | null = null;
  if (batchId) {
    const { data } = await admin
      .from('student_enrolments')
      .select('student_id')
      .eq('institute_id', instituteId)
      .eq('batch_id', batchId)
      .eq('is_active', true);
    studentIds = (data ?? []).map((r) => r.student_id as string);
  }

  let query = admin.from('parent_student_links').select('parent_user_id').eq('institute_id', instituteId);
  if (studentIds) query = query.in('student_id', studentIds);
  const { data, error } = await query;
  if (error) {
    console.error('parentsOfInstitute failed', error);
    return [];
  }
  return [...new Set((data ?? []).map((r) => r.parent_user_id as string))];
}

async function sendExpoPush(messages: PushMessage[]): Promise<void> {
  if (messages.length === 0) return;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (EXPO_ACCESS_TOKEN) headers.Authorization = `Bearer ${EXPO_ACCESS_TOKEN}`;

  // Expo accepts up to 100 messages per request.
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100);
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers,
      body: JSON.stringify(chunk),
    });
    if (!res.ok) {
      console.error('Expo push send failed', res.status, await res.text());
    }
  }
}

function toMessages(tokens: string[], title: string, body: string, data?: Record<string, unknown>) {
  return tokens.map((to) => ({ to, title, body, sound: 'default', data }));
}

const MARK_LABEL: Record<string, string> = {
  present: 'present',
  absent: 'absent',
  leave: 'on leave',
};

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  let payload: WebhookPayload;
  try {
    payload = await req.json();
  } catch {
    return new Response('Bad request', { status: 400 });
  }

  try {
    switch (payload.table) {
      case 'attendance_records': {
        if (payload.type !== 'INSERT') break;
        const r = payload.record;
        const studentId = r.student_id as string;
        const mark = (r.mark as string) ?? 'present';
        const parentIds = await parentsOfStudents([studentId]);
        const tokens = await tokensForUsers(parentIds);
        await sendExpoPush(
          toMessages(
            tokens,
            'Attendance updated',
            `Your child was marked ${MARK_LABEL[mark] ?? mark} today.`,
            { kind: 'attendance', student_id: studentId },
          ),
        );
        break;
      }

      case 'examinations': {
        if (payload.type !== 'UPDATE') break;
        const wasPublished = Boolean(payload.old_record?.published_at);
        const isPublished = Boolean(payload.record.published_at);
        if (wasPublished || !isPublished) break; // only the null -> set transition
        const instituteId = payload.record.institute_id as string;
        const batchId = payload.record.batch_id as string;
        const name = (payload.record.name as string) ?? 'an examination';
        const parentIds = await parentsOfInstitute(instituteId, batchId);
        const tokens = await tokensForUsers(parentIds);
        await sendExpoPush(
          toMessages(tokens, 'Results published', `Results for ${name} are now available.`, {
            kind: 'results',
            examination_id: payload.record.id,
          }),
        );
        break;
      }

      case 'announcements': {
        const wasPublished = Boolean(payload.old_record?.published_at);
        const isPublished = Boolean(payload.record.published_at);
        if (wasPublished || !isPublished) break;
        const audience = (payload.record.audience as string[]) ?? [];
        if (!audience.includes('parent')) break;
        const instituteId = payload.record.institute_id as string;
        const batchId = (payload.record.batch_id as string | null) ?? null;
        const title = (payload.record.title as string) ?? 'New notice';
        const parentIds = await parentsOfInstitute(instituteId, batchId);
        const tokens = await tokensForUsers(parentIds);
        await sendExpoPush(
          toMessages(tokens, title, 'Tap to read the full notice.', {
            kind: 'announcement',
            announcement_id: payload.record.id,
          }),
        );
        break;
      }

      default:
        break;
    }
  } catch (err) {
    console.error('notify-push failed', err);
    // Never fail the writing transaction over a notification problem —
    // Database Webhooks fire after commit, so this can only affect
    // whether the push goes out, never the data itself.
  }

  return new Response('ok', { status: 200 });
});
