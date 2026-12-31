# 香港書店圖譜 · HK Bookstore Atlas

以香港為地理範圍、**由 GitHub 驅動提交、人工審核與版本管理**的社區協作實體書店資料庫與地圖網站。

**公眾提交資料不需要 HK Bookstore Atlas 網站帳號**：透過 GitHub Issue Forms 提交新書店或更正 → GitHub Actions 自動預檢（格式、重複候選）→ 維護者人工審核 → 審核通過後由 Pull Request 把變更合併入 `data/snapshots/bookstores.json`（正式資料權威版本）。網站（GitHub Pages）只從 Supabase PostgreSQL 讀取已公開的資料；合併到 `main` 的快照透過 Stage 3 同步 workflow 套用到 staging（production 同步尚未開放）。

> **Stage 3 狀態：`PASS_WITH_REVIEW`**（資料採集工作簿、本地圖片庫與 GitHub JSON → Supabase staging 同步）。原始香港書店資料已唯讀抽取成可編輯的本地 Excel 管理工作簿（6 工作表、驗證、篩選、篩選器）與本地圖片資料夾，全部位於 ignored 的 `maintenance/local/`，候選未核實前不會寫入正式快照或 staging。同步引擎支援 validate / diff / plan / execute / verify / status、advisory lock、交易回滾、idempotency、舊 commit 拒絕、漂移偵測與 `sync_runs` 審計；staging 以受保護的 `data-sync` environment 驗證空快照同步（`SYNCED` → `ALREADY_SYNCED`），非空書店雲端同步待人工核實真實資料後才會發生。詳見 [`docs/DATA_INTAKE.md`](docs/DATA_INTAKE.md) 與 [`docs/reports/stage3/`](docs/reports/stage3/README.md)。

