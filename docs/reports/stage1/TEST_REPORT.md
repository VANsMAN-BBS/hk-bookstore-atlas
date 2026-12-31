# Stage 1 Test Report

- **執行日期**：2026-12-31
- **主機**：Windows x64 開發機（工作目錄 `E:\Opencode_project\hk-bookstore-atlas`）
- **Node.js**：v24.22.1　**pnpm**：12.18.0　**Docker**：29.8.0（Linux engine）
- **測試用 PostgreSQL**：Docker 容器 `hkb-postgres-test`，image `postgres:16`，host `127.0.0.1:55432`，DB `atlas_test`
- **Supabase CLI**：3.8.0（可用，但 `supabase start` 因 Docker 映像拉取 TLS 失敗，未用於本次測試；見第 5 節）
- **測試總數**：**105 / 105 passed**（27 unit + 41 web + 32 real-DB/RLS + 5 data integration），另含手動 CLI 流程與 build/Pages 驗證

> 所有數字都是本次實際執行輸出。DB 測試不是 SQL mock：它們連到真實 PostgreSQL 16，以真實 role、JWT claim 設定、交易、trigger、RLS、RPC 執行；測試用 bootstrap 只補 Supabase 平台 schema，詳見下方「測試環境的誠實邊界」。

## 1. 指令與結果

| 指令                             | 結果      | 實際摘要                                                                                                                     |
| -------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | ✅        | 依賴安裝成功；lockfile 與 workspace 一致（pnpm 12 需允許 esbuild build script，已寫入 `pnpm-workspace.yaml` `allowBuilds`）  |
| `pnpm typecheck`                 | ✅ exit 0 | shared / database / data-tools / web（app + node config）+ `tsc -p tsconfig.tests.json` 全數通過                             |
| `pnpm lint`                      | ✅ exit 0 | ESLint 9，0 errors / 0 warnings                                                                                              |
| `pnpm format:check`              | ✅        | `All matched files use Prettier code style!`                                                                                 |
| `pnpm validate:data`             | ✅        | `Snapshot OK: 0 bookstore(s) · schema 1.0.0 · data 2026.12.31.0`；`Dictionaries OK: 18 districts · 13 categories · statuses` |
| `pnpm test:unit`                 | ✅        | 4 files，**27 passed**（data-tools 21 + workflow/secret/dictionary 6）                                                       |
| `pnpm test:web`                  | ✅        | 12 files，**41 passed**                                                                                                      |
| `pnpm db:test:reset`             | ✅        | drop/recreate schemas → bootstrap → 依序套用全部 7 個 migration（000100…000700）                                             |
| `pnpm test:db`                   | ✅        | 4 files，**32 passed**（schema 9、security 13、moderation 6、storage 4）                                                     |
| `pnpm test:data:integration`     | ✅        | 1 file，**5 passed**                                                                                                         |
| `pnpm build`                     | ✅        | Vite 8 + tsc 成功；主 chunk 496.75 kB（gzip 145.55 kB）；路由/Leaflet 分割；無 >500 kB 警告                                  |
| `pnpm verify:pages`              | ✅        | `GitHub Pages build verification OK (base=/hk-bookstore-atlas/, deep-link 404 fallback present).`                            |
| 手動 CLI 流程                    | ✅        | 見第 4 節（preview → execute → export JSON/CSV → validate → CSV preview update）                                             |
| GitHub Actions 遠端              | ❌ 未執行 | 無 git remote／`gh` 憑證無效／無 Secrets；YAML 由 unit tests 驗證，Pages 產物已本地驗證                                      |

最後一次全量指令：

```bash
pnpm typecheck && pnpm lint && pnpm format:check && pnpm validate:data
pnpm test:unit && pnpm test:web
pnpm db:test:start && pnpm db:test:reset
pnpm test:db && pnpm test:data:integration
pnpm build && pnpm verify:pages
```

## 2. 測試對照規格要求

### 2.1 資料庫測試（`tests/database/schema.test.ts`，9 tests）

