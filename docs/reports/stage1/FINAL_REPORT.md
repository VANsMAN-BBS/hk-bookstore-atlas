# HK Bookstore Atlas — Stage 1 最終驗收報告

- **日期**：2026-12-31
- **工作目錄**：`E:\Opencode_project\hk-bookstore-atlas`
- **執行模式**：直接實作（非只顧問/設計）
- **交付範圍**：Foundation、Database Architecture & Deployment Infrastructure
- **Stage 1 最終狀態**：**`PASS_WITH_REVIEW`**

> 狀態理由：本地工程、7 個 migration、真實 PostgreSQL 16 + RLS 測試（32）、資料工具（unit + integration + manual CLI）、前端 41 測試、build 與 GitHub Pages 產物驗證全部通過；但遠端 GitHub Pages／Supabase 專案／Secrets 尚未配置，本機 Docker 無法拉取完整 Supabase CLI 映像，故真 DB 驗證用 `postgres:16` + 平台相容 bootstrap；圖片 Storage 的伺服器端編排器（Edge Function）屬 Stage 2。詳見 [TEST_REPORT.md](TEST_REPORT.md)、[KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)。

---

## 1. 最終狀態（逐項驗收）

| 項目                    | 狀態                 | 實證                                                                                                               |
| ----------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------ |
| A 工程初始化            | **PASS**             | pnpm workspace、`pnpm-lock.yaml`、strict TS、ESLint 9、Prettier、`.env.example`、`.gitignore`、MIT                 |
| B 前端安裝與建置        | **PASS**             | 依賴安裝成功；`pnpm build`（Vite 8.4.6）成功；`pnpm verify:pages` OK                                               |
| C Migration 真實執行    | **PASS**             | 7 個 migration 在 `postgres:16` 容器全部 `applied`；Supabase CLI 本地完整堆疊因映像 TLS 拉取失敗未能啟動（已明載） |
| D 核心表與外鍵          | **PASS**             | 10 表、11 enum、FK/UNIQUE/CHECK/partial unique；`schema.test.ts` 9 tests                                           |
| E RLS 權限測試          | **PASS**             | `security.test.ts` 13、`moderation.test.ts` 6、`storage.test.ts` 4；全部真 PostgreSQL                              |
| F 圖片私有/公開策略     | **PASS**             | 兩 Bucket、5 MiB/4 MIME、路徑隔離、狀態 CHECK、兩階段 Storage 合約；DB 端已測，真實 Storage API 編排器待 Stage 2   |
| G JSON Schema 驗證      | **PASS**             | Ajv 2020-12 + 語意驗證 + content hash；`validation.test.ts` 8 tests                                                |
| H CSV / JSON 工具       | **PASS**             | `csv.test.ts` 5、`import-plan.test.ts` 8、integration 5、manual CLI 流程                                           |
| I GitHub Actions 工作流 | **PASS_WITH_REVIEW** | 3 個 workflow；結構/秘密使用自動測試 6 tests；本地 build/Pages artifact 驗證；遠端 runner 未執行                   |
| J 文件與實作一致        | **PASS**             | 12 份必要文件 + 本報告；引用實際檔案、SQL、測試輸出                                                                |
| K 無敏感密鑰            | **PASS**             | `.env.example` 全空、secret hygiene tests、bundle 掃描無 service-role 字樣                                         |
| L 無虛構測試結果        | **PASS**             | 所有通過數字來自真實執行；未執行／模擬部分明確標示                                                                 |

---

## 2. 實際建立的目錄與核心檔案

