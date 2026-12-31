import path from 'node:path';

/** Sample paths that `.gitignore` must exclude. None of these need to exist. */
export const REQUIRED_IGNORED_SAMPLES = [
  '.env',
  '.env.local',
  '.env.production',
  '.env.development.local',
  'node_modules/pkg/index.js',
  'apps/web/dist/index.html',
  'dist/index.html',
  'coverage/lcov.info',
  '.vite/deps/chunk.js',
  'maintenance/local/notes.md',
  '.audit/raw-output.txt',
  '.import-plans/plan.json',
  'supabase/.temp/project-ref',
  'supabase/.env',
  'private.pem',
  'server.key',
  'id_rsa',
  'id_ed25519',
  'app.log',
  'local.sqlite',
  'uploads/local-image.jpg',
  'tmp/scratch.txt',
  'credentials/account.txt',
  'secrets/value.txt',
  'notes.local.json',
  '__pycache__/module.pyc',
  '.venv/bin/python',
];

/** Paths that must stay trackable (never ignored). */
export const PROTECTED_NOT_IGNORED_SAMPLES = [
  '.env.example',
  '.env.template',
  '.env.sample',
  'data/snapshots/bookstores.json',
  'data/schemas/bookstore.schema.json',
  'data/dictionaries/categories.json',
  '.github/ISSUE_TEMPLATE/new-bookstore.yml',
  '.github/ISSUE_TEMPLATE/update-bookstore.yml',
  '.github/ISSUE_TEMPLATE/config.yml',
  '.github/workflows/ci.yml',
  'supabase/migrations/20261231000100_domain_types.sql',
  'tests/validation/workflows.test.ts',
  'README.md',
  'CONTRIBUTING.md',
  'docs/ARCHITECTURE.md',
  'docs/reports/stage2_5/README.md',
  'pnpm-lock.yaml',
  'apps/web/src/App.tsx',
  'packages/data-tools/src/validate.ts',
  'maintenance/README.md',
];

export const REQUIRED_TRACKED_FILES = [
  '.gitignore',
  '.env.example',
  '.gitattributes',
  'README.md',
  'CONTRIBUTING.md',
  'LICENSE',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'docs/README.md',
  'docs/ARCHITECTURE.md',
  'docs/reports/stage2/README.md',
  'docs/reports/stage2_5/README.md',
  'docs/reports/stage2_5/STAGE2_5_EXECUTIVE_SUMMARY.md',
  'docs/reports/stage2_5/REPOSITORY_HYGIENE_AUDIT.md',
  'docs/reports/stage2_5/SECURITY_AND_REDACTION_AUDIT.md',
  'docs/reports/stage2_5/GITHUB_GOVERNANCE.md',
  'docs/reports/stage2_5/WORKFLOW_SECURITY_AUDIT.md',
  'docs/reports/stage2_5/GIT_EXCLUSION_POLICY.md',
  'docs/reports/stage2_5/REGRESSION_PREVENTION.md',
  'docs/reports/stage2_5/TEST_REPORT.md',
  'docs/reports/stage2_5/KNOWN_LIMITATIONS.md',
  'docs/reports/stage2_5/STAGE2_5_HANDOVER.md',
  'maintenance/README.md',
  'scripts/repo-check/index.ts',
  'data/snapshots/bookstores.json',
  'data/schemas/bookstore.schema.json',
  'data/schemas/import.schema.json',
  'data/dictionaries/categories.json',
  'data/dictionaries/districts.json',
  'data/dictionaries/statuses.json',
  '.github/ISSUE_TEMPLATE/config.yml',
  '.github/ISSUE_TEMPLATE/new-bookstore.yml',
  '.github/ISSUE_TEMPLATE/update-bookstore.yml',
  '.github/workflows/ci.yml',
  '.github/workflows/data-import.yml',
  '.github/workflows/deploy-pages.yml',
  '.github/workflows/moderate-submission.yml',
  '.github/workflows/publish-approved-submission.yml',
  '.github/workflows/submission-pr-lifecycle.yml',
  '.github/workflows/validate-submission.yml',
  'packages/data-tools/src/validate.ts',
  'packages/data-tools/src/schema.ts',
  'packages/shared/src/constants.ts',
  'packages/submissions/src/validation.ts',
  'packages/submissions/src/build.ts',
  'packages/submissions/src/publishRun.ts',
  'packages/submissions/src/github.ts',
  'tests/validation/workflows.test.ts',
  'tests/validation/submission-workflows.test.ts',
  'tests/validation/issue-forms.test.ts',
  'tests/validation/stage2-product.test.ts',
  'tests/database/schema.test.ts',
  'tests/database/security.test.ts',
  'tests/database/moderation.test.ts',
  'tests/database/storage.test.ts',
  'tests/data-tools/import-export.integration.test.ts',
  'supabase/migrations/20261231000100_domain_types.sql',
  'supabase/migrations/20261231000200_core_tables.sql',
  'supabase/migrations/20261231000300_reference_data.sql',
  'supabase/migrations/20261231000400_functions.sql',
  'supabase/migrations/20261231000500_triggers.sql',
  'supabase/migrations/20261231000600_rls_grants.sql',
  'supabase/migrations/20261231000700_storage.sql',
];