| 規格要求     | 實際測試                                                                                                                                                                      | 結果 |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| 書店記錄建立 | `bookstores > creates a bookstore, enforces unique slug and name, and keeps closed records with versioned audit`；`accepts every required bookstore status including UNKNOWN` | ✅   |
| 多門店關聯   | `bookstore_locations > supports multiple branches, one primary, controlled districts and coordinate bounds`；cascade 測試                                                     | ✅   |
| 多類別關聯   | `categories and many-to-many associations > ships the full controlled dictionary and supports multiple categories per bookstore`                                              | ✅   |
| 多營業時段   | `opening_hours > supports multiple periods, closed days, 24h, special dates, validity windows and explicit cross-midnight rules`（一 09–13 + 14–19 兩行；重疊拒絕）           | ✅   |
| 書店關閉狀態 | `status = PERMANENTLY_CLOSED` 更新後列仍存在，version 1→2，audit old/new 完整                                                                                                 | ✅   |
| 圖片審核狀態 | `bookstore_images metadata constraints > separates upload, copyright, review and public-display states`（PENDING/APPROVED、版權、Bucket、封面、MIME/大小/路徑）               | ✅   |
| 社區提交狀態 | `contributions ... > enforces contribution payload immutability, targets, statuses and history-preserving FKs`；完整狀態流在 moderation tests                                 | ✅   |
| 外鍵約束     | 不存在 bookstore/category/contribution/location、跨書店 location composite FK、FK RESTRICT（貢獻/類別/使用者）、CASCADE 皆有測試                                              | ✅   |
| 唯一約束     | 重複 slug、重複 primary、重複封面、重複 bookstore_categories 皆拒絕                                                                                                           | ✅   |
| 非法座標拒絕 | lat 30.5 / 22.6+、lng 100 / 114.5+ 拒絕；邊界 22.6/114.5 與 18.0/113.8 接受                                                                                                   | ✅   |
| 額外         | 資料來源 trust 0/6、field_name、未知欄位；name 必填、官方網站 URL 格式；opening_hours 有效期與 location scope                                                                 | ✅   |

### 2.2 權限測試（`security.test.ts` 13、`moderation.test.ts` 6、`storage.test.ts` 4；全部真 DB）

| 規格要求                       | 實際測試                                                                                                                                                                                                                                                                                                                           | 結果 |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| 匿名用戶不能提交               | `anonymous visitors > cannot submit contributions, read private tables or write formal data`（contributions、profiles、audit_logs、data_sources、bookstores 全部拒絕）                                                                                                                                                             | ✅   |
| 註冊用戶可以提交               | `registered MEMBER permissions > can submit a PENDING contribution for themselves and read it back`                                                                                                                                                                                                                                | ✅   |
| 普通用戶不能修改正式書店       | `cannot directly insert, update or delete formal bookstore data`（UPDATE 0 rows、INSERT RLS error、DELETE 0 rows；location 同樣）                                                                                                                                                                                                  | ✅   |
| 普通用戶不能審核提交           | `cannot approve its own contribution or directly update/delete contributions`；`review_contribution` MEMBER → `FORBIDDEN`；直接 UPDATE/DELETE → permission denied                                                                                                                                                                  | ✅   |
| 用戶不能修改自己的角色         | `lets a member edit only their own display fields and never their role`（`UPDATE profiles SET role='ADMIN'` → permission denied；混合更新亦拒絕；DB role 不變）；`restricts role changes to ADMIN through the audited RPC and blocks self-escalation`（MEMBER/MODERATOR RPC → FORBIDDEN；ADMIN 可；最後 ADMIN 不可降級；寫 audit） | ✅   |
| 用戶不能讀取其他用戶的私有提交 | `cannot read another member's private contribution`（A 只見 A、B 只見 B、MODERATOR 見全部）；`cannot read staff-only provenance or audit tables`（MEMBER 見 0，MODERATOR 見資料）                                                                                                                                                  | ✅   |
| 未審核圖片不能公開訪問         | `storage.test.ts` 全 4 tests；`moderation.test.ts` 的 `COPYRIGHT_REQUIRED`、`STORAGE_NOT_READY`、拒絕後仍私有；`bookstoreMapper.test.ts` 前端再過濾                                                                                                                                                                                | ✅   |
| 社群不能自行批准/偽造          | `cannot forge authorship, status, reviewer fields or skip moderation`（submitted_by、status APPROVED、reviewer 全部拒絕）                                                                                                                                                                                                          | ✅   |
| 審核流程/交易一致性            | `moderation.test.ts` 6 tests：NEW_BOOKSTORE 核准與 rollback（重複 slug、壞座標）；UPDATE_BOOKSTORE 版本 pin/stale conflict/結業保留；ADD/UPDATE_LOCATION；REPORT_ERROR/revision/rejection/自我審核；ADD_IMAGE 全流程                                                                                                               | ✅   |
| 所有權限表啟用 RLS             | `defence in depth > keeps RLS enabled on every application table and both storage buckets enforce limits`（10 表 + storage.objects；bucket public/size/MIME）                                                                                                                                                                      | ✅   |
| Storage 路徑隔離               | `storage.test.ts > pending Storage bucket policies`：他人資料夾、他人 contribution、public bucket、非法副檔名、過深路徑、已拒絕 contribution、匿名上載全部拒絕；owner 可上載/刪除自己的                                                                                                                                            | ✅   |

