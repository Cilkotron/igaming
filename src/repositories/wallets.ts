import type { QueryResultRow } from 'pg';
import type { Db } from '../db.js';
import type { Wallet } from '../types.js';

interface WalletRow extends QueryResultRow {
    id: string;
    player_id: string;
    currency: string;
    balance_cents: string;
    created_at: Date;
    updated_at: Date;
}

function mapWallet(row: WalletRow): Wallet {
    return {
        id: BigInt(row.id),
        playerId: row.player_id,
        currency: row.currency.trim(),
        balanceCents: BigInt(row.balance_cents),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

/**
 * Create a wallet for a player. One wallet per player (UNIQUE on player_id).
 * Idempotent by design: a repeated create returns the existing wallet rather
 * than erroring — the unique constraint is the source of truth.
 */
export async function createWallet(db: Db, playerId: string): Promise<Wallet> {
    const { rows } = await db.query<WalletRow>(
        `INSERT INTO wallets (player_id) VALUES ($1)
         ON CONFLICT (player_id) DO NOTHING
         RETURNING *`,
        [playerId],
    );
    if (rows[0]) {
        return mapWallet(rows[0]);
    }
    // Conflict: another request created the wallet between our INSERT and now.
    const existing = await findWalletByPlayerId(db, playerId);
    if (!existing) {
        throw new Error(`Wallet for player '${playerId}' vanished after conflict`);
    }
    return existing;
}

export async function findWalletByPlayerId(db: Db, playerId: string): Promise<Wallet | null> {
    const { rows } = await db.query<WalletRow>(`SELECT * FROM wallets WHERE player_id = $1`, [
        playerId,
    ]);
    return rows[0] ? mapWallet(rows[0]) : null;
}

/**
 * Lock the wallet row for the rest of the transaction.
 * MUST be called inside a transaction; the returned balance is the
 * authoritative value to check against — read it AFTER the lock is held.
 */
export async function lockWalletByPlayerId(db: Db, playerId: string): Promise<Wallet | null> {
    const { rows } = await db.query<WalletRow>(
        `SELECT * FROM wallets WHERE player_id = $1 FOR UPDATE`,
        [playerId],
    );
    return rows[0] ? mapWallet(rows[0]) : null;
}

export async function lockWalletById(db: Db, walletId: bigint): Promise<Wallet | null> {
    const { rows } = await db.query<WalletRow>(`SELECT * FROM wallets WHERE id = $1 FOR UPDATE`, [
        walletId.toString(),
    ]);
    return rows[0] ? mapWallet(rows[0]) : null;
}

export async function updateBalanceCents(
    db: Db,
    walletId: bigint,
    newBalanceCents: bigint,
): Promise<void> {
    await db.query(`UPDATE wallets SET balance_cents = $1, updated_at = now() WHERE id = $2`, [
        newBalanceCents.toString(),
        walletId.toString(),
    ]);
}
