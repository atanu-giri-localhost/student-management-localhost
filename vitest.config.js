import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    maxWorkers: 4,
    testTimeout: 15_000,
    hookTimeout: 120_000,
    globalSetup: ['./tests/helpers/vitest-global-setup.js'],
    include: ['tests/**/*.test.js'],
  },
});
