# Known Limitations / 未完成事項（Stage 2）

每項標明類型：**未遠端驗證**、**Stage 3+ 未實作**、**設計限制**、**外部/配置**、**清理備註**。

## A. 已實作但未在真實遠端完成驗證

| #   | 項目                                                                                 | 類型       | 原因                                                                                                        | 現有驗證                                                                                                                                                | 後續                                                                                |
| --- | ------------------------------------------------------------------------------------ | ---------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| A1  | 非維護者（write/triage）在真實 GitHub 加 `review:approved`／`review:needs-info` 被拒 | 未遠端驗證 | 倉庫只有一個帳號，沒有第二個 collaborator 可作未授權操作者                                                  | 編排測試涵蓋 `write`/`triage`/`read`/`none` 的核准拒絕與 needs-info 還原；真實遠端以 admin 驗證正常路徑                                                 | 邀請測試用 collaborator（write）後重測；或暫時把測試者設為 triage 觀察 label 被還原 |
| A2  | PR **已合併** 的 lifecycle 路徑（Issue 加 `sync:pending` + 自動關閉）                | 未遠端驗證 | 遠端只允許關閉未合併測試 PR；合併測試 PR 會把 `[TEST]` 資料寫入正式快照，違反「不得將測試資料寫入正式快照」 | 編排測試 `lifecycle orchestration > closes the linked issue…`；workflow 靜態條件                                                                        | 首個真實核准 PR 合併時自然驗證；或建立獨立 fork/測試倉庫演練                        |
| A3  | 更新表單的**成功 PR**（修改既有書店）                                                | 未遠端驗證 | 正式快照目前 0 筆書店，更新目標必然 `TARGET_NOT_FOUND`；不允許為測試把假書店合併入正式快照                  | 遠端驗證了 update 表單解析 → `validation:failed` + `TARGET_NOT_FOUND` 留言；單元測試以 fixture 快照覆蓋有效更新的建構（PR 路徑、版本 bump、保留圖片等） | 首個真實書店合併後，用更新表單做一次真實更正                                        |
| A4  | GitHub 網頁上逐欄互動填寫表單                                                        | 未遠端驗證 | 無瀏覽器互動表單提交自動化；表單檔案已上傳並由 API 建立同格式 Issue 驅動 workflow                           | YAML 與 parser 規格比對測試；真實 API Issue（同 GitHub 渲染格式）驅動 opened/edited/reopened 預檢                                                       | 手動在 GitHub 網頁各提交一次表單確認視覺／必填提示                                  |
| A5  | 詳情頁「透過 GitHub 提交更正」預填查詢參數在 GitHub 端是否成功帶入欄位               | 未遠端驗證 | 未在瀏覽器實際點擊 build 後的連結提交表單                                                                   | 單元測試 `githubUpdateUrl()` 的 URL 與參數；GitHub Issue Forms 對 query 預填的支援以其平台行為為準；即使不預填，表單仍可正常使用                        | 以瀏覽器點擊一次確認；如不支援，可移除預填參數（不影響功能）                        |

> 以上 A1–A5 是 Stage 2 最終狀態為 `PASS_WITH_REVIEW` 的主要原因。

## B. Stage 3+ 未實作（Stage 2 明確範圍外）

