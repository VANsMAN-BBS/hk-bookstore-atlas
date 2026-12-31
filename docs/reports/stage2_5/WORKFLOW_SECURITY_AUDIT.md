# GitHub Actions Workflow Security Audit (Stage 2.5)

- **範圍**：`.github/workflows/*.yml` 全部 7 個 workflow（含 Stage 1／1.5／2 遺留與新增改動）
- **證據**：靜態測試 `tests/validation/workflows.test.ts`、`tests/validation/submission-workflows.test.ts`、編排測試 `packages/submissions/tests/orchestration.test.ts`、`scripts/repo-check/*.test.ts`；實際 GitHub Actions runs 見 [TEST_REPORT.md](TEST_REPORT.md)

## 1. Workflow 權限矩陣（實際 YAML）

| Workflow                          | 觸發                                          | Top-level permissions                                    | Job-level 權限                                                                           | Secrets／環境                                                                                             | 備註                                                                                                                                                                                                     |
| --------------------------------- | --------------------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`                          | `pull_request`、`workflow_dispatch`           | `contents: read`                                         | 無額外                                                                                   | 無 secrets；`TEST_DATABASE_URL` 為本地 CI postgres 測試字串                                               | `quality`：repo:check、typecheck、lint、format、validate:data、unit、web、build、verify:pages；`database`：真實 postgres:16 + 7 migrations + DB／integration；`checkout` 設 `persist-credentials: false` |
| `deploy-pages.yml`                | `push: branches: [main]`、`workflow_dispatch` | `contents: read`、`pages: write`、`id-token: write`      | 無額外                                                                                   | `VITE_SUPABASE_URL`／`VITE_SUPABASE_ANON_KEY`（publishable）在 build job；`VITE_GOOGLE_MAPS_API_KEY` 選填 | verify（含 repo:check）／database → build → Pages artifact → deploy；所有 checkout `persist-credentials:false`；只在 main／手動觸發                                                                      |
| `data-import.yml`                 | 僅 `workflow_dispatch`（execute 預設 false）  | `contents: read`                                         | 無額外                                                                                   | `environment: data-maintenance`；`DATABASE_URL` 只在 job env 取自 `secrets.SUPABASE_DB_URL`               | 輸入值經 `env:` 傳入再引號展開，無 `${{ inputs.* }}` 進 run；checkout `persist-credentials:false`；需環境保護（main 分支 policy）                                                                        |
| `validate-submission.yml`         | `issues: [opened, edited, reopened]`          | `contents: read`、`issues: write`                        | 無額外                                                                                   | 只有 `GITHUB_TOKEN`                                                                                       | Issue 內容只從 `GITHUB_EVENT_PATH` 讀取；checkout trusted default branch、`persist-credentials:false`；無 DB／Supabase secrets                                                                           |
| `moderate-submission.yml`         | `issues: [labeled]`                           | `contents: read`、`issues: write`                        | 無額外                                                                                   | 只有 `GITHUB_TOKEN`                                                                                       | job `if` 限 `review:*` 且非 PR；權限 API 檢查 actor；checkout `persist-credentials:false`                                                                                                                |
| `publish-approved-submission.yml` | `issues: [labeled]`                           | `contents: read`                                         | **`contents: write`、`issues: write`、`pull-requests: write`、`actions: write`**（新增） | 只有 `GITHUB_TOKEN`                                                                                       | 只處理 `review:approved`；checkout default branch trusted code（保留 git push 所需 credentials）；API 權限檢查 → 重驗 → 建分支／PR → 核准該生成分支的 pending `pull_request` `ci.yml` run；無 DB secrets |
| `submission-pr-lifecycle.yml`     | `pull_request: [closed]`                      | `contents: read`、`issues: write`、`pull-requests: read` | 無額外                                                                                   | 只有 `GITHUB_TOKEN`                                                                                       | 只處理同倉庫 `submission/issue-*` 分支；checkout `persist-credentials:false`                                                                                                                             |

- 所有 workflow 都顯式宣告 top-level `permissions`（預設拒絕隱含寫入），repo 預設 `default_workflow_permissions=read`。
- 只有 `publish` job 具 `contents: write`／`pull-requests: write`／`issues: write`／`actions: write`，且它只由 `issues: labeled` + `review:approved` 觸發。
- 4 個 issue／PR workflow 無任何 Supabase／DB 憑證；`tests/validation/submission-workflows.test.ts` 靜態斷言 `raw` 不含 `SUPABASE|DATABASE_URL|SERVICE_ROLE|VITE_`，且 secret 引用只有 `secrets.GITHUB_TOKEN`。

## 2. Actions 固定與供應鏈

- 全部第三方 Action 固定 full 40-char commit SHA + `# vX.Y.Z` 註解（測試逐行驗證）：
  - `actions/checkout@3d3c42e5… # v7.0.1`
  - `pnpm/action-setup@73e46992… # v6.1.1`
  - `actions/setup-node@8fccf151… # v7.2.0`
  - `actions/configure-pages@45bfe019… # v6.0.0`
  - `actions/upload-pages-artifact@184611a9… # v5.0.1`
  - `actions/deploy-pages@368f8252… # v5.0.1`
