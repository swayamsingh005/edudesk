# Reproducing the verification

Five layers. The first two need only PostgreSQL. The rest add a REST API, the
running application, and a browser — each skips itself with a message if its
prerequisites are missing.

```bash
npm run verify:all
```

What that produced is in [TEST_RESULTS.md](TEST_RESULTS.md).

---

## Layers 1 and 2 — migrations and SQL suites

**Needs:** PostgreSQL 16 and `npm install`. No Supabase project.

The migrations depend on pieces of Supabase that do not exist on a plain
PostgreSQL cluster: `auth.users`, `auth.uid()`, and the `anon`,
`authenticated` and `service_role` roles. `supabase/local/00_auth_shim.sql`
recreates exactly those, including `service_role`'s `BYPASSRLS`, so the tests run
the **production migrations and production policies unmodified**. The shim is not
a migration and never runs against Supabase.

### Start a cluster

Any PostgreSQL 16 will do. On a machine with the server installed but no running
cluster:

```bash
sudo useradd -m postgres 2>/dev/null; sudo mkdir -p /var/lib/pgtest
sudo chown postgres:postgres /var/lib/pgtest
sudo -u postgres /usr/lib/postgresql/16/bin/initdb -U postgres -A trust -D /var/lib/pgtest/data
sudo -u postgres /usr/lib/postgresql/16/bin/pg_ctl -D /var/lib/pgtest/data \
  -o "-p 5433 -k /tmp" -l /var/lib/pgtest/pg.log start
```

`initdb` refuses to run as root, which is why it runs as `postgres`.

### Run

```bash
export PGHOST=/tmp PGPORT=5433 PGUSER=postgres
npm test
```

`tests/global-setup.ts` drops and recreates `edudesk_test`, applies the shim and
all 15 migrations in order, then runs the Phase 1 flow as the real actors through
the real RPCs to produce `tests/fixtures/seed.json`. Each test then works inside
a transaction that rolls back, so the suites do not disturb each other.

To rebuild the database alone:

```bash
npm run db:reset
```

---

## Layer 3 — REST API

**Needs:** layers 1–2, plus the PostgREST binary.

Supabase's data API *is* PostgREST. Running the real thing locally means the
application's own query chains are exercised over HTTP with signed JWTs, through
the same policies.

```bash
# one static binary: https://github.com/PostgREST/postgrest/releases
export POSTGREST_BIN=/path/to/postgrest
bash scripts/start-postgrest.sh        # listens on :3101
```

Then, in another shell:

```bash
npm run verify:api
```

`scripts/db-reset.sh` sends `NOTIFY pgrst, 'reload schema'` after applying
migrations, so a running PostgREST picks up schema changes without a restart.

Without PostgREST, `npm test` still runs — the REST suite reports that it skipped
and why.

---

## Layers 4 and 5 — the application and a browser

**Needs:** layers 1–3, plus the local auth stand-in and the app running.

### The stand-in

Supabase's API is PostgREST at `/rest/v1` and GoTrue at `/auth/v1`. PostgREST is
running from layer 3; `scripts/mock-supabase.mjs` supplies the handful of auth
endpoints `@supabase/ssr` calls and proxies everything else to it.

> **It accepts any password for a known test account, and must never be
> deployed.** It exists so the interface can be driven without a hosted Supabase
> project. Nothing under `src/` imports it.

```bash
npm run supabase:local     # listens on :3200 and prints the two env values
```

It prints an anon key — a long-lived JWT with `role: anon`, exactly as Supabase
issues one.

### Build and start the app

```bash
export NEXT_PUBLIC_SUPABASE_URL=http://localhost:3200
export NEXT_PUBLIC_SUPABASE_ANON_KEY=<the key printed above>
export NEXT_PUBLIC_APP_URL=http://localhost:3100
npm run build
npx next start -p 3100
```

### Run the two suites

```bash
npm run verify:ui      # 110 checks: every page, as every role, over HTTP
npm run verify:flow    # 50 checks: the flow clicked through in Chrome
```

`verify:flow` needs a Chrome or Chromium binary and uses `playwright-core`
without downloading one. Point it at yours if it is not on `PATH`:

```bash
CHROME_PATH=/usr/bin/google-chrome npm run verify:flow
```

---

## Notes on the harness

**The browser suite writes real data.** It cannot wrap its work in a
transaction, so it names what it creates with a timestamp and leaves the fixture
counts as it found them. It is safe to re-run, and it is state-agnostic about the
seeded examination: it exercises both publish and reopen from whichever state it
finds.

**The REST suite also commits**, and cleans up in `afterAll` — otherwise the
exact counts the SQL suites assert would drift depending on which file ran first.

**Run order does not matter.** The SQL suites roll back; the other two restore
what they touch.

**If a REST test suddenly fails with `PGRST202`**, PostgREST is holding a stale
schema cache — reset the database again, or restart it.

---

## Minimum to check the security claims

If you only want to confirm the isolation claims and nothing else:

```bash
export PGHOST=/tmp PGPORT=5433 PGUSER=postgres
npm run test:security
```

78 tests, no Supabase, no browser, no network. Every one is a statement sent to
PostgreSQL as a specific role with a specific JWT — a pass means the database
itself refused the request.
