# Moderation Workflow（人工審核與狀態機）

## 1. 審核狀態機

```text
           ┌─────────────── review:needs-info ◄────────────┐
           │                                               │
review:pending ──(維護者加 needs-info)──► needs-info ──(維護者重新核准)──► review:approved ──► 正式資料 PR
     │                                                                         │
     └──(維護者直接退回)──────────────────────────────► review:rejected（Issue 自動關閉 not_planned）
                                                                           ▲
                                           PR 關閉但未合併 ──► review:needs-info
```

- 新 Issue 由表單自動帶 `submission:new|update` + `review:pending`。
- `review:needs-info`、`review:approved`、`review:rejected`、`review:pending` 互斥；由 `moderate-submission.yml` 與 `publish-approved-submission.yml` 維護。
- **只有**經 GitHub API 確認具備倉庫 `admin` 或 `maintain` 權限的操作者可以套用審核結果。GitHub 自身亦只容許有 triage 以上權限的 collaborator 加標籤；此為第二層防守。

## 2. 角色與權限

| 角色                                                              | 能力                                                                                                                                                                                     |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 任何 GitHub 使用者（Issue 作者）                                  | 建立／編輯自己的 Issue Forms；不能加 label（GitHub 限制）；不能觸發 PR；編輯後自動重新預檢                                                                                               |
| 有 triage/write 但非 maintain/admin 的 collaborator（若未來新增） | 可加 label（GitHub 允許），但 workflow 會驗證權限：淨 `review:approved` 會被 `publish` 移除；淨 `review:needs-info/rejected/pending` 會被 `moderate` 移除＋留言；不能令 workflow 產生 PR |
| 維護者（`maintain`）／管理員（`admin`）                           | 以上全部＋可設定審核狀態、核准並觸發資料 PR                                                                                                                                              |
| `github-actions[bot]`                                             | 執行 preflight / publish / lifecycle / moderate 的留言與標籤；`moderate` 與 `preflight` 忽略由 bot 觸發的事件，避免迴圈                                                                  |

- 權限查詢：`GET /repos/{owner}/{repo}/collaborators/{actor}/permission`（以 workflow 的 `GITHUB_TOKEN`），`permission ∈ {admin, maintain}` 才通過；404/403 視為 `none`。
- `github-actions[bot]` 自己加標籤時 `sender.login === 'github-actions[bot]'` → `moderate` 直接跳過（不會移走 bot 自己設定的標籤）。

## 3. 審核流程（維護者操作）

1. 閱讀 Issue 的預檢留言（格式結果、重複候選）與原始內容；核對 `信息來源`、`信息核實方式`、地址／座標、營業時間、重複風險。
2. 需要補充／更正 → 在 Issue 加 **`review:needs-info`**：
   - `moderate-submission.yml` 觸發：移除 `review:pending`／`review:approved`／`review:rejected`；upsert 機器人狀態留言（「審核狀態：需要補充資料」）並列出下一步；Issue 保持開啟。
   - 提交者編輯 Issue 後，preflight 自動重跑；維護者覺得可接受時加 `review:approved`。
3. 不通過 → 加 **`review:rejected`**：
   - `moderate-submission.yml`：移除其他 `review:*` 標籤；以 `state_reason: not_planned` 自動關閉 Issue；upsert 留言「審核結果：已退回」。
   - **不會**建立 PR、不會改正式資料。
4. 通過 → 加 **`review:approved`**：
   - `moderate-submission.yml`（授權操作者）：移除 `review:pending`／`review:needs-info`／`review:rejected`。
   - `publish-approved-submission.yml`（同一 `labeled` 事件）：再驗操作者權限 → 重新預檢目前內容 → 若通過且無重複 PR，建立 `submission/issue-<N>` 分支及只改 `data/snapshots/bookstores.json` 的 PR；在 Issue 留言 PR 連結。
   - 若內容無效、Issue 已關閉、或操作者無權限 → 拒絕並移除 `review:approved`。
5. 在 PR 檢視 diff、來源摘要及待審核圖片清單；由維護者手動合併（workflow **不會**自動合併）。
6. PR 生命週期（`submission-pr-lifecycle.yml`，`pull_request: closed`）：
   - **已合併**：Issue 加 `sync:pending`、移除 `review:needs-info`、留言「正式資料 PR 已合併…Supabase 同步屬後續階段」、以 `completed` 關閉 Issue。
   - **關閉未合併**：Issue 加 `review:needs-info`、移除 `sync:pending`／`review:pending`／`review:approved`、留言說明；Issue 保持或維持開啟。之後重新加 `review:approved` 會建立下一個修訂分支（`submission/issue-<N>-r2` …）。

