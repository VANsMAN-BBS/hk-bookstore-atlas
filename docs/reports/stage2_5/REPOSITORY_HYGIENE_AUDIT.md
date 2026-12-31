# Repository Hygiene Audit

- **審計對象**：`VANsMAN-BBS/hk-bookstore-atlas`，`main` `ddcf0ed`（2026-12-31）
- **方式**：先唯讀檢查，再實施；原始草稿保存在本地 ignored 目錄 `maintenance/local/stage2_5/AUDIT_DRAFT.md`（不推送）
- **基線規模**：202 個受追蹤檔案、45 份 Markdown、7 個 migrations、7 個 workflow

## 1. Git 狀態與遠端一致性

| 檢查                                 | 結果                                                                                           |
| ------------------------------------ | ---------------------------------------------------------------------------------------------- |
| 分支 / HEAD                          | `main` @ `ddcf0ed464b3dc0801796a4ac2f69b02bd3e808548a90ff949f1def14f091be0`                    |
| 本地 vs `origin/main`                | 0 ahead / 0 behind（完全一致）                                                                 |
| 工作區 / 暫存區                      | 審計開始時 clean；無未提交、未跟蹤或刪除檔案                                                   |
| ignored 檔案                         | `node_modules/`、`apps/web/dist/`、各 workspace `node_modules/`、`supabase/.temp/`；無敏感檔案 |
| 過時代碼                             | 無本地殘留已從遠端刪除的追蹤檔案；無 stash、無其他本地分支                                     |
| 被 `.gitignore` 排除但仍被追蹤的檔案 | **0**（`git check-ignore --no-index` 全量檢查）                                                |
| Git LFS                              | 未使用；`.gitattributes` 只有換行與圖片二進位規則                                              |
| 符號連結                             | index 中 0 個                                                                                  |
| 大小寫衝突                           | 無（不區分大小寫碰撞 0）                                                                       |
| 異常大檔                             | 最大 `pnpm-lock.yaml`（約 120 KB）；無 > 1 MiB 檔案                                            |
| 子模組                               | 無                                                                                             |
| 依賴／建置產物入庫                   | 無（`dist/`、`node_modules/`、`*.tsbuildinfo` 均未追蹤）                                       |

## 2. 檔案分類（指定六類）

### 2.1 必須長期保留並推送

- 網站原始碼與設定：`apps/web/**`（含 `App.tsx`、components、features、services、lib、測試、Vite/Vitest 設定、`postcss` 以外的 Tailwind Vite 設定）。
- 共用／工具套件：`packages/shared`、`packages/data-tools`、`packages/submissions`、`packages/database`（row 型別合約，Stage 3 可重用）。
- GitHub 提交邊界：`.github/ISSUE_TEMPLATE/*`、`.github/workflows/*`（7 個）。
- 正式資料與規格：`data/snapshots/bookstores.json`（空基線）、`data/schemas/*`、`data/dictionaries/*`、`data/imports/template.csv` 與說明。
- 資料庫權威：`supabase/migrations/*`（7 個，不可刪）、`supabase/config.jsonc`、`supabase/seed/seed.sql`、`supabase/README.md`。
- 測試與工具：`tests/**`（真實 DB 與靜態測試）、`scripts/**`（資料工具、submission、DB 測試、Pages 驗證、新增 `scripts/repo-check`）。
- 正式文件：`README.md`、`CONTRIBUTING.md`、`LICENSE`、`docs/README.md`、`docs/ARCHITECTURE.md`、`docs/reports/stage*/`、`maintenance/README.md`。
- 環境模板與鎖檔：`.env.example`（空白模板）、`pnpm-lock.yaml`、`.gitignore`、`.gitattributes`、`.editorconfig`、`.prettierrc.json`、`.prettierignore`、ESLint／TS／Vitest 設定。

### 2.2 需要保留但不應該推送

