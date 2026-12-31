# Pull Request Generation（正式資料 PR）

- **Workflow**：`.github/workflows/publish-approved-submission.yml`（`issues: [labeled]`，`review:approved`）
- **進入點**：`pnpm submission:publish` → `scripts/submission/publish.ts` → `runPublish()`（`packages/submissions/src/publishRun.ts`）
- **生命週期**：`.github/workflows/submission-pr-lifecycle.yml` → `pnpm submission:lifecycle` → `runLifecycle()`
- **PR 只修改**：`data/snapshots/bookstores.json`（正式資料權威版本）；不改 migration、不改 Supabase、不改 Storage、不改網站程式。

## 1. 授權與安全前提

1. 觸發者只會是 label 操作者（`event.sender.login`）；workflow 以 `GET /repos/{owner}/{repo}/collaborators/{actor}/permission` 檢查，需 `admin` 或 `maintain`。
2. Issue 必須為 `open` 且目前仍帶 `review:approved`。
3. 以目前 `main` 的 `bookstores.json` 重新驗證 Issue 最新內容（`validateSubmissionBody`）；任何錯誤 → 拒絕（見 MODERATION_WORKFLOW.md 第 5 節）。
4. 整個流程不使用 shell 執行 Issue 文字：git 以 `execFileSync('git', args)` 呼叫、無 shell；branch 名只由數字 Issue 編號與修訂序號產生；commit/PR 標題經 `toTitleText()` 去除換行與反引號、限制長度。
5. 不需要/不接受個人 PAT；只用 workflow 內建 `GITHUB_TOKEN`（job 權限：`contents: write`、`issues: write`、`pull-requests: write`；頂層預設 `contents: read`）。

## 2. 流程

```text
issues.labeled(review:approved)
  └─ publish-approved-submission.yml (concurrency: publish-submission-<issue>)
       ├─ checkout 預設分支（受信任程式碼）
       ├─ pnpm install --frozen-lockfile
       └─ pnpm submission:publish
            1. getIssue → 非 PR、open、仍帶 review:approved
            2. getCollaboratorPermission(actor) ∈ {admin, maintain}
            3. loadValidatedSnapshot() + validateSubmissionBody(issue.body, snapshot)
            4. listPulls(state=all) → planPublish(issueNumber, pulls)
            5. buildApprovedSubmission() → 新快照（記憶體內）+ validateSnapshotData()
            6. 檢查遠端是否已存在同名無 PR 分支（存在 → revision+1）
            7. 寫入 bookstores.json → git config → checkout -B <branch> → git add → git commit → git push origin HEAD:refs/heads/<branch>
            8. POST /pulls → 加 PR label
            9. upsert Issue 留言（<!-- hkb-publish:v1 -->）
```

- `git push` 只推送到 `refs/heads/submission/issue-<N>(-r<K>)?` 分支；不對 `main` 推送、不 force push。
- workflow 檔案只讀取受信任的預設分支程式碼；不以 `pull_request_target` 執行任何不可信分支。

## 3. 分支與冪等（`planPublish`）

| 現有 Pull Requests（head.ref 符合 `submission/issue-<N>` 或 `submission/issue-<N>-r<K>`） | 行為                                                                   |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| 無                                                                                        | 建立 `submission/issue-<N>`（revision 1）                              |
| 任何 **open** PR                                                                          | **不建立新 PR**；更新 Issue 留言指向該 PR（`existing-open`）；不改 git |
| 任何 **merged** PR                                                                        | **不建立新 PR**；留言已合併（`already-merged`）                        |
| 只有 closed-unmerged PR（最大 revision K）                                                | 建立 `submission/issue-<N>-r<K+1>`（修訂分支）                         |
| 遠端已存在同名分支但沒有 PR（上次 push 後建立 PR 失敗的殘留）                             | 自動提升 revision 至下一個未使用分支名（避免 non-fast-forward push）   |

- 防重複：重複 label 事件、label 移除後再加、workflow 重試都由上述規則收斂成至多一個開放 PR。
- PR body 附 `Submission-Fingerprint: sha256:…`（Issue 編號＋表單類型＋正規化輸入＋base 快照 content hash 的 canonical hash）；`Base snapshot content hash`。
- 兩個不同 Issue 同時改同一快照：各自建立自己的 PR；第二個合併時會遇到 `bookstores.json` 衝突，由維護者解衝突或關閉重做（不會自動覆寫其他已合併資料）。
- 同一書店被多個 Issue 提交：duplicate 候選只作提示；若兩個 PR 都合併會出現重複/衝突，由人工把關。

## 4. 快照建構（`buildApprovedSubmission`）

- 新書店 / 更新書店的欄位映射、uuid v5 穩定 ID、slug 配置、來源記錄、待審核圖片處理及 version/updated_at/verified_at 規則：[SUBMISSION_DATA_SCHEMA.md](SUBMISSION_DATA_SCHEMA.md)。
- 任何建構結果都必須通過 `validateSnapshotData()`（Ajv 2020-12 + 語意檢查 + content hash）；失敗則不寫入、不 commit、不建 PR，並在 Issue 留言錯誤。
- `images[]` 永不因 Issue 提交而變更；pending 圖片 URL 只寫入來源備註及 PR 說明。
- PR 只含一個檔案 `data/snapshots/bookstores.json`（`git add -- data/snapshots/bookstores.json`）。

## 5. PR 內容