- Repo Actions 設定：`allowed_actions=selected`（GitHub-owned + verified + `pnpm/action-setup@*`），`sha_pinning_required=true`；設定後 CI run `52973983139` 成功（GitHub-owned 與 pnpm action 均正常），未新增其他 action。
- 無 `pull_request_target`；無本地 composite action；無從外部下載 artifact 後執行；無 `curl | bash`／`eval`／動態 `npm install`。
- 依賴安裝全部 `pnpm install --frozen-lockfile`；`pnpm-workspace.yaml` 僅允許 `esbuild` build script（`allowBuilds`），未放行任意 postinstall。
- pnpm store 快取由 `actions/setup-node` 的 `cache: pnpm` 管理（無 secrets 寫入；PR cache scope 與 base 隔離；依賴由 lockfile 固定，`allowBuilds` 限制建置腳本）。未上傳任意執行檔 artifact（Pages artifact 僅由 main push 的 trusted build 產生，並由 `deploy-pages` 直接部署）。

## 3. 輸入處理與注入防護

- **Issue／PR 文字不進 `run:`**：所有 `run:` 中沒有 `${{ }}` 表達式（測試逐 workflow 掃描）；issue 事件資料由 `GITHUB_EVENT_PATH` JSON 讀入，經 TypeScript parser／validator 後只作為文字輸出（HTML/Markdown 轉義）。
- **`data-import.yml` inputs**：5 個 workflow_dispatch input 先映射到 `env`（`IMPORT_FILE`、`IMPORT_FORMAT`、`IMPORT_DATA_VERSION`、`IMPORT_EXECUTE`、`IMPORT_CONFIRM`），bash 腳本全部以雙引號變數使用；execute 預設 false，需精確 `plan_id` 確認；只允許 repository-relative 檔案並受 validator／import CLI 驗證；只在 `data-maintenance` 環境（有 `SUPABASE_DB_URL`）執行。
- **`publish` 的 `actions: write` 用途**：PR 建立後以 `listWorkflowRuns`（workflow 檔名硬編碼 `ci.yml`、event 固定 `pull_request`、branch 為 `submissionBranchName(issueNumber, revision)`）尋找該分支的 pending run；只對 `event === 'pull_request' && headBranch === branch` 且狀態為 `action_required`／`waiting` 的 run 呼叫 `approveWorkflowRun(runId)`（runId 必須為正整數）。branch 正則 `[A-Za-z0-9._/-]+`、workflow 檔名 `[A-Za-z0-9_.-]+\.ya?ml`；Issue 文字永不作為 workflow／branch／run 查詢條件。核准在 PR 建立成功後才呼叫；失敗只記 warning（不刪 PR、不繞過 Ruleset，PR 保持 blocked 待維護者處理）。
- **Secrets**：workflow 日誌不印出任何 secret；`GITHUB_TOKEN` 只放 process env；`.env.example` 全空白；Stage 2.5 未新增任何 GitHub Secret／變數（維持 Stage 1.5 的 `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY` 與 `data-maintenance` 環境的 `SUPABASE_DB_URL`）。
- **Fork PR**：`pull_request` workflow 沒有 secrets；`submission-pr-lifecycle` 額外要求 `head.repo.full_name == github.repository`；`publish`／`moderate`／`validate` 只處理 issue 事件且 checkout default branch trusted code；`pull_request_target` 完全未使用。
- **`pull_request` 自訂 checkout**：未 checkout PR head 到有 secrets 的 workflow；只有無 secrets 的 `ci.yml` 在 PR 上執行（repo Actions 受限）。

