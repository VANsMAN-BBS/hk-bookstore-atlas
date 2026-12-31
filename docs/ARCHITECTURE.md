# 系統架構（Stage 3 後現況）

> 本文件描述 **Stage 3（資料採集工作簿 + GitHub JSON → Supabase staging 同步）完成後的實際架構**。Stage 1 的資料庫細節見 `docs/reports/stage1/`，遠端環境設定見 `docs/reports/stage1_5/`，Stage 2 提交流程見 `docs/reports/stage2/`，Stage 2.5 治理見 `docs/reports/stage2_5/`，Stage 3 採集／同步／staging 驗證見 `docs/reports/stage3/` 與 `docs/DATA_INTAKE.md`。

## 1. 總覽

```text
公眾（只需 GitHub 帳號）
  │  填寫 Issue Form（new-bookstore.yml / update-bookstore.yml）
  ▼
GitHub Issue ─────────────────────────────────────────────────────────────┐
  │ issues: opened / edited / reopened                                     │ 原始提交、討論、
  ▼                                                                        │ 預檢留言、審核標籤
validate-submission.yml（GITHUB_TOKEN：contents: read, issues: write）      │ 全部公開保留
  │  @hkb/submissions.runPreflight()                                       │
  │  parse → validate → 重複候選 → labels → upsert bot comment             │
  ▼                                                                        │
維護者人工審核（admin / maintain）                                          │
  │  labels: review:needs-info / review:rejected / review:approved         │
  ▼                                                                        │
moderate-submission.yml（狀態機、權限）  +  publish-approved-submission.yml（權限、重驗、建 PR）
                                                 │  GITHUB_TOKEN：contents/issues/pull-requests: write
                                                 │  PR 建立後核准其 pending pull_request ci.yml run（actions: write，內建 token）
                                                 ▼
                              分支 submission/issue-<N>(-r<K>)?
                              PR 只修改 data/snapshots/bookstores.json（正式資料權威版本）
                                                 │  Ruleset：PR + 必要 CI checks（禁止直接推送／force push）
                                                 │  維護者檢視、手動合併
                                                 ▼
                              main：data/snapshots/bookstores.json（審核通過的版本化資料）
                                                 │  合併關閉 PR → submission-pr-lifecycle.yml
                                                 │  Issue: sync:pending + 關閉 / 未合併 → review:needs-info
                                                 ▼
                              sync-snapshot.yml（push main 快照變更 / workflow_dispatch）
                                                 │  受保護 environment data-sync（只允許 main）
                                                 │  validate → plan → execute（advisory lock + transaction + read-back）→ verify
                                                 │  sync_runs / sync_state 審計；拒絕 production、舊 commit、DB 漂移
                                                 ▼
Supabase PostgreSQL staging（bookstores / locations / categories / hours / public images / sources）
                                                 │  本機另行以 data:intake:* 工作簿 → 驗證 → diff → 人工確認候選 → Stage 2 PR 提交
                                                 │  publishable key + RLS，只讀公開資料
                                                 │  publishable key + RLS，只讀公開資料
                                                 ▼
GitHub Pages 靜態網站（apps/web）：首頁地圖、書店名錄、詳情頁 — 無需登入
```

## 2. 權威資料 vs 執行時資料

| 角色                 | 位置                                                                                        | 現況                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| **正式資料權威版本** | GitHub `main` 的 `data/snapshots/bookstores.json`（經審核 PR 合併）                         | 空基線（0 書店）；任何變更必須經 Issue → 審核 → PR                                           |
| 網站執行時副本       | Supabase staging PostgreSQL（專案 ref `yexmvjeowzawkrtzlbfs`，`ap-southeast-1`，Free plan） | 8 個 migration；Stage 3 workflow 只同步已合併快照（已驗證空快照，0 書店）；未使用 production |
| 網站前端             | GitHub Pages `apps/web/dist`                                                                | 只讀 Supabase；已移除帳號／投稿 UI                                                           |
| 提交與審核證據       | GitHub Issues、labels、comments、PRs、commit 歷史                                           | 永久保留（Stage 2 測試 Issue/PR 已關閉但仍在歷史）                                           |
| 圖片對象             | Supabase Storage（`bookstore-pending` 私有 / `bookstore-public` 公開）                      | Stage 2 沒有新增圖片；Source of truth 待 Stage 5                                             |

- **同步**：Stage 3 的 `sync-snapshot.yml` 在快照合併到 `main` 後自動套用至 staging；`sync_runs` 保存每次嘗試與結果，`sync_state` 指向最後成功快照。Issue 的 `sync:pending` 仍由 Stage 2 lifecycle 標示，實際快照同步以 workflow／`sync_runs` 為準。
- Stage 1 的 `contributions`/`profiles`/`review_contribution()` 等資料庫結構仍存在但**網站與 workflow 均不使用**（本 Stage 未破壞性清理）。

