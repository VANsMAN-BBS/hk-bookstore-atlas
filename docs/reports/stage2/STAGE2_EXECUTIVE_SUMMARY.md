# Stage 2 Executive Summary — GitHub-Native Submission & Moderation Workflow

- **日期**：2026-12-31
- **專案**：`<PROJECT_ROOT>`
- **GitHub Repository**：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas>（public，`main`）
- **GitHub Pages**：<https://vansman-bbs.github.io/hk-bookstore-atlas/>
- **Stage 2 基線**：`ca7ff77`（Stage 1.5 完成）；本階段功能提交 `1376e70`；文件與測試設定提交見第 5 節
- **執行模式**：Direct Implementation + Remote Verification
- **最終狀態**：**`PASS_WITH_REVIEW`**

> **狀態理由**：Stage 2 所有核心功能（Issue Forms、自動預檢、重複候選、審核狀態機與權限、核准後 PR 產生、冪等、PR lifecycle、網站移除帳號／投稿、文件）已實作；本地 203 項自動化測試（含真實 PostgreSQL 32+5）全數通過；**真實 GitHub 遠端**以 `[TEST]` Issue 驅動全部 4 個新 workflow 完成 **49 / 49** 項 API 驗證；Pages 回歸以真實瀏覽器通過。保留 `PASS_WITH_REVIEW` 是因為部分邊界情境無法或不應在正式倉庫遠端演練：**非維護者未授權操作**（沒有第二個 collaborator 帳號）、**PR 已合併 lifecycle**（會把測試資料寫入正式快照）與**成功更新 PR**（正式快照目前 0 筆書店）；這些由編排／單元測試覆蓋，詳細列於 [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) A1–A5。

---

## 1. 驗收標準對照（第十四節）

| #   | 驗收標準                                    | 狀態                               | 實證                                                                                                                                                                                                                        |
| --- | ------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 網站不再依賴普通用戶登入才能瀏覽或投稿      | **通過**                           | 公開瀏覽／搜尋／地圖／詳情皆無需登入；提交改由 GitHub Issue Forms（不需網站帳號）                                                                                                                                           |
| 2   | 註冊、登入和網站投稿入口已正確下線          | **通過**                           | `/login`、`/register`、`/contribute` 路由與檔案移除；訪問顯示應用內 404（本機 `App.test.tsx` + 遠端 Chromium 實測）；導覽／頁尾／首頁／名錄／詳情已改 GitHub 連結                                                           |
| 3   | GitHub 新書店 Issue Form 可用               | **通過**                           | `.github/ISSUE_TEMPLATE/new-bookstore.yml`；與 parser 規格比對測試；真實 Issue A/B/C 以同格式 body 驅動 workflow（Issue #9 等，見 TEST_REPORT）                                                                             |
| 4   | GitHub 修改書店 Issue Form 可用             | **通過**                           | `update-bookstore.yml`；真實 Issue #12 以更新表單 body 驅動預檢；成功更新 PR 未遠端演練（A3，由單元測試覆蓋）                                                                                                               |
| 5   | 自動預檢正常                                | **通過**                           | `Validate submission` 真實 runs：opened／edited（無效→有效）／reopened 全部 success，標籤與留言正確更新                                                                                                                     |
| 6   | 地區和類別與現有數據庫定義一致              | **通過（靜態比對）**               | `issue-forms.test.ts` 比對 YAML 選項 vs `@hkb/shared` 18 區 / 13 類別（與 SQL enum、seed 一致）；表單與 parser 共用 `forms.ts`                                                                                              |
| 7   | 重複書店檢測正常                            | **通過**                           | 真實 Issue B 得到 `duplicate:suspected` + 留言列出 Issue #9（DEFINITE）；仍 `validation:passed`（不自動拒絕）；10 個單元測試                                                                                                |
| 8   | 自動反饋評論正常                            | **通過**                           | 預檢留言單一 bot 留言以 marker upsert：opened 建立、edit 更新（不重複）、reopen 更新；遠端驗證 1 則                                                                                                                         |
| 9   | 管理員審核權限檢查有效                      | **部分（PASS_WITH_REVIEW）**       | 核准流程以 collaborator permission API 驗 `admin`/`maintain`；真實遠端以 admin 驗證成功路徑；**非維護者被拒只由編排測試（write/triage/read/none）覆蓋，未在遠端以第二帳號實測**（A1）                                       |
| 10  | 審核通過後能夠生成正式數據 PR               | **通過**                           | 真實 PR #13（https://github.com/VANsMAN-BBS/hk-bookstore-atlas/pull/13）由 `Publish approved submission` run 建立；只改 `data/snapshots/bookstores.json`；快照以 `validateSnapshotData` 驗證 17 項全過（見 TEST_REPORT）    |
| 11  | 普通用戶無法繞過審核直接修改正式數據        | **通過**                           | 沒有 client 直接寫 JSON 或 DB 的路徑；Issue 無效時 `review:approved` 被移除且不建 PR（真實遠端驗證）；無權限者加 `review:approved` 會被 publish 移除（編排測試）；`main` 未受保護屬殘餘風險（D2）                           |
| 12  | 同一 Issue 重複觸發不會產生重複 PR          | **通過**                           | 真實遠端：移除再重新加 `review:approved` → 無新 PR、留言指向既有 PR；單元測試涵蓋 open / merged / closed-unmerged / 殘留分支                                                                                                |
| 13  | 未審核數據不會進入正式 JSON 快照            | **通過**                           | `main` 的 `bookstores.json` 在整個遠端測試期間保持 0 書店且與倉庫基線相同；測試 PR 從未合併；PR 訊息只寫入 Issue 內容經人工核准後的提案                                                                                     |
| 14  | 未審核圖片不會進入正式 Storage              | **通過**                           | Stage 2 workflow 無任何 Storage/Supabase 憑證或呼叫；`images[]` 永遠不被 Issue 修改；遠端快照 `images` 為 `[]`，pending URL 只在來源 notes／PR body                                                                         |
| 15  | GitHub Actions 不存在明顯權限和輸入注入風險 | **通過（附建議）**                 | 無 `${{ }}` 進 `run:`、無 `eval`、無 shell 拼接；權限最小化；actions 全部 full SHA；詳見 [GITHUB_ACTIONS_SECURITY.md](GITHUB_ACTIONS_SECURITY.md)；殘餘風險主要是 `main` 未設保護與 `can_approve_pull_request_reviews=true` |
| 16  | 原有網站公開瀏覽功能沒有回歸問題            | **通過**                           | 真實 Chromium：首頁 0 console errors、無失敗請求、Supabase REST 200、地圖瓦片正常；`/bookstores` 名錄正常；9 檔案 30 web tests                                                                                              |
| 17  | 本地自動化測試通過                          | **通過**                           | **203 / 203**：unit 136、web 30、DB 32（真實 postgres:16）、data integration 5；typecheck / lint / format / validate:data / build / verify:pages 全過                                                                       |
| 18  | 真實 GitHub 遠端驗證完成或明確記錄阻塞      | **通過（部分項目標記未遠端驗證）** | 真實 Issue → 預檢 → 審核 → PR → 關閉 lifecycle：49/49 通過；A1–A5 明確列出                                                                                                                                                  |
| 19  | 文檔和階段報告交付完成                      | **通過**                           | `docs/reports/stage2/` 12 份必要文件 + 索引；更新 `README.md`、`docs/README.md`、`docs/ARCHITECTURE.md`、`CONTRIBUTING.md`、`docs/reports/stage1_5/README.md` 歷史提示                                                      |

