#!/usr/bin/env bash
# Run a local PostgREST over the test database, so the REST verification
# suite can issue the application's own queries against the same HTTP API
# that Supabase serves.
#
# This is a development and verification aid. It is not part of the
# deployed application: in production, Supabase provides PostgREST.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BIN="${POSTGREST_BIN:-$(command -v postgrest || true)}"
PORT="${EDUDESK_TEST_REST_PORT:-3101}"
SECRET="${EDUDESK_TEST_JWT_SECRET:-edudesk-local-verification-secret-at-least-32-chars}"
DB="${EDUDESK_TEST_DB:-edudesk_test}"
PGHOST="${PGHOST:-/tmp}"
PGPORT="${PGPORT:-5433}"
PGUSER="${PGUSER:-postgres}"

if [[ -z "${BIN}" || ! -x "${BIN}" ]]; then
  cat >&2 <<'MSG'
PostgREST was not found.

Install it (a single static binary) and either put it on PATH or set
POSTGREST_BIN:

  https://github.com/PostgREST/postgrest/releases

The REST verification suite skips itself when PostgREST is absent, so the
rest of `npm test` still runs without it.
MSG
  exit 1
fi

# PostgREST switches into these roles per request, exactly as Supabase does.
psql -h "${PGHOST}" -p "${PGPORT}" -U "${PGUSER}" -d "${DB}" -q \
  -c "grant anon, authenticated, service_role to ${PGUSER};"

CONF="$(mktemp -t edudesk-pgrst-XXXX.conf)"
cat > "${CONF}" <<EOF
db-uri = "postgres://${PGUSER}@/${DB}?host=${PGHOST}&port=${PGPORT}"
db-schemas = "public"
db-anon-role = "anon"
db-pool = 6
server-port = ${PORT}
jwt-secret = "${SECRET}"
jwt-role-claim-key = ".role"
EOF

echo "PostgREST on http://localhost:${PORT} against ${DB}"
echo "config: ${CONF}"
exec "${BIN}" "${CONF}"
