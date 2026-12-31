# Local Development Guide

## 1. 前置需求

| 工具    | 版本                                  | 備註                                    |
| ------- | ------------------------------------- | --------------------------------------- |
| Node.js | ≥ 22.12（本專案以 24.22.1 驗證）      | Vite 8 / Vitest 5 需求                  |
| pnpm    | 12.18.0（`packageManager` 鎖定）      | `corepack enable` 或既有安裝            |
| Git     | 任意近期版本                          | 建議初始化 repo 後才設定 remote         |
| Docker  | 可執行 Linux containers               | 真實 PostgreSQL 測試；Supabase CLI 可選 |
| 瀏覽器  | 近期 Chrome / Edge / Firefox / Safari | 前端開發與 Leaflet 地圖                 |

Windows 注意：PowerShell 執行 `pnpm` 若出現執行原則錯誤，可改用 `pnpm.cmd` 或設定 `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`（屬本機設定，不在 repo 範圍）。本專案 script 全部跨平台（Node ESM）。

## 2. 安裝與環境變數

```bash
pnpm install --frozen-lockfile
cp .env.example .env.local
```

`.env.local`（gitignored）內容：

```dotenv
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_ANON_KEY=<local anon key>
VITE_GOOGLE_MAPS_API_KEY=            # 選填；Embed API 需限制 HTTP referrer
# VITE_BASE_PATH=/hk-bookstore-atlas/ # build 時才需要；dev 固定 '/'
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres   # 只供 CLI / 匯入匯出，不會進 Vite
```

- **永不** 把 service-role key、資料庫密碼或 `DATABASE_URL` 放在 `VITE_*` 變數；Vite 會把 `VITE_*` 內嵌到公開 JS。
- `.env.example` 的 `VITE_*` 值全部留空；`apps/web/src/lib/env.ts` 只讀四個 `VITE_*` 白名單。
- `scripts/import-data`、`scripts/export-data`、`scripts/db/reset-test-db.ts` 會自動載入 `.env.local` / `.env`（已存在的 shell env 優先）。

## 3. 啟動前端

```bash
pnpm dev          # Vite dev server, http://localhost:5173
pnpm build        # tsc + vite build + postbuild（404.html, .nojekyll）
pnpm preview      # http://127.0.0.1:4173/hk-bookstore-atlas/
```

- 沒有任何 Supabase env 時，前端仍可啟動與 build：首頁顯示 Leaflet 香港地圖（無標記）與設定提示；名錄、詳情、投稿顯示未設定提示；登入/註冊表單可作前端驗證但不能送出。**不會** 讀 `data/snapshots` 或顯示假資料。
- `VITE_BASE_PATH` 在 dev 被忽略（固定 `/`）；production build 預設 `/hk-bookstore-atlas/`。本地想用 root preview：`VITE_BASE_PATH=/ pnpm build`。

## 4. 資料庫選項

### 選項 A：Supabase CLI 本地堆疊（規格首選，需可正常拉取 Docker 映像）

```bash
pnpm db:start         # supabase start；第一次會拉多個 Supabase images
pnpm db:reset         # 套用 7 個 migrations + seed（no-op）
pnpm db:status        # 取得 local URL / anon key / DB URL
# 測試前（如使用 Supabase 本地 DB，測試只清理自己資料，不需 bootstrap）：
TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres pnpm test:db
TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres pnpm test:data:integration
pnpm db:stop
```

- CLI 版本：devDependency `supabase@3.8.0`；設定檔是 `supabase/config.jsonc`（v3 格式；舊版 `config.toml` 已由官方取代）。
- `supabase/config.jsonc` 已把 `db.seed.sql_paths` 指向 `./seed/seed.sql`、Auth `site_url=http://localhost:5173`、密碼最短 8。
- **本次開發環境的限制**：`supabase start` 在拉取 `public.ecr.aws/supabase/postgres:17.12.0.012` 等映像時反覆出現 Docker TLS `bad record MAC`，重試 12 次仍失敗，故本地未跑起完整 Supabase 堆疊（詳見 KNOWN_LIMITATIONS.md）。若你在自己的環境也遇到同樣錯誤，先用選項 B。

