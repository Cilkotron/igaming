import { config as loadEnv } from 'dotenv';

loadEnv();

function required(name: string): string {
    const value = process.env[name];
    if (!value) {
        throw new Error(`Missing required environment variable: ${name}`);
    }
    return value;
}

export interface AppConfig {
    databaseUrl: string;
    port: number;
    webhookSigningSecret: string;
    withdrawalStrategy: 'pessimistic' | 'atomic';
    logLevel: string;
}

export function loadConfig(): AppConfig {
    const strategy = process.env.WITHDRAWAL_STRATEGY ?? 'pessimistic';
    if (strategy !== 'pessimistic' && strategy !== 'atomic') {
        throw new Error(`WITHDRAWAL_STRATEGY must be 'pessimistic' or 'atomic', got '${strategy}'`);
    }
    return {
        databaseUrl: required('DATABASE_URL'),
        port: Number(process.env.PORT ?? 3000),
        webhookSigningSecret: required('WEBHOOK_SIGNING_SECRET'),
        withdrawalStrategy: strategy,
        logLevel: process.env.LOG_LEVEL ?? 'info',
    };
}
