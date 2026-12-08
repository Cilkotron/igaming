import 'dotenv/config';
import { runner } from 'node-pg-migrate';
import path from 'node:path';

/**
 * Migration runner. Usage:
 *   tsx scripts/migrate.ts up|down|redo
 *
 * Reads DATABASE_URL from the environment (see .env.example).
 */
async function main(): Promise<void> {
    const direction = process.argv[2] ?? 'up';
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
        console.error('DATABASE_URL is required');
        process.exit(1);
    }

    const options = {
        databaseUrl,
        dir: path.resolve(__dirname, '../migrations'),
        migrationsTable: 'pgmigrations',
        direction: direction as 'up' | 'down' | 'redo',
        count: direction === 'down' ? 1 : undefined,
        log: (msg: string) => console.log(msg),
    };

    await runner(options);
    process.exit(0);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
