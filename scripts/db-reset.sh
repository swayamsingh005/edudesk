#!/usr/bin/env bash
# Rebuild the local test database: drop, create, apply the auth shim,
# then apply every migration in order. Used by `npm run test:security`.
set -euo pipefail

PGHOST="${PGHOST:-/tmp}"
PGPORT="${PGPORT:-5433}"
PGUSER="${PGUSER:-postgres}"
DB="${EDUDESK_TEST_DB:-edudesk_test}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

export PGHOST PGPORT PGUSER
# Keep output to warnings and errors: idempotent DROP ... IF EXISTS in the
# migrations is expected to say "does not exist, skipping" on a fresh database.
export PGOPTIONS='--client-min-messages=warning'

psql -q -d postgres -v ON_ERROR_STOP=1 -c "drop database if exists ${DB} with (force);" >/dev/null
psql -q -d postgres -v ON_ERROR_STOP=1 -c "create database ${DB};" >/dev/null

psql -q -d "${DB}" -v ON_ERROR_STOP=1 -f "${ROOT}/supabase/local/00_auth_shim.sql" >/dev/null

for f in "${ROOT}"/supabase/migrations/*.sql; do
  printf '  applying %s\n' "$(basename "$f")"
  psql -q -d "${DB}" -v ON_ERROR_STOP=1 -f "$f" >/dev/null
done

# If a local PostgREST is attached to this database, its schema cache is
# now stale. PostgREST reloads on this notification, so the REST
# verification suite does not need a restart after every reset.
psql -q -d "${DB}" -v ON_ERROR_STOP=1 -c "notify pgrst, 'reload schema';" >/dev/null 2>&1 || true

echo "database ${DB} ready"