## 3. 提交流程（實際實作）

1. **提交**：Issue Forms（`.github/ISSUE_TEMPLATE/`）提供結構化欄位；標籤自動加 `submission:new|update` + `review:pending`。
2. **自動預檢**（`validate-submission.yml`）：讀 `GITHUB_EVENT_PATH`，解析 `### label` 區段、checkbox、NFKC／URL 正規化、18 區／13 類別／座標／電話／營業時間／來源／圖片連結驗證、重複候選；加 `validation:passed|failed`、`duplicate:suspected`；以 `<!-- hkb-preflight:v1 -->` upsert 單一機器人留言；格式無效時移除 `review:approved`。公開 Issue 非表單內容會被跳過。
3. **人工審核**：`moderate-submission.yml` 維護互斥的 `review:*` 狀態（`PENDING → NEEDS_INFO → APPROVED / REJECTED`）；只有 admin/maintain 可操作；`review:rejected` 會關閉 Issue。
4. **PR 產生**（`publish-approved-submission.yml`）：由 `review:approved` 觸發；以 GitHub API 驗證操作者權限 → 重新預檢目前內容 → `planPublish()` 檢查既有 PR（open → 不重複；merged → 不再建；closed-unmerged → 下一個 `-rN` 修訂分支；殘留同名遠端分支 → 自動升版）→ 建構新快照（`validateSnapshotData` 必過）→ commit/push 僅 `submission/issue-*` 分支 → 建立 PR（標題、Issue 連結、審核資訊、fingerprint、變更摘要、待審核圖片清單）→ 留言 → 以內建 `GITHUB_TOKEN` 尋找並核准該生成分支的 pending `pull_request` `ci.yml` run（Stage 2.5；`actions: write`；無 PAT；核准失敗只記 warning，不建重複 PR、不繞過 Ruleset）。
5. **合併**：只由維護者手動在 PR 合併（Ruleset 要求 PR + CI 兩個必要檢查；`strict_required_status_checks_policy=true`）；`submission-pr-lifecycle.yml` 依 merged / closed-unmerged 更新 Issue 標籤與留言（`sync:pending` vs `review:needs-info`）。

細節：[GITHUB_ISSUE_FORMS.md](reports/stage2/GITHUB_ISSUE_FORMS.md)、[VALIDATION_WORKFLOW.md](reports/stage2/VALIDATION_WORKFLOW.md)、[DUPLICATE_DETECTION.md](reports/stage2/DUPLICATE_DETECTION.md)、[MODERATION_WORKFLOW.md](reports/stage2/MODERATION_WORKFLOW.md)、[PULL_REQUEST_GENERATION.md](reports/stage2/PULL_REQUEST_GENERATION.md)、[SUBMISSION_DATA_SCHEMA.md](reports/stage2/SUBMISSION_DATA_SCHEMA.md)。

## 4. 前端架構（`apps/web`）

| 路由                                                    | 頁面                                                                                               | 資料                                                          |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `/`                                                     | 首頁：Hero、Leaflet + OSM 地圖、空狀態／書店摘要、流程說明、類別                                   | `fetchBookstores()` → Supabase `bookstores`（RLS 公開已審核） |
| `/bookstores`                                           | 名錄：搜尋、類別、18 區篩選（URL query）                                                           | 同上                                                          |
| `/bookstores/:slug`                                     | 詳情：門店、營業時間、Google Maps（有 key 用 Embed；無 key 顯示真連結）、公開照片、GitHub 更正連結 | 同上（含 locations / hours / categories / public images）     |
| 其他（含已移除的 `/login`、`/register`、`/contribute`） | 404 頁                                                                                             | —                                                             |

- 沒有 AuthProvider、登入／註冊／投稿頁、個人中心；`getSupabaseClient()` 只供公開讀取，`persistSession/autoRefreshToken/detectSessionInUrl` 全部 `false`。
- 提交入口：`@hkb/shared` 的 `GITHUB_SUBMISSION_URLS`（new / update / chooser）；詳情頁 `githubUpdateUrl()` 產生預填查詢參數。
- 建置：Vite base `/hk-bookstore-atlas/`（Pages）；`postbuild` 產生 `404.html` + `.nojekyll`；`pnpm verify:pages` 驗證。
- 部署：`.github/workflows/deploy-pages.yml`（push `main` → verify + database → build（需 `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` secrets）→ Pages artifact → deploy）。

## 5. 套件與程式模組