- `maintenance/local/**`：本地審計草稿、原始掃描輸出、命令記錄、臨時測試快照、一次性檢查清單。
- 開發機上的 `.env`、`.env.local`、`.env.*`、`.npmrc`、`.netrc`、私鑰／憑證檔、`.vite/`、`coverage/`、`dist/`、`*.log`、本地 SQLite／DB、`uploads/`、`tmp/`、`.audit/`、`drafts/`、`scratch/`。
- 本地 Supabase CLI 狀態：`supabase/.temp/`、`supabase/.branches/`、`supabase/.env`。
- 系統暫存的 Git/SHA-1 備份與個人工具產物（不存在於 repo；只保留在本機系統目錄）。
- Stage 2.5 原始過程資料（唯讀掃描輸出、測試命令紀錄）只留在本地；匯總後的最終報告才進入 `docs/reports/stage2_5/`。

### 2.3 可以刪除的廢棄／未使用項目（已刪除）

| 項目                                                                                                                              | 證明                                                                                                     | 處理                                    |
| --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `apps/web/src/lib/errors.ts`（`getErrorMessage`）                                                                                 | `git grep` 無任何 import／呼叫（含測試）                                                                 | 刪除                                    |
| `apps/web/src/lib/format.ts` 的 `formatDateTime`                                                                                  | 全 repo 無引用（只被自身定義）                                                                           | 刪除函式                                |
| `packages/shared/src/constants.ts` 的 `CATEGORY_LABELS`、`SLUG_PATTERN`、`CONTRIBUTION_TYPE_LABELS`、`CONTRIBUTION_STATUS_LABELS` | 只餘 Stage 1 UI 用途；全 repo 無 import（`CONTRIBUTION_TYPES/STATUSES` 及型別仍供 DB row contract 保留） | 刪除未使用常數                          |
| `apps/web/package.json` 的 `@hkb/database` 依賴                                                                                   | 網站原始碼與測試均無 import                                                                              | 移除宣告並更新 lockfile（套件本身保留） |
| Stage 2 已經移除的 auth／contribution 頁面、AuthProvider、`services/contributions.ts` 等                                          | 已在 Stage 2 清理；本階段只確認無殘留引用（僅測試斷言與註解）                                            | 不重複處理                              |

### 2.4 需要合併或精簡的重複文件／實現

- **無需要刪除的重複 Markdown 報告**：Stage 1、1.5、2 的文件各屬該階段最終交付；重疊的歷史操作說明以首頁／README／ARCHITECTURE 指向最新版，並在舊報告加上「歷史 / 已被取代 / 已脫敏」註記，不刪除技術決策記錄。
- **驗證邏輯未重複實作**：`packages/submissions` 直接重用 `@hkb/data-tools` 的 Ajv schema／`validateSnapshotData`／canonical hash；本階段未另寫一套。
- **Workflow 靜態測試集中**：所有 workflow 的 SHA 固定、權限與禁止插值規則由 `tests/validation/workflows.test.ts`、`submission-workflows.test.ts` 統一守門；`repo:check` 不重複實作 workflow 解析，只做 Git／內容／文件邊界。
- **報告重複內容**：Stage 2.5 10 份文件各司其職；摘要不複製完整測試表，改為連結 `TEST_REPORT.md`。

### 2.5 需要脫敏的文件（本階段已處理）

- Stage 1：`FINAL_REPORT.md`、`STAGE1_EXECUTIVE_SUMMARY.md`、`TEST_REPORT.md`（本機專案路徑）。
- Stage 1.5：`ENVIRONMENT_SECRETS.md`、`GITHUB_PAGES_DEPLOYMENT.md`、`GITHUB_REMOTE_SETUP.md`、`KNOWN_BLOCKERS.md`、`STAGE1_5_EXECUTIVE_SUMMARY.md`、`STAGE1_5_HANDOVER.md`（本機路徑、代理設定／端口、GitHub IP）；`SUPABASE_CLOUD_SETUP.md`（個人電郵、user id、org id）。
- Stage 2：`STAGE2_EXECUTIVE_SUMMARY.md`（專案路徑）、`TEST_REPORT.md`（截圖本機路徑）。
- 詳細計數、替換與歷史掃描見 [SECURITY_AND_REDACTION_AUDIT.md](SECURITY_AND_REDACTION_AUDIT.md)。

### 2.6 需要進一步人工確認的文件

