/**
 * Domain types. Money is `bigint` cents — never `number`, never float.
 * `pg` returns BIGINT columns as strings; repositories parse them here.
 */

export type TransactionType = 'deposit' | 'withdrawal';
export type TransactionStatus = 'pending' | 'succeeded' | 'failed';

export interface Wallet {
    id: bigint;
    playerId: string;
    currency: string;
    balanceCents: bigint;
    createdAt: Date;
    updatedAt: Date;
}

export interface TransactionRecord {
    id: bigint;
    walletId: bigint;
    type: TransactionType;
    amountCents: bigint;
    status: TransactionStatus;
    provider: string | null;
    providerTxId: string | null;
    idempotencyKey: string | null;
    requestHash: string | null;
    createdAt: Date;
}

export interface LedgerEntry {
    id: bigint;
    walletId: bigint;
    transactionId: bigint;
    /** Signed: credit is positive, debit is negative. */
    amountCents: bigint;
    balanceAfterCents: bigint;
    createdAt: Date;
}

/** JSON-safe shapes: bigint is not JSON-serializable, so amounts go out as strings. */
export interface WalletJson {
    id: string;
    player_id: string;
    currency: string;
    balance_cents: string;
    created_at: string;
    updated_at: string;
}

export interface TransactionJson {
    id: string;
    wallet_id: string;
    type: TransactionType;
    amount_cents: string;
    status: TransactionStatus;
    provider: string | null;
    provider_tx_id: string | null;
    created_at: string;
}

export function toWalletJson(w: Wallet): WalletJson {
    return {
        id: w.id.toString(),
        player_id: w.playerId,
        currency: w.currency,
        balance_cents: w.balanceCents.toString(),
        created_at: w.createdAt.toISOString(),
        updated_at: w.updatedAt.toISOString(),
    };
}

export function toTransactionJson(t: TransactionRecord): TransactionJson {
    return {
        id: t.id.toString(),
        wallet_id: t.walletId.toString(),
        type: t.type,
        amount_cents: t.amountCents.toString(),
        status: t.status,
        provider: t.provider,
        provider_tx_id: t.providerTxId,
        created_at: t.createdAt.toISOString(),
    };
}
