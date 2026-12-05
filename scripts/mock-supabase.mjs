#!/usr/bin/env node
/**
 * Local Supabase stand-in, for verifying the user interface only.
 *
 * Supabase's API is two things: PostgREST at /rest/v1 and GoTrue (auth)
 * at /auth/v1. PostgREST is a single binary that runs locally against
 * the test database; this script supplies the handful of auth endpoints
 * `@supabase/ssr` calls, and proxies everything else to PostgREST. With
 * both running, `next start` serves the real application against the
 * real schema and the real RLS policies.
 *
 * ========================= NOT FOR DEPLOYMENT =========================
 * It accepts ANY password for a known test account. It exists so that a
 * developer can see and click through the actual pages without a hosted
 * Supabase project. It is never imported by the application, and nothing
 * under src/ refers to it.
 * ======================================================================
 */
import { createServer } from 'node:http';
import { createHmac, randomUUID } from 'node:crypto';
import pg from 'pg';

const PORT = Number(process.env.MOCK_SUPABASE_PORT ?? 3200);
const REST = process.env.EDUDESK_TEST_REST_URL ?? 'http://localhost:3101';
const SECRET =
  process.env.EDUDESK_TEST_JWT_SECRET ??
  'edudesk-local-verification-secret-at-least-32-chars';

const pool = new pg.Pool({
  host: process.env.PGHOST ?? '/tmp',
  port: Number(process.env.PGPORT ?? 5433),
  user: process.env.PGUSER ?? 'postgres',
  database: process.env.EDUDESK_TEST_DB ?? 'edudesk_test',
  max: 4,
});

const b64url = (v) =>
  Buffer.from(v).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function mint(claims, ttl = 3600) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payload = b64url(JSON.stringify({ ...claims, iat: now, exp: now + ttl }));
  const sig = b64url(createHmac('sha256', SECRET).update(`${header}.${payload}`).digest());
  return `${header}.${payload}.${sig}`;
}

function decode(token) {
  try {
    const [, payload] = token.split('.');
    return JSON.parse(Buffer.from(payload, 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

function userPayload(row) {
  const iso = new Date().toISOString();
  return {
    id: row.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: row.email,
    email_confirmed_at: row.created_at ?? iso,
    phone: '',
    confirmed_at: row.created_at ?? iso,
    last_sign_in_at: iso,
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: row.raw_user_meta_data ?? {},
    identities: [],
    created_at: row.created_at ?? iso,
    updated_at: iso,
    is_anonymous: false,
  };
}

function session(row) {
  const user = userPayload(row);
  const access_token = mint({ sub: row.id, role: 'authenticated', email: row.email, aud: 'authenticated' });
  return {
    access_token,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: `mock-refresh-${row.id}`,
    user,
  };
}

function send(res, status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(text);
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return {};
  }
}

async function findUser({ email, id }) {
  const { rows } = await pool.query(
    email
      ? 'select id, email, raw_user_meta_data, created_at from auth.users where lower(email::text) = lower($1)'
      : 'select id, email, raw_user_meta_data, created_at from auth.users where id = $1',
    [email ?? id],
  );
  return rows[0] ?? null;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname;
  if (process.env.MOCK_SUPABASE_VERBOSE === '1') {
    process.stdout.write(`${req.method} ${req.url}\n`);
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    });
    return res.end();
  }

  try {
    // ---------------- auth ----------------
    if (path === '/auth/v1/token') {
      const grant = url.searchParams.get('grant_type');
      const body = await readBody(req);

      if (grant === 'refresh_token') {
        const id = String(body.refresh_token ?? '').replace('mock-refresh-', '');
        const row = await findUser({ id });
        if (!row) return send(res, 400, { error: 'invalid_grant', error_description: 'Unknown refresh token' });
        return send(res, 200, session(row));
      }

      const row = await findUser({ email: body.email });
      if (!row) {
        return send(res, 400, {
          error: 'invalid_grant',
          error_description: 'Invalid login credentials',
        });
      }
      return send(res, 200, session(row));
    }

    if (path === '/auth/v1/signup') {
      const body = await readBody(req);
      const existing = await findUser({ email: body.email });
      if (existing) {
        return send(res, 422, {
          code: 422,
          error_code: 'user_already_exists',
          msg: 'User already registered',
        });
      }
      const id = randomUUID();
      const { rows } = await pool.query(
        `insert into auth.users (id, email, raw_user_meta_data)
         values ($1, $2, $3::jsonb)
         returning id, email, raw_user_meta_data, created_at`,
        [id, body.email, JSON.stringify(body.data ?? body.options?.data ?? {})],
      );
      return send(res, 200, session(rows[0]));
    }

    if (path === '/auth/v1/user') {
      const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
      const claims = decode(token);
      if (!claims?.sub) return send(res, 401, { message: 'invalid claim: missing sub claim' });
      const row = await findUser({ id: claims.sub });
      if (!row) return send(res, 401, { message: 'user not found' });

      if (req.method === 'PUT' || req.method === 'PATCH') {
        await readBody(req); // password changes are accepted and ignored
      }
      return send(res, 200, userPayload(row));
    }

    if (path === '/auth/v1/logout') {
      res.writeHead(204, { 'Access-Control-Allow-Origin': '*' });
      return res.end();
    }

    if (path === '/auth/v1/recover' || path === '/auth/v1/resend') {
      await readBody(req);
      return send(res, 200, {});
    }

    if (path === '/auth/v1/settings') {
      return send(res, 200, { external: {}, disable_signup: false, mailer_autoconfirm: true });
    }

    // ---------------- rest (proxied to PostgREST) ----------------
    if (path.startsWith('/rest/v1')) {
      const target = `${REST}${path.replace('/rest/v1', '')}${url.search}`;
      const headers = {};
      for (const [k, v] of Object.entries(req.headers)) {
        if (['host', 'connection', 'content-length'].includes(k)) continue;
        headers[k] = Array.isArray(v) ? v.join(',') : v;
      }
      const hasBody = !['GET', 'HEAD'].includes(req.method);
      const chunks = [];
      if (hasBody) for await (const c of req) chunks.push(c);

      const upstream = await fetch(target, {
        method: req.method,
        headers,
        body: hasBody && chunks.length ? Buffer.concat(chunks) : undefined,
      });

      const text = await upstream.text();
      const out = { 'Access-Control-Allow-Origin': '*' };
      for (const key of ['content-type', 'content-range', 'content-profile']) {
        const value = upstream.headers.get(key);
        if (value) out[key] = value;
      }
      res.writeHead(upstream.status, out);
      return res.end(text);
    }

    return send(res, 404, { message: `No mock handler for ${req.method} ${path}` });
  } catch (err) {
    return send(res, 500, { message: String(err) });
  }
});

server.listen(PORT, () => {
  const anonKey = mint({ role: 'anon' }, 60 * 60 * 24 * 365);
  process.stdout.write(
    `Supabase stand-in on http://localhost:${PORT}\n` +
      `  /auth/v1  handled here (any password is accepted — local only)\n` +
      `  /rest/v1  proxied to ${REST}\n\n` +
      `NEXT_PUBLIC_SUPABASE_URL=http://localhost:${PORT}\n` +
      `NEXT_PUBLIC_SUPABASE_ANON_KEY=${anonKey}\n`,
  );
});
