/**
 * Sends the invitation emails EduDesk needs: one owner, teacher or
 * parent invited, one email, with the single-use link inside.
 *
 * Uses Resend (https://resend.com) over a plain fetch call — no SDK,
 * no dependency, just an API key. Resend's free tier (3,000 emails a
 * month, 100 a day) comfortably covers a handful of institutes.
 *
 * Deliberately never throws. A missing RESEND_API_KEY, a bad key or a
 * Resend outage must not block creating the invitation itself — the
 * link still exists and is still shown in the dashboard either way.
 * Callers check the returned `ok` and adjust their own success message
 * (sent vs. "copy this link yourself") rather than failing the action.
 */

const RESEND_API = 'https://api.resend.com/emails';

// Resend's own shared test sender — works immediately, no domain setup
// or verification needed, but Resend restricts it to only deliver to
// the Resend account's own email address. Once a domain is verified in
// Resend, set EMAIL_FROM (e.g. "EduDesk <noreply@yourdomain.com>") and
// every invitation goes out from that address instead, to any
// recipient. No code change needed for that switch.
const FROM = process.env.EMAIL_FROM || 'EduDesk <onboarding@resend.dev>';

export interface InvitationEmailInput {
  to: string;
  role: 'owner' | 'teacher' | 'parent';
  instituteName: string | null;
  link: string;
  expiresInDays: number;
}

export interface SendResult {
  ok: boolean;
  /** Present only when ok is false — never shown to the end user, for
   *  the founder/owner's own troubleshooting if emails stop arriving. */
  error?: string;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const ROLE_LABEL: Record<InvitationEmailInput['role'], string> = {
  owner: 'as an institute owner',
  teacher: 'as a teacher',
  parent: 'as a parent',
};

export async function sendInvitationEmail(input: InvitationEmailInput): Promise<SendResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, error: 'RESEND_API_KEY is not set' };

  const institute = input.instituteName ? escapeHtml(input.instituteName) : null;
  const subject = institute
    ? `You're invited to ${institute} on EduDesk`
    : "You're invited to EduDesk";

  const html = `
<div style="font-family: -apple-system, 'Segoe UI', sans-serif; max-width: 480px; margin: 0 auto; color: #111827;">
  <h2 style="margin: 0 0 4px; font-size: 20px;">${institute ? `Join ${institute} on EduDesk` : "You're invited to EduDesk"}</h2>
  <p style="color: #374151; line-height: 1.5;">
    You've been invited ${ROLE_LABEL[input.role]}${institute ? ` at ${institute}` : ''}.
    Click the button below to set your password and sign in.
  </p>
  <p style="margin: 24px 0;">
    <a href="${input.link}"
       style="display: inline-block; background: #1e3a8a; color: #ffffff; padding: 11px 20px;
              border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 14px;">
      Accept invitation
    </a>
  </p>
  <p style="font-size: 12.5px; color: #6b7280; line-height: 1.5;">
    This link is single-use and expires in ${input.expiresInDays} day${input.expiresInDays === 1 ? '' : 's'}.
    If the button above doesn't work, copy this link into your browser:<br>
    <span style="word-break: break-all;">${input.link}</span>
  </p>
</div>`.trim();

  try {
    const res = await fetch(RESEND_API, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: FROM,
        to: [input.to],
        subject,
        html,
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { ok: false, error: `Resend responded ${res.status}: ${body.slice(0, 300)}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'unknown error sending email' };
  }
}
