# GitHub 治理與 Workflow 審計（Stage 3）

## 1. 既有保護（未放寬）

- 沿用 Stage 2.5 的 Ruleset `Protect main (Stage 2.5)`（id `30977410`）：禁止直接 push `main`、必須經 Pull Request、必要 CI 檢查、線性歷史等；本 Stage 沒有修改或停用任何 Ruleset 規則。
- 必要檢查維持 GitHub Actions CI（quality + database），PR 需通過檢查後合併。
- 本次 Stage 3 變更同樣以 feature branch → PR → CI → merge 流程提交，不以管理員繞過保護。

## 2. Actions 供應鏈

- 新增 `.github/workflows/sync-snapshot.yml`；所有 actions 引用與現有 workflow 相同的完整 SHA pin 與 version 註解：

  - `actions/checkout@3d3c42e5...`（v7.0.1）
  - `pnpm/action-setup@73e46992...`（v6.1.1）
  - `actions/setup-node@8fccf151...`（v7.2.0）

- 無新增第三方 action；無 `pull_request_target`、無 `write` 權限、無 secrets 於 `if`／表達式輸出。
- Repository workflow 清單共 8 個：`ci.yml`、`data-import.yml`、`deploy-pages.yml`、`moderate-submission.yml`、`publish-approved-submission.yml`、`submission-pr-lifecycle.yml`、`validate-submission.yml`、`sync-snapshot.yml`。

## 3. `Snapshot Sync (Staging)` workflow

| 屬性        | 內容                                                                                                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 名稱        | `Snapshot Sync (Staging)`                                                                                                                                                            |
| 觸發        | `push` 到 `main` 且改動 `data/snapshots/bookstores.json`；`workflow_dispatch`（可選 `commit`，須為 main 已存在 commit）                                                              |
| 權限        | `contents: read`                                                                                                                                                                     |
| 並發        | group `data-sync-staging`，`cancel-in-progress: false`（避免兩個同步交錯）                                                                                                           |
| Environment | `data-sync`（deployment branch policy 只允許 `main`）                                                                                                                                |
| Secret      | `SUPABASE_SYNC_DATABASE_URL`（environment secret）                                                                                                                                   |
| 環境        | `TARGET_ENV=staging`                                                                                                                                                                 |
| 分支防護    | 第一步檢查 `github.ref == refs/heads/main`；checkout `ref: main`、`fetch-depth: 0`、`persist-credentials: false`                                                                     |
| Commit 檢查 | `git cat-file` + `git merge-base --is-ancestor "$TARGET_COMMIT" origin/main`                                                                                                         |
| 流程        | `pnpm repo:check` → `pnpm validate:data` → `data:sync:validate` → `data:sync:plan`（抽取 planId）→ `data:sync:execute --plan-id` → `data:sync:verify` → `data:sync:status`（always） |
| 祕密輸出    | 不 `echo` 連線字串；CLI 對錯誤訊息做 URL redaction；`--silent` 避免 pnpm 指令回顯混入 JSON 解析                                                                                      |
| Production  | 無 production 路徑；CLI 明確拒絕 `--env production`                                                                                                                                  |

## 4. Protected environment 設定證據

- `GET /repos/.../environments/data-sync`：`deployment_branch_policy = { protected_branches: false, custom_branch_policies: true }`。
- branch policy：`name: main`、`type: branch`。
- `gh secret list --env data-sync` 只顯示 `SUPABASE_SYNC_DATABASE_URL` 名稱與更新時間（不顯示值）。

## 5. Staging Supabase 設定

- Migration 透過 Supabase Management API SQL 套用至 `yexmvjeowzawkrtzlbfs`，並在 `supabase_migrations.schema_migrations` 記錄 `20270101000100 / sync_state`。
- 建立專用 `hkb_sync` 角色並設定密碼，寫入 GitHub environment secret；未修改 `postgres` 密碼、未使用 production 專案、未變更既有表結構。
- Staging 基線資料：`bookstores=0`、`bookstore_locations=0`、`categories=13`、`audit_logs=0`、public tables 10（新增 sync 表後為 12）；在空快照同步後仍維持 0 書店。

## 6. 同步 workflow 執行證據

| 執行                  | Run           | 結果                                                                                                                             |
| --------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 首次（修正前）        | `53001204990` | `failure`：Linux 下 `pnpm --silent … --` 把 `--` 傳給 CLI 造成 `Unknown option --`；未連線或寫入 staging；由 PR #38 修正並加測試 |
| 第一次成功（空快照）  | `53001551198` | `success`：`SYNCED`，`verify=VALID`，`inserted=0` / `updated=0`                                                                  |
| 第二次（idempotency） | `53001702429` | `success`：`ALREADY_SYNCED`，`verify=VALID`                                                                                      |

- 兩次成功 run 的 workflow commit 為 `f2bbe0fc1a4c3b7dff146864ced134f0f29c3c493b3879acb80508fd023f8ab1`（PR #38 合併後的 `main` HEAD）。
- 成功 run URL：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/53001551198>、<https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/53001702429>。

詳細資料庫狀態見 [STAGING_SYNC_VERIFICATION.md](STAGING_SYNC_VERIFICATION.md)。