| #   | 項目                                                             | 影響                                                                                                                       |
| --- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| B1  | **Supabase 自動同步**（GitHub 已合併 JSON → Supabase tables）    | 網站目前仍讀 Supabase，正式快照 0 筆；即使有 PR 合併，網站也不會顯示新書店；Issue 上的 `sync:pending` 一直存在直到 Stage 3 |
| B2  | 同步衝突策略、回滾、同步狀態記錄、冪等 hash                      | 尚未設計/實作                                                                                                              |
| B3  | Storage 圖片審核編排器（Edge Function）、圖片上載 UI、審核工作台 | Issue 圖片只屬待審核線索；`images[]` 不會由 Issue 新增；沒有任何未審核圖片進入 `bookstore-public`                          |
| B4  | 獨立 Web 管理後台                                                | 審核全在 GitHub 介面完成                                                                                                   |
| B5  | 正式資料首批匯入                                                 | `data/snapshots/bookstores.json` 仍為空；網站首頁/名錄顯示空狀態                                                           |
| B6  | @mention 通知、email 通知、Issue 指派                            | 提交者只會收到 GitHub 自身訂閱通知                                                                                         |
| B7  | 重複書店合併工具、slug redirect、批次操作                        | 需維護者手動處理                                                                                                           |
| B8  | 定期快照 PR / 同步稽核                                           | 無                                                                                                                         |

## C. 設計限制（Stage 2 實作邊界）

| #   | 限制                                                            | 說明                                                                                                                            |
| --- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| C1  | **新書店表單新增必填座標欄**                                    | 因 DB 與 schema 要求非空座標；提交者需自行由 Google Maps 取得。無地理編碼服務                                                   |
| C2  | 更新表單只支援白名單 key                                        | 不支援 `established_at`、`google_maps_place_id`、`operator_name` 以外未列欄位；`operator_name` 有支援；`status` 只能填英文 enum |
| C3  | 地址單一欄位 → 存入 `address_zh`                                | 表單沒有分開的中英文地址；`address_en` 不會由新書店表單設定（更新表單可改 `address_en`）                                        |
| C4  | 社交連結存為 `sources`（`SOCIAL_MEDIA`）                        | 快照沒有專用社交欄位；不會出現在網站詳情頁（詳情頁未顯示 sources）                                                              |
| C5  | `其他名稱` 存單一字串 `name_original`                           | 多個別名不分拆成陣列；重複檢測時會以「、,，;；/                                                                                 | 」分割比較 |
| C6  | 營業時間只接受確定性格式                                        | 自由格式（「朝十晚八」等）會被拒；公眾假期只留備註不成規則；24 小時制；更新僅限單一門店書店；多時段重疊／衝突直接拒絕           |
| C7  | 新書店一律 `status: OPEN`、`operator_name/established_at: null` | 表單未收集；日後可由更新表單補（`operator_name` 可；`established_at` 未支援）                                                   |
| C8  | 「門店關閉」是整間書店層級                                      | 沒有逐一分店關閉模型；多門店書店關閉會設整店 `PERMANENTLY_CLOSED` 並只在主要門店加備註；各分店不會被個別標記                    |
| C9  | 「門店搬遷」不會自動把 `status` 設 `MOVED`                      | 只更新主要門店欄位及加註；如要改狀態需另行提交 `status: MOVED`（或 `OPEN`）                                                     |
| C10 | 改名不改 slug                                                   | 保持永久連結穩定；舊 slug 不會自動重新導向（PR 合併後網站 slug 不變）                                                           |
| C11 | 重複檢測為字面啟發式                                            | 見 DUPLICATE_DETECTION.md；只作候選，不阻擋；無外部地理/商戶資料庫比對                                                          |
| C12 | 圖片 URL 不被下載或驗證                                         | 只作字面抽取與分類；GitHub 臨時附件可能過期                                                                                     |
| C13 | 每個 Issue 只產生一次成功合併                                   | 同一 Issue 重新核准在已合併後為 no-op；新變更需新 Issue                                                                         |
| C14 | Unicode NFKC 會把全形括號轉半形                                 | 例：`田園書店（舊名）` → `田園書店(舊名)`；屬正規化，不改語意（文件明示）                                                       |
| C15 | 大量開放 Issue 時重複檢測截斷                                   | `listOpenIssues` 最多 10×100 個；PR 列表同樣上限                                                                                |

## D. 部署 / 流程 / 配置限制