```text
hk-bookstore-atlas/
├── apps/web/
│   ├── src/
│   │   ├── app 結構（App.tsx / main.tsx / AppShell / SiteHeader / SiteFooter）
│   │   ├── components/ (BookstoreCard, ErrorBoundary, ui/Feedback, ui/StatusPill)
│   │   ├── features/
│   │   │   ├── map/AtlasMap.tsx            Leaflet + OSM 真實地圖
│   │   │   ├── bookstore/ (list, detail, hooks, presentation, tests)
│   │   │   ├── search/searchBookstores.ts
│   │   │   ├── auth/ (AuthProvider, LoginPage, RegisterPage, validation, tests)
│   │   │   ├── contribution/ContributionPage.tsx
│   │   │   └── home/HomePage.tsx
│   │   ├── lib/ (env, supabase, basePath, i18n, format, errors)
│   │   ├── pages/NotFoundPage.tsx
│   │   ├── services/ (bookstores, bookstoreMapper, contributions)
│   │   ├── types/views.ts
│   │   └── test/ (setup, fixtures, auth helpers)
│   ├── scripts/postbuild.mjs               dist/404.html + .nojekyll
│   ├── public/favicon.svg
│   ├── index.html, vite.config.ts, vitest.config.ts, tsconfig*.json, package.json
├── packages/
│   ├── shared/src/{constants,types,index}.ts
│   ├── database/src/index.ts
│   └── data-tools/src/{canonical,schema,validate,csv,input,import-plan,export,index}.ts
│       └── tests/{fixtures,validation,csv,import-plan}.test.ts
├── supabase/
│   ├── config.jsonc                        Supabase CLI 3.8 設定（取代 config.toml）
│   ├── migrations/ (7 個 .sql)
│   └── seed/seed.sql                       無虛構資料（no-op）
├── data/
│   ├── snapshots/bookstores.json           正式基線快照（0 筆）
│   ├── schemas/{bookstore.schema.json,import.schema.json}
│   ├── dictionaries/{districts,categories,statuses}.json
│   └── imports/{README.md,template.csv}
├── scripts/
│   ├── validate-data/index.ts
│   ├── import-data/index.ts
│   ├── export-data/index.ts
│   ├── verify-pages-build.mjs
│   ├── db/{test-container.mjs,reset-test-db.ts}
│   ├── _shared/cli.ts
│   └── (db scripts)
├── tests/
│   ├── helpers/db.ts
│   ├── database/{schema,security,moderation,storage}.test.ts
│   ├── data-tools/import-export.integration.test.ts
│   ├── validation/workflows.test.ts
│   └── database/supabase-bootstrap.sql      測試平台 bootstrap（非 production migration）
├── docs/
│   ├── README.md
│   └── reports/stage1/                     12 份必要文件 + 本報告 + README
├── .github/workflows/{ci.yml,deploy-pages.yml,data-import.yml}
├── package.json, pnpm-workspace.yaml, pnpm-lock.yaml
├── tsconfig.base.json, tsconfig.tests.json, eslint.config.js, .prettierrc.json
├── vitest.config.ts, vitest.db.config.ts
├── .env.example, .gitignore, .editorconfig, README.md, LICENSE
```

（前端 `src/app/`、`src/components/` 等按功能拆分；完整檔案可由目錄直接檢視。）

核心入口：

- 前端：`apps/web/src/main.tsx` → `App.tsx`；`apps/web/src/index.css`。
- DB：`supabase/migrations/20261231000100…000700`。
- 資料工具：`packages/data-tools/src/index.ts`；CLI scripts 如上。
- CI：`.github/workflows/ci.yml`、`deploy-pages.yml`、`data-import.yml`。
- 文件索引：`docs/reports/stage1/README.md`。

---

## 3. 資料庫表與關係清單

### 3.1 表（10）

| 表                     | 用途                                                                                    | 關鍵關聯                                                                                                               |
| ---------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `profiles`             | 使用者 profile / 角色（MEMBER, MODERATOR, ADMIN）                                       | `id → auth.users.id` CASCADE；由 auth trigger 自動建立                                                                 |
| `bookstores`           | 正式書店主檔（slug、名稱、狀態、`version`、`verified_at`）                              | 被 locations / categories link / hours / images / data_sources / contributions target 引用                             |
| `bookstore_locations`  | 一店多門店；18 區 enum、香港座標範圍、`is_primary`                                      | `bookstore_id → bookstores` CASCADE；`(id, bookstore_id)` 唯一供複合 FK                                                |
| `categories`           | 13 個受控類別字典（migration seed）                                                     | 被 `bookstore_categories` 引用（RESTRICT）                                                                             |
| `bookstore_categories` | 書店 ↔ 類別多對多                                                                       | 複合 PK `(bookstore_id, category_id)`                                                                                  |
| `opening_hours`        | 每週/特別日期/休息/24h/多時段/有效期/跨午夜                                             | `(location_id, bookstore_id) → bookstore_locations` CASCADE；trigger 防重疊                                            |
| `bookstore_images`     | 圖片 metadata：路徑/Bucket/類型/來源/版權/審核/公開/封面/檔案資訊                       | `bookstore_id → bookstores`；`(location_id, bookstore_id)` SET NULL；`contribution_id UNIQUE → contributions` SET NULL |
| `data_sources`         | 逐欄位來源、類型、URL、採集/核實時間、可信度 1–5                                        | `bookstore_id → bookstores`；可選 location/contribution/created_by                                                     |
| `contributions`        | 社區投稿（6 類型、5 狀態、不可變 payload、審核者/時間/備註）                            | `submitted_by`、`reviewer_id → profiles`；target bookstore/location RESTRICT                                           |
| `audit_logs`           | Append-only 審計（表、record、action、actor、old/new、changed_fields、contribution_id） | `actor_id → profiles` SET NULL；`contribution_id → contributions` SET NULL；只由 trigger 寫入                          |