> **Stage 2 狀態：`PASS_WITH_REVIEW`**（GitHub 原生提交與審核流程已上線）。網站已移除帳號註冊／登入／站內投稿；Issue Forms、自動預檢、重複候選、人工審核狀態機、審核通過後產生正式資料 PR 均已實現並經真實 GitHub 遠端驗證；部分邊界情境（未授權協作者、已合併 PR、成功更新 PR）未在遠端完整覆蓋，見 [`docs/reports/stage2/KNOWN_LIMITATIONS.md`](docs/reports/stage2/KNOWN_LIMITATIONS.md)。**Stage 2 不包含 Supabase 自動同步**，正式快照目前仍為空。
>
> - 線上網站：<https://vansman-bbs.github.io/hk-bookstore-atlas/>
> - GitHub：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas>
> - 提交新書店：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas/issues/new?template=new-bookstore.yml>
> - 更正書店資料：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas/issues/new?template=update-bookstore.yml>
> - 投稿指南：[CONTRIBUTING.md](CONTRIBUTING.md) · 目前架構：[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
> - 階段報告：[Stage 3](docs/reports/stage3/README.md) · [Stage 2.5](docs/reports/stage2_5/README.md) · [Stage 2](docs/reports/stage2/README.md) · [Stage 1.5](docs/reports/stage1_5/README.md) · [Stage 1](docs/reports/stage1/FINAL_REPORT.md)

> **Stage 2.5 狀態：`PASS_WITH_REVIEW`**（倉庫治理、安全加固與衛生）。GitHub `main` 已由 Ruleset 保護（禁止直接推送／force push／刪除；PR 必須通過 CI 兩個必要檢查），Actions 固定 full SHA、限制白名單並要求 `repo:check`；自動 PR 由 `publish` workflow 以內建 `GITHUB_TOKEN` 核准其 pending `pull_request` CI run（無 PAT）。所有受追蹤檔案已脫敏，並以 `pnpm repo:check` 在本地與 CI 防止敏感資訊、本機路徑、過程文件及受保護檔案回歸。殘餘：舊 Git 歷史仍含 Stage 2.5 前的本機路徑與個人帳號資料（無憑證；未重寫歷史），單人維護故 Ruleset 不設必要審批數；詳見 [`docs/reports/stage2_5/KNOWN_LIMITATIONS.md`](docs/reports/stage2_5/KNOWN_LIMITATIONS.md)。

## 技術棧（已鎖定）

| 層              | 方案                                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 前端            | React 19 + TypeScript 5.9 + Vite 8 + Tailwind CSS 4 + React Router 7                                                                             |
| 地圖            | Leaflet 1.9 + OpenStreetMap 公開瓦片；詳情頁預留 Google Maps Embed API                                                                           |
| 公眾提交 / 審核 | GitHub Issue Forms → Actions 自動預檢／重複候選 → 維護者 review:* 標籤 → Pull Request                                                            |
| 後端 / 資料庫   | Supabase（PostgreSQL、PostgREST/RLS、Storage）；網站只用 publishable key 公開讀取                                                                |
| 套件管理        | pnpm 12 workspace monorepo                                                                                                                       |
| 測試            | Vitest 5、Testing Library、真實 PostgreSQL 整合測試、submission workflow 編排測試                                                                |
| CI/CD           | GitHub Actions、GitHub Pages                                                                                                                     |
| 正式資料管理    | **GitHub `data/snapshots/bookstores.json`（經審核 PR 合併）為權威版本**；Supabase staging 由 Stage 3 同步 workflow 套用（production 同步未開放） |

## 專案結構

```text
apps/web/                  React + Vite 前端（首頁、名錄、詳情、404、Leaflet 地圖；只讀公開資料）
packages/shared/           共用型別、受控字典（18 區、13 類別、狀態、圖片限制）、GitHub 提交 URL 與標籤常數
packages/database/         對應 SQL migration 的手寫資料表 row 型別
packages/data-tools/       JSON Schema 驗證、CSV 映射、匯入規劃/執行、快照匯出、Stage 3 同步引擎
packages/submissions/      Stage 2 GitHub 提交工具：Issue Form 解析、正規化、營業時間、驗證、重複候選、
                           快照建構、留言/PR 文字、GitHub client、編排邏輯與測試
scripts/submission/        workflow 進入點（preflight / publish / lifecycle / moderate）
scripts/data-intake/       唯讀抽取、去重、Excel 工作簿、圖片資料夾、validate / diff / export CLI
scripts/data-sync/         GitHub JSON 快照 → Supabase 同步 CLI（validate / diff / plan / execute / verify / status）
scripts/repo-check/        本地與 CI 共用的倉庫健康／脫敏／Git 排除／Markdown／依賴檢查
scripts/                   validate-data / import-data / export-data / db 測試工具 / Pages 驗證
maintenance/README.md      本地過程／審計資料保留約定（maintenance/local/ 已被 gitignore）
.github/ISSUE_TEMPLATE/    new-bookstore.yml、update-bookstore.yml、config.yml（公開提交表單）
.github/workflows/         CI、GitHub Pages 部署、手動受控匯入、staging 快照同步，以及 validate-submission /
                           publish-approved-submission / submission-pr-lifecycle / moderate-submission / sync-snapshot
data/
  snapshots/bookstores.json  正式資料權威版本（經審核 PR 合併；目前刻意為空，0 書店）
  schemas/                 JSON Schema 2020-12（bookstore.schema.json、import.schema.json）
  dictionaries/            行政區、類別、狀態字典
  imports/                 CSV 模板與匯入流程說明（Stage 3 同步前的受控工具）
supabase/                  8 個 migration（含 Stage 3 sync_runs / sync_state）、RLS、Storage；貢獻表已不被網站使用
tests/                     真實 PostgreSQL schema/RLS/moderation/storage 測試、資料工具整合測試、
                           workflow / Issue Forms / 產品變更靜態測試
docs/ARCHITECTURE.md       目前系統架構（Stage 3 後）
docs/DATA_INTAKE.md        資料採集、工作簿使用與候選匯出指南
docs/reports/stage3/       Stage 3 採集、工作簿、同步引擎、staging 驗證、安全、測試、限制與交接
docs/reports/stage2_5/     Stage 2.5 治理、脫敏、GitHub 規則、workflow 安全、防回歸、測試與交接
docs/reports/stage2/       Stage 2 報告（提交、預檢、審核、PR、安全、測試、限制、交接）
docs/reports/stage1_5/     Stage 1.5 遠端整合報告
docs/reports/stage1/       Stage 1 本地交付歷史報告
CONTRIBUTING.md            公眾提交指南與維護者審核指南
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
pnpm repo:check                   # 倉庫治理：路徑／憑證／Git 排除／Markdown／受保護檔案（與 CI 相同）
pnpm repo:check:paths             # 只跑路徑與隱私檢查（另有 :secrets :gitignore :markdown :health）
pnpm test                         # 單元＋前端測試，不需要 DB（數字見 TEST_REPORT）
pnpm build                        # 生產建置（預設 base=/hk-bookstore-atlas/）
pnpm verify:pages                 # 驗證 Pages base、404 fallback、.nojekyll、無伺服器密鑰

# Stage 2 submission workflow 腳本（由 GitHub Actions 呼叫；本機需 GITHUB_EVENT_PATH / GITHUB_TOKEN）
pnpm submission:preflight         # Issue 自動預檢
pnpm submission:publish           # review:approved 後的正式資料 PR
pnpm submission:lifecycle         # PR closed 後的 Issue 狀態
pnpm submission:moderate          # review:* 標籤狀態機

# Stage 3 本地資料採集與同步（本地產物只留 maintenance/local/，永不直接改正式快照）
pnpm data:intake:build            # 原始來源 → 本地 Excel 工作簿、dataset、圖片資料夾
pnpm data:intake:validate         # 驗證可編輯工作簿
pnpm data:intake:diff             # 工作簿對比正式快照（只讀）
pnpm data:intake:export -- --confirm --reviewer "<REVIEWER>"   # 匯出已確認候選
pnpm data:sync:validate|diff|plan|execute|verify|status -- --env local|staging --commit <sha>
```

### 公眾如何提交資料（GitHub，不需要網站帳號）

| 目的                   | 入口                                                                                                                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 新增一間尚未收錄的書店 | [Issue Form：新增書店](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/issues/new?template=new-bookstore.yml)                                                      |
| 更正／補充已收錄書店   | [Issue Form：更新書店資料](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/issues/new?template=update-bookstore.yml)（或由網站詳情頁「透過 GitHub 提交更正」進入） |

流程：填寫 Issue Form → 機器人自動預檢（格式、缺少欄位、疑似重複書店）並在 Issue 留言 → 直接編輯 Issue 可自動重新預檢 → 維護者人工審核（`review:pending → review:needs-info → review:approved / review:rejected`）→ 通過後 workflow 產生只修改 `data/snapshots/bookstores.json` 的 Pull Request → 維護者檢視合併 → Issue 加上 `sync:pending` 並關閉（Supabase 同步屬 Stage 3）。詳細說明見 [CONTRIBUTING.md](CONTRIBUTING.md)。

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
pnpm db:test:reset                # 重建 schema、bootstrap、套用全部 8 個 migration
pnpm test:db                      # 32 個 schema / RLS / moderation / storage 測試
pnpm test:data:integration        # 16 個真實 DB 匯入匯出與同步整合測試（含 11 個 Stage 3 同步情境）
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

### Stage 2.5 — 倉庫治理與安全（最新）

完整文件位於 [`docs/reports/stage2_5/`](docs/reports/stage2_5/README.md)，本地保留約定見 [`maintenance/README.md`](maintenance/README.md)：

- [STAGE2_5_EXECUTIVE_SUMMARY.md](docs/reports/stage2_5/STAGE2_5_EXECUTIVE_SUMMARY.md) — 最終狀態、工作包、關鍵事實
- [REPOSITORY_HYGIENE_AUDIT.md](docs/reports/stage2_5/REPOSITORY_HYGIENE_AUDIT.md) — Git／檔案分類與程式文件審計
- [SECURITY_AND_REDACTION_AUDIT.md](docs/reports/stage2_5/SECURITY_AND_REDACTION_AUDIT.md) — 脫敏、憑證與歷史檢查
- [GITHUB_GOVERNANCE.md](docs/reports/stage2_5/GITHUB_GOVERNANCE.md) — Ruleset、權限、自動 PR CI 修復
- [WORKFLOW_SECURITY_AUDIT.md](docs/reports/stage2_5/WORKFLOW_SECURITY_AUDIT.md) — 7 個 workflow 安全審計
- [GIT_EXCLUSION_POLICY.md](docs/reports/stage2_5/GIT_EXCLUSION_POLICY.md) — `.gitignore` 與受保護檔案
- [REGRESSION_PREVENTION.md](docs/reports/stage2_5/REGRESSION_PREVENTION.md) — `pnpm repo:check`、CI 與文件規範
- [TEST_REPORT.md](docs/reports/stage2_5/TEST_REPORT.md) — 本地／遠端／瀏覽器驗證
- [KNOWN_LIMITATIONS.md](docs/reports/stage2_5/KNOWN_LIMITATIONS.md) — 殘餘風險與未驗證項目
- [STAGE2_5_HANDOVER.md](docs/reports/stage2_5/STAGE2_5_HANDOVER.md) — 接手步驟、操作與故障排除

### Stage 2 — GitHub 原生提交與審核

完整文件位於 [`docs/reports/stage2/`](docs/reports/stage2/README.md)，架構總覽見 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)，貢獻指南見 [`CONTRIBUTING.md`](CONTRIBUTING.md)：

