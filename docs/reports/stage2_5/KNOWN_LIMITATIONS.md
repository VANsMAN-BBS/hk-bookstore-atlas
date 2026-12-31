# Known Limitations & Residual Risks (Stage 2.5)

每項標明類型：**歷史殘餘**、**單人維護限制**、**設計取捨**、**檢查器限制**、**Stage 3+ 範圍外**、**驗證邊界**。

## A. 歷史與隱私

| #   | 項目                                                                                    | 類型       | 原因／影響                                                                                                                                | 現有處理／建議                                                                                                                                  |
| --- | --------------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | Stage 2.5 之前的 Git 歷史仍含本機絕對路徑、個人電郵、Supabase user id／org id、代理設定 | 歷史殘餘   | 目前工作樹與新 commit 已脫敏，但舊 commit 在 public 歷史、clone、fork、GitHub 快取仍可見；屬低至中隱私風險（**無任何憑證／密碼／token**） | 依規則不 force push／不重寫公共歷史；未輪換任何憑證（無 credential 外洩）。若需完整清除，必須另行授權、備份、協調協作者與 GitHub Support 後執行 |
| A2  | 掃描器為規則式啟發法                                                                    | 檢查器限制 | 不能保證辨識所有憑證格式或所有個人資訊形式                                                                                                | 與 GitHub Secret scanning／Push protection（已啟用）互補；新增憑證樣式時更新 `scripts/repo-check/patterns.ts` 與測試                            |
| A3  | `repo:check` 只掃描目前工作樹／index，不掃 Git 歷史                                     | 設計取捨   | CI shallow clone 不具完整歷史；歷史檢查是 Stage 2.5 一次性腳本 + 本報告記錄                                                               | 新增 commit 由 `repo:check` 與 CI 守門；歷史清理需另案處理                                                                                      |

## B. GitHub 治理與單人維護邊界

| #   | 項目                                                                                   | 類型         | 原因／影響                                                                                                                                                        | 現有處理／建議                                                                                                                                                                                                                    |
| --- | -------------------------------------------------------------------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | Ruleset `bypass_actors=[]`、`required_approving_review_count=0`、無第二位 collaborator | 單人維護限制 | 為令單一維護者可正常運作，不要求第二人審批；維護者可合併自己的 PR；repo admin 擁有修改／停用 Ruleset 的權限（GitHub 權限模型固有）                                | 已禁止直接推送、force push、刪除 main 與要求 CI；建議啟用 2FA、未來新增 maintainer 後把必要審批提升至 1 並加 CODEOWNERS                                                                                                           |
| B2  | `can_approve_pull_request_reviews=true` 保留                                           | 設計取捨     | 若關閉，`GITHUB_TOKEN` 無法建立 PR，Stage 2 資料 PR 流程會失敗                                                                                                    | 以 job 層級最小權限、labels/事件條件、actor 權限 API、Ruleset 控制；未來可用 GitHub App 取代（需私鑰管理與輪換）                                                                                                                  |
| B3  | `publish` job 有 `actions: write`（為核准自動 PR 的 pending `pull_request` CI run）    | 設計取捨     | GitHub 不支援單動作 scoped token；bot 建立的 PR 其原生 `pull_request` CI run 需維護者核准（`action_required`），job 需此權限才能呼叫 approve API                  | 只查詢 `ci.yml` 的 `pull_request` runs，只核准 headBranch 等於生成分支且 pending 的 run；工作流檔名硬編碼、branch 由程式產生、輸入 regex 驗證、只在 PR 建立後呼叫、無 PAT／新 secret；任何 workflow 修改仍需 review               |
| B4  | 自動 PR 的 CI 仍需核准（publish 自動呼叫 approve）；核准失敗時 PR 保持 blocked         | 設計取捨     | 若核准 API 失敗或 pending run 未出現，publish 只記 warning（`ci-approval-failed`），PR 仍存在但 Ruleset 會因 `action_required` 而 blocked；需維護者手動核准或重試 | 每次合併前確認 PR CI 綠燈與 `mergeable_state=clean`；publish log 有 `Approved pending CI run <id>`；失敗可手動 `gh api repos/{repo}/actions/runs/<id>/approve` 或重跑核准流程；`main` 有更新時依 strict 要求更新 PR 分支後重跑 CI |
| B5  | 未實作 GitHub App／專用機器人                                                          | 未選方案     | 評估後認為本階段無需新增 App 私鑰／安裝管理；現方案已用 `actions: write` + 內建 token 核准原生 PR CI run 並遠端驗證 `mergeable_state=clean`，不引入長期 PAT       | 多倉庫需求、需完全脫離 `GITHUB_TOKEN` 或要關閉 `can_approve_pull_request_reviews` 時再升級（見 GITHUB_GOVERNANCE.md §3）                                                                                                          |
| B6  | Repo Actions 設定 `allowed_actions=selected` + `sha_pinning_required=true`             | 設計取捨     | 新增第三方 action 會被 CI 啟動時拒絕，需先更新 repo 設定白名單；action 更新需人工改 SHA                                                                           | 文件／CONTRIBUTING／policy 已說明流程；目前 action 全部在 allowlist 內且固定 SHA；實測 CI 成功                                                                                                                                    |
| B7  | `main` 只由 Ruleset 保護，未用 Classic protection                                      | 設計取捨     | 兩者同時設定容易出現不一致；Ruleset 已覆蓋 PR、必要 checks、刪除、non-fast-forward                                                                                | 以 Ruleset 為唯一來源；變更 Ruleset 需 admin 權限並留審計記錄                                                                                                                                                                     |