### 3.2 主要關係 / 刪除行為

- `auth.users 1—1 profiles`；`profiles 1—N contributions`（submitted_by RESTRICT、reviewer SET NULL）。
- `bookstores 1—N bookstore_locations`、`opening_hours`、`bookstore_categories`、`bookstore_images`、`data_sources`。
- `bookstores N—N categories` via `bookstore_categories`。
- `bookstore_locations 1—N opening_hours`（location_id 可 NULL = 全店規則）；`bookstore_locations 1—N bookstore_images`（可 NULL）；`bookstore_locations 1—N data_sources`（SET NULL）。
- `contributions 1—0..1 bookstore_images`（ADD_IMAGE）；`contributions 1—N data_sources`、`audit_logs`。
- 防止刪歷史：contributions 對 profiles/submitted_by、bookstores target、locations target 都是 RESTRICT；categories 被使用時 RESTRICT；結業只改 status。
- 版本語意：`bookstores.version` 在自身 UPDATE 或 locations/categories/opening_hours 變更時 +1（images/data_sources 不影響）。
- 詳細 ER 圖、完整欄位/約束/trigger 清單見 [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)、[DATABASE_RELATIONSHIPS.md](DATABASE_RELATIONSHIPS.md)。

---

## 4. RLS 與 Storage 權限實現情況

### 4.1 RLS / GRANT

- **10 張 public 表全部啟用 RLS**；`storage.objects` 亦啟用。
- 角色：`anon`＝ANONYMOUS；`authenticated` + profiles.role＝MEMBER / MODERATOR / ADMIN。
- 存取矩陣（摘要）：
  - 公開目錄 6 表：anon/authenticated SELECT；INSERT/UPDATE/DELETE 僅 ADMIN（RLS `is_admin()`）。
  - `contributions`：authenticated 只可 INSERT 自己的 PENDING（RLS WITH CHECK）＋ SELECT 自己；staff SELECT 全部；**無 UPDATE/DELETE GRANT**；狀態只可經 `review_contribution()`。
  - `profiles`：本人可 SELECT/更新 display_name/avatar_url（column GRANT）；staff SELECT 全部；`role` 不可由 API 更新；角色變更只限 ADMIN 經 `admin_set_user_role()`，且不可降級最後 ADMIN。
  - `bookstore_images`：公開 SELECT 僅 `is_public + APPROVED + 合格版權 + public bucket`；member 可 SELECT 自己、INSERT 自己連結 ADD_IMAGE contribution 的 pending metadata、DELETE 自己 PENDING/REJECTED；staff SELECT 全部；ADMIN 可 update/delete（正式流程走 RPC）。
  - `data_sources` / `audit_logs`：staff SELECT；data_sources 只有 ADMIN 寫；audit_logs 只由 DEFINER trigger 寫，client 無寫 grant。
- **GRANT 第二道防線**：明確 REVOKE ALL 後逐項授予；schema/private/function 權限收緊。
- **交易式審核 RPC**：`review_contribution` 內檢查角色、非本人投稿、狀態機；核准時在單一交易完成正式表寫入、data_source、audit、contribution 狀態/ reviewer/note；任何錯誤 rollback；已測 duplicate slug、壞座標、stale version、缺版權、缺 Storage 副本等。
- **其他 RPC**：`admin_set_user_role`（ADMIN、最後 ADMIN 保護、audit）、`admin_delete_bookstore_image`（ADMIN、metadata only + audit）。

### 4.2 Storage