| #   | 限制                                                    | 說明                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **【Stage 2.5 已修復】自動 PR 的 CI 觸發**              | Stage 2 當時：自動建立的 PR #13 的 `pull_request` CI run `52963489285` 為 startup failure（0 jobs）；維護者 PR #14 的 CI `52964152803` 成功。**Stage 2.5**：`publish` workflow 建 PR 後以內建 `GITHUB_TOKEN` 核准該生成分支的 pending `pull_request` `ci.yml` run（job 新增 `actions: write`；無 PAT、無新 secret）；實測 PR #35 兩個必要 checks success 且 `mergeable_state=clean`（見 `docs/reports/stage2_5/TEST_REPORT.md`） |
| D2  | **【Stage 2.5 已修復】`main` 分支保護**                 | Stage 2 當時未啟用。**Stage 2.5**：已建立 Ruleset `Protect main (Stage 2.5)`（id `30977410`，禁止直接推送／force push／刪除；PR + 兩個 CI 必要 checks；無 bypass）；見 `docs/reports/stage2_5/GITHUB_GOVERNANCE.md`                                                                                                                                                                                                              |
| D3  | 倉庫設定 `can_approve_pull_request_reviews=true` 已開啟 | 屬 Stage 2 為了讓 `GITHUB_TOKEN` 建 PR 的必要設定；**Stage 2.5 評估後保留**，以 job 最小權限、workflow 限制與 Ruleset 控制；未來新增 workflow 仍需 code review（見 `docs/reports/stage2_5/GITHUB_GOVERNANCE.md` §4）                                                                                                                                                                                                             |
| D4  | 測試 Issue／PR 不能經 API 刪除                          | 遠端驗證留下的 `[TEST]` Issue **#9–#12**（已關閉）與測試 PR **#13**（自動建立，已關閉未合併；`submission/issue-9` 分支已刪除）、**#14**（CI 檢查用，已關閉未合併；`test/pr-ci-check-883202` 分支已刪除）仍存在於 GitHub 歷史中（GitHub API 只支援關閉）；正式 `main` 快照未被修改（仍為 0 書店）                                                                                                                                 |
| D5  | 維護者必須在 GitHub 手動操作                            | 沒有 `/approve` slash command；需在 Labels 選單加標籤                                                                                                                                                                                                                                                                                                                                                                            |
| D6  | 無 CAPTCHA / 反濫用                                     | public repo 可能被大量 Issue 消耗 Actions；依賴 GitHub abuse 防護                                                                                                                                                                                                                                                                                                                                                                |
| D7  | 審核標籤事件與 publish 事件併發                         | 兩個 workflow 同時觸發；以不同 concurrency group 及冪等操作處理；在極端 API 失敗時可能需要維護者重試（移除再重加 `review:approved`）                                                                                                                                                                                                                                                                                             |
| D8  | 繼承 Stage 1.5 未解項目                                 | 自訂 SMTP 未設定（與網站無關）、Google Maps key 未設定、production Supabase 未建立、Supabase CLI 本機 stack 受 Docker TLS 限制                                                                                                                                                                                                                                                                                                   |

## E. 清理備註

| #   | 項目                                                                         | 狀態                                                                                                                           |
| --- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| E1  | 舊 `contributions` / `profiles` 表、Auth trigger、`review_contribution()` 等 | **保留未刪**（Stage 2 禁止非必要 DB 變更）；前端已不使用。建議 Stage 3 以具名 migration 清理或封存，並同步更新 Stage 1 DB 測試 |
| E2  | 舊 `/login`、`/register`、`/contribute` URLs                                 | 在 SPA 內顯示 404 頁；GitHub Pages 直接請求仍會回 404.html 再由 SPA 顯示 404                                                   |
| E3  | Supabase staging 資料                                                        | 仍為基線（0 書店、0 使用者）；Stage 2 未新增任何 DB/Storage 資料                                                               |
| E4  | Stage 1 / 1.5 文件                                                           | 保留為歷史記錄；現況以 `docs/reports/stage2/` 與根 README、`docs/ARCHITECTURE.md` 為準                                         |