- [STAGE2_EXECUTIVE_SUMMARY.md](docs/reports/stage2/STAGE2_EXECUTIVE_SUMMARY.md) — 最終狀態、驗收與偏離
- [PRODUCT_DIRECTION_CHANGE.md](docs/reports/stage2/PRODUCT_DIRECTION_CHANGE.md) — 產品路線調整與網站移除清單
- [GITHUB_ISSUE_FORMS.md](docs/reports/stage2/GITHUB_ISSUE_FORMS.md) — 表單欄位、選項與偏離說明
- [SUBMISSION_DATA_SCHEMA.md](docs/reports/stage2/SUBMISSION_DATA_SCHEMA.md) — 提交 → 快照欄位映射、圖片邊界
- [VALIDATION_WORKFLOW.md](docs/reports/stage2/VALIDATION_WORKFLOW.md) — 自動預檢規則與留言
- [DUPLICATE_DETECTION.md](docs/reports/stage2/DUPLICATE_DETECTION.md) — 重複候選檢測
- [MODERATION_WORKFLOW.md](docs/reports/stage2/MODERATION_WORKFLOW.md) — 審核狀態機與權限
- [PULL_REQUEST_GENERATION.md](docs/reports/stage2/PULL_REQUEST_GENERATION.md) — 正式資料 PR、冪等與 lifecycle
- [GITHUB_ACTIONS_SECURITY.md](docs/reports/stage2/GITHUB_ACTIONS_SECURITY.md) — 安全審計與權限矩陣
- [TEST_REPORT.md](docs/reports/stage2/TEST_REPORT.md) — 本地測試、遠端真實驗證與結果
- [KNOWN_LIMITATIONS.md](docs/reports/stage2/KNOWN_LIMITATIONS.md) — 已知限制與未完成事項
- [STAGE2_HANDOVER.md](docs/reports/stage2/STAGE2_HANDOVER.md) — 接手步驟與注意事項

