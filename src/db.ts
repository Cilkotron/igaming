import { Pool, PoolClient } from 'pg';

export type Db = Pool | PoolClient;

export function createPool(databaseUrl: string): Pool {
    return new Pool({ connectionString: databaseUrl });
}

/**
 * Run `fn` inside a transaction on a dedicated client.
 * Commits on success, rolls back on any thrown error.
 * NEVER perform HTTP/external calls inside `fn` (see AGENTS.md).
 */
export async function withTransaction<T>(
    pool: Pool,
    fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}
