# Product Direction Change（Stage 2-A）

- **日期**：2026-12-31
- **變更性質**：正式產品路線調整（非實驗性開關）
- **一句話**：HK Bookstore Atlas 改為 **GitHub 驅動提交、人工審核與版本管理**的香港實體書店資料庫；公眾不再透過網站帳號提交資料。

## 1. 職責劃分（新）

| 層           | 職責                                                                  | 實際位置                                                           |
| ------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 提交         | 公眾以 GitHub 帳號透過結構化 Issue Forms 提交新書店／更正             | `.github/ISSUE_TEMPLATE/new-bookstore.yml`、`update-bookstore.yml` |
| 自動預檢     | 解析表單、格式驗證、正規化、重複候選、自動標籤與留言                  | `.github/workflows/validate-submission.yml` + `@hkb/submissions`   |
| 人工審核     | 維護者核對來源；以 `review:*` 標籤推進狀態                            | `.github/workflows/moderate-submission.yml`、Issue 標籤            |
| 正式資料變更 | 審核通過才由 workflow 產生只改 `data/snapshots/bookstores.json` 的 PR | `.github/workflows/publish-approved-submission.yml`                |
| 版本管理     | 已合併的 JSON 為正式資料權威版本                                      | GitHub `main` 分支                                                 |
| 網站執行時   | 從 Supabase PostgreSQL 讀取公開資料（**Stage 2 不自動同步**）         | `apps/web`、`@supabase/supabase-js`（只讀）                        |
| 圖片對象儲存 | Supabase Storage（Stage 2 只維持既有 buckets/policies，不寫入新圖片） | Supabase `bookstore-pending` / `bookstore-public`                  |
| 公開網站     | GitHub Pages 靜態站                                                   | <https://vansman-bbs.github.io/hk-bookstore-atlas/>                |

## 2. 舊方向 → 新方向

| 項目             | Stage 1 / 1.5（舊）                          | Stage 2（新）                                                      |
| ---------------- | -------------------------------------------- | ------------------------------------------------------------------ |
| 貢獻者身份       | HK Bookstore Atlas 網站帳號（Supabase Auth） | GitHub 帳號（Issue 作者）                                          |
| 提交入口         | 站內 `/contribute` 表單（JSON payload）      | GitHub Issue Forms（`new-bookstore.yml` / `update-bookstore.yml`） |
| 提交儲存         | `contributions` 表（PENDING）                | GitHub Issue（原始提交完整保留）                                   |
| 審核             | `review_contribution()` RPC + Supabase 角色  | GitHub 標籤 + 維護者人工審核（workflow 驗證權限）                  |
| 正式資料權威     | Supabase PostgreSQL 表                       | GitHub `data/snapshots/bookstores.json`（經 PR 合併）              |
| 網站資料來源     | Supabase（已審核公開資料）                   | Supabase（不變；同步屬 Stage 3）                                   |
| 站內帳號 UI      | 登入、註冊、登出、我的投稿                   | **全部移除**                                                       |
| 資料變更可追溯性 | DB audit_logs                                | GitHub Issue、標籤、留言、PR、commit 歷史                          |

## 3. 網站實際變更（已實現）

### 3.1 已刪除的檔案

- `apps/web/src/features/auth/AuthProvider.tsx`
- `apps/web/src/features/auth/LoginPage.tsx`、`LoginPage.test.tsx`
- `apps/web/src/features/auth/RegisterPage.tsx`、`RegisterPage.test.tsx`
- `apps/web/src/features/auth/validation.ts`、`validation.test.ts`
- `apps/web/src/features/contribution/ContributionPage.tsx`、`ContributionPage.test.tsx`
- `apps/web/src/services/contributions.ts`
- `apps/web/src/test/auth.ts`

### 3.2 已移除的路由與入口

