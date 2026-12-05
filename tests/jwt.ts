import { createHmac } from 'node:crypto';

/**
 * Mints the same HS256 JWT shape Supabase issues, so the local
 * PostgREST instance resolves auth.uid() and the request role exactly as
 * the hosted API does. Used only by the REST verification suite.
 */
const SECRET =
  process.env.EDUDESK_TEST_JWT_SECRET ??
  'edudesk-local-verification-secret-at-least-32-chars';

function b64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function mintToken(claims: {
  sub?: string;
  role: 'anon' | 'authenticated' | 'service_role';
  email?: string | null;
}): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payload = b64url(
    JSON.stringify({
      ...(claims.sub ? { sub: claims.sub } : {}),
      role: claims.role,
      ...(claims.email ? { email: claims.email } : {}),
      iat: now,
      exp: now + 3600,
    }),
  );
  const signature = b64url(
    createHmac('sha256', SECRET).update(`${header}.${payload}`).digest(),
  );
  return `${header}.${payload}.${signature}`;
}
