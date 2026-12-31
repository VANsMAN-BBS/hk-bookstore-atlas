# GitHub Repository Governance (Stage 2.5)

- **倉庫**：`VANsMAN-BBS/hk-bookstore-atlas`（public，單一 admin：`VANsMAN-BBS`）
- **設定日期**：2026-12-31（UTC）；規則最後更新：Stage 2.5 驗證期間（見 §1.1、§3）
- **實證**：GitHub REST/GraphQL API 回應、`git push` 被拒輸出、PR CI／merge／Deploy run；完整測試資料見 [TEST_REPORT.md](TEST_REPORT.md)

## 1. main Ruleset（實際配置）

| 項目          | 實際值                                                                                                                                                                                                                                         |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 類型          | Repository Ruleset（不是 Classic branch protection；後者 API 回 `404 Branch not protected`）                                                                                                                                                   |
| 名稱 / ID     | `Protect main (Stage 2.5)` / `30977410`                                                                                                                                                                                                        |
| Enforcement   | `active`                                                                                                                                                                                                                                       |
| Target        | `branch`；條件 `ref_name.include = ["refs/heads/main"]`、`exclude = []`                                                                                                                                                                        |
| Bypass actors | **無（`[]`）** — 包括 admin 在內，直接推送 main 都會被規則拒絕                                                                                                                                                                                 |
| 規則 1        | `deletion` — 禁止刪除 `main`                                                                                                                                                                                                                   |
| 規則 2        | `non_fast_forward` — 禁止 force push／非 fast-forward 更新                                                                                                                                                                                     |
| 規則 3        | `pull_request` — 必須經 Pull Request；`required_approving_review_count = 0`；`require_extra_approval_for_unattributed_changes = false`（見 §1.1）；不要求 code owner、last push approval、review thread resolution；允許 merge／squash／rebase |
| 規則 4        | `required_status_checks` — `strict_required_status_checks_policy = true`（branch 必須與最新 main 同步）；必要 contexts 見下                                                                                                                    |

### 1.1 規則調整紀錄

- **`require_extra_approval_for_unattributed_changes`**：GitHub 建立 Ruleset 時預設為 `true`。遠端實測：即使 CI 必要檢查全綠，bot 建立的自動 PR 仍顯示 `mergeable_state=blocked`。此參數對單人維護（無第二審批者）會令所有自動資料 PR 卡住，與 `required_approving_review_count=0` 的設計一致化為 `false`；必要檢查、PR 要求、禁止直接推送／force push／刪除全部維持。

### 1.2 必要 CI 檢查名稱（與 job 名稱逐字一致）

| Ruleset context                                             | 來源 workflow / job        | 實測 check-run 名稱      |
| ----------------------------------------------------------- | -------------------------- | ------------------------ |
| `Quality, data validation, tests and build`                 | `ci.yml` → `quality.name`  | 相同，GitHub Actions app |
| `Real PostgreSQL migrations, RLS and data-tool integration` | `ci.yml` → `database.name` | 相同，GitHub Actions app |

- 以 check-runs API 對照正常 PR #14 的 CI run `52964152803` 與 Stage 2.5 PR #15／#18／#29：兩個 check-run 名稱與上表完全一致；未要求不存在的檢查。
- `deploy-pages.yml` 只在 push `main` 後執行部署（以及手動 dispatch），不列為 PR 必要檢查；PR 的品質／DB 檢查由 `ci.yml` 負責，部署前 `verify` job 也會再跑 typecheck、lint、format、validate:data、repo:check、unit、web，`database` job 再跑真 DB 測試。
- 必要檢查只綁定 `ci.yml`；若未來更名 job，必須同步更新 Ruleset（見 [STAGE2_5_HANDOVER.md](STAGE2_5_HANDOVER.md)）。

### 1.3 為何不設必要審批數

本專案目前是單人維護、無第二 collaborator。若設定 `required_approving_review_count >= 1`，維護者無法核准自己的 PR，會令正常維護（包括資料 PR）停擺，因此設為 `0`：**必須走 PR + 必須通過 CI + 禁止直接推送／force push／刪除**，但不要求不存在的第二人。未來加入第二位維護者後，可把必要審批數提升至 1 並考慮 CODEOWNERS。

### 1.4 直接推送與 force push 實測

在 Ruleset 生效後，以 `ddcf0ed` 的 tree 建立無害 probe commit（不修改工作區、不建立分支），嘗試 `git push origin <probe>:refs/heads/main`：

```text
remote: - Changes must be made through a pull request.
remote: - 2 of 2 required status checks are expected.
! [remote rejected] <probe> -> main (push declined due to repository rule violations)
```

