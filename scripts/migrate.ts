import 'dotenv/config';
import path from 'node:path';
import type { RunnerOption } from 'node-pg-migrate';

/**
 * Migration runner. Usage:
 *   tsx scripts/migrate.ts up|down|redo
 *
 * Reads DATABASE_URL from the environment (see .env.example).
 */
async function main(): Promise<void> {
    const direction = (process.argv[2] ?? 'up') as 'up' | 'down';
    if (direction !== 'up' && direction !== 'down') {
        console.error(`Unknown direction '${process.argv[2]}'. Use 'up' or 'down'.`);
        process.exit(1);
    }
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
        console.error('DATABASE_URL is required');
        process.exit(1);
    }

    const options: RunnerOption = {
        databaseUrl,
        // npm scripts run from the package root; avoids __dirname, which is
        // undefined when tsx loads this file as ESM.
        dir: path.resolve(process.cwd(), 'migrations'),
        migrationsTable: 'pgmigrations',
        direction,
        // exactOptionalPropertyTypes: omit `count` entirely for 'up'
        ...(direction === 'down' ? { count: 1 } : {}),
        log: (msg: string) => console.log(msg),
    };

    // node-pg-migrate v9 is ESM-only; this project compiles to CommonJS,
    // so it must be loaded with a dynamic import.
    const { runner } = await import('node-pg-migrate');
    await runner(options);
    process.exit(0);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