- Buckets：`bookstore-pending`（private）、`bookstore-public`（public）；`file_size_limit=5242880`、`allowed_mime_types={image/jpeg,image/png,image/webp,image/avif}`。
- 路徑：pending `{user_id}/{contribution_id}/{filename}`；public `{bookstore_id}/{image_id}/{filename}`；filename 限安全字元與四種圖檔副檔名。
- Policies（`storage.objects`）：
  - pending SELECT：owner（folder[1]=auth.uid()）或 staff。
  - pending INSERT：auth 使用者本人、foldername 長度 2、第二段是自己仍在 PENDING/NEEDS_REVISION 的 ADD_IMAGE contribution、名稱 regex 合格。
  - pending DELETE：owner 且 contribution 仍開放。
  - public SELECT：所有人（bucket public）；**無 client INSERT/UPDATE/DELETE policy**（只有 service_role/編排器可寫）。
- 兩階段核准契約（重要）：RPC **不**直接改 `storage.objects`；DB 只驗證 public 副本存在（`STORAGE_NOT_READY` 否則 rollback）＋版權合格，然後原子更新 metadata/contribution/audit。可信編排器（Stage 2 Edge Function）用 Storage API copy → RPC → 失敗補償／成功清理 pending。`admin_delete_bookstore_image` 只刪 metadata，Storage 實體由編排器清理。
- 已測：pending 路徑隔離（他人/其他 contribution/public bucket/非法檔名/過深路徑/已拒 contribution/anon）、版權與審核狀態、public 只能由 approved metadata 看到、封面唯一與替換、刪除、rollback。
- 尚未實作／未測：真正呼叫 Storage API 的伺服器端編排器、圖片上載 UI、真實 Storage API 的 MIME/size 拒絕。詳見 [SECURITY_AND_RLS.md](SECURITY_AND_RLS.md)、[IMAGE_STORAGE_POLICY.md](IMAGE_STORAGE_POLICY.md)、[KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)。

---

## 5. 資料匯入匯出功能實現情況

### 5.1 已實現

- **JSON Schema 2020-12**：`bookstore.schema.json`、`import.schema.json`，Ajv 2020-12 + formats 實際編譯驗證；另有 semantic 驗證（重複 id/slug、全域 nested id、location 參照、hours 重疊/跨午夜、封面唯一、content hash、schema 版本）。
- **字典**：districts 18、categories 13、statuses 全部 enum；由測試對照 `@hkb/shared`；SQL enum 同步（ISLANDS 而非虛構 TIN_SHUI_WAI）。
- **快照**：`data/snapshots/bookstores.json` 基線空；`exportSnapshot()` 以 REPEATABLE READ READ ONLY 交易匯出正式書店 + 門店 + 類別 + 營業時間 + **公開已核准** 圖片 metadata + 來源；輸出 schema/data version、generated_at、generator、content_hash；匯出後自檢 schema。
- **CSV 映射**：25 欄；一列一門店；同 id/slug 分組；categories `|` 聯集；opening_hours JSON cell；pins 保留；缺 id 以 uuidv5 穩定生成；完整錯誤代碼與行號；`snapshotToCsv` 可 round-trip。
- **匯入流程**：`pnpm data:import` 預設只 preview；`--execute --confirm <plan_id>` 才寫入；plan_id 綁定輸入＋data_version＋DB 現況；transaction + advisory lock；pins（version/updated_at）雙重檢查；建立寫入 BULK_IMPORT provenance；更新替換子資料並 bump 父書店 version；任何衝突或 SQL 錯誤全批 rollback。
- **衝突防護**：stale / missing pins / slug owned by other / id-slug mismatch / duplicate incoming 全部 conflict；`POSSIBLE_DUPLICATE` 只警告；Supabase 子表變更經 child-touch trigger 令父 version 提升，舊 GitHub 快照不能覆蓋。
- **CLI**：`validate:data`、`data:import`、`data:export`（JSON/CSV/stdout）；`DATABASE_URL` 只存在 server/CLI env，不會進瀏覽器。
- **GitHub 管理**：`data-import.yml` 手動 workflow（`data-maintenance` env、預設 preview、execute 需 confirm_plan、secret `SUPABASE_DB_URL`）。

### 5.2 已驗證

- 21 個 data-tools unit tests + 5 個真實 DB integration tests 全部 passed。
- 手動 CLI：preview create 1 → execute → export JSON + CSV（1 書店）→ validate 通過 → 匯出 CSV preview 為 update 1；空模板被 `EMPTY_CSV` 拒絕。
- 詳細格式/規則/conflict codes 見 [DATA_IMPORT_EXPORT.md](DATA_IMPORT_EXPORT.md)。

