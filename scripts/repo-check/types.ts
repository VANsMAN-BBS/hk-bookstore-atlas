export type RepoCheckSectionKey = 'paths' | 'secrets' | 'gitignore' | 'markdown' | 'health';

export const REPO_CHECK_SECTION_KEYS: readonly RepoCheckSectionKey[] = [
  'paths',
  'secrets',
  'gitignore',
  'markdown',
  'health',
];

export type FindingSeverity = 'FAIL' | 'WARN';

export interface RepoFinding {
  section: RepoCheckSectionKey;
  severity: FindingSeverity;
  message: string;
  file?: string;
  line?: number;
}

export interface RepoCheckSection {
  key: RepoCheckSectionKey;
  title: string;
  scanned: number;
  findings: RepoFinding[];
}

export interface RepoCheckResult {
  sections: RepoCheckSection[];
  failures: number;
  warnings: number;
  ok: boolean;
}
