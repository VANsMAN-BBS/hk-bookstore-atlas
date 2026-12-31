# 香港書店圖譜 · HK Bookstore Atlas

以香港為地理範圍的社區協作實體書店資料庫與地圖網站。本倉庫是 **Stage 1（Foundation, Database Architecture & Deployment Infrastructure）** 的實際工程交付：可安裝、可建置、可跑真實 PostgreSQL / RLS 測試，並具備前端、審核 RPC、圖片 Storage 政策、資料匯入匯出工具、GitHub Actions 與完整文件。

> **Stage 1.5 狀態：`PASS_WITH_REVIEW`**（遠端整合已完成）。GitHub 倉庫、Actions CI、GitHub Pages 與 Supabase 雲端 staging 專案已真實接入並驗證；公開註冊受 Supabase 內建 SMTP 配額限制（HTTP 429），需設定自訂 SMTP 後重測。詳見 [`docs/reports/stage1_5/STAGE1_5_EXECUTIVE_SUMMARY.md`](docs/reports/stage1_5/STAGE1_5_EXECUTIVE_SUMMARY.md) 與 [`KNOWN_BLOCKERS.md`](docs/reports/stage1_5/KNOWN_BLOCKERS.md)。
>
> - 線上網站：<https://vansman-bbs.github.io/hk-bookstore-atlas/>
> - GitHub：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas>
> - Supabase staging：`hk-bookstore-atlas-staging`（ref `yexmvjeowzawkrtzlbfs`，region `ap-southeast-1`；非正式 production）
>
> Stage 1 的本地交付記錄見 [`docs/reports/stage1/FINAL_REPORT.md`](docs/reports/stage1/FINAL_REPORT.md)。

## 技術棧（已鎖定）

| 層            | 方案                                                                        |
| ------------- | --------------------------------------------------------------------------- |
| 前端          | React 19 + TypeScript 5.9 + Vite 8 + Tailwind CSS 4 + React Router 7        |
| 地圖          | Leaflet 1.9 + OpenStreetMap 公開瓦片；詳情頁預留 Google Maps Embed API      |
| 後端 / 資料庫 | Supabase（PostgreSQL、Auth、Storage、PostgREST/RLS）                        |
| 套件管理      | pnpm 12 workspace monorepo                                                  |
| 測試          | Vitest 5、Testing Library、真實 PostgreSQL 整合測試                         |
| CI/CD         | GitHub Actions、GitHub Pages                                                |
| 正式資料管理  | Supabase 為 runtime 唯一資料源；GitHub `data/` 管理已審核快照與受控批次匯入 |

## 專案結構

```text
apps/web/                  React + Vite 前端（首頁、名錄、詳情、登入/註冊、投稿、404、Leaflet 地圖）
packages/shared/           共用型別與受控字典（18 區、13 類別、狀態、圖片限制）
packages/database/         對應 SQL migration 的手寫資料表 row 型別
packages/data-tools/       JSON Schema 驗證、CSV 映射、匯入規劃/執行、快照匯出
supabase/
  config.jsonc             Supabase CLI 3.8 專案設定（v3 以 JSONC 取代 config.toml）
  migrations/              7 個可執行 SQL migration：型別、表、字典、函式、觸發器、RLS、Storage
  seed/seed.sql            不包含虛構書店；只保留註解與 no-op
data/
  snapshots/bookstores.json  正式資料基線快照（刻意為空，待真實審核資料匯出）
  schemas/                 JSON Schema 2020-12（bookstore.schema.json、import.schema.json）
  dictionaries/            行政區、類別、狀態字典
  imports/                 CSV 模板與匯入流程說明
scripts/                   validate-data / import-data / export-data / db 測試工具 / Pages 驗證
tests/                     真實 PostgreSQL schema/RLS/moderation/storage 測試與資料工具整合測試
docs/reports/stage1/       Stage 1 本地交付文件、測試報告與最終驗收報告
docs/reports/stage1_5/     Stage 1.5 遠端整合（GitHub / Actions / Pages / Supabase 雲端）報告與交接
.github/workflows/         CI、GitHub Pages 部署、手動受控資料匯入
```