### 5.3 尚未做

- 管理員批次匯入不會改 images/sources（刻意）；沒有自動 sync snapshot PR；沒有 UI diff；大檔案非串流。見 [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)。

---

## 6. GitHub Actions 配置情況

| Workflow           | 觸發            | 內容                                                                                                                                                                                                     |
| ------------------ | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`           | PR、手動        | `quality`：frozen install → typecheck → lint → format:check → validate:data → unit → web → build → verify:pages；`database`：postgres:16 service → db:test:reset → test:db → test:data:integration       |
| `deploy-pages.yml` | push main、手動 | `verify` + `database` 全過 → `build`（必要 Supabase secrets 檢查 → build → verify:pages → configure-pages → upload-pages-artifact apps/web/dist）→ `deploy`（github-pages environment、deploy-pages@v4） |
| `data-import.yml`  | 僅手動 dispatch | data-maintenance environment；validate file；預設 preview；execute=true 時必須 confirm_plan；`SUPABASE_DB_URL` 只存在 job env                                                                            |

- Pages base：`VITE_BASE_PATH=/${{ github.event.repository.name }}/`；Vite normalize；postbuild 產生 404.html + .nojekyll；本地 `verify:pages` 通過。
- 無 service role key 在 client env；deploy build 只接受三個 `VITE_*` secrets + 必要檢查。
- **遠端未執行**：沒有 git remote、`gh` 憑證失效、無 Secrets/Pages 設定；故 I 項為 PASS_WITH_REVIEW。設定步驟見 [GITHUB_DEPLOYMENT.md](GITHUB_DEPLOYMENT.md)。

---

## 7. 測試執行命令及真實結果

```bash
# 品質
pnpm typecheck                                   # PASS (exit 0)
pnpm lint                                        # PASS (0 errors, 0 warnings)
pnpm format:check                                # PASS
pnpm validate:data                               # PASS: 0 bookstores snapshot; 18 districts/13 categories
pnpm test:unit                                   # 4 files, 27 passed
pnpm test:web                                    # 12 files, 41 passed

# 真實 PostgreSQL 16
pnpm db:test:start
pnpm db:test:reset                               # 7 migrations applied
pnpm test:db                                     # 4 files, 32 passed
pnpm test:data:integration                       # 1 file, 5 passed

# 建置與 Pages
pnpm build                                       # PASS
pnpm verify:pages                                # PASS (base=/hk-bookstore-atlas/, 404 fallback)
```

- **總計 105 / 105 tests passed**（27 + 41 + 32 + 5）。
- DB 測試連線：`postgresql://postgres:postgres@127.0.0.1:55432/atlas_test`（Docker `postgres:16` + `tests/database/supabase-bootstrap.sql`）。
- 所有測試輸出/逐項對應/環境邊界見 [TEST_REPORT.md](TEST_REPORT.md)。
- 手動 CLI 驗證結果：plan `sha256:23649b42…` create 1 → execute OK → export 1 bookstore → JSON/CSV validate OK → CSV preview update 1。
- 沒有使用固定 JSON 冒充資料庫測試；沒有使用 SQL mock；前端 UI 測試以 jsdom 執行（非後端驗證），資料庫與權限結論全部來自真實 PostgreSQL。

---

## 8. 尚未完成事項

1. **遠端部署**：GitHub repo / remote、Secrets、Pages 設定、首次 CI/Deploy 遠端執行。
2. **Supabase 雲端專案**：`supabase link` + `db push`、Auth URL 設定、首位 ADMIN。
3. **Supabase CLI 本地完整堆疊**：本機 Docker 映像拉取 TLS 失敗；改用 postgres:16 + bootstrap 驗證。需在網路正常環境或真實 Supabase 再驗證。
4. **可信 Storage 編排器（Edge Function）**：圖片核准的 Storage API copy / 失敗補償 / 清理，及管理員刪除的 Storage API remove；目前只有 DB 兩階段契約與 RLS/測試。
5. **圖片上載 UI 與審核工作台**：投稿頁 ADD_IMAGE 停用；無 `/moderation` 介面。
6. **真實瀏覽器 E2E / 視覺測試**：無 Playwright；Leaflet 實際渲染、OSM 瓦片、Google Maps iframe、流動版面幾何未自動驗證。
7. **英文頁面文案**：只有 shell 字典；頁面正文仍 zh-HK。
8. **正式書店資料**：`data/snapshots/bookstores.json` 仍為空；需以真實查證資料建立首批正式記錄。
9. **備份還原演練、CSP、CAPTCHA/rate limit、MFA、通知、密碼重設**等運維/帳戶功能。