---

## 2. 關鍵事實

| 項目                       | 值                                                                                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stage 2 功能提交           | `1376e70` `feat(stage2): GitHub-native submissions, preflight and approved PR workflow`                                                                                   |
| 文件與測試設定提交         | `a103ea1`（vitest 排除 `node_modules` 重複收集）、`7e46cce`（Stage 2 文件）；其後 docs-only 補充提交僅填入 run 連結（HEAD 以 GitHub `main` 為準）                         |
| 新增 workflow（4）         | `Validate submission`、`Moderate submission labels`、`Publish approved submission`、`Submission PR lifecycle`                                                             |
| 既有 workflow（3，未破壞） | `CI`、`Deploy GitHub Pages`、`Controlled Data Import`（全部 actions 已固定 full SHA）                                                                                     |
| Issue Forms                | `new-bookstore.yml`、`update-bookstore.yml`、`config.yml`                                                                                                                 |
| 自訂標籤                   | 10 個（`submission:new/update`、`review:pending/needs-info/approved/rejected`、`validation:passed/failed`、`duplicate:suspected`、`sync:pending`）                        |
| 新增套件                   | `@hkb/submissions`（`packages/submissions`，90 個測試）+ `scripts/submission/*`                                                                                           |
| 網站移除                   | AuthProvider、Login/Register/Contribution 頁面與測試、`services/contributions.ts`、Auth session 持久化                                                                    |
| 正式資料                   | `main` 的 `data/snapshots/bookstores.json`：**0 書店**（未變）；Supabase staging 未被 Stage 2 寫入                                                                        |
| 真實遠端測試（218869）     | Issue A=#9、B=#10、C=#11、D=#12；PR #13（已關閉未合併、分支已刪除）；檢查 **49/49** 通過                                                                                  |
| Repo 設定變更              | `can_approve_pull_request_reviews: false → true`（其餘不變；`default_workflow_permissions` 維持 `read`）                                                                  |
| 本地測試總數               | **203 / 203**（unit 136、web 30、DB 32、data integration 5）                                                                                                              |
| CI（`1376e70`）            | <https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52962136417> — success（quality + database；當時 unit 因 symlink 重複計為 157，修正後最終 commit 為 136） |
| 部署（`1376e70`）          | <https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52960474750> — success（verify / database / build / deploy）                                              |
| PR CI 補充驗證             | 自動 PR #13 的 `pull_request` CI run `52963489285` startup failure（0 jobs）；維護者 PR #14 的 `pull_request` CI run `52964152803` success（PR 已關閉未合併）             |

