# Local Maintenance Material

This directory documents where maintainers keep material that must **not** be
pushed to the public repository.

## Directory convention

| Location                | Tracked?        | Purpose                                                                                                                                           |
| ----------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `maintenance/README.md` | Yes             | This convention and the rules below.                                                                                                              |
| `maintenance/local/`    | No (gitignored) | Raw audit output, command transcripts, temporary investigation reports, local test snapshots, scratch checklists and other process-only material. |

`maintenance/local/` is excluded by `.gitignore` and verified by
`pnpm repo:check` (tracked or untracked non-ignored files there fail). Do not
force-add files from that directory.

## What belongs where

- **Public formal docs**: `README.md`, `CONTRIBUTING.md`, `docs/ARCHITECTURE.md`,
  `docs/README.md`, and the final stage reports under `docs/reports/stage*/`.
- **Public final stage reports**: only the curated final report set for a stage
  (for example `docs/reports/stage2_5/`). Do not add working drafts, duplicate
  test logs or scratch checklists there.
- **Local-only audit material**: `maintenance/local/stage2_5/` (or a similar
  subfolder). Keep raw scanner output, temporary command logs, local backup
  paths and anything not intended for publication here.

## Redaction before publishing

Final reports in `docs/reports/` must be public-safe:

- Use `<PROJECT_ROOT>` instead of a local checkout path.
- Use `%LOCALAPPDATA%`, `%USERPROFILE%` or `<LOCAL_TEMP>` instead of a personal
  Windows user profile path; use `/home/<USER>` or `/Users/<USER>` placeholders
  for Unix paths.
- Write proxy settings as `http://127.0.0.1:<LOCAL_PROXY_PORT>` rather than a
  real local proxy port.
- Replace personal e-mail addresses and account identifiers with a generic
  description (the public GitHub handle is fine).
- Never paste API keys, JWTs, database passwords, service-role keys, access
  tokens, private keys or real `.env` values into a report, a commit or an
  issue comment. Use the environment variable name or a placeholder such as
  `<DB_PASSWORD>`.

Run `pnpm repo:check` before every push. It scans tracked files plus untracked
files that are not ignored, and uses the same core rules as CI. See
`docs/reports/stage2_5/GIT_EXCLUSION_POLICY.md` and
`docs/reports/stage2_5/REGRESSION_PREVENTION.md` for the complete policy.
