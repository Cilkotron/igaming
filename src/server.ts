import { loadConfig } from './config';
import { createPool } from './db';
import { createApp, logger } from './app';

const config = loadConfig();
const pool = createPool(config.databaseUrl);
const app = createApp();

const server = app.listen(config.port, () => {
    logger.info({ port: config.port }, 'wallet-ledger service listening');
});

async function shutdown(signal: string): Promise<void> {
    logger.info({ signal }, 'shutting down');
    server.close();
    await pool.end();
    process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