## 4. 自動化邊界（不會做的事）

- 不會因為 Issue 有 `validation:passed` 就自動核准或建立 PR。
- 不會因為提交者在留言寫「approved」或貼上 `review:approved` 文字而做任何事（只回應 GitHub label 事件，且驗證 label 操作者權限）。
- 不會把 Issue 內容直接寫入 Supabase 或 Storage。
- 不會修改非 `submission/issue-*` 分支的 PR，也不會處理 fork PR。
- 不會刪除 Issue 或 PR（GitHub 標籤／關閉除外）。

## 5. `review:approved` 被拒絕的情況

| 情境                                       | 處理                                                                                                         |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| 操作者非 admin/maintain                    | `publish` 移除 `review:approved`，upsert 留言「⛔ 無法建立正式資料 PR：操作者權限不足」；不執行任何 git 操作 |
| Issue 已關閉                               | 移除 `review:approved`，留言要求重新開啟或新提交；不產生 PR                                                  |
| Issue 內容非表單                           | 移除 `review:approved`、加 `validation:failed`、移除 `validation:passed`，留言含 `NOT_A_SUBMISSION_FORM`     |
| 重新預檢失敗（曾被核准但後來被編輯成無效） | 移除 `review:approved`、加 `validation:failed`、移除 `validation:passed`，留言列出錯誤                       |
| 已有開放 PR                                | 不建立新 PR；留言指向現有 PR                                                                                 |
| 已合併 PR 存在                             | 不建立新 PR；留言說明已合併                                                                                  |
| 快照/建構/推送/PR 建立失敗                 | 留言「⚠️ 自動建立 PR 時發生錯誤」；workflow run 標記失敗以便維護者查看；不保留半完成 PR                      |

> 註：如 `moderate` 與 `publish` 同時收到 `review:approved` 事件，`moderate` 只負責移除衝突的 `review:*` 標籤；`publish` 做最終權限與內容檢查。未授權的 `review:approved` 只由 `publish` 統一移除及留言（`moderate` 不重複處理），避免重複留言。

## 6. 審核操作速查（維護者）

```text
需要補充：  gh issue edit <N> --repo VANsMAN-BBS/hk-bookstore-atlas --add-label review:needs-info
退回：      gh issue edit <N> --repo VANsMAN-BBS/hk-bookstore-atlas --add-label review:rejected
核准：      gh issue edit <N> --repo VANsMAN-BBS/hk-bookstore-atlas --add-label review:approved
```

（或直接在 GitHub Issue 右側 Labels 選單操作。）加 `review:approved` 前請先確認 Issue 為開啟狀態且最新預檢為 `validation:passed`。

## 7. 與舊 Supabase 審核流程的關係

Stage 1 的 `review_contribution()`、`MODERATOR/ADMIN` 角色、`contributions` 表與 RLS 仍然存在且測試通過，但**不再是網站產品流程的一部分**；沒有任何前端或 Stage 2 workflow 呼叫它們。正式資料經 GitHub PR 合併後，Stage 3 才負責把已合併 JSON 同步到 Supabase 表（屆時屬受信任的伺服器端流程，不再經 Issue 或瀏覽器直接寫入）。

## 8. 測試

- 單元／工作流編排測試：`packages/submissions/tests/orchestration.test.ts` 的 moderation 與 publish 區塊（授權／未授權 needs-info、rejected、pending、approved；核准者權限；已關閉 Issue；重複 PR；修訂分支；PR merged / closed-unmerged lifecycle）。
- 工作流靜態：`tests/validation/submission-workflows.test.ts`（觸發、權限、併發、job 條件）。
- 真實 GitHub：維護者對真實測試 Issue 加 `review:needs-info` → `review:rejected`；對無效 Issue 加 `review:approved` 被拒；對有效 Issue 加 `review:approved` 成功產生 PR；關閉 PR 未合併 → `review:needs-info`。**未**在真實遠端以非維護者帳號測試（沒有第二個帳號），見 [TEST_REPORT.md](TEST_REPORT.md)。
