import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    isolate: false,
    include: ['packages/**/*.test.ts', 'apps/web/src/**/*.test.ts', 'apps/edge/src/**/*.test.ts'],
  },
});