| 路徑                                                                    | 內容                                                                                                                                                                                       |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/web`                                                              | React 19 + Vite 8 + Tailwind 4 + React Router 7 + Leaflet 前端                                                                                                                             |
| `packages/shared`                                                       | 字典常數、型別、`GITHUB_SUBMISSION_URLS`、`SUBMISSION_LABELS`                                                                                                                              |
| `packages/data-tools`                                                   | Ajv 2020-12 snapshot/import 驗證、canonical hash、CSV、匯入規劃、匯出；Stage 3 新增 `sync.ts`（快照驗證、plan、execute、verify、status）                                                   |
| `scripts/data-intake` / `scripts/data-sync`                             | Stage 3 本地工作簿抽集／去重／validate／diff／export，以及同步 CLI（`data:sync:*`）；本地產物只寫 `maintenance/local/`                                                                     |
| `packages/submissions`                                                  | Stage 2 核心：`forms`、`issueBody`、`normalize`、`hours`、`validation`、`duplicates`、`build`、`render`、`github`、`workflow`、`preflightRun`、`publishRun`、`lifecycleRun`、`moderateRun` |
| `packages/database`                                                     | 對應 SQL migration 的 row 型別（未改）                                                                                                                                                     |
| `scripts/submission`                                                    | workflow 進入點：`preflight.ts`、`publish.ts`、`lifecycle.ts`、`moderate.ts`、`runtime.ts`                                                                                                 |
| `scripts/repo-check`                                                    | Stage 2.5 本地／CI 共用治理檢查：paths、secrets、gitignore、markdown、health + 11 測試                                                                                                     |
| `scripts/{validate-data,import-data,export-data,db,verify-pages-build}` | 既有工具（未改；Stage 2.5 只在 CI／deploy 接入 repo:check）                                                                                                                                |
| `maintenance/README.md`                                                 | 本地 `maintenance/local/`（ignored）審計／過程資料約定；不進公開 repo                                                                                                                      |
| `supabase/migrations`                                                   | 8 個 migration：Stage 1 的 7 個 + Stage 3 `20270101000100_sync_state`（新增 `sync_runs`、`sync_state`，不動既有表）                                                                        |
| `data/schemas`                                                          | `bookstore.schema.json` 1.0.0、`import.schema.json`（未改）                                                                                                                                |

## 6. GitHub Actions 一覽

| Workflow                          | 觸發                                      | 權限（top / job）                                                                                | 用途                                                                                                                                  |
| --------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`                          | `pull_request`、`workflow_dispatch`       | `contents: read`                                                                                 | 先跑 `pnpm repo:check`；quality（typecheck/lint/format/validate/tests/build/verify）+ database（postgres:16 + bootstrap + RLS tests） |
| `deploy-pages.yml`                | push `main`、`workflow_dispatch`          | `contents: read, pages: write, id-token: write`                                                  | 先跑 repo:check；verify + database → build → Pages → deploy；只在 main／手動觸發                                                      |
| `data-import.yml`                 | 僅 `workflow_dispatch`                    | `contents: read`；env `data-maintenance`                                                         | 手動受控資料匯入（Stage 1 遺留工具；需 `SUPABASE_DB_URL`）                                                                            |
| `validate-submission.yml`         | `issues: [opened, edited, reopened]`      | `contents: read, issues: write`                                                                  | 自動預檢                                                                                                                              |
| `moderate-submission.yml`         | `issues: [labeled]`（`review:*`）         | `contents: read, issues: write`                                                                  | 審核狀態機、權限還原                                                                                                                  |
| `publish-approved-submission.yml` | `issues: [labeled]`（`review:approved`）  | top `contents: read`；job `contents: write, issues: write, pull-requests: write, actions: write` | 產生正式資料 PR 後核准其 pending `pull_request` `ci.yml` run（內建 token；無新 secret）                                               |
| `submission-pr-lifecycle.yml`     | `pull_request: [closed]`                  | `contents: read, issues: write, pull-requests: read`                                             | PR 合併／關閉後 Issue 狀態                                                                                                            |
| `sync-snapshot.yml`               | push `main` 快照變更、`workflow_dispatch` | `contents: read`；env `data-sync`                                                                | 驗證、計畫、套用、讀回與驗證 staging 快照同步；只允許 main 與 staging                                                                 |

- 所有第三方 Actions 固定 full commit SHA（見 [GITHUB_ACTIONS_SECURITY.md](reports/stage2/GITHUB_ACTIONS_SECURITY.md) 與 [WORKFLOW_SECURITY_AUDIT.md](reports/stage2_5/WORKFLOW_SECURITY_AUDIT.md)）。
- Repo 設定（Stage 2.5）：`default_workflow_permissions=read`、`can_approve_pull_request_reviews=true`（`GITHUB_TOKEN` 建 PR 必要，保留）、`sha_pinning_required=true`、`allowed_actions=selected`（GitHub-owned／verified／`pnpm/action-setup@*`）；`main` 由 Ruleset `Protect main (Stage 2.5)` 保護（禁止直接推送／force push／刪除，必須 PR + 兩個 CI checks，`require_extra_approval_for_unattributed_changes=false`；見 [GITHUB_GOVERNANCE.md](reports/stage2_5/GITHUB_GOVERNANCE.md)）。`ci.yml`／`deploy-pages.yml`／`data-import.yml` 的 checkout 使用 `persist-credentials: false`。

