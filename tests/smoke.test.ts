import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { getTestPool, resetDb, closeTestPool } from './helpers/db';

describe('test harness', () => {
    it('connects to Postgres and sees the migrated schema', async () => {
        await resetDb();
        const { rows } = await getTestPool().query<{ table_name: string }>(
            `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_name IN ('wallets', 'transactions', 'ledger_entries')
       ORDER BY table_name`,
        );
        expect(rows.map((r) => r.table_name)).toEqual([
            'ledger_entries',
            'transactions',
            'wallets',
        ]);
    });

    it('rejects UPDATE and DELETE on ledger_entries (append-only)', async () => {
        await resetDb();
        const pool = getTestPool();
        // A FOR EACH ROW trigger only fires when a row is actually touched,
        // so seed a minimal wallet -> transaction -> ledger entry chain first.
        await pool.query(`INSERT INTO wallets (player_id) VALUES ('p-append-only') RETURNING id`);
        const { rows } = await pool.query<{ id: string }>(
            `INSERT INTO transactions (wallet_id, type, amount_cents, status)
       SELECT id, 'deposit', 100, 'completed' FROM wallets WHERE player_id = 'p-append-only'
       RETURNING id`,
        );
        const txId = rows[0]!.id;
        await pool.query(
            `INSERT INTO ledger_entries (wallet_id, transaction_id, amount_cents, balance_after_cents)
       SELECT id, $1, 100, 100 FROM wallets WHERE player_id = 'p-append-only'`,
            [txId],
        );

        await expect(pool.query('UPDATE ledger_entries SET amount_cents = 0')).rejects.toThrow(
            /append-only/,
        );
        await expect(pool.query('DELETE FROM ledger_entries')).rejects.toThrow(/append-only/);
    });

    it('serves /health', async () => {
        const res = await request(createApp()).get('/health');
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ status: 'ok' });
    });
});
