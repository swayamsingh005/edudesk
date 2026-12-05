/** The single shape every server action returns, so one form component
 *  can render success and failure for all of them. */
export interface ActionState {
  status: 'idle' | 'ok' | 'error';
  message?: string;
  /** Extra payload a form may want to show, e.g. a generated invite link. */
  detail?: string;
}

export const idle: ActionState = { status: 'idle' };

export function ok(message: string, detail?: string): ActionState {
  return { status: 'ok', message, detail };
}

export function fail(message: string): ActionState {
  return { status: 'error', message };
}

/**
 * Turns a PostgREST / PostgreSQL error into something a coaching-centre
 * administrator can act on. The database's own messages are written for
 * exactly this purpose, so they are passed through when they are
 * intelligible, and translated when they are not.
 */
export function describeError(error: unknown): string {
  const e = error as { code?: string; message?: string; details?: string } | null;
  const code = e?.code;
  const raw = e?.message ?? 'Something went wrong.';

  switch (code) {
    case '23505':
      return 'That record already exists. Check for a duplicate name, roll number or receipt number.';
    case '23503':
      return 'That link is not allowed: the two records belong to different institutes.';
    case '42501':
      return 'You do not have permission to do that.';
    case 'PGRST301':
    case '401':
      return 'Your session has expired. Sign in again.';
    default:
      // Messages raised by EduDesk's own functions are already written
      // for the reader; strip only PostgreSQL's context noise.
      return raw.replace(/^ERROR:\s*/i, '').split('\nCONTEXT')[0];
  }
}