---

## 3. 本階段實作摘要

### 3.1 網站（Stage 2-A）

- 刪除登入、註冊、站內投稿、我的投稿與 AuthProvider；路由只保留 `/`、`/bookstores`、`/bookstores/:slug` 與 404。
- 公開瀏覽／搜尋／篩選／Leaflet 地圖／詳情頁不變且無需登入；Supabase client 只用 publishable key 讀公開資料，停用 session 持久化。
- 所有提交入口（頁首、流動選單、頁尾、首頁各 CTA、名錄空狀態／底部、詳情頁 Community 卡片）改為 GitHub Issue Forms 連結；詳情頁帶預填參數。
- Supabase DB／migration／RLS／Auth 設定未改動；舊 `contributions`/`profiles` 等結構保留但不再被使用（建議 Stage 3 清理）。詳見 [PRODUCT_DIRECTION_CHANGE.md](PRODUCT_DIRECTION_CHANGE.md)。

### 3.2 Issue Forms（Stage 2-B）

- 新書店表單 16 欄（含必填中文名／地址／18 區 dropdown／13 類別多選／**位置座標**／信息來源／核實方式；選填英文名、其他名稱、官網、IG/FB、電話、營業時間、介紹、圖片附件、補充說明）。
- 更新表單 10 欄（書店名稱、詳情頁連結或 ID、修改類型 10 選、需要修改的欄位 10 組、當前信息、結構化 `建議修改後的內容`、修改原因、信息來源、圖片附件、補充說明）。
- `config.yml` 保持 `blank_issues_enabled: true`。詳見 [GITHUB_ISSUE_FORMS.md](GITHUB_ISSUE_FORMS.md)。

### 3.3 自動預檢（Stage 2-C）

- 新套件 `@hkb/submissions`：`issueBody`（解析 GitHub 表單渲染格式）、`normalize`（NFKC、URL、座標、圖片連結、Markdown 轉義）、`hours`（確定性營業時間 parser）、`validation`（新書店／更新規則）、`duplicates`（DEFINITE / SUSPECTED / NONE）、`render`（留言／PR 文字）。
- `validate-submission.yml`：`issues: opened/edited/reopened`、`contents: read` + `issues: write`、per-issue concurrency、無 DB secrets、無事件文字插值；upsert 單一機器人留言與標籤；無效內容自動移除 stale `review:approved`。詳見 [VALIDATION_WORKFLOW.md](VALIDATION_WORKFLOW.md)、[DUPLICATE_DETECTION.md](DUPLICATE_DETECTION.md)。

### 3.4 人工審核與 PR（Stage 2-D）

- `moderate-submission.yml`：`review:*` 標籤互斥狀態機、admin/maintain 權限檢查、未授權 needs-info/rejected/pending 自動還原、`rejected` 自動關閉 Issue。
- `publish-approved-submission.yml`：`review:approved` → 權限檢查 → 重新預檢 → `planPublish()`（open PR 不重複；merged 不再建；closed-unmerged 建 `-rN`；殘留分支自動升版）→ `buildApprovedSubmission()`（穩定 uuid v5、slug 配置、版本 +1、保留圖片與歷史）→ 只改 `bookstores.json` 的 commit → PR + Issue 留言。
- `submission-pr-lifecycle.yml`：PR 合併 → Issue `sync:pending` + 關閉；關閉未合併 → `review:needs-info` + 移除核准。
- 詳見 [MODERATION_WORKFLOW.md](MODERATION_WORKFLOW.md)、[PULL_REQUEST_GENERATION.md](PULL_REQUEST_GENERATION.md)、[SUBMISSION_DATA_SCHEMA.md](SUBMISSION_DATA_SCHEMA.md)。

### 3.5 安全（Stage 2-E）

- 所有 actions（既有 + 新增）固定 full commit SHA；4 個新 workflow 以 job 條件排除 PR／非目標標籤；`publish` 才在單一 job 取得 `contents/issues/pull-requests: write`；預檢／審核／lifecycle workflow 沒有 Supabase 憑證；Issue 文字從不進 `run:`；留言與 PR 文字全轉義；marker 只認 bot 本人的留言。詳見 [GITHUB_ACTIONS_SECURITY.md](GITHUB_ACTIONS_SECURITY.md)。

### 3.6 圖片邊界（Stage 2-F）