| 項目                                                    | 原因                                                            | 目前處理                                                                                             |
| ------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Stage 1.5 的 Auth／Storage／SMTP 操作章節               | 網站 Auth 功能已在 Stage 2 移除；文件有歷史價值但不再是指導手冊 | 保留為歷史；`docs/reports/stage1_5/README.md` 已加取代與脫敏備註；現況以 `docs/ARCHITECTURE.md` 為準 |
| Stage 1 的 `LOCAL_DEVELOPMENT.md` 等                    | 部分指令已過時（網站帳號流程、舊 Stage 1 指令）                 | 標記為歷史記錄，不刪除；最新開發／測試指令在 README 與 CONTRIBUTING                                  |
| 舊 `contributions`／`profiles`／`review_contribution()` | Stage 2 起網站不再使用，但 migration 與 DB 測試仍引用           | 保留（禁止未授權 schema 變更）；Stage 3 以獨立 migration 評估清理                                    |
| `packages/database`                                     | 無 import，但屬 DB row 型別合約與 Stage 3 同步基礎              | 保留，移除 web 的未使用依賴                                                                          |
| `.github/ISSUE_TEMPLATE` 圖片 textarea 與待審核圖片欄   | GitHub Issue Forms 無檔案上載；Stage 5 才做圖片管線             | 保留設計與文件說明，不新增加功能                                                                     |
| Git 歷史中的舊個人資料                                  | 早於 Stage 2.5 的 commit 仍包含舊路徑／帳號                     | 未重寫；列於 KNOWN_LIMITATIONS，需另行授權評估（見 SECURITY_AND_REDACTION_AUDIT）                    |

## 3. 程式冗餘審計

- 檢查方式：全 repo `git grep`／import 圖、noUnusedLocals 嚴格 TypeScript、ESLint、依賴宣告比對。掃描顯示 web 原始碼已無 Auth／Contribution 邏輯，只剩測試與註解刻意確認其不存在。
- `packages/data-tools`、`packages/submissions` 的公開型別／函式大多為模組介面或自身使用（非死碼）；未進行大規模重構以免影響 Stage 2 已驗證行為。
- 未使用依賴：只找到 `apps/web` 的 `@hkb/database`；`@testing-library/*`、`@types/*`、`tailwindcss`、`typescript` 等為測試／建置工具鏈所需（非直接 import 但不可移除）。
- 腳本與設定：`scripts/_shared/cli.ts`、`scripts/db/*`、`scripts/verify-pages-build.mjs`、各層 `tsconfig` 與 Vitest 設定均有實際用途；沒有無引用的 migration、seed 或 workflow。
- 新增 `scripts/repo-check/` 使用既有 Node 內建能力與 `tsx`，不引入新依賴。
- 掃描器本身不掃描 Git 歷史（CI 每次 clone 只有 shallow 歷史）；歷史檢查為本階段人工／腳本一次性完成，記錄於 SECURITY_AND_REDACTION_AUDIT。

## 3.1 遠端驗證後追加的精簡／修正

- **舊測試對空快照的硬編碼**：`tests/validation/stage2-product.test.ts` 與 `tests/validation/workflows.test.ts` 曾斷言 `bookstores` 必為 `[]`，令合法書店 PR 分支的 CI 必定失敗（由真實自動 PR 驗證發現）。已改為只檢查快照格式（schema 1.0.0、array）、秘密衛生與已審核依賴；資料正確性交由 `pnpm validate:data`（PR #18）。
- **自動 PR CI 方案**：原 `dispatchWorkflow` 方案經實測無法令 check suite 關聯 PR；改為 `listWorkflowRuns` + `approveWorkflowRun` 核准原生 `pull_request` CI run（PR #29），移除未再使用的 dispatch 方法與測試。
- 上述改動沒有新增依賴、migration 或正式資料變更。

## 4. 資料與歷史保護

- 未修改任何 `data/snapshots/bookstores.json` 內容（仍 0 書店、相同 hash）；未執行資料庫 migration、未刪表、未寫入 Supabase／Storage。
- 所有刪除均為明確無引用程式碼與未使用依賴宣告；migrations、測試、schema、dictionaries、Issue Forms、workflows 全部保留。
- 沒有使用 `git reset --hard`、`git clean -fd`、force push 或歷史重寫。
