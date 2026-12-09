# Wallet & Ledger Service

A small backend service that models a player wallet for an iGaming-style
platform: deposits via payment-provider webhooks, withdrawals, an
append-only ledger, and reconciliation. Built as a learning/portfolio
project — every design decision is documented here so it can be repeated
in a technical interview.

## Stack

- Node.js 22+, TypeScript (strict), Express
- PostgreSQL via raw `pg` (`Pool`) — **no ORM**
- Migrations: `node-pg-migrate` (TypeScript migrations)
- Validation: zod · Logging: pino · Tests: Vitest + supertest
- Local dev: docker-compose Postgres · CI: GitHub Actions

## Status

This README grows phase by phase. Currently implemented:

- **Phase 1** — repo scaffold, docker-compose, CI, schema migrations,
  append-only ledger trigger, test harness.
- **Phase 2** — wallet creation (`POST /wallets`, idempotent per player),
  balance read, cursor-paginated transaction history, repository layer
  (`repositories/`), domain errors mapped to HTTP statuses.

## API

| Method | Path                                           | Description                                                                              |
| ------ | ---------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `POST` | `/wallets`                                     | Create wallet `{ "player_id": "..." }`. Idempotent: repeat calls return the same wallet. |
| `GET`  | `/wallets/:playerId`                           | Current balance. `404` if no wallet.                                                     |
| `GET`  | `/wallets/:playerId/transactions?cursor&limit` | Transaction history, newest first, cursor-paginated.                                     |

Amounts are integer cents serialized as **strings** in JSON (bigint has no
JSON representation; strings stay exact beyond `Number.MAX_SAFE_INTEGER`).

## Running locally

```bash
docker compose up -d        # Postgres 16 on localhost:5432
cp .env.example .env        # DATABASE_URL etc.
npm install
npm run migrate             # apply migrations
npm run dev                 # API on :3000 (tsx watch)
npm test                    # Vitest against the real database
```

### Against a hosted free Postgres (Supabase / Neon)

The service has no local-state assumptions. Point `DATABASE_URL` at your
hosted instance (use the **connection-pooler / transaction-mode URL** if
offered, and append `?sslmode=require` if required) and run
`npm run migrate`. Nothing else changes.

## Architecture

```
HTTP ──> routes/ ──> services/ ──> repositories/ ──> PostgreSQL (pg Pool)
         zod          tx logic       plain SQL
```

- `routes/` — HTTP only: parse, validate (zod), delegate, map errors.
- `services/` — business logic and transaction orchestration.
- `repositories/` — SQL only, no business rules.
- Every multi-write operation happens in **one DB transaction** via
  `withTransaction` (`src/db.ts`).

## Data model

```mermaid
erDiagram
    wallets ||--o{ transactions : has
    wallets ||--o{ ledger_entries : has
    transactions ||--o{ ledger_entries : produces

    wallets {
        bigint id PK
        text player_id UK "one wallet per player"
        char currency "always EUR"
        bigint balance_cents "cached projection, >= 0"
    }
    transactions {
        bigint id PK
        bigint wallet_id FK
        text type "deposit | withdrawal"
        bigint amount_cents "> 0"
        text status
        text provider
        text provider_tx_id "UNIQUE(provider, provider_tx_id)"
        text idempotency_key "UNIQUE(wallet_id, idempotency_key)"
        text request_hash
    }
    ledger_entries {
        bigint id PK
        bigint wallet_id FK
        bigint transaction_id FK
        bigint amount_cents "signed: +credit / -debit"
        bigint balance_after_cents
    }
```

### The ledger is the source of truth

`ledger_entries` is **append-only**: a database trigger rejects `UPDATE`
and `DELETE`, so history cannot be rewritten — not even by a bug in the
application. Corrections are made with new compensating entries.

`wallets.balance_cents` is a **cached projection** of
`SUM(ledger_entries.amount_cents)`, updated in the same transaction as the
ledger insert. The invariant `balance_cents == SUM(amount_cents)` is
checked by the invariant checker (Phase 5).

### Money representation

Amounts are integer cents: `BIGINT` in Postgres, `bigint` in TypeScript.
**Never floats.** JSON responses serialize amounts as strings to avoid
precision loss.

## Idempotency strategy

Idempotency is enforced by the **database, not the application**:

- **Deposits** — `UNIQUE (provider, provider_tx_id)` +
  `INSERT ... ON CONFLICT DO NOTHING`. A duplicated webhook produces no
  second ledger entry. Application-level "check if exists, then insert"
  is a race condition waiting to happen; the constraint cannot be raced.
- **Withdrawals** — `UNIQUE (wallet_id, idempotency_key)` plus a stored
  `request_hash`. Same key + same payload returns the original result;
  same key + different payload is a `409` conflict.

Because retries are always safe, deadlock/serialization retries
(`40P01`/`40001`) are bounded and simple.

## Locking strategy

Three approaches are implemented and comparable via
`WITHDRAWAL_STRATEGY`:

| Strategy                | Mechanism                                                                         | Trade-offs                                                                                                                      |
| ----------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `pessimistic` (default) | `SELECT ... FROM wallets ... FOR UPDATE`, check balance after lock, then write    | Simple, obviously correct; serializes all withdrawals on a wallet — fine at this scale                                          |
| `atomic`                | `UPDATE wallets SET balance = balance - $1 WHERE balance >= $1`, check `rowCount` | No explicit lock held during read-modify-write; still serializes on the row, but the check and decrement are a single statement |

(Optimistic concurrency via `updated_at`/version column is discussed but
not implemented — see "Known limitations".)

**Rule: no HTTP/external calls inside a DB transaction.** Transactions are
kept short: acquire lock, read, write, commit.

## Deadlock section

_(Phase 6)_

## Reconciliation

_(Phase 5)_

## Development

See `AGENTS.md` for agent/contributor conventions, module boundaries,
money rules, and how to write migrations and tests.

## Known limitations

- No authentication/authorization — `player_id` comes in the request
  (out of scope by design).
- Single currency (EUR), single wallet per player.
- Amounts above `Number.MAX_SAFE_INTEGER` cannot round-trip through JSON
  as numbers; the API emits strings.
- Optimistic-locking withdrawal variant not implemented.