## 7. 資料庫與安全（Stage 1 結構 + Stage 3 sync 表）

- 12 張表：既有 10 張（`profiles, bookstores, bookstore_locations, categories, bookstore_categories, opening_hours, bookstore_images, data_sources, contributions, audit_logs`）+ Stage 3 的 `sync_runs`、`sync_state`（皆啟用 RLS，無 anon/authenticated 權限）；11 enums、19 functions、23 triggers、2 Storage buckets（5 MiB、4 MIME）、4 Storage policies。
- Staging 同步使用專用 `hkb_sync` 登入角色（BYPASSRLS + 明確表級 GRANT），憑證只存在 GitHub environment `data-sync` secret `SUPABASE_SYNC_DATABASE_URL`；production 同步被 CLI 拒絕。
- 網站只用 anon/publishable key 讀 6 張公開目錄表／公開圖片；Service Role Key、DB URL 不在前端或 Issue workflow。
- 既有詳細文件：[SECURITY_AND_RLS.md](reports/stage1/SECURITY_AND_RLS.md)、[DATABASE_SCHEMA.md](reports/stage1/DATABASE_SCHEMA.md)、[IMAGE_STORAGE_POLICY.md](reports/stage1/IMAGE_STORAGE_POLICY.md)。

## 8. 部署與環境

| 環境                                                                                             | 用途                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GitHub `main`                                                                                    | 正式 JSON 權威版本 + workflow 程式碼 + 網站原始碼                                                                                                      |
| GitHub Pages                                                                                     | 公開網站：<https://vansman-bbs.github.io/hk-bookstore-atlas/>                                                                                          |
| Supabase `hk-bookstore-atlas-staging`（ref `yexmvjeowzawkrtzlbfs`，`ap-southeast-1`，Free plan） | 網站執行時資料庫（0 書店）；非正式 production                                                                                                          |
| GitHub Secrets                                                                                   | `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`（publishable）；`data-maintenance` env：`SUPABASE_DB_URL`；`data-sync` env：`SUPABASE_SYNC_DATABASE_URL` |
| 未設定                                                                                           | `VITE_GOOGLE_MAPS_API_KEY`、自訂 SMTP、production Supabase                                                                                             |
| 分支保護                                                                                         | Ruleset `Protect main (Stage 2.5)`（id `30977410`）：PR + 必要 CI checks、禁止直接推送／force push／刪除；無 bypass actor                              |

## 9. 後續階段接口

- **Stage 3（已完成）**：本地工作簿採集與 staging 同步已實作；production 同步、非空 staging 實證與 Issue `sync:pending` 自動清除留待後續階段／人工核實資料後進行。詳見 [`reports/stage3/`](reports/stage3/README.md)。
- **Stage 5（圖片）**：Issue 圖片待審核線索（來源 notes / PR）→ pending bucket → 人工審核與版權確認 → Storage API copy → `images[]` 公開記錄（可能需 schema 1.1.0 擴充）。

## 10. 倉庫治理與防回歸（Stage 2.5）

- **Git 邊界**：`.gitignore` 排除 `.env`（僅允許空白 `.env.example/.template/.sample`）、金鑰、建置／快取、本地 DB／上載、`maintenance/local/` 過程資料；受保護檔案（快照、schema、migration、Issue Forms、workflow、測試、核心文件）不得被排除。
- **本地與 CI 統一入口**：`pnpm repo:check`（`scripts/repo-check/`）掃描真實 Git 追蹤清單與未追蹤未忽略檔案，檢查路徑／個資、憑證、ignore 邊界、Markdown 位置與連結、核心檔案／大檔／依賴白名單；CI `ci.yml` 與 `deploy-pages.yml` 都執行同一個指令。
- **公開文件脫敏**：正式文件不得含本機路徑、個人電郵／帳號 ID、代理設定或憑證；用 `<PROJECT_ROOT>`、`%LOCALAPPDATA%`、`%USERPROFILE%` 等佔位符。原始審計與命令紀錄放本地 ignored `maintenance/local/`（見 `maintenance/README.md`）。
- **Git 歷史**：Stage 2.5 之前的舊提交仍含本機路徑與個人資料（無憑證）；未重寫公共歷史（見 `docs/reports/stage2_5/SECURITY_AND_REDACTION_AUDIT.md`）。
