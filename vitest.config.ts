import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    // browser tests each launch Chrome; run files one at a time to keep GPU contention out of timings
    fileParallelism: false,
  },
});
