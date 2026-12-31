# Known Blockers & Open Items

- 狀態：Stage 1.5 最終 `PASS_WITH_REVIEW`。
- 下列每項標明類型：**阻塞**（阻礙驗收條件）、**環境限制**、**Stage 2 未實作**、**待配置**、**建議**。

## A. 阻塞 / 需外部配置

| #   | 項目                                                                  | 類型             | 影響                                                                                                                                             | 後續行動                                                                                                                                                                 |
| --- | --------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A1  | **未設定自訂 SMTP；公開註冊回 HTTP 429 `over_email_send_rate_limit`** | 阻塞（外部配置） | 無法在 hosted Supabase 完成「公開註冊 → 收確認信 → 點連結」；只能以 Admin generate_link 驗證 token/redirect 邏輯；註冊及密碼重設對真實用戶不可用 | Supabase Dashboard → Authentication → SMTP Settings 設定 Resend/SES/Postmark 等；驗證 sender domain；調高 `rate_limit_email_sent`；重測 signup → 收信 → PKCE 回跳 → 登入 |
| A2  | **`VITE_GOOGLE_MAPS_API_KEY` 未提供**                                 | 待配置（可選）   | 詳情頁只顯示 Google Maps fallback 連結/說明，iframe 未啟用；未驗證 iframe 路徑                                                                   | 在 Google Cloud 啟用 Maps Embed API、限制 HTTP referrer 為 `https://vansman-bbs.github.io/hk-bookstore-atlas/*`；設 GitHub Repository Secret 後重跑 Deploy               |
| A3  | **首位正式 ADMIN 未建立**（staging 現時 0 用戶）                      | 操作待辦         | 沒有人可審核投稿或管理角色；目前只驗證了 bootstrap SQL 與角色 RPC                                                                                | 待 A1 解決後在網站註冊 / Dashboard 建立帳號 → SQL Editor（postgres）`update public.profiles set role='ADMIN' where id='<uuid>'` → 登入並啟用 MFA                         |
| A4  | **Production Supabase 專案未建立**                                    | 範圍 / 待配置    | 目前只有 staging（`hk-bookstore-atlas-staging`）；不是正式上線環境                                                                               | staging 通過 A1 驗證後，另建 production 專案、套用相同 7 migrations、設定 production Auth URL/Redirect、設定 production secrets 與部署流程                               |
| A5  | **`main` 未設分支保護**                                               | 建議             | 任何有 push 權限者可直推 main 並觸發部署；本次亦以直接 push 完成                                                                                 | 以 GitHub ruleset 要求 PR、CI 綠燈、線性歷史；加入 code owner review（如需要）                                                                                           |

## B. 環境限制（本機 / 網路）

| #   | 項目                                                                          | 影響                                         | 備註                                                                                                              |
| --- | ----------------------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| B1  | 本機系統 DNS 解析 `github.com` 至不可達 IP；`api.github.com` 正常             | 直接 git 操作失敗                            | 使用本機既有代理 `127.0.0.1:7897`（Clash Verge）；未改 hosts 或系統設定                                           |
| B2  | `gh` CLI keyring token 失效（401）；GCM token 有效                            | `gh` 直接執行失敗                            | 操作時以 GCM token 注入 `GH_TOKEN`；建議日後執行 `gh auth login` 更新                                             |
| B3  | Supabase pooler 直連延遲高且偶爾查詢超時                                      | 直連 pg 執行 catalog 查詢不穩                | 雲端 catalog 改用 Management API SQL；`data:export` 直連 pooler（TLS）可完成（26.8s）；GitHub runner 連線應更穩定 |
| B4  | CLI 3.8.0 在非 TTY 環境拒絕 `supabase login`                                  | 需 PTY 包裝                                  | 已用 pywinpty 啟動官方登入流程；一般用戶直接在自己終端 `supabase login` 即可                                      |
| B5  | `ap-east-1`（香港）為 Supabase 私有區域                                       | 不能選香港                                   | 已用 `ap-southeast-1`（新加坡）；若必須香港區需向 Supabase support 申請                                           |
| B6  | 本機 `supabase start` 完整 Docker stack 仍受映像拉取 TLS 問題（Stage 1 遺留） | 本地完整 stack 不可用                        | CI 與本地回歸仍用 postgres:16 + bootstrap；雲端才是真實 Supabase 驗證                                             |
| B7  | pg `sslmode=require` 在本機被視為 verify-full 而憑證鏈失敗                    | 直連需 `uselibpqcompat=true&sslmode=require` | 已寫入 `SUPABASE_DB_URL` secret；如未來升級 pg v9 需重評                                                          |

## C. Stage 2 未實作（本階段不宣稱可用）

