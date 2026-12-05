/**
 * EduDesk test harness.
 *
 * Connects to the local PostgreSQL cluster and issues statements as a
 * specific Supabase role with a specific JWT, by setting the same
 * session settings PostgREST sets on Supabase:
 *
 *     SET LOCAL role = 'authenticated'
 *     SET LOCAL request.jwt.claims = '{"sub":"<user id>","role":"authenticated"}'
 *
 * Every query therefore runs through the real RLS policies from the
 * migrations. Nothing here mocks or stubs authorisation.
 */
import { Pool, type PoolClient } from 'pg';

export const DB = process.env.EDUDESK_TEST_DB ?? 'edudesk_test';

export const pool = new Pool({
  host: process.env.PGHOST ?? '/tmp',
  port: Number(process.env.PGPORT ?? 5433),
  user: process.env.PGUSER ?? 'postgres',
  database: DB,
  max: 8,
});

export type Role = 'anon' | 'authenticated' | 'service_role';

export interface Actor {
  /** auth.users.id, or null for an unauthenticated visitor */
  id: string | null;
  email?: string;
  role: Role;
  label: string;
}

export const anonVisitor: Actor = { id: null, role: 'anon', label: 'anonymous visitor' };

/** Run a callback inside a transaction impersonating `actor`, then roll back. */
export async function as<T>(actor: Actor, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const claims = actor.id
      ? JSON.stringify({ sub: actor.id, role: actor.role, email: actor.email ?? null })
      : JSON.stringify({ role: 'anon' });
    await client.query(`set local role ${actor.role}`);
    await client.query('select set_config($1, $2, true)', ['request.jwt.claims', claims]);
    return await fn(client);
  } finally {
    // Always roll back: a test never leaves state behind for the next one.
    await client.query('rollback').catch(() => {});
    client.release();
  }
}

/** Same as `as`, but commits. Used by the seed and the end-to-end flow. */
export async function asCommitted<T>(actor: Actor, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    const claims = actor.id
      ? JSON.stringify({ sub: actor.id, role: actor.role, email: actor.email ?? null })
      : JSON.stringify({ role: 'anon' });
    await client.query('begin');
    await client.query(`set local role ${actor.role}`);
    await client.query('select set_config($1, $2, true)', ['request.jwt.claims', claims]);
    const out = await fn(client);
    await client.query('commit');
    return out;
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Switch the current transaction to another actor's identity, the way a
 * second HTTP request with a different JWT would. Used to observe one
 * role's view of state another role just created, without committing.
 */
export async function switchTo(c: PoolClient, actor: Actor): Promise<void> {
  await c.query(`set local role ${actor.role}`);
  await c.query('select set_config($1, $2, true)', [
    'request.jwt.claims',
    actor.id
      ? JSON.stringify({ sub: actor.id, role: actor.role, email: actor.email ?? null })
      : JSON.stringify({ role: 'anon' }),
  ]);
}

/**
 * Drop back to the owning database role inside the current transaction.
 * This stands in for out-of-band administration — the passage of time,
 * a Supabase Auth signup — not for anything the application can do.
 */
export async function elevate(c: PoolClient): Promise<void> {
  await c.query('reset role');
}

/** Privileged connection for seeding only — mirrors the service-role key. */
export async function asAdmin<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

export interface AttemptResult {
  ok: boolean;
  rows: Record<string, unknown>[];
  rowCount: number;
  error?: string;
  code?: string;
}

/**
 * Run a statement and report what happened rather than throwing, so a
 * test can assert on *either* an error or an empty result — the two ways
 * RLS denies access (write attempts raise; read attempts return nothing).
 */
export async function attempt(
  actor: Actor,
  sql: string,
  params: unknown[] = [],
): Promise<AttemptResult> {
  return as(actor, async (c) => {
    try {
      const r = await c.query(sql, params);
      return { ok: true, rows: r.rows as Record<string, unknown>[], rowCount: r.rowCount ?? 0 };
    } catch (e) {
      const err = e as { message?: string; code?: string };
      return { ok: false, rows: [], rowCount: 0, error: err.message, code: err.code };
    }
  });
}

/** True when the attempt returned no rows AND no error (a silent RLS read denial). */
export function deniedByEmptyResult(r: AttemptResult): boolean {
  return r.ok && r.rowCount === 0;
}

/** True when access was refused in any manner: error raised, or nothing visible. */
export function wasDenied(r: AttemptResult): boolean {
  return !r.ok || r.rowCount === 0;
}

export async function closePool(): Promise<void> {
  await pool.end();
}
