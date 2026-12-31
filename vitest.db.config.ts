import { defineConfig } from 'vitest/config';

/**
 * Real PostgreSQL integration suites. Require a reachable database with the
 * Stage 1 migrations applied (see docs/reports/stage1/TEST_REPORT.md). They are
 * intentionally separate from `test:unit` so unit tests never pretend to cover
 * RLS or SQL behaviour.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/database/**/*.test.ts', 'tests/data-tools/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 30000,
    restoreMocks: true,
    clearMocks: true,
  },
});
