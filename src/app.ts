import express, { Express } from 'express';
import type { Pool } from 'pg';
import pino from 'pino';
import { walletRoutes, errorHandler } from './routes/wallets.js';

export const logger = pino({
    level: process.env.LOG_LEVEL ?? 'info',
});

export interface AppDeps {
    pool: Pool;
}

export function createApp(deps: AppDeps): Express {
    const app = express();
    app.use(express.json());

    app.get('/health', (_req, res) => {
        res.json({ status: 'ok' });
    });

    app.use('/wallets', walletRoutes(deps.pool));
    app.use(errorHandler);

    return app;
}
