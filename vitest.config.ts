import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: [
      'packages/**/tests/**/*.test.ts',
      'scripts/**/*.test.ts',
      'tests/validation/**/*.test.ts',
    ],
    // Exclude nested workspace symlinks (packages/*/node_modules) so shared
    // package tests are never collected twice.
    exclude: ['**/node_modules/**', 'tests/database/**', 'tests/data-tools/**'],
    restoreMocks: true,
    clearMocks: true,
  },
});
