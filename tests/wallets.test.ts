import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { getTestPool, resetDb, closeTestPool } from './helpers/db.js';

const app = () => createApp({ pool: getTestPool() });

async function createWallet(playerId: string) {
    const res = await request(app()).post('/wallets').send({ player_id: playerId });
    expect(res.status).toBe(201);
    return res.body;
}

describe('wallets', () => {
    beforeEach(async () => {
        await resetDb();
    });

    afterAll(async () => {
        await closeTestPool();
    });

    it('creates a wallet with zero EUR balance', async () => {
        const wallet = await createWallet('player-1');
        expect(wallet.player_id).toBe('player-1');
        expect(wallet.currency).toBe('EUR');
        expect(wallet.balance_cents).toBe('0');
    });

    it('is idempotent: creating the same player twice returns one wallet', async () => {
        const first = await createWallet('player-dup');
        const second = await request(app())
            .post('/wallets')
            .send({ player_id: 'player-dup' });
        expect(second.status).toBe(201);
        expect(second.body.id).toBe(first.id);

        const { rows } = await getTestPool().query(
            `SELECT COUNT(*)::int AS n FROM wallets WHERE player_id = 'player-dup'`,
        );
        expect(rows[0].n).toBe(1);
    });

    it('rejects an empty player_id', async () => {
        const res = await request(app()).post('/wallets').send({ player_id: '' });
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('GET returns the wallet balance', async () => {
        const created = await createWallet('player-read');
        const res = await request(app()).get('/wallets/player-read');
        expect(res.status).toBe(200);
        expect(res.body.id).toBe(created.id);
        expect(res.body.balance_cents).toBe('0');
    });

    it('GET returns 404 for an unknown player', async () => {
        const res = await request(app()).get('/wallets/no-such-player');
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('WALLET_NOT_FOUND');
    });

    it('transactions history is empty for a new wallet and 404 for unknown player', async () => {
        await createWallet('player-tx');
        const empty = await request(app()).get('/wallets/player-tx/transactions');
        expect(empty.status).toBe(200);
        expect(empty.body).toEqual({ items: [], next_cursor: null });

        const missing = await request(app()).get('/wallets/ghost/transactions');
        expect(missing.status).toBe(404);
    });
});
