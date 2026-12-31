# Supabase directory

- `config.jsonc` — Supabase CLI 3.x project configuration (the CLI replaced `config.toml` with JSONC).
- `migrations/` — ordered SQL migrations; these are the single source of truth for schema, functions, RLS and Storage policies.
- `seed/seed.sql` — intentionally contains no fabricated formal bookstores.

Commands (from the repository root):

```bash
pnpm db:start     # start local Supabase (Docker required)
pnpm db:reset     # re-run migrations + seed
pnpm test:db      # real PostgreSQL + RLS integration tests
pnpm db:stop
```

Local defaults: API `http://127.0.0.1:54321`, database `postgresql://postgres:postgres@127.0.0.1:54322/postgres`, Studio `http://127.0.0.1:54323`.