## C. 自動化與 CI

| #   | 項目                                                                                          | 類型     | 說明                                                                                                                                    |
| --- | --------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | `repo:check` 的 Markdown 連結檢查不抓外部 URL                                                 | 設計取捨 | 避免 CI 網絡不穩與外部站點不可控；只驗證 repo 相對檔案與 GitHub heading anchor                                                          |
| C2  | `data-import.yml` 仍使用 `data-maintenance` 環境 secret                                       | 遺留     | 只在手動 workflow_dispatch、main 分支 policy 下執行；無 required reviewers（單人維護）；未來可加第二維護者後設 required reviewers       |
| C3  | 既有 workflow 的 Actions 更新需人工審核                                                       | 遺留     | Dependabot security updates 維持 disabled；需定期檢視 action 版本與 SHA（`sha_pinning_required=true` 不會自動更新）                     |
| C4  | `setup-node cache: pnpm` 使用 Actions cache                                                   | 設計取捨 | 依賴由 lockfile 固定、`allowBuilds` 只允許 esbuild；cache 不含 secrets；PR 不能寫入 base 的 cache scope                                 |
| C5  | 合併後 CI 只在 PR 執行（規則要求），main 上的 `Deploy` 會再跑 verify／database／build／deploy | 既有行為 | `deploy-pages.yml` 在 push main 後執行完整檢查與部署；CI workflow 的 workflow_dispatch 可由維護者手動重跑，未在每次 push main 自動跑 CI |

## D. 既有 Stage 2 邊界（Stage 2.5 未改變）

- Stage 2 的 **A1–A5** 仍未在真實遠端完成：非維護者被拒（無第二帳號）、PR 已合併 lifecycle（禁止把測試資料合併入正式快照）、成功更新 PR（正式快照 0 書店）、GitHub 網頁表單互動、詳情頁預填參數在 GitHub 端是否帶入。仍由單元／編排測試與 YAML 規格比對覆蓋。
- Ruleset `require_extra_approval_for_unattributed_changes` 由 GitHub 預設 `true` 調整為 `false`（為了單人維護可合併通過 CI 的自動 PR；必要檢查不變）；若未來加入第二維護者，可重新評估此參數與必要審批數。
- Stage 3 同步、Stage 5 圖片審核、首批正式書店資料仍未實作；Stage 2.5 沒有修改 `data/snapshots/bookstores.json`、沒有改 DB migration、沒有寫入 Supabase。
- 測試 Issue／PR 只能關閉不能經 GitHub API 刪除；Stage 2（#9–#12、#13–#14）與 Stage 2.5 的 `[TEST]` 記錄（Issue #16、#19、#21、#23、#25、#27、#30、#32、#34；PR #17、#20、#22、#24、#26、#28、#31、#33、#35）會留在 GitHub 歷史，但均未合併、分支已刪除、正式快照未變。Stage 2.5 已合併的 #15、#18、#29 是治理功能 PR，不是 `[TEST]` 資料 PR。
- Stage 1.5 遺留：SMTP、Google Maps key、production Supabase、Supabase CLI 本機 stack Docker TLS。

## E. 文件

- Stage 1／1.5／2 報告保留為當時歷史記錄；已於索引加註「歷史／已被取代」與「已脫敏」，**不要把它們當作目前操作指南**（目前指引：README、CONTRIBUTING、docs/ARCHITECTURE、docs/reports/stage2_5）。
- `docs/reports/stage2_5` 的數字與 run/PR 編號以本次交付完成時為準；後續演變由 Git 歷史與 GitHub Actions 記錄追溯。
