import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import type { Pool } from 'pg';
import {
    createWalletForPlayer,
    getWalletJson,
    listWalletTransactions,
} from '../services/wallets.js';
import { DomainError } from '../lib/errors.js';

const createWalletBody = z.object({
    player_id: z.string().min(1).max(128),
});

const listQuery = z.object({
    cursor: z.string().regex(/^\d+$/).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
});

export function walletRoutes(pool: Pool): Router {
    const router = Router();

    router.post('/', async (req: Request, res: Response, next: NextFunction) => {
        try {
            const body = createWalletBody.parse(req.body);
            const wallet = await createWalletForPlayer(pool, body.player_id);
            res.status(201).json(wallet);
        } catch (err) {
            next(err);
        }
    });

    router.get('/:playerId', async (req: Request, res: Response, next: NextFunction) => {
        try {
            const wallet = await getWalletJson(pool, req.params.playerId!);
            res.json(wallet);
        } catch (err) {
            next(err);
        }
    });

    router.get(
        '/:playerId/transactions',
        async (req: Request, res: Response, next: NextFunction) => {
            try {
                const query = listQuery.parse(req.query);
                const page = await listWalletTransactions(pool, req.params.playerId!, {
                    cursor: query.cursor,
                    limit: query.limit,
                });
                res.json(page);
            } catch (err) {
                next(err);
            }
        },
    );

    return router;
}

/** Shared error handler: maps DomainError to its statusCode, zod to 400. */
export function errorHandler(
    err: unknown,
    _req: Request,
    res: Response,
    _next: NextFunction,
): void {
    if (err instanceof DomainError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
    }
    if (err instanceof z.ZodError) {
        res.status(400).json({
            error: 'Validation failed',
            code: 'VALIDATION_ERROR',
            details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        });
        return;
    }
    // Never leak internals.
    res.status(500).json({ error: 'Internal server error', code: 'INTERNAL_ERROR' });
}
