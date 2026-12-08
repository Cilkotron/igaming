import express, { Express } from 'express';
import pino from 'pino';

export const logger = pino({
    level: process.env.LOG_LEVEL ?? 'info',
});

export function createApp(): Express {
    const app = express();
    app.use(express.json());

    app.get('/health', (_req, res) => {
        res.json({ status: 'ok' });
    });

    return app;
}
