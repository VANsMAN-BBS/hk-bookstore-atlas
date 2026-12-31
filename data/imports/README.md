# Bulk import files

Put proposed batch files here and open a Pull Request. Nothing in this folder is
applied automatically or on merge.

## Workflow

1. Add a JSON import batch (`import.schema.json`) or a mapped CSV file.
2. PR CI runs `pnpm validate:data` and the data-tool tests.
3. A maintainer previews against the target database:
   `pnpm data:import -- --file data/imports/<file> --format csv` (or `json`).
4. The preview prints a deterministic `plan_id`. Re-run with
   `--execute --confirm <plan_id>`. Any database change since the preview
   changes the plan id and is rejected.
5. For an existing bookstore, `version` **and** `updated_at` pins from a fresh
   export are required. Imports never overwrite unpinned rows, and newer
   Supabase edits win until the batch is rebased.

See `docs/reports/stage1/DATA_IMPORT_EXPORT.md` for the CSV mapping rules.