### 選項 B：真實 PostgreSQL 16 容器 + Supabase 相容 bootstrap（本專案本地與 CI 已驗證）

```bash
pnpm db:test:start     # docker run --name hkb-postgres-test postgres:16，host port 55432
pnpm db:test:reset     # drop/recreate public/auth/storage/private；套 bootstrap + 全部 migration
pnpm test:db           # 32 tests（schema/constraints/RLS/moderation/storage）
pnpm test:data:integration   # 5 tests（真實 DB 匯入/匯出）
pnpm db:test:stop
```

- 預設 `TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55432/atlas_test`；可用環境變數覆寫。
- `tests/database/supabase-bootstrap.sql` 只安裝 Supabase 平台提供的介面：`anon`/`authenticated`/`service_role` roles、`auth.users`、`auth.uid()`/`role()`/`jwt()`、`storage.buckets`/`objects`、`storage.foldername()`/`filename()`，並啟用 `storage.objects` RLS。**專案 migration 完全未修改**；此 bootstrap 只用於測試，不是部署產物。
- `scripts/db/reset-test-db.ts` 會拒絕重設非 localhost 的 DB，除非明確設定 `HKB_ALLOW_REMOTE_TEST_DB=1`。`pnpm db:test:reset` 需要 Docker 已在執行（Docker Desktop）。
- 停止容器不會刪 DB volume（`--rm` 容器重建後資料由 reset 重新建立）。

## 5. 指令總表

| 指令                                       | 用途                                                                               |
| ------------------------------------------ | ---------------------------------------------------------------------------------- |
| `pnpm dev` / `pnpm build` / `pnpm preview` | 前端開發 / 生產建置 / 預覽                                                         |
| `pnpm verify:pages`                        | 驗證 `apps/web/dist` 的 base、404 fallback、.nojekyll、bundle 無 service-role 字樣 |
| `pnpm typecheck`                           | workspace 各套件 + `tsconfig.tests.json`（測試/腳本）嚴格型別檢查                  |
| `pnpm lint`                                | ESLint 9 flat config（TypeScript、React hooks、react-refresh）                     |
| `pnpm format` / `pnpm format:check`        | Prettier 寫入 / 檢查                                                               |
| `pnpm validate:data`                       | 驗證預設正式快照與字典，或 `--file <json/csv>`                                     |
| `pnpm test:unit`                           | 27 tests：data-tools 21、workflow/secret/dictionary 6（不需要 DB）                 |
| `pnpm test:web`                            | 41 tests：頁面、導航、表單驗證、mapper、search、ErrorBoundary（jsdom）             |
| `pnpm test`                                | `test:unit` + `test:web`                                                           |
| `pnpm test:db`                             | 32 tests，需先 reset/套 migration 的真實 PostgreSQL                                |
| `pnpm test:data:integration`               | 5 tests，真實 PostgreSQL                                                           |
| `pnpm test:integration`                    | `test:db` + `test:data:integration`                                                |
| `pnpm test:all`                            | 全部 105 tests（需 DB 已啟動並 reset）                                             |
| `pnpm data:export`                         | 匯出正式資料 JSON 快照／CSV；需 `DATABASE_URL`                                     |
| `pnpm data:import`                         | Preview 或 execute 匯入；需 `DATABASE_URL`；execute 需 `--confirm <plan_id>`       |
| `pnpm db:start/stop/reset/status`          | Supabase CLI                                                                       |
| `pnpm db:test:start/stop/reset`            | 測試用 PostgreSQL 容器與 migration 重置                                            |

完整驗證流程：

```bash
pnpm install --frozen-lockfile
pnpm typecheck && pnpm lint && pnpm format:check && pnpm validate:data
pnpm test
pnpm db:test:start && pnpm db:test:reset
pnpm test:integration
pnpm build && pnpm verify:pages
```

## 6. 使用 CLI 匯入/匯出資料（本地）

