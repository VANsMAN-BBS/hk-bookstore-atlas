import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: [
      'packages/**/tests/**/*.test.ts',
      'scripts/**/*.test.ts',
      'tests/validation/**/*.test.ts',
    ],
    exclude: ['tests/database/**', 'tests/data-tools/**'],
    restoreMocks: true,
    clearMocks: true,
  },
});
