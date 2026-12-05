#!/usr/bin/env bash
# One command that runs every layer of verification, in order, from a
# freshly built database:
#
#   1. migrations apply cleanly to an empty PostgreSQL 16 database
#   2. SQL suites — the Phase 1 flow and the mandatory security scenarios
#   3. REST suite — the application's own queries over PostgREST with JWTs
#   4. page suite — every page rendered as every role, over HTTP
#   5. browser suite — the flow clicked through in Chrome
#
# Prerequisites are described in docs/VERIFY.md. Layers 3 to 5 skip
# themselves, loudly, when their prerequisites are missing; layers 1 and 2
# need only PostgreSQL.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT}"

export PGHOST="${PGHOST:-/tmp}"
export PGPORT="${PGPORT:-5433}"
export PGUSER="${PGUSER:-postgres}"
APP="${EDUDESK_APP_URL:-http://localhost:3100}"
REST="${EDUDESK_TEST_REST_URL:-http://localhost:3101}"

fail=0
step() { printf '\n=== %s ===\n' "$1"; }
note() { printf '  %s\n' "$1"; }

step "1 & 2. Migrations and SQL suites"
if ! npx vitest run; then fail=1; fi

step "3. REST API"
if curl -fsS -o /dev/null --max-time 3 "${REST}/" 2>/dev/null; then
  note "PostgREST reachable at ${REST}"
else
  note "skipped: no PostgREST at ${REST} (scripts/start-postgrest.sh)"
fi

step "4. Pages, as every role"
if curl -fsS -o /dev/null --max-time 3 "${APP}/" 2>/dev/null; then
  if ! node scripts/verify-ui.mjs; then fail=1; fi
else
  note "skipped: no application at ${APP}"
  note "run: npm run build && npm start   (see docs/VERIFY.md)"
fi

step "5. The flow, in a browser"
CHROME="${CHROME_PATH:-$(command -v google-chrome || command -v chromium || true)}"
if [[ -n "${CHROME}" ]] && curl -fsS -o /dev/null --max-time 3 "${APP}/" 2>/dev/null; then
  if ! CHROME_PATH="${CHROME}" node scripts/verify-flow.mjs; then fail=1; fi
else
  note "skipped: needs a Chrome binary and the application running"
fi

printf '\n'
if [[ "${fail}" -eq 0 ]]; then
  printf 'All verification layers that ran reported success.\n'
else
  printf 'At least one verification layer failed.\n'
fi
exit "${fail}"