```bash
# 以測試 DB 為例（正式環境用 Supabase 的 DATABASE_URL，只放在 shell / .env.local）
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55432/atlas_test \
  pnpm data:export -- --out data/snapshots/bookstores.json --data-version 2026.12.31.0

# 其他輸出位置（避免把測試資料寫進正式基線快照）
DATABASE_URL=... pnpm data:export -- --out .tmp/export.json --data-version local-test
pnpm validate:data -- --file .tmp/export.json

# 匯入
DATABASE_URL=... pnpm data:import -- --file data/imports/template.csv --format csv   # 只 preview
DATABASE_URL=... pnpm data:import -- --file data/imports/template.csv --format csv \
  --execute --confirm sha256:<preview plan_id>
```

- 倉庫的 `data/snapshots/bookstores.json` 是正式基線（刻意空）；本地實驗請輸出到其他路徑，避免意外把測試資料提交為正式快照。
- `template.csv` 只有表頭，會被 `EMPTY_CSV` 拒絕屬正常；複製一份填入資料或使用 `snapshotToCsv` 產生的 CSV。
- Windows PowerShell 設定 env：`$env:DATABASE_URL='postgresql://...'`，之後同一 session 執行 pnpm。

## 7. 專案設定細節

- **pnpm 12 build scripts**：`pnpm-workspace.yaml` 的 `allowBuilds: { esbuild: true }` 允許 esbuild postinstall；其他相依套件不安裝 lifecycle script。若 `pnpm install` 抱怨 ignored builds，執行 `pnpm approve-builds esbuild --yes`（pnpm 12 會自動寫入 `allowBuilds`）。
- **TypeScript**：`tsconfig.base.json` 開啟 strict、noUncheckedIndexedAccess、noImplicitOverride、verbatimModuleSyntax、noUnusedLocals/Parameters；套件各自 `tsconfig.json`；`apps/web` 分 `tsconfig.json`（src/tests）與 `tsconfig.node.json`（Vite/Vitest config）；`tsconfig.tests.json` 覆蓋 tests/scripts。
- **ESLint**：`eslint.config.js` 使用 flat config；React hooks 規則只套用 `apps/web/src`；測試檔不關閉 any 規則（測試碼亦無 explicit any）。
- **Prettier**：單引號、semicolon、printWidth 100、LF；忽略 snapshots JSON、`supabase/config.jsonc`、`pnpm-lock.yaml`、build 產物。
- **Supabase 版本**：CLI 3.8.0 產生 `config.jsonc`；Storage 行為對照 image `public.ecr.aws/supabase/storage-api:v1.112.34` 的 migration（`storage.foldername` 不含檔名；後端 S3 key 為 `tenant/bucket/name`）。
- **Git hooks**：Stage 1 未安裝 Husky／lint-staged；以 CI 與本地指令為準。

## 8. 常見問題

| 問題                                             | 解法                                                                                                                         |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install` 被 `ERR_PNPM_IGNORED_BUILDS` 阻擋 | `pnpm approve-builds esbuild --yes`（或確認 `pnpm-workspace.yaml` 的 `allowBuilds: esbuild: true`）                          |
| `pnpm db:test:start` 失敗                        | 確認 Docker Desktop 已啟動、port 55432 未被佔用；`docker ps -a --filter name=hkb-postgres-test` 檢查舊容器                   |
| DB tests 全部 connection refused                 | 先 `pnpm db:test:start`，再 `pnpm db:test:reset`；或設定 `TEST_DATABASE_URL`                                                 |
| `pnpm test:db` 個別測試因殘留資料失敗            | 重新 `pnpm db:test:reset`（每個測試檔自行 truncate，但 schema 變更後需 reset）                                               |
| `supabase start` 卡在 image pull / TLS error     | 使用選項 B；或修復 Docker 網路後重試 `pnpm db:start`，成功後 `pnpm db:reset`                                                 |
| 建置後本機預覽首頁路徑 `/` 404                   | production base 預設 `/hk-bookstore-atlas/`；開 `http://127.0.0.1:4173/hk-bookstore-atlas/` 或 `VITE_BASE_PATH=/ pnpm build` |
| 詳情頁沒有 Google 地圖                           | 設定 `VITE_GOOGLE_MAPS_API_KEY`（Embed API 已啟用且 key 允許 referrer）；未設定時顯示真實 Google Maps 連結與說明             |
| 中文亂碼                                         | 檔案全部 UTF-8；Windows 終端機請用 UTF-8 字型／`chcp 65001`（只影響顯示）                                                    |