### Stage 1.5 — 遠端環境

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
- **公眾提交走 GitHub**：Issue Forms → 自動預檢（只檢查格式與候選重複，不是事實核實）→ 只有 `admin`/`maintain` 可設定審核結果 → 只有 `review:approved` 才會由 workflow 產生只修改 `data/snapshots/bookstores.json` 的 PR → 由維護者人工合併。普通使用者無法直接修改正式 JSON、網站資料或 Storage。
- **Issue 內容視為不可信資料**：workflow 的 `run:` 不含任何 `${{ }}` 事件插值、無 `eval`、git 以參數陣列呼叫；Issue 文字在留言／PR 經 HTML 與 Markdown 轉義；第三方 Actions 全部固定 commit SHA（repo 強制 `sha_pinning_required=true` 與受限 action 白名單）；預檢／審核 workflow 沒有 Supabase／DB 憑證。
- **治理與回歸防線（Stage 2.5）**：`main` Ruleset 禁止直接推送／force push／刪除，PR 必須通過 CI 兩個必要檢查（`Quality, data validation, tests and build`、`Real PostgreSQL migrations, RLS and data-tool integration`，後者含真 DB）；所有 PR 與部署前執行 `pnpm repo:check`（個人路徑／憑證／Git 排除／Markdown 連結／受保護檔案與依賴 white-list）；過程性資料留在 ignored `maintenance/local/`。自動 PR 建立後由 `publish` workflow 以 `GITHUB_TOKEN` 核准該生成分支的 pending `pull_request` `ci.yml` run（`publish` job 只有必要的 `actions: write`；無 PAT；實測 PR #35 兩個必要 checks success、`mergeable_state=clean`）。
- **圖片**：Issue 中的圖片只屬待審核線索，不會被下載、複製到 Storage 或寫入 `images[]`；`bookstore-pending`（私有）／`bookstore-public`（公開）的既有兩階段合約與 RLS 保留，但 Stage 2 不新增任何未審核圖片。圖片審核編排器與上載 UI 屬後續階段（Stage 5）。
- **Supabase 為網站唯讀執行時副本**：現有 RLS、GRANT、migration 未改動；舊 `contributions`/`profiles`/`review_contribution()` 結構仍存在但網站已不使用（建議 Stage 3 清理）。GitHub → Supabase 同步屬 Stage 3。
- **網站**：公開瀏覽、搜尋、篩選、地圖、詳情頁不需要登入；`/login`、`/register`、`/contribute` 已移除（訪問顯示 404 頁）；Supabase client 只用 publishable key 讀取公開資料，停用瀏覽器 session 持久化。

## License

MIT（見 [LICENSE](LICENSE)）。書店資料與照片的權利另行依其來源與審核記錄管理；目前倉庫內的正式快照刻意為空，不含任何虛構書店。