export const REQUIRED_TEST_PREFIXES = [
  'packages/data-tools/tests/',
  'packages/submissions/tests/',
  'apps/web/src/',
];

export const REQUIRED_WORKFLOW_FILES = [
  'ci.yml',
  'data-import.yml',
  'deploy-pages.yml',
  'moderate-submission.yml',
  'publish-approved-submission.yml',
  'submission-pr-lifecycle.yml',
  'validate-submission.yml',
];

export const ALLOWED_DEPENDENCIES = new Set([
  // root workspace tooling
  '@eslint/js',
  '@hkb/data-tools',
  '@hkb/database',
  '@hkb/shared',
  '@hkb/submissions',
  '@types/node',
  '@types/pg',
  'eslint',
  'eslint-plugin-react-hooks',
  'eslint-plugin-react-refresh',
  'globals',
  'pg',
  'prettier',
  'supabase',
  'tsx',
  'typescript',
  'typescript-eslint',
  'vitest',
  'yaml',
  // web application
  '@supabase/supabase-js',
  '@tailwindcss/vite',
  '@testing-library/dom',
  '@testing-library/jest-dom',
  '@testing-library/react',
  '@testing-library/user-event',
  '@types/leaflet',
  '@types/react',
  '@types/react-dom',
  '@vitejs/plugin-react',
  'jsdom',
  'leaflet',
  'react',
  'react-dom',
  'react-router-dom',
  'tailwindcss',
  'vite',
  // shared packages / workspace data tooling
  'ajv',
  'ajv-formats',
  'csv-parse',
  'csv-stringify',
  'uuid',
]);

export const MAX_TRACKED_FILE_BYTES = 1024 * 1024;
export const LARGE_FILE_WARN_BYTES = 512 * 1024;

const ALLOWED_TOP_LEVEL_MARKDOWN = new Set(['README.md', 'CONTRIBUTING.md', 'SECURITY.md']);

/** Formal Markdown locations allowed in the public repository. */
export function isAllowedMarkdownPath(file: string): boolean {
  const normalized = file.replace(/\\/g, '/');
  if (normalized === 'maintenance/README.md') return true;
  if (!normalized.includes('/')) return ALLOWED_TOP_LEVEL_MARKDOWN.has(normalized);
  if (/^docs\/.+\.md$/.test(normalized)) return true;
  if (/^(?:apps|packages)\/[^/]+\/README\.md$/.test(normalized)) return true;
  return ['supabase/README.md', 'data/imports/README.md'].includes(normalized);
}

const PROCESS_MARKDOWN_NAME =
  /(?:^|[._-])(?:tmp|temp|scratch|draft|wip|todo|notes?|checklist|debug|investigation|raw[-_]?audit|outdated)(?:[._-]|$)/i;

/** File names that reveal a process-only or scratch document. */
export function isProcessMarkdownName(file: string): boolean {
  return PROCESS_MARKDOWN_NAME.test(path.posix.basename(file.replace(/\\/g, '/')));
}