- Issue 圖片只作待審核線索（URL 分類：GitHub 臨時附件／直接圖片／未確認連結）；不寫入 `images[]`、不下載、不進 Storage、不假設版權；PR body 與來源 notes 保留 Stage 5 所需線索。詳見 [SUBMISSION_DATA_SCHEMA.md](SUBMISSION_DATA_SCHEMA.md) 第 4 節。

---

## 4. 重要偏離與設計決定

1. **新書店表單多一個必填「位置座標（緯度, 經度）」**：`bookstore_locations.latitude/longitude` 為 `NOT NULL`，快照 schema 要求香港範圍數字座標；不收集座標就無法在不偽造的情況下產生合規格資料。表單提供 Google Maps 右鍵複製座標指引。
2. **圖片欄位是 textarea 而非檔案上載**：GitHub Issue Forms 沒有 file input；以拖放上載（產生 GitHub 臨時附件連結）或貼 URL 處理，parser 以正則與分類識別。
3. **更新表單要求結構化 `欄位: 新值`**：`修改類型`／`需要修改的欄位` 為 checkbox 多選；`建議修改後的內容` 用白名單 key，並驗證與修改類型、欄位組別一致；`當前信息` 只作審核上下文。
4. **不動 DB schema**：Stage 2 不需要新 schema 欄位（社交連結→`sources`、待審核圖片→來源 notes／PR body），`schema_version` 維持 1.0.0。
5. **保留 Supabase 舊結構**：`contributions`/`profiles`/`review_contribution()`、Auth 設定與 Storage policies 原封不動；網站不再使用（Stage 3 再清理）。
6. **倉庫設定**：為讓內建 `GITHUB_TOKEN` 建立 PR，已開啟 `can_approve_pull_request_reviews=true`（`default_workflow_permissions` 維持 `read`）；所有第三方 Actions 固定 SHA。
7. **remote 驗證的 `[TEST]` 資料**：只存在於已關閉的測試 Issue 與已關閉未合併的測試 PR；PR 分支已刪除；`main` 的正式快照未變。
8. **GitHub Pages 直接深層連結**回 HTTP 404 + `404.html` SPA fallback（既有行為）；已移除的 `/login`、`/register`、`/contribute` 在應用內顯示 404 頁。

---

## 5. 最終提交、遠端驗證與 Pages 回歸

- 功能提交：`1376e70`（Stage 2 程式碼、workflow、Issue Forms、測試）
- 測試設定提交：`a103ea1`（`vitest.config.ts` 排除 `node_modules` 重複收集）
- 文件提交：`7e46cce`（Stage 2 文件、README、CONTRIBUTING、ARCHITECTURE）；其後另有一個 docs-only 提交把下列 run 連結填入本節（HEAD 以 GitHub `main` 為準）
- 文件提交 `7e46cce` 的 CI：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52964512999> — **success**（Quality 17 steps、Database 14 steps；unit 136、web 30、DB 32、integration 5）
- 文件提交 `7e46cce` 的 Deploy：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52964488310> — **success**（push `main` 觸發；Main branch checks、PostgreSQL + RLS checks、Build Pages artifact、Deploy to GitHub Pages 全部通過）
- 遠端驗證詳細結果：見 [TEST_REPORT.md](TEST_REPORT.md) 第 5 節（49/49 通過；提案快照驗證 17/17 通過）
- PR CI 補充驗證：見 [TEST_REPORT.md](TEST_REPORT.md) 第 7 節（PR #13 自動 PR 的 CI startup failure；PR #14 維護者 PR 的 CI success）

---

## 6. 未完成 / 阻塞摘要

見 [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)。最關鍵：

- **A1** 非維護者在真實遠端被拒未實測（無第二帳號）；**A2** PR 已合併 lifecycle 未遠端實測（禁止把測試資料合併入正式快照）；**A3** 成功更新 PR 未遠端實測（正式快照 0 書店）；**A4/A5** GitHub 網頁表單渲染與預填連結未以登入瀏覽器實測。
- **B1** GitHub → Supabase 自動同步（Stage 3）：合併後網站暫未更新，Issue 停在 `sync:pending`。
- **B3** 圖片審核編排器／上載 UI／審核工作台（Stage 5）；Issue 圖片不會公開。
- **D1**（Stage 2 當時的限制；**Stage 2.5 已修復**：`publish` workflow 以內建 `GITHUB_TOKEN` 核准自動 PR 的 pending `pull_request` `ci.yml` run，實測 PR #35 `mergeable_state=clean`；見 `docs/reports/stage2_5/GITHUB_GOVERNANCE.md`）
- **D2** `main` 分支保護仍未啟用（建議立即處理）。
- Stage 1.5 遺留：SMTP、Google Maps key、production Supabase、Supabase CLI 本機 stack Docker TLS。