## 快速開始

需求：Node.js ≥ 22.12（已用 24.22 驗證）、pnpm 12.18、Docker（跑本地 PostgreSQL 測試時需要）。

```bash
pnpm install --frozen-lockfile
cp .env.example .env.local        # 填入 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY（本機 Supabase 可用 pnpm db:start 取得）
pnpm dev                          # http://localhost:5173
```

常用指令：

```bash
pnpm typecheck                    # 全部 workspace + 測試/腳本嚴格型別檢查
pnpm lint                         # ESLint
pnpm format:check                 # Prettier
pnpm validate:data                # 驗證正式快照、字典與 JSON Schema
pnpm test                         # 單元測試 + 前端測試（不需要 DB）
pnpm build                        # 生產建置（預設 base=/hk-bookstore-atlas/）
pnpm verify:pages                 # 驗證 Pages base、404 fallback、.nojekyll、無伺服器密鑰
```

### 真實 PostgreSQL / RLS 測試

本機 Docker 若可正常拉取 Supabase 映像，可直接使用 Supabase CLI：

```bash
pnpm db:start                     # supabase start
pnpm db:reset                     # 套用 supabase/migrations
pnpm test:db                      # 需要 TEST_DATABASE_URL 指向已套用 migration 的 PostgreSQL
pnpm db:stop
```

若 Supabase CLI 的 Docker 映像拉取受阻（本次開發環境即遇到 TLS `bad record MAC`），改用已驗證的等價方案：真實 `postgres:16` 容器 + Supabase 平台相容 bootstrap（只補 `auth`/`storage` schema、角色與 `auth.uid()` 等平台介面，**不修改任何專案 migration**）：

```bash
pnpm db:test:start                # docker run postgres:16，port 55432
pnpm db:test:reset                # 重建 schema、bootstrap、套用全部 7 個 migration
pnpm test:db                      # 32 個 schema / RLS / moderation / storage 測試
pnpm test:data:integration        # 5 個真實 DB 匯入匯出整合測試
pnpm db:test:stop
```

### 受控資料匯入 / 匯出

```bash
# 匯出已審核的正式資料（DATABASE_URL 為伺服器端專用，切勿加 VITE_ 前綴）
DATABASE_URL=postgresql://... pnpm data:export -- --out data/snapshots/bookstores.json --data-version 2026.12.31.0

# 匯入：先 preview 取得 plan_id，再明確確認執行
pnpm data:import -- --file data/imports/batch.csv --format csv
pnpm data:import -- --file data/imports/batch.csv --format csv --execute --confirm sha256:...
```

匯入永遠不會默默覆蓋：更新現有書店必須帶正確的 `version` 與 `updated_at` pins；任何較新的 Supabase 審核修改（包括門店、分類、營業時間）都會令舊快照匯入變成 conflict。

## 文件導覽

### Stage 1.5 — 遠端環境（最新）

完整遠端整合文件位於 [`docs/reports/stage1_5/`](docs/reports/stage1_5/README.md)：

- [STAGE1_5_EXECUTIVE_SUMMARY.md](docs/reports/stage1_5/STAGE1_5_EXECUTIVE_SUMMARY.md) — 最終狀態、工作包與偏離
- [GITHUB_REMOTE_SETUP.md](docs/reports/stage1_5/GITHUB_REMOTE_SETUP.md) — SHA-256 遠端整合與 commit 對應
- [GITHUB_ACTIONS_REPORT.md](docs/reports/stage1_5/GITHUB_ACTIONS_REPORT.md) — CI / Deploy run 與 Action 版本
- [GITHUB_PAGES_DEPLOYMENT.md](docs/reports/stage1_5/GITHUB_PAGES_DEPLOYMENT.md) — Pages 部署與瀏覽器驗證
- [SUPABASE_CLOUD_SETUP.md](docs/reports/stage1_5/SUPABASE_CLOUD_SETUP.md) — 專案、區域、keys 分類
- [CLOUD_MIGRATION_REPORT.md](docs/reports/stage1_5/CLOUD_MIGRATION_REPORT.md) — 7 個 migration 與雲端 catalog
- [AUTH_CONFIGURATION.md](docs/reports/stage1_5/AUTH_CONFIGURATION.md) — Site URL / Redirect URLs / 驗證結果
- [STORAGE_CONFIGURATION.md](docs/reports/stage1_5/STORAGE_CONFIGURATION.md) — Buckets、Storage API 權限矩陣
- [ENVIRONMENT_SECRETS.md](docs/reports/stage1_5/ENVIRONMENT_SECRETS.md) — Secrets、Environments、密鑰衛生
- [REMOTE_VERIFICATION_REPORT.md](docs/reports/stage1_5/REMOTE_VERIFICATION_REPORT.md) — 端到端驗證證據
- [KNOWN_BLOCKERS.md](docs/reports/stage1_5/KNOWN_BLOCKERS.md) — SMTP 等阻塞與未完成事項
- [STAGE1_5_HANDOVER.md](docs/reports/stage1_5/STAGE1_5_HANDOVER.md) — 接手步驟與注意事項