**DB 測試 harness 機制**：`withRole()` 在交易內 `set local role anon|authenticated` 並設定 `request.jwt.claims`/`request.jwt.claim.sub`，執行後 rollback；需持久化的審核流程用 `withRoleCommit()`，失敗自動 rollback。這與 PostgREST 設定 DB role + JWT claims 的機制一致。

### 2.3 資料工具測試（unit 21 + integration 5）

| 規格要求                       | 實際測試                                                                                                                                                                    | 結果 |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| 合法 JSON 通過                 | `validation.test.ts > accepts a complete canonical snapshot`；`accepts the empty repository snapshot...`；`validateImportBatchData > accepts valid JSON records...`         | ✅   |
| 非法 JSON 拒絕                 | `schema.ts` parse/validation：缺欄位、型別錯、未知 property、enum、pattern、min/max；`input.ts` JSON.parse 錯誤（`INVALID_JSON`）；workflow CLI 以 `EMPTY_CSV`/invalid 測試 | ✅   |
| 缺少必需欄位拒絕               | snapshot 缺 `slug` → `SCHEMA_REQUIRED`；import batch 缺 `slug` → `SCHEMA_REQUIRED`；CSV 缺必要表頭 → `MISSING_CSV_COLUMN`                                                   | ✅   |
| 重複 slug 偵測                 | snapshot 重複 slug → `DUPLICATE_SLUG`；import batch → `DUPLICATE_SLUG`；plan → `DUPLICATE_INCOMING_SLUG`；CSV 同書店多列為合法分組、未知/衝突有錯誤                         | ✅   |
| 無效 UUID 拒絕                 | snapshot `id: 'not-a-uuid'` → `SCHEMA_PATTERN` + `SCHEMA_FORMAT`                                                                                                            | ✅   |
| 無效座標拒絕                   | lat 51.5、30.2；lng 200、0.1 → `SCHEMA_MAXIMUM/MINIMUM`；CSV `INVALID_LATITUDE/LONGITUDE`；semantic 測試                                                                    | ✅   |
| 未知類別拒絕                   | snapshot/import `SCHEMA_ENUM`；CSV 轉換後 schema 拒絕                                                                                                                       | ✅   |
| CSV 轉換                       | `csv.test.ts` 5 tests：分組/多門店/類別聯集/時間正規化/穩定 UUID/pins/錯誤；snapshot→CSV→import round-trip                                                                  | ✅   |
| 匯入預覽                       | `import-plan.test.ts`：create/update pins/stale/unpinned/identity/duplicate warnings；preview 不寫 DB；wrong confirm → `ImportPlanMismatchError`；plan id 確定性            | ✅   |
| 資料匯出                       | integration：空 DB 匯出有效空快照；create 後匯出 canonical/deterministic；更新後匯出 v2；只含公開核准圖片欄位；`validateSnapshotData` 通過                                  | ✅   |
| 快照 Schema 版本檢查           | `schema_version` `1.1.0` 與 `2.0.0` → `UNSUPPORTED_SCHEMA_VERSION`（2.0.0 另有 SCHEMA_PATTERN）                                                                             | ✅   |
| 衝突防止覆蓋較新 Supabase 修改 | integration：stale pins、缺 pins、Supabase 改 location 令 bookstore version +1 後，已 preview 的 GitHub 批次被 `ImportPlanConflictError` 拒絕、地址未覆蓋                   | ✅   |
| 交易原子性                     | integration：批次中第二筆 location PK 衝突 → 第一筆 bookstore 也 rollback（bookstores=1、locations=2、atomic_stores=0、insert audits=1）                                    | ✅   |
| CSV 端到端                     | integration：snapshotToCsv → csvToImportBatch → preview → execute → export                                                                                                  | ✅   |