- 推送被拒，遠端 `main` 保持不變；probe commit 只存在本地 object store，未建立任何 ref。
- Ruleset 同時阻止 force push 與刪除；`bypass_actors=[]` 令 admin 也不能繞過直接推送（但 admin 仍具修改／停用 Ruleset 的設定權，屬 GitHub 權限模型固有風險）。
- 維護者正常流程：功能分支 push → 建 PR → CI（pull_request）→ 合併（merge 或 squash）→ `main` 更新 → `deploy-pages.yml` 執行。Stage 2.5 的三個變更 PR（#15、#18、#29）均經此路徑合併（見 TEST_REPORT §3.3）。

## 2. Actions 權限與供應鏈設定

| 設定                               | 值                          | 說明                                                                                                                                                                               |
| ---------------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `default_workflow_permissions`     | `read`                      | 所有 workflow 預設唯讀；需要寫入的 workflow 必須顯式宣告 job 權限                                                                                                                  |
| `can_approve_pull_request_reviews` | `true`（保留）              | 2026-12-31 調查結論：`GITHUB_TOKEN` 建立 PR 必需；關閉會令 `publish-approved-submission.yml` 失敗。已以最小 job 權限 + Ruleset + workflow review 控制，不新增 PAT／GitHub App 私鑰 |
| `allowed_actions`                  | `selected`                  | 只允許 GitHub-owned actions、verified marketplace actions 與 pattern `pnpm/action-setup@*`（本 repo 唯一第三方 action；全部仍固定 full SHA）                                       |
| `sha_pinning_required`             | `true`                      | 所有 Actions 必須使用完整 commit SHA；既有 7 個 workflow 全部符合（靜態測試守門）；設定後已成功 dispatch CI run `52973983139` 與多個 PR CI（success）                              |
| Secret scanning                    | `enabled`（Stage 1.5 已開） | GitHub 原生 secret scanning                                                                                                                                                        |
| Push protection                    | `enabled`（Stage 1.5 已開） | 阻止已知供應商憑證被推送                                                                                                                                                           |
| 分支保護                           | 只有上述 Ruleset            | 未使用 Classic protection；所有合併必須經 PR 與 CI                                                                                                                                 |

> `allowed_actions=selected` 是 Stage 2.5 新增限制；實測 GitHub-owned `actions/*` 與 `pnpm/action-setup`（pattern 允許）在 `sha_pinning_required=true` 下可正常執行。若未來新增其他 action，必須先更新 repository settings 白名單並固定 SHA，否則 CI 會在啟動時被拒。

## 3. 自動 PR 的 CI 觸發問題（Stage 2 D1）

### 3.1 問題

Stage 2 遠端實測：由 `publish-approved-submission.yml` 以 `GITHUB_TOKEN` 建立的 PR #13，其 `pull_request` CI run `52963489285` 在 startup 階段失敗（0 jobs、check suite failure）；維護者本人建立的 PR #14 的 CI run `52964152803` 正常成功（Quality + Database）。原因是 GitHub 防止 `GITHUB_TOKEN` 事件造成遞迴工作流程的安全機制。

### 3.2 評估的安全方案

| 方案                                                    | 評估                                                                                                                                                                                                                                                                                                                    | 結論                                                                                             |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 長期 PAT                                                | 需個人長期高權限憑證，容易外洩且難以輪換                                                                                                                                                                                                                                                                                | **不採用**                                                                                       |
| 專用機器人帳號                                          | 需第二個帳號與 token、治理成本高                                                                                                                                                                                                                                                                                        | 不採用（本階段無此帳號）                                                                         |
| GitHub App                                              | 權限可精細限制至單一 repo、使用短時 installation token、私鑰可存 GitHub App secrets                                                                                                                                                                                                                                     | **未來建議升級路徑**；本階段需建立 App、安裝、保管私鑰與輪換流程，超出本階段無新憑證邊界，未實作 |
| 以內建 `GITHUB_TOKEN` 顯式 `workflow_dispatch` `ci.yml` | 第一版嘗試：不需新 secret，CI 也 success；但**實測 `workflow_dispatch` 的 check suite 不會關聯到 PR**（GraphQL `statusCheckRollup: null`），Ruleset 必要檢查仍不滿足、PR `mergeable_state=blocked`                                                                                                                      | **實測後棄用**                                                                                   |
| 核准 bot PR 的 pending `pull_request` CI run            | bot 建立的 PR 會產生原生 `pull_request` CI run，狀態為 `action_required`（等待維護者核准）；`publish` job 已有 scoped `actions: write`，以內建 `GITHUB_TOKEN` 呼叫「Approve workflow run」API 核准**僅限該生成分支**的 run 後，CI 以正常 `pull_request` 事件執行並附帶 check-run，PR 與維護者 PR 使用完全相同的 CI 標準 | **採用並實測 clean**                                                                             |

