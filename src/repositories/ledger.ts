import type { QueryResultRow } from 'pg';
import type { Db } from '../db.js';
import type { LedgerEntry } from '../types.js';

interface LedgerRow extends QueryResultRow {
    id: string;
    wallet_id: string;
    transaction_id: string;
    amount_cents: string;
    balance_after_cents: string;
    created_at: Date;
}

function mapLedgerEntry(row: LedgerRow): LedgerEntry {
    return {
        id: BigInt(row.id),
        walletId: BigInt(row.wallet_id),
        transactionId: BigInt(row.transaction_id),
        amountCents: BigInt(row.amount_cents),
        balanceAfterCents: BigInt(row.balance_after_cents),
        createdAt: row.created_at,
    };
}

/**
 * Append a ledger entry. The table is append-only (DB trigger rejects
 * UPDATE/DELETE); this is the ONLY write path. `balanceAfterCents` must be
 * computed by the caller from the locked wallet row — the ledger records
 * the running balance as observed inside the transaction.
 */
export async function appendLedgerEntry(
    db: Db,
    entry: {
        walletId: bigint;
        transactionId: bigint;
        amountCents: bigint;
        balanceAfterCents: bigint;
    },
): Promise<LedgerEntry> {
    const { rows } = await db.query<LedgerRow>(
        `INSERT INTO ledger_entries (wallet_id, transaction_id, amount_cents, balance_after_cents)
         VALUES ($1, $2, $3, $4)
         RETURNING *`,
        [
            entry.walletId.toString(),
            entry.transactionId.toString(),
            entry.amountCents.toString(),
            entry.balanceAfterCents.toString(),
        ],
    );
    return mapLedgerEntry(rows[0]!);
}

/** SUM of ledger amounts for a wallet — used by the invariant checker. */
export async function sumLedgerForWallet(db: Db, walletId: bigint): Promise<bigint> {
    const { rows } = await db.query<{ total: string | null }>(
        `SELECT COALESCE(SUM(amount_cents), 0)::text AS total
         FROM ledger_entries WHERE wallet_id = $1`,
        [walletId.toString()],
    );
    return BigInt(rows[0]!.total!);
}
