import type { QueryResultRow } from 'pg';
import type { Db } from '../db.js';
import type { TransactionRecord, TransactionStatus, TransactionType } from '../types.js';

interface TransactionRow extends QueryResultRow {
    id: string;
    wallet_id: string;
    type: TransactionType;
    amount_cents: string;
    status: TransactionStatus;
    provider: string | null;
    provider_tx_id: string | null;
    idempotency_key: string | null;
    request_hash: string | null;
    created_at: Date;
}

function mapTransaction(row: TransactionRow): TransactionRecord {
    return {
        id: BigInt(row.id),
        walletId: BigInt(row.wallet_id),
        type: row.type,
        amountCents: BigInt(row.amount_cents),
        status: row.status,
        provider: row.provider,
        providerTxId: row.provider_tx_id,
        idempotencyKey: row.idempotency_key,
        requestHash: row.request_hash,
        createdAt: row.created_at,
    };
}

export interface NewTransaction {
    walletId: bigint;
    type: TransactionType;
    amountCents: bigint;
    status: TransactionStatus;
    provider?: string | null;
    providerTxId?: string | null;
    idempotencyKey?: string | null;
    requestHash?: string | null;
}

/**
 * Insert a transaction row.
 *
 * Idempotency is enforced by UNIQUE constraints, NOT by a prior SELECT:
 * - UNIQUE (provider, provider_tx_id) dedupes provider webhooks.
 * - UNIQUE (wallet_id, idempotency_key) dedupes client retries.
 * Callers use ON CONFLICT DO NOTHING and inspect rowCount/returned rows.
 */
export async function insertTransaction(
    db: Db,
    tx: NewTransaction,
): Promise<TransactionRecord | null> {
    const { rows } = await db.query<TransactionRow>(
        `INSERT INTO transactions
           (wallet_id, type, amount_cents, status, provider, provider_tx_id, idempotency_key, request_hash)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT DO NOTHING
         RETURNING *`,
        [
            tx.walletId.toString(),
            tx.type,
            tx.amountCents.toString(),
            tx.status,
            tx.provider ?? null,
            tx.providerTxId ?? null,
            tx.idempotencyKey ?? null,
            tx.requestHash ?? null,
        ],
    );
    return rows[0] ? mapTransaction(rows[0]) : null;
}

export async function findTransactionByIdempotencyKey(
    db: Db,
    walletId: bigint,
    idempotencyKey: string,
): Promise<TransactionRecord | null> {
    const { rows } = await db.query<TransactionRow>(
        `SELECT * FROM transactions WHERE wallet_id = $1 AND idempotency_key = $2`,
        [walletId.toString(), idempotencyKey],
    );
    return rows[0] ? mapTransaction(rows[0]) : null;
}

export async function findTransactionByProviderTxId(
    db: Db,
    provider: string,
    providerTxId: string,
): Promise<TransactionRecord | null> {
    const { rows } = await db.query<TransactionRow>(
        `SELECT * FROM transactions WHERE provider = $1 AND provider_tx_id = $2`,
        [provider, providerTxId],
    );
    return rows[0] ? mapTransaction(rows[0]) : null;
}

/**
 * Cursor-paginated history, newest first.
 * Cursor is the id of the last seen row (bigserial => monotonic).
 */
export async function listTransactions(
    db: Db,
    walletId: bigint,
    opts: { cursor?: bigint | undefined; limit: number },
): Promise<TransactionRecord[]> {
    const { rows } = await db.query<TransactionRow>(
        `SELECT * FROM transactions
         WHERE wallet_id = $1
           AND ($2::bigint IS NULL OR id < $2)
         ORDER BY id DESC
         LIMIT $3`,
        [
            walletId.toString(),
            opts.cursor === undefined ? null : opts.cursor.toString(),
            opts.limit,
        ],
    );
    return rows.map(mapTransaction);
}
