/**
 * Vitest global setup: rebuild the database from the migrations, then
 * run the Phase 1 flow as the real actors to produce the fixtures.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { seed } from './seed';
import { closePool } from './harness';

export default async function setup(): Promise<void> {
  const root = join(__dirname, '..');
  process.stdout.write('\nRebuilding edudesk_test from supabase/migrations …\n');
  execFileSync('bash', [join(root, 'scripts', 'db-reset.sh')], {
    stdio: 'inherit',
    env: { ...process.env, PGHOST: process.env.PGHOST ?? '/tmp', PGPORT: process.env.PGPORT ?? '5433' },
  });

  process.stdout.write('Seeding Institute A and Institute B through the real RPCs …\n');
  const f = await seed();
  process.stdout.write(
    `Seeded ${f.a.code} (${f.a.slug}) and ${f.b.code} (${f.b.slug})\n\n`,
  );
  await closePool();
}