### Stage 1 — 本地交付（歷史）

完整文件位於 [`docs/reports/stage1/`](docs/reports/stage1/README.md)：

- [STAGE1_EXECUTIVE_SUMMARY.md](docs/reports/stage1/STAGE1_EXECUTIVE_SUMMARY.md)
- [SYSTEM_ARCHITECTURE.md](docs/reports/stage1/SYSTEM_ARCHITECTURE.md)
- [DATABASE_SCHEMA.md](docs/reports/stage1/DATABASE_SCHEMA.md)
- [DATABASE_RELATIONSHIPS.md](docs/reports/stage1/DATABASE_RELATIONSHIPS.md)
- [SECURITY_AND_RLS.md](docs/reports/stage1/SECURITY_AND_RLS.md)
- [IMAGE_STORAGE_POLICY.md](docs/reports/stage1/IMAGE_STORAGE_POLICY.md)
- [DATA_IMPORT_EXPORT.md](docs/reports/stage1/DATA_IMPORT_EXPORT.md)
- [GITHUB_DEPLOYMENT.md](docs/reports/stage1/GITHUB_DEPLOYMENT.md)
- [LOCAL_DEVELOPMENT.md](docs/reports/stage1/LOCAL_DEVELOPMENT.md)
- [TEST_REPORT.md](docs/reports/stage1/TEST_REPORT.md)
- [KNOWN_LIMITATIONS.md](docs/reports/stage1/KNOWN_LIMITATIONS.md)
- [STAGE1_HANDOVER.md](docs/reports/stage1/STAGE1_HANDOVER.md)
- [FINAL_REPORT.md](docs/reports/stage1/FINAL_REPORT.md)（最終驗收與十項交付格式）

## 安全邊界（摘要）

- 瀏覽器只使用 `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`、`VITE_GOOGLE_MAPS_API_KEY`；Service Role Key 與 `DATABASE_URL` 永不進入 Vite 原始碼、快照或 build。
- 所有社區提交只進入 `contributions`（PENDING），經受保護的 `public.review_contribution()` 在單一交易內審核及寫入正式資料；審核員不可審核自己的提交。
- 圖片有待審核私有 Bucket `bookstore-pending` 與公開 Bucket `bookstore-public`。資料庫以兩階段合約把關：可信編排器先以 Storage API 複製到公開 Bucket，RPC 再於單一交易驗證公開副本、版權狀態（`AUTHORIZED` / `PUBLIC_DOMAIN` / `LICENSED`）並更新 metadata/審核/審計；RPC 不改寫 `storage.objects`，編排器與圖片上載 UI 屬 Stage 2。
- 所有權限相關表均啟用 RLS，並加上明確的 Data API GRANT 作為第二道防線。
- GitHub `data/` 是版本化快照與批次匯入入口，不是網站 runtime 後端；網站只讀 Supabase。

## License

MIT（見 [LICENSE](LICENSE)）。書店資料與照片的權利另行依其來源與審核記錄管理；目前倉庫內的正式快照刻意為空，不含任何虛構書店。