### 2.4 前端測試（`apps/web`，12 files / 41 tests）

| 規格要求              | 實際測試                                                                                                                                                                                                | 結果                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| 頁面正常載入          | `HomePage.test.tsx`（hero、未設定/載入/錯誤/有資料）、`BookstoreListPage.test.tsx`（卡片、空狀態、未設定）、`BookstoreDetailPage.test.tsx`（詳情、404、錯誤/未設定）                                    | ✅                            |
| 導航可用              | `SiteHeader.test.tsx`（品牌、主要連結、流動選單開合、點擊後路由切換並自動關閉、登出回首頁、footer/skip link）                                                                                           | ✅                            |
| 登入表單校驗          | `validation.test.ts` + `LoginPage.test.tsx`（空值、無效電郵、不呼叫 signIn、成功導向安全 next、伺服器錯誤 alert、未設定提示、已登入面板）                                                               | ✅                            |
| 註冊表單校驗          | `RegisterPage.test.tsx`（必填、電郵、密碼強度/長度、確認不一致、成功導向、需電郵確認面板、伺服器錯誤）                                                                                                  | ✅                            |
| 流動端基礎佈局        | `SiteHeader.test.tsx` 的流動選單互動、`ErrorBoundary.test.tsx` fallback；響應式 Tailwind class 與 layout breakpoint 已實作，但 **jsdom 不計算 CSS 版面**，未做真實瀏覽器視覺/像素測試                   | ✅（互動）/ ⚠️（無 E2E 視覺） |
| GitHub Pages 路徑適配 | `basePath.test.ts`（normalize `/repo`、`/repo/`、root、巢狀；`appPath`；`safeNextPath` 防 open redirect）；`pnpm build` + `verify:pages` 驗證產物 asset URL 全部帶 `/hk-bookstore-atlas/`、404 fallback | ✅                            |
| 投稿骨架/表單         | `ContributionPage.test.tsx`（未登入 gating、未設定 disabled、REPORT_ERROR 真實 insert payload 呼叫、成功收據、無目標/壞 JSON 校驗、ADD_IMAGE 停用）                                                     | ✅                            |
| 其他                  | `searchBookstores.test.ts`、`bookstoreMapper.test.ts`（relation 映射、排序、私有圖片過濾、URL fallback）、`basePath.test.ts` 的 i18n 字典 key parity                                                    | ✅                            |

## 3. 測試檔與數量

| 檔案                                                 | Tests                                   |
| ---------------------------------------------------- | --------------------------------------- |
| `packages/data-tools/tests/validation.test.ts`       | 8                                       |
| `packages/data-tools/tests/csv.test.ts`              | 5                                       |
| `packages/data-tools/tests/import-plan.test.ts`      | 8                                       |
| `tests/validation/workflows.test.ts`                 | 6（3 workflow 結構 + 3 secret hygiene） |
| `apps/web/src/...`（12 個 `*.test.ts(x)`）           | 41                                      |
| `tests/database/schema.test.ts`                      | 9                                       |
| `tests/database/security.test.ts`                    | 13                                      |
| `tests/database/moderation.test.ts`                  | 6                                       |
| `tests/database/storage.test.ts`                     | 4                                       |
| `tests/data-tools/import-export.integration.test.ts` | 5                                       |
| **合計**                                             | **105**                                 |