| #   | 項目                                                      | 影響                                                                                                                                | 建議                                                                                                                                                                    |
| --- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | **Storage API 圖片審核編排器（Edge Function）**           | ADD_IMAGE 核准在 hosted 無法完成（RPC 驗證公開副本不存在時 STORAGE_NOT_READY，已真實驗證）；管理員刪圖只刪 metadata，Storage 檔未清 | 實作 `supabase/functions/review-contribution`：驗證 JWT/角色 → Storage API copy pending→public → RPC → 失敗補償／成功刪 pending；刪圖流程：RPC → Storage remove（重試） |
| C2  | 圖片上載 UI                                               | 投稿頁「新增門店照片」停用／顯示「籌備中」                                                                                          | 建 contribution → pending 上載 → metadata 登記 → 狀態查詢                                                                                                               |
| C3  | 審核工作台 / 管理員介面                                   | 只能以 SQL/PostgREST 呼叫 RPC                                                                                                       | `/moderation` 佇列、payload 對照、待審圖片 signed URL 預覽、核准/退回/需修訂                                                                                            |
| C4  | Playwright E2E / 視覺回歸 / 無障礙審計                    | 目前只有內建瀏覽器的一次性人工驗證與 jsdom 測試；mobile 幾何未驗證                                                                  | 加入 Playwright（首頁地圖、深層路由、Google Maps 有/無 key、流動 menu、375/768/1440 截圖、Lighthouse/axe）                                                              |
| C5  | 完整英文文案 / 語言切換                                   | 頁面正文仍 zh-HK                                                                                                                    | 抽 namespace dictionaries，更新 `<html lang>`                                                                                                                           |
| C6  | 帳戶功能：密碼重設、更改電郵、刪戶、頭像、MFA 設定、OAuth | 未實作                                                                                                                              | 配合 A1 SMTP 一併完成                                                                                                                                                   |
| C7  | 審核通知（email/webhook）                                 | 投稿者只能回站查狀態                                                                                                                | DB webhook / Edge Function + 郵件服務                                                                                                                                   |
| C8  | 管理員批次工具（合併重複、redirect slug、批次審核）       | 重複書店只能手動處理                                                                                                                | merge/redirect 流程                                                                                                                                                     |
| C9  | 定期快照同步 / 自動 PR                                    | 審核通過後 `data/snapshots/bookstores.json` 不會自動更新                                                                            | scheduled/manual workflow：export → PR（需 DB secret 與權限）                                                                                                           |
| C10 | 雲端資料匯入演練                                          | `data-import.yml` 與雲端 preview/execute 未實際跑                                                                                   | 以測試批次 preview → 確認 plan → execute → 清理，或只在 production 首次真實匯入時執行                                                                                   |
| C11 | 正式書店資料                                              | `bookstores` 0 筆、snapshot 空                                                                                                      | 由人工查證首批真實香港書店，走審核或受控匯入，再 export 更新 snapshot                                                                                                   |

## D. 運維 / 安全待加強

| #   | 項目                                                                | 說明                                                                    |
| --- | ------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| D1  | 無 CAPTCHA / 應用層 rate limiting                                   | Supabase Auth 自身有 rate limit；Stage 2 可加 Turnstile                 |
| D2  | 無 CSP / security headers 自訂                                      | GitHub Pages 靜態站不能自訂 response headers；可加 meta CSP 或前置 CDN  |
| D3  | 審計非 WORM、無外部備份                                             | 只有 postgres 可改 audit_logs；未做備份還原演練                         |
| D4  | 免費方案限制與專案休眠風險                                          | Free plan 可能因不活動暫停；正式上線前評估付費方案                      |
| D5  | Secret 輪換手續未自動化                                             | 需手動更新 GitHub Secrets / Supabase keys / SMTP 密碼                   |
| D6  | `bookstore_images_update_admin` 直接 UPDATE policy 仍為 break-glass | 可能造成 metadata 與 Storage 不同步；可於 Stage 2 收緊為只經 RPC/編排器 |
| D7  | Supabase CLI 將已連結專案顯示為 `production` 標籤                   | 僅 CLI 輸出標籤；實際專案為 staging（見 SUPABASE_CLOUD_SETUP.md）       |

## E. 安全 / 清理確認（非阻塞）

- 所有雲端測試帳號、書店、投稿、圖片 metadata、審計列已刪除；`auth.users=0`、`profiles=0`、`bookstores=0`、`storage.objects=0`、`audit_logs=0`。
- 本機暫存密碼與金鑰檔已刪除；SHA-1 備份 bundle 保留在系統暫存目錄（`C:\Users\van\AppData\Local\Temp\hkb-backup-sha1\`）。
- 未建立或提交 `.env.local`；倉庫不含任何 secret 值。
