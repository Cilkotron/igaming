import 'dotenv/config';
import { Pool } from 'pg';

export function getDatabaseUrl(): string {
    const url = process.env.DATABASE_URL;
    if (!url) {
        throw new Error('DATABASE_URL is required for tests');
    }
    return url;
}

let pool: Pool | undefined;

export function getTestPool(): Pool {
    if (!pool) {
        pool = new Pool({ connectionString: getDatabaseUrl() });
    }
    return pool;
}

export async function closeTestPool(): Promise<void> {
    if (pool) {
        await pool.end();
        pool = undefined;
    }
}

/**
 * Reset all mutable tables between tests. TRUNCATE bypasses the
 * append-only row trigger on ledger_entries (which only blocks
 * UPDATE/DELETE), so this is the intended way to reset state.
 */
export async function resetDb(databaseUrl?: string): Promise<void> {
    const p = databaseUrl ? new Pool({ connectionString: databaseUrl }) : getTestPool();
    try {
        await p.query('TRUNCATE ledger_entries, transactions, wallets RESTART IDENTITY CASCADE');
    } finally {
        if (databaseUrl) await p.end();
    }
}