## 4. Stage 2.5 改動清單

1. `ci.yml`、`deploy-pages.yml`：quality／verify job 新增 `pnpm repo:check`（與本地共用同一 TypeScript 實作）；所有 checkout 加 `persist-credentials: false`（CI／Deploy／Data import）。
2. `publish-approved-submission.yml`：job permissions 新增 `actions: write`；註解說明核准自動 PR 的 pending `pull_request` CI run；其他權限不變；無新 secret。
3. `packages/submissions`：GitHub client 新增帶輸入驗證的 `listWorkflowRuns` 與 `approveWorkflowRun`；`runPublish` 建立 PR 後有界輪詢並核准該生成分支的 pending `pull_request` `ci.yml` run；編排測試涵蓋核准成功、已有進行中 run、核准失敗，以及 REST client 端點與輸入驗證測試。
4. 靜態測試更新：CI／Deploy 必跑 `repo:check`；checkout 不保留 credentials；publish 權限包含 `actions: write` 且只新增該 scope；既有 `run:` 禁止事件插值／eval／`pull_request_target` 檢查繼續套用全部 workflow。
5. Config 變更：`sha_pinning_required=true`、`allowed_actions=selected`（見 GITHUB_GOVERNANCE.md）；`can_approve_pull_request_reviews=true` 保留（原因見 GITHUB_GOVERNANCE.md §4）。

## 5. 審計結果與殘餘風險

### 已通過

- [x] 每個 workflow 最小必要 permissions（top-level 明確、預設 read；只有 publish job 具必要寫權限）
- [x] 沒有事件文字／`inputs` 直接進 `run:` 或 eval；沒有不安全 shell 插值
- [x] 第三方 action full SHA 固定、白名單與 repo `sha_pinning_required=true`
- [x] 無 `pull_request_target`、無 fork PR secrets、無 secrets 進 log、無任意 artifact 執行
- [x] 受限 raw URL 檢查（`github.event.issue.body/title`、`comment.body`、`pull_request.title/body` 不出現在 workflow 任何位置）

### 殘餘風險（已記錄）

| 風險                                                     | 評估／緩解                                                                                                                                                                                                                                            |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `publish` job 的 `actions: write` scope 比其他 job 大    | 只由 review:approved issue 事件觸發、先驗證 actor 權限、只查詢 `ci.yml` 的 `pull_request` runs、只核准 headBranch 等於生成分支且狀態為 pending 的 run；無使用者可控 workflow 名稱／run id；仍屬 job 級 token 權限（GitHub 不支援單動作 scoped token） |
| `can_approve_pull_request_reviews=true`                  | 保留是 `GITHUB_TOKEN` 建 PR 的必要條件；已限制 workflow 權限與觸發條件；若改用 GitHub App 可再收緊（見 GITHUB_GOVERNANCE.md）                                                                                                                         |
| Repo admin 可改 Ruleset／workflow 或停用 checks          | GitHub 權限模型固有；單人維護無第二審批；建議帳號啟用 2FA、未來加第二位 maintainer 與 CODEOWNERS                                                                                                                                                      |
| `data-import` 環境無 required reviewers（僅分支 policy） | 手動 workflow_dispatch 才可用，環境綁 main；只有 admin 能觸發；未來可加 required reviewers（單人時會阻塞自己）                                                                                                                                        |
| Actions commit SHA 固定仍信任上游 repo 的 commit 內容    | 需定期人工審核更新 SHA（Dependabot security updates 仍 disabled）；不使用浮動 tag                                                                                                                                                                     |
| 快取與第三方 action 行為                                 | 使用官方 actions 與 pnpm/action-setup；install `--frozen-lockfile`；無 secrets 進 cache；`sha_pinning_required=true`                                                                                                                                  |
| GitHub 日誌保留                                          | Actions 日誌由 GitHub 平台保存；workflow 不輸出 secret 值；未在本階段匯出或堆存日誌                                                                                                                                                                   |
| `repo:check` 規則式掃描非萬能                            | 與 GitHub secret scanning／push protection（已啟）互補；新憑證形式需更新 pattern 與測試                                                                                                                                                               |

所有靜態檢查與實測結果見 [TEST_REPORT.md](TEST_REPORT.md)。