- `/login`、`/register`、`/contribute`（含 `?type=REPORT_ERROR&bookstore=…`）不再存在；直接訪問會由 SPA fallback 顯示應用內 404 頁（`這一頁，不在書架上。`）。
- 頁首（桌面與流動選單）：移除「登入／註冊／登出／帳戶」；改為公開導覽 + 外部 GitHub 提交連結（`issues/new/choose` 與 `new-bookstore.yml`）。
- 頁尾：移除「登入」；新增「提交新書店（GitHub）」「更正書店資料（GitHub）」「GitHub 倉庫」外部連結；資料原則文案更新為 GitHub 驅動流程。
- 首頁：Hero 次要按鈕、空狀態提示、工作流程三步、底部 CTA 全部改為 GitHub Issue Forms 入口與新流程文案。
- 名錄頁：空狀態 CTA 與底部提示連到 GitHub；不再顯示「註冊並提交」。
- 詳情頁：Community 區塊由「回報資料錯誤」站內表單改為 **預填的 GitHub 更新表單**（`githubUpdateUrl()`：帶 `template=update-bookstore.yml`、`title`、`bookstore_name`、`bookstore_ref=<slug>`）；文案改為 GitHub 提交。
- `i18n`：移除 `nav.login/register/contribute/logout/account`、`footer.contribute`；新增 `nav.submit`、`footer.submitNew/Update/repository`、`common.submitOnGithub/contributeGuide`（zh-HK 與 en 保持 key 完整）。
- `lib/errors.ts`：移除只供 Auth 表單使用的 `friendlyAuthError`。
- `lib/basePath.ts`：移除只供登入後重新導向使用的 `safeNextPath`。
- `types/views.ts`：移除 `ContributionView`。
- `eslint.config.js`：移除已刪除 `AuthProvider.tsx` 的專用 override。

### 3.3 保留 / 調整的 Supabase 依賴

- **保留** `apps/web/src/lib/supabase.ts` 的 `getSupabaseClient()`：書店名錄／地圖／詳情仍以 publishable key 從 Supabase 公開讀取，**不需要登入**。
- 該 client 已停用瀏覽器 session 行為：`persistSession: false`、`autoRefreshToken: false`、`detectSessionInUrl: false`；前端源碼不再呼叫任何 Supabase Auth 流程（由 `tests/validation/stage2-product.test.ts` 靜態守門）。
- `@supabase/supabase-js` 依賴保留（公開資料查詢需要），未新增任何依賴。

### 3.4 保留未動的後端 / 資料庫結構（非破壞性）

依 Stage 2 原則，**沒有**修改 Supabase staging 的既有 migration、RLS、function 或資料：

- `profiles`、`contributions`、`audit_logs`、`review_contribution()`、`admin_set_user_role()`、`admin_delete_bookstore_image()`、相關 RLS/GRANT 與 Auth trigger 全部保留；Supabase 專案的 Auth 設定（Site URL、Redirect URLs 等）亦未改動。
- 這些結構目前**不再有任何網站 UI 使用**（`contributions` / `profiles` 只餘資料庫層與 Stage 1 真 DB 測試覆蓋）。
- **給 Stage 3 的清理建議**（尚未執行，需遷移授權）：在正式資料同步管線穩定後，另開具名 migration 移除或封存 `contributions`、`profiles` 及相關 RPC/RLS/Auth trigger；在此之前不執行破壞性變更。`docs/reports/stage1/` 的文件描述的是當時狀態，現況以本目錄為準。

## 4. 對各角色的新流程

### 公眾（無需網站帳號）

1. 在網站瀏覽、搜尋、篩選、查看地圖與書店詳情——全部無需登入。
2. 要提交新書店或更正資料：點擊 GitHub 提交連結 → 填寫 Issue Form → 建立 Issue。
3. 系統自動預檢並留言（通過／未通過、缺少欄位、疑似重複候選）。
4. 依留言指示直接編輯 Issue 內容；每次編輯自動重新預檢（更新同一則留言）。
5. 等待維護者人工審核；狀態以 `review:pending → review:needs-info → review:approved / review:rejected` 標籤表示。

### 維護者

1. 核對 Issue 的來源、座標、地址、營業時間與重複候選。
2. 需要補充：加 `review:needs-info`；不通過：加 `review:rejected`（Issue 自動關閉為 not planned）。
3. 通過：加 `review:approved` → workflow 驗證操作者權限（admin/maintain）→ 重新預檢 → 產生正式資料 PR → 在 PR 檢視 diff 後合併。
4. PR 合併後 Issue 自動加 `sync:pending` 並關閉；PR 被關閉未合併則 Issue 回到 `review:needs-info`。
5. Stage 2 **不會**自動把合併結果同步到 Supabase；`sync:pending` 代表等待 Stage 3 同步。

## 5. 明確不在 Stage 2 的範圍（未做）

Supabase 自動同步、Production 專案、SMTP、網站帳號功能回歸、站內投稿表單、Storage 圖片審核編排器、完整圖片上載 UI、獨立 Web 管理後台、大規模書店採集、首批真實批量匯入、Google Maps key、全面視覺重構、完整英文文案、CAPTCHA。