### 3.3 實作與安全邊界

- `publish-approved-submission.yml`：job `permissions` 增加 `actions: write`（只在此單一 job；top-level 仍 `contents: read`），其餘權限不變；無新 secret。
- `packages/submissions/src/github.ts`：
  - `listWorkflowRuns({workflowFile, branch, event})`：只呼叫 `GET /repos/{owner}/{repo}/actions/workflows/{file}/runs`；workflow 檔名限 `[A-Za-z0-9_.-]+\.ya?ml`、branch 限 `[A-Za-z0-9._/-]+`；不記錄 token。
  - `approveWorkflowRun(runId)`：只接受正整數 run id，呼叫 `POST /repos/{owner}/{repo}/actions/runs/{runId}/approve`。
- `packages/submissions/src/publishRun.ts`：PR 建立、加 label、留言成功後呼叫 `approvePendingCiRun()`：
  - 只查詢 `ci.yml` 的 `pull_request` runs，並只考慮 `event === 'pull_request'` 且 `headBranch === 生成分支` 的 run；
  - 找到 `action_required`／`waiting` 的 run 才呼叫 approve；若已有 queued／in_progress／completed run 則不動；
  - 有界輪詢（預設 12 次、每次間隔 3 秒；測試注入 1 次／0ms）等待 GitHub 建立 pending run；
  - 核准失敗或找不到 run 不會刪 PR：記錄 warning，`PublishResult.message` 回 `ci-approval-failed: …`，PR 在 Ruleset 下保持 blocked 直到維護者手動處理（安全失敗，不會繞過 CI）。
- 為何安全：核准對象 workflow 檔名硬編碼 `ci.yml`、事件固定 `pull_request`、分支為 trusted `main` + 只修改 `data/snapshots/bookstores.json` 的生成分支（`submission/issue-<N>`），無 Issue 文字可控制 workflow 名稱／ref；且只核准 CI（不核准任意 workflow）。GitHub 不支援單動作 scoped token，`actions: write` 仍是 job 級權限，屬已記錄的殘餘風險。
- Ruleset 會把核准後 `pull_request` CI 的兩個 check-runs 視為 PR 必要檢查；未通過前無法合併。

### 3.4 實測結果

- 真實流程（Issue #34 → PR #35）：`Validate submission` `52984547864` → `Moderate` `52984614444` → `Publish` `52984614376`（成功核准 pending CI run）→ 原生 `pull_request` CI `52984725703`（run_attempt 2）**success**（Quality + Database）→ PR #35 head 上兩個必要 check-runs success、`mergeable=true`、`mergeable_state=clean` → 關閉未合併 PR 後 `Submission PR lifecycle` `52984916676` success（Issue 加 `review:needs-info`、保持開啟）→ 測試 Issue／PR 關閉、分支 `submission/issue-34` 刪除。PR 只修改 `data/snapshots/bookstores.json`，`main` 快照保持 0 書店。
- 完整迭代與失敗分析（包括修正前發現的兩個舊測試空快照斷言、`workflow_dispatch` 不關聯 PR、Ruleset 額外審批預設值）見 [TEST_REPORT.md](TEST_REPORT.md) §3.4。
- 沒有使用 PAT、沒有新增 GitHub Secret；沒有手動 push 或停用 Ruleset；測試 PR 從未合併。

## 4. 審批權限分析（E5）

- `can_approve_pull_request_reviews=true` 不等於「必須使用審批流程」：它只允許 workflow 的 `GITHUB_TOKEN` 建立 PR（Stage 2 流程的產物），不會自動核准或合併任何 PR。
- 保留此設定的安全邊界：
  1. 只有顯式取得 `pull-requests: write` 的 job 可建立 PR；目前只有 `publish` job。
  2. `publish` 只由 `issues: labeled` 且 label `review:approved` 觸發；先驗證操作者是 `admin`/`maintain`，再重驗 Issue 當前內容，只寫入快照分支。
  3. 任何合併仍需維護者手動操作並通過 Ruleset 的 CI 必要檢查；自動 PR 的 CI 核准只限 `ci.yml` 的 `pull_request` run 且只限生成分支。
  4. 新 workflow 或修改 workflow 的 PR 必須經人工 review；所有 Actions 固定 SHA 且受 `allowed_actions` 限制。
- 未來若建立 GitHub App 取代 `GITHUB_TOKEN`，可再評估是否關閉 `can_approve_pull_request_reviews` 與移除 `actions: write` 核准步驟；現階段關閉會直接破壞資料 PR 功能。

## 5. 未使用付費功能

- 所有治理功能（Rulesets、Actions 權限、secret scanning、push protection、SHA pinning、environment protection）均在 GitHub 免費方案範圍內；未升級 plan、未新增付費資源。
