# AGENTS.md — conventions for agents working on this repo

## What this project is

A wallet & ledger service for an iGaming-style platform: payment-provider
deposit webhooks, withdrawals, an append-only ledger, and reconciliation.
It is a learning/portfolio project; clarity and documented design decisions
matter more than cleverness.

## Stack (fixed — do not substitute)

-   Node.js 20+, TypeScript **strict**, Express 4
-   PostgreSQL via raw `pg` (`Pool`) and plain SQL. **No ORM.** Explicit
    transactions and `SELECT ... FOR UPDATE` must stay visible in the code.
-   Migrations: `node-pg-migrate`, TypeScript migration files in `migrations/`
-   Validation: zod. Logging: pino. Tests: Vitest + supertest
-   Tests run against a **real Postgres** — never mock the DB.

## Module boundaries

```
routes/       HTTP concerns only: parse request, validate with zod,
              call a service, map results/errors to status codes.
services/     Business logic and transaction orchestration. Owns the
              decision of WHAT to write; repositories own HOW.
repositories/ SQL only. No business rules, no HTTP types.
lib/          Cross-cutting helpers (money, hashing, retries, errors).
```

Routes must not contain SQL. Repositories must not know about HTTP.
Services may compose multiple repository calls **inside one DB transaction**
(see `withTransaction` in `src/db.ts`).

## Money rules

-   Amounts are **integer cents**. `BIGINT` in the DB, `bigint` in TypeScript.
-   **No floats for money, ever.** No `number` for amounts. JSON responses
    serialize amounts as **strings** (JSON has no bigint; strings avoid
    precision loss for values beyond `Number.MAX_SAFE_INTEGER`).
-   Currency is always `EUR`.
-   `wallets.balance_cents` is a **cached projection**. `ledger_entries` is the
    source of truth. Invariant: `balance_cents == SUM(ledger_entries.amount_cents)`
    for every wallet, maintained by writing both in the same transaction.
-   `ledger_entries` is **append-only** (DB trigger rejects UPDATE/DELETE).
    Corrections are new compensating entries, never edits.

## Transaction rules

-   **Never make HTTP/external calls while holding a DB transaction or row
    lock.** Transactions must be short: lock, read, write, commit.
-   Balance checks must happen **after** acquiring the row lock
    (`SELECT ... FOR UPDATE`) or inside an atomic conditional `UPDATE`.
    No read-then-write balance checks outside those.
-   Idempotency is enforced by **UNIQUE constraints + `ON CONFLICT`**, never by
    application-level check-then-insert.
-   Handle `40P01` (deadlock) and `40001` (serialization failure) with bounded
    retry + backoff — safe because operations are idempotent.

## Running things

```bash
docker compose up -d          # Postgres on :5432
cp .env.example .env          # then edit if needed
npm install
npm run migrate               # apply migrations (needs DATABASE_URL)
npm run dev                   # tsx watch server on :3000
npm test                      # vitest against real Postgres
npm run lint && npm run typecheck
```

Tests require `DATABASE_URL` pointing at a migrated Postgres. In CI this is
the service container; locally it is the docker-compose database.

## Writing migrations

1. Copy an existing file in `migrations/` and bump the numeric prefix.
2. Write `up`/`down` in TypeScript using the `MigrationBuilder` API, or raw
   `pgm.sql` for triggers/functions.
3. Every migration must have a working `down`.
4. Run `npm run migrate` locally before tests; CI runs it too.

## Writing tests

-   **Write tests from the spec and edge cases, not from the implementation.**
    Ask "what must be true?" before "what does the code do?".
-   Use `tests/helpers/db.ts`: `resetDb()` truncates state (TRUNCATE bypasses
    the append-only row trigger — UPDATE/DELETE are what it blocks).
-   Concurrency tests must be deterministic: use `Promise.all` on real parallel
    requests, and assert final state, not timing.
-   Money assertions use `bigint` literals (`10000n`), never floats.