## 4. 手動 CLI 驗證（真實測試 DB）

以 `packages/data-tools/tests/fixtures.ts` 的虛構測試書店產生臨時快照／CSV（`.tmp-cli`，驗證後已刪除；未寫入 `data/snapshots/bookstores.json`）：

1. `pnpm validate:data -- --file .tmp-cli/import.csv` → `CSV import OK: 1 bookstore(s) from 1 row(s)`。
2. `pnpm data:import -- --file .tmp-cli/import.json --data-version 2026.12.31.cli`（preview）→ `valid: true`、`plan_id: sha256:23649b42bead9844a7ab6484687448bd9771bce135b2c026b32ba45609a2b7ef`、`summary: {create:1, update:0}`，DB 仍 0 筆。
3. `--execute --confirm <plan_id>` → exit 0、`applied: {create:1, update:0}`。
4. `pnpm data:export -- --out .tmp-cli/export.json --data-version 2026.12.31.cli` → `Exported 1 bookstore(s) · schema 1.0.0 · data 2026.12.31.cli`；`validate:data --file export.json` → `Import JSON OK: 1 bookstore record(s)`。
5. 匯出 CSV → validate OK；再 `data:import --file export.csv --format csv` preview → `valid: true`、`summary: {create:0, update:1}`、`itemAction: update`。
6. 空模板 `data/imports/template.csv` → preview `valid: false`、`EMPTY_CSV`（exit 1），符合預期。

## 5. 測試環境的誠實邊界（未執行/未覆蓋）

1. **未跑起 Supabase CLI 本地堆疊**：`supabase start` 在 Docker 拉取 `public.ecr.aws/supabase/postgres:17.12.0.012`、realtime、studio、edge-runtime、logflare 等映像時反覆出現 `failed to copy: tls: bad record MAC`；重試 12 次後仍失敗。`storage-api:v1.112.34` 等部分映像已拉取，但核心 DB image 缺失，故未啟動完整 Supabase。
   - 替代：`postgres:16` + `tests/database/supabase-bootstrap.sql`。已對照真實 storage-api v1.112.34 migration 確認 `storage.foldername` 語意、bucket/object schema 欄位；**未** 在真實 Supabase Auth/Storage HTTP API、PostgREST、Kong 上執行。
   - 未驗證：真實 JWT 簽發流程、CORS、Storage API 的 MIME/size 拒絕、Edge Function、`supabase db push` 對 hosted project。
2. **Storage 檔案複製為模擬**：`moderation.test.ts` 以受信任角色直接 insert/delete `storage.objects` 列，模擬伺服器端 Storage API copy/remove；DB RPC 端 `STORAGE_NOT_READY`/版權/RLS 契約是真實執行的。Stage 2 需實作並在真實 Storage API 測試 Edge Function 編排器。
3. **無真實瀏覽器 E2E**：前端測試在 jsdom；Leaflet 地圖元件在 HomePage test 被替換為 stub；沒有 Playwright 截圖/版面幾何檢查，OSM 瓦片載入與 Leaflet 實際渲染未自動化驗證。
4. **無遠端 GitHub Actions 執行**：workflow YAML/結構/秘密使用由本地 tests 驗證；未 push 到 GitHub，故 CI、Pages、data-import workflow 的遠端 runner 行為未實測。
5. **無雲端備份還原演練**：Storage/DB 遷移備份只有設計與文件，未在真實 Supabase 執行。
6. **`pnpm db:reset`（Supabase CLI 路徑）未執行**；7 個 migration 已在 PostgreSQL 16 經 `scripts/db/reset-test-db.ts` 真實執行。PostgreSQL 17 差異風險低（使用標準 SQL/PLpgSQL），但仍待 hosted/CI 真實環境確認。

以上限制不影響本地已列出的 105 個測試結果，但代表 Stage 1 不能標示為完整 `PASS`；最終狀態為 **`PASS_WITH_REVIEW`**。
