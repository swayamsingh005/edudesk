import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.spec.ts'],
    globalSetup: ['tests/global-setup.ts'],
    // Each spec opens its own pool against the same seeded database and
    // works inside rolled-back transactions, so files can share it, but
    // running them in sequence keeps the output readable.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
    reporters: ['verbose'],
  },
});
