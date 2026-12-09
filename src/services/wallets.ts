import type { Pool } from 'pg';
import { createWallet, findWalletByPlayerId } from '../repositories/wallets.js';
import { listTransactions } from '../repositories/transactions.js';
import { WalletNotFoundError } from '../lib/errors.js';
import { toTransactionJson, toWalletJson } from '../types.js';
import type { TransactionJson, WalletJson } from '../types.js';

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

export async function createWalletForPlayer(pool: Pool, playerId: string): Promise<WalletJson> {
    const wallet = await createWallet(pool, playerId);
    return toWalletJson(wallet);
}

export async function getWalletJson(pool: Pool, playerId: string): Promise<WalletJson> {
    const wallet = await findWalletByPlayerId(pool, playerId);
    if (!wallet) {
        throw new WalletNotFoundError(playerId);
    }
    return toWalletJson(wallet);
}

export interface TransactionPage {
    items: TransactionJson[];
    next_cursor: string | null;
}

export async function listWalletTransactions(
    pool: Pool,
    playerId: string,
    opts: { cursor?: string | undefined; limit?: number | undefined },
): Promise<TransactionPage> {
    const wallet = await findWalletByPlayerId(pool, playerId);
    if (!wallet) {
        throw new WalletNotFoundError(playerId);
    }

    const limit = Math.min(Math.max(opts.limit ?? DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
    const cursor = opts.cursor === undefined ? undefined : BigInt(opts.cursor);

    const rows = await listTransactions(pool, wallet.id, { cursor, limit });
    const last = rows[rows.length - 1];
    return {
        items: rows.map(toTransactionJson),
        // A full page means there may be more; a short page means we've hit the end.
        next_cursor: rows.length === limit && last ? last.id.toString() : null,
    };
}
