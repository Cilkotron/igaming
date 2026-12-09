import type { MigrationBuilder } from 'node-pg-migrate';

/**
 * Initial schema: wallets, transactions, ledger_entries.
 *
 * Design notes (see README for the full rationale):
 * - Amounts are BIGINT cents. NEVER floats.
 * - wallets.balance_cents is a cached projection; ledger_entries is the
 *   source of truth. The invariant balance_cents == SUM(ledger.amount_cents)
 *   is maintained by updating both in the same DB transaction.
 * - ledger_entries is append-only: a trigger rejects UPDATE and DELETE.
 *   Corrections are compensating entries, never edits.
 */
export function up(pgm: MigrationBuilder): void {
    pgm.createTable('wallets', {
        id: { type: 'bigserial', primaryKey: true },
        player_id: { type: 'text', notNull: true, unique: true },
        currency: { type: 'char(3)', notNull: true, default: pgm.func("'EUR'") },
        balance_cents: { type: 'bigint', notNull: true, default: 0 },
        created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
        updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    });
    pgm.addConstraint('wallets', 'wallets_balance_non_negative', {
        check: 'balance_cents >= 0',
    });
    pgm.addConstraint('wallets', 'wallets_currency_eur', {
        check: "currency = 'EUR'",
    });

    pgm.createTable('transactions', {
        id: { type: 'bigserial', primaryKey: true },
        wallet_id: { type: 'bigint', notNull: true },
        type: { type: 'text', notNull: true },
        amount_cents: { type: 'bigint', notNull: true },
        status: { type: 'text', notNull: true },
        provider: { type: 'text' },
        provider_tx_id: { type: 'text' },
        idempotency_key: { type: 'text' },
        request_hash: { type: 'text' },
        created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    });
    pgm.addConstraint('transactions', 'transactions_type_check', {
        check: "type IN ('deposit', 'withdrawal')",
    });
    pgm.addConstraint('transactions', 'transactions_status_check', {
        check: "status IN ('pending', 'succeeded', 'failed')",
    });
    pgm.addConstraint('transactions', 'transactions_amount_positive', {
        check: 'amount_cents > 0',
    });
    // provider and provider_tx_id are a pair: both set or both NULL.
    pgm.addConstraint('transactions', 'transactions_provider_pair_check', {
        check: '(provider IS NULL) = (provider_tx_id IS NULL)',
    });
    // Type-specific required fields, enforced by the DB so no code path can
    // write a deposit without provider identity or a withdrawal without
    // its idempotency pair.
    pgm.addConstraint('transactions', 'transactions_deposit_fields_check', {
        check: "type <> 'deposit' OR (provider IS NOT NULL AND provider_tx_id IS NOT NULL)",
    });
    pgm.addConstraint('transactions', 'transactions_withdrawal_fields_check', {
        check: "type <> 'withdrawal' OR (idempotency_key IS NOT NULL AND request_hash IS NOT NULL)",
    });
    // Idempotency for provider webhooks: a provider_tx_id may only be credited once.
    // NULL provider_tx_id values never conflict (Postgres treats NULLs as distinct),
    // so rows without a provider id are unaffected.
    pgm.addConstraint('transactions', 'transactions_provider_tx_unique', {
        unique: ['provider', 'provider_tx_id'],
    });
    // Idempotency for client withdrawals: one result per (wallet, idempotency key).
    pgm.addConstraint('transactions', 'transactions_idempotency_key_unique', {
        unique: ['wallet_id', 'idempotency_key'],
    });
    pgm.addConstraint('transactions', 'transactions_wallet_id_fkey', {
        foreignKeys: [
            {
                columns: 'wallet_id',
                references: 'wallets',
                onDelete: 'RESTRICT',
            },
        ],
    });
    // Cursor pagination reads (wallet_id, id DESC); created_at/id composite
    // supports ordering and range scans on the history endpoint.
    pgm.createIndex('transactions', ['wallet_id', 'created_at', 'id']);

    pgm.createTable('ledger_entries', {
        id: { type: 'bigserial', primaryKey: true },
        wallet_id: { type: 'bigint', notNull: true },
        // NOT NULL: every ledger entry is produced by a transaction —
        // there is no code path that writes an unexplained balance change.
        transaction_id: { type: 'bigint', notNull: true },
        amount_cents: { type: 'bigint', notNull: true },
        balance_after_cents: { type: 'bigint', notNull: true },
        created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    });
    pgm.addConstraint('ledger_entries', 'ledger_entries_wallet_id_fkey', {
        foreignKeys: [
            {
                columns: 'wallet_id',
                references: 'wallets',
                onDelete: 'RESTRICT',
            },
        ],
    });
    pgm.addConstraint('ledger_entries', 'ledger_entries_transaction_id_fkey', {
        foreignKeys: [
            {
                columns: 'transaction_id',
                references: 'transactions',
                onDelete: 'RESTRICT',
            },
        ],
    });
    pgm.createIndex('ledger_entries', ['wallet_id', 'id']);

    // Append-only enforcement. UPDATE and DELETE are rejected at the DB level so
    // no application bug (or rogue query) can rewrite history. Corrections must be
    // new compensating entries. TRUNCATE is intentionally not blocked: it is a
    // maintenance operation and is what the test suite uses to reset state.
    pgm.sql(`
    CREATE OR REPLACE FUNCTION reject_ledger_mutation() RETURNS trigger AS $$
    BEGIN
      RAISE EXCEPTION 'ledger_entries is append-only: % is not allowed', TG_OP;
    END;
    $$ LANGUAGE plpgsql;
  `);
    pgm.sql(`
    CREATE TRIGGER ledger_entries_append_only
    BEFORE UPDATE OR DELETE ON ledger_entries
    FOR EACH ROW EXECUTE FUNCTION reject_ledger_mutation();
  `);

    // updated_at must change on EVERY wallet update, including balance
    // writes — enforced by trigger so no code path can forget it.
    pgm.sql(`
    CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
    BEGIN
      NEW.updated_at = now();
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
  `);
    pgm.sql(`
    CREATE TRIGGER wallets_set_updated_at
    BEFORE UPDATE ON wallets
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
  `);
}

export function down(pgm: MigrationBuilder): void {
    pgm.sql('DROP TRIGGER IF EXISTS wallets_set_updated_at ON wallets');
    pgm.sql('DROP FUNCTION IF EXISTS set_updated_at');
    pgm.sql('DROP TRIGGER IF EXISTS ledger_entries_append_only ON ledger_entries');
    pgm.sql('DROP FUNCTION IF EXISTS reject_ledger_mutation');
    pgm.dropTable('ledger_entries');
    pgm.dropTable('transactions');
    pgm.dropTable('wallets');
}
