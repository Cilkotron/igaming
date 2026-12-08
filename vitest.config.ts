import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['tests/**/*.test.ts'],
        // All test files share one Postgres database; run them sequentially so
        // TRUNCATE-based resets cannot race each other.
        fileParallelism: false,
        testTimeout: 20_000,
        hookTimeout: 20_000,
    },
});
