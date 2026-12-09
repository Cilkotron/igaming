/**
 * Domain errors. Each carries the HTTP status code the route layer should
 * return. Routes map these; they must never leak SQL or stack traces.
 */
export class DomainError extends Error {
    constructor(
        message: string,
        readonly statusCode: number,
        readonly code?: string,
    ) {
        super(message);
        this.name = new.target.name;
    }
}

export class WalletNotFoundError extends DomainError {
    constructor(playerId: string) {
        super(`Wallet not found for player '${playerId}'`, 404, 'WALLET_NOT_FOUND');
    }
}

export class InsufficientFundsError extends DomainError {
    constructor() {
        super('Insufficient funds', 422, 'INSUFFICIENT_FUNDS');
    }
}

export class IdempotencyConflictError extends DomainError {
    constructor() {
        super(
            'Idempotency-Key was already used with a different request',
            409,
            'IDEMPOTENCY_CONFLICT',
        );
    }
}
