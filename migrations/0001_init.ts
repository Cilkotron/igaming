import { MigrationBuilder } from 'node-pg-migrate';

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
        check: "status IN ('pending', 'completed', 'failed')",
    });
    pgm.addConstraint('transactions', 'transactions_amount_positive', {
        check: 'amount_cents > 0',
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
    pgm.createIndex('transactions', ['wallet_id', 'created_at']);

    pgm.createTable('ledger_entries', {
        id: { type: 'bigserial', primaryKey: true },
        wallet_id: { type: 'bigint', notNull: true },
        transaction_id: { type: 'bigint' },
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
    pgm.createIndex('ledger_entries', ['wallet_id', 'created_at']);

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
}

export function down(pgm: MigrationBuilder): void {
    pgm.sql('DROP TRIGGER IF EXISTS ledger_entries_append_only ON ledger_entries');
    pgm.sql('DROP FUNCTION IF EXISTS reject_ledger_mutation');
    pgm.dropTable('ledger_entries');
    pgm.dropTable('transactions');
    pgm.dropTable('wallets');
}