完整限制與優先級見 [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)。

---

## 9. 需要用戶提供的外部配置

| 配置                                         | 用途                                                 | 放置位置                                                            |
| -------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------- |
| GitHub repository + push 權限                | CI/Pages/PR 流程                                     | 用戶 GitHub；`git remote add origin …`；`gh auth login`             |
| GitHub Pages 啟用                            | 部署靜態站                                           | Repo Settings → Pages → Source: GitHub Actions                      |
| `VITE_SUPABASE_URL`                          | 瀏覽器 Supabase URL                                  | GitHub Secret + 本地 `.env.local`                                   |
| `VITE_SUPABASE_ANON_KEY`                     | 瀏覽器 anon/publishable key（不可用 service role）   | GitHub Secret + 本地 `.env.local`                                   |
| `VITE_GOOGLE_MAPS_API_KEY`                   | 詳情頁 Google Maps Embed（可選；限制 HTTP referrer） | GitHub Secret + 本地 `.env.local`；Google Cloud 啟用 Maps Embed API |
| `SUPABASE_DB_URL`                            | data-import workflow / CLI / 匯入匯出（server-only） | GitHub `data-maintenance` environment Secret；本地 `.env.local`     |
| Supabase 專案 + DB 密碼 / anon key           | 真實後端                                             | 用戶 Supabase Dashboard；執行 migrations                            |
| Supabase Auth URL Configuration              | 電郵驗證/登入回跳                                    | Supabase Dashboard → Authentication → URL Configuration             |
| 可拉取 Supabase Docker images 的網路（可選） | 本地完整 Supabase 堆疊                               | 修復 Docker registry TLS 或使用 hosted Supabase                     |

---

## 10. 下一階段建議（Stage 2）

1. **完成外部環境接線**：GitHub + Pages + Supabase cloud（staging/prod）＋ secrets；讓 CI/deploy workflow 真正跑一次；`supabase db push`；設定首位 ADMIN。
2. **實作 Storage 編排器**（Edge Function `review-contribution`）：JWT 驗證、Storage API copy、呼叫 RPC、補償/清理、管理員刪除清理；用真實 Storage API integration test 驗證。
3. **圖片上載 UX + 審核工作台**：contribute ADD_IMAGE 上載佇列、pending 圖片預覽（signed URL）、佇列認領、diff/payload 預覽、核准/退回/需修訂。
4. **真實數據導入**：以人工查證方式收集首批香港書店，走 moderation 或受控匯入；匯出 `data/snapshots/bookstores.json` 並以 PR 保存版本。
5. **E2E / 視覺與可及性測試**：Playwright（首頁 Leaflet、Google Maps 有/無 key、登入註冊、投稿、流動 menu、Pages subpath refresh）。
6. **國際化**：抽取所有頁面文案為 zh-HK/en，加語言切換。
7. **運維強化**：定期快照 PR、備份還原演練、Storage 孤兒清理、CSP/headers、CAPTCHA/rate limit、MFA 指引、通知。

---

## 交付文件索引（`docs/reports/stage1/`）

[README](README.md) · [STAGE1_EXECUTIVE_SUMMARY](STAGE1_EXECUTIVE_SUMMARY.md) · [SYSTEM_ARCHITECTURE](SYSTEM_ARCHITECTURE.md) · [DATABASE_SCHEMA](DATABASE_SCHEMA.md) · [DATABASE_RELATIONSHIPS](DATABASE_RELATIONSHIPS.md) · [SECURITY_AND_RLS](SECURITY_AND_RLS.md) · [IMAGE_STORAGE_POLICY](IMAGE_STORAGE_POLICY.md) · [DATA_IMPORT_EXPORT](DATA_IMPORT_EXPORT.md) · [GITHUB_DEPLOYMENT](GITHUB_DEPLOYMENT.md) · [LOCAL_DEVELOPMENT](LOCAL_DEVELOPMENT.md) · [TEST_REPORT](TEST_REPORT.md) · [KNOWN_LIMITATIONS](KNOWN_LIMITATIONS.md) · [STAGE1_HANDOVER](STAGE1_HANDOVER.md) · **FINAL_REPORT**（本文件）