- **標題**：`data: add bookstore "<名稱>" (issue #N)` 或 `data: update bookstore "<名稱>" (issue #N)`（≤120 字元、去換行／反引號）。
- **Body**（`renderPrBody`）：首行 `<!-- hkb-submission-pr:v1 -->`；來源 Issue 連結與標題（轉義）；核准操作者與權限說明；預檢聲明（自動預檢≠事實核實）；Submission-Fingerprint 與 Base content hash；變更摘要表（動作、Bookstore ID、slug、名稱、版本、變更欄位、新增位置 ID、來源數量、待審核圖片數量、門店關閉／搬遷）；人工審核資訊（核實方式、來源摘要、修改原因、預檢提醒）；待審核圖片清單（以 code span 顯示 URL，**不**嵌入圖片）；合併後說明（只改 JSON、Issue sync:pending、Supabase 不同步、未審核圖片不公開）。
- **PR 標籤**：`submission:new` 或 `submission:update`。
- **Issue 留言**：`<!-- hkb-publish:v1 -->`（成功／已存在 PR／已合併／拒絕原因／錯誤），同一 marker 只會有一則。

## 6. PR 生命週期（`submission-pr-lifecycle.yml`）

| 事件                                   | 條件                                                            | 動作                                                                                                                            |
| -------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `pull_request: closed`（merged=true）  | head repo == 本倉庫、branch 符合 `submission/issue-<N>(-r<K>)?` | upsert lifecycle 留言；Issue 加 `sync:pending`、移除 `review:needs-info`；Issue 以 `completed` 關閉                             |
| `pull_request: closed`（merged=false） | 同上                                                            | upsert lifecycle 留言；Issue 加 `review:needs-info`、移除 `sync:pending`、`review:pending`、`review:approved`；Issue 不自動關閉 |
| 其他分支或 fork PR                     | —                                                               | job 條件不成立 / 直接跳過；不留言                                                                                               |

- 權限：`contents: read`、`issues: write`、`pull-requests: read`。
- 合併後 Issue 的 `sync:pending` 代表「等待 Stage 3 同步至 Supabase」，**不是**已同步。

## 7. GitHub 設定需求（已於本次遠端配置）

- Repository Settings → Actions → General → Workflow permissions：
  - `default_workflow_permissions = read`（維持最小預設）
  - **`can_approve_pull_request_reviews = true`**（GitHub 預設為 false 時，`GITHUB_TOKEN` 建立 PR 會失敗）。本次已以 admin token 經 API 開啟；每個 workflow 仍必須自行宣告 `pull-requests: write` 才能建立 PR。屬倉庫設定變更，非付費功能。
- `main` 分支保護目前**未啟用**（沿用 Stage 1.5）；建議 Stage 2 後續或 Stage 3 啟用 ruleset（必要檢查：CI quality/database、要求 PR）。啟用前需把 `publish-approved-submission` 產生的 PR 納入人工合併流程。

## 8. 已知限制

- **【Stage 2.5 已更新】自動 PR 的 CI**：Stage 2 當時 PR #13 的 `pull_request` CI run `52963489285` 因 `GITHUB_TOKEN` 事件限制而 startup failure（0 jobs；維護者 PR #14 的 CI `52964152803` 正常）。Stage 2.5 改為在建立 PR 後由 `publishRun` 呼叫 `listWorkflowRuns` 找到該生成分支的 pending `pull_request` `ci.yml` run，再以 `approveWorkflowRun` 核准（publish job 取得必要的 `actions: write`；內建 `GITHUB_TOKEN`；無 PAT、無新 secret）。核准後 CI 以正常 `pull_request` 事件執行，兩個 check-runs 關聯 PR，Ruleset 必要檢查才真正滿足（早期嘗試 `workflow_dispatch` 的 check suite 不關聯 PR，已棄用）。核准失敗只記 warning，PR 保持 blocked（不繞過 CI）。詳見 `docs/reports/stage2_5/GITHUB_GOVERNANCE.md` 與 `WORKFLOW_SECURITY_AUDIT.md`。
- 不會自動合併 PR；必須由維護者檢視後合併。
- 不會修改 Supabase / Storage（Stage 3 / Stage 5）。
- 更新表單的「成功 PR」路徑在正式快照目前為 0 筆書店時無法遠端示範（`TARGET_NOT_FOUND`）；以單元測試與 fixture 快照覆蓋建構邏輯。
- 若 repo 有超過 100 個 PR，`listPulls` 分頁上限（10×100）可能截斷；極端情況下重複偵測會退化（會由分支名 ls-remote 檢查補救部分情況）。

## 9. 測試

- `packages/submissions/tests/build.test.ts`（新書店/更新建構、uuid 穩定、slug 衝突、版本 bump、關閉保留歷史、搬遷、新增門店、營業時間/類別替換、圖片-only、fingerprint、planPublish 各種狀態）。
- `packages/submissions/tests/orchestration.test.ts`（publish：授權、成功 PR、maintain 角色、重複不建 PR、已合併、缺 label、已關閉 Issue、無效/非表單、push/PR 失敗、修訂分支、更新 PR；lifecycle：merged、closed-unmerged、非提交分支/fork、關閉後重新核准 → r2）。
- 真實 GitHub：見 [TEST_REPORT.md](TEST_REPORT.md)（包含 PR run URL、PR 編號、快照驗證、重開 label 的冪等性、PR 關閉未合併 lifecycle）。**未**在真實遠端合併測試 PR（避免測試資料進入正式快照）。
