# Remote Verification Report

- **日期**：2026-12-31（UTC）
- **驗證鏈路**：本地 Git → GitHub Repository → GitHub Actions CI → GitHub Pages Build/Deploy → 公開網站（HTTP + 真實瀏覽器）→ Supabase Cloud（Postgres / Auth / Storage / PostgREST）
- **結論**：遠端鏈路全部打通；**CI 106 項通過**；**雲端 70/70 檢查通過**（另有 1 項 SMTP 配額限制）；瀏覽器端無 JavaScript 錯誤；測試資料已清理。

## 1. 端到端鏈路總表

| 環節              | 驗證方式                                         | 實際結果                                                             | 狀態                                           |
| ----------------- | ------------------------------------------------ | -------------------------------------------------------------------- | ---------------------------------------------- |
| GitHub 倉庫       | `git ls-remote` / `git rev-parse` / API          | 本地 HEAD 與遠端 `refs/heads/main` 一致；146 檔完整；預設分支 `main` | **通過**                                       |
| GitHub Actions CI | `gh run view 52947928877`                        | success；quality + database 兩 job 均綠；106 tests                   | **通過**                                       |
| Pages Build       | run `52947919926` build job                      | success；Secrets 檢查、build、verify:pages、artifact 上傳            | **通過**                                       |
| Pages Deploy      | run `52947919926` deploy job                     | success；`github-pages` environment；URL 可訪問                      | **通過**                                       |
| 公開網站 HTTP     | curl（經代理）                                   | `/` 200；JS/CSS/favicon 200；深層路由 404.html fallback 正常         | **通過**                                       |
| 公開網站瀏覽器    | 內建 Chromium 真實渲染                           | 首頁 0 console errors；OSM 瓦片 200；Supabase REST 200；登入成功     | **通過**                                       |
| Supabase DB       | `supabase db push --remote` + Management API SQL | PG 17.12；7 migrations applied；catalog 完整                         | **通過**                                       |
| Supabase Auth     | 真實 Auth API + 瀏覽器                           | site URL、redirect、確認流程、未確認阻擋、登入、trigger              | **通過**（公開 signup 受 SMTP 配額限制，見下） |
| Supabase Storage  | 真實 Storage HTTP API                            | buckets、限制、policies、存取矩陣、兩階段合約                        | **通過**                                       |
| 資料工具（雲端）  | `pnpm data:export` 對雲端 pooler（TLS）          | exit 0；匯出 0 書店快照（26.8s）；未寫入任何資料                     | **通過（僅 export）**                          |

## 2. GitHub Actions 證據

- CI run：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52947928877> — **success**（48s）
  - Quality job：unit **4 files / 28 passed**；web **12 files / 41 passed**；validate:data OK；build + verify:pages OK。
  - Database job（postgres:16 service）：**4 files / 32 passed**；data integration **1 file / 5 passed**。
  - 合計 **106 passed / 0 failed**。
- Deploy run：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52947919926> — **success**（1m27s）；4 jobs 全部 success。
- 初次失敗 run `52945000963`：`actions/checkout@v4` 不支援 SHA-256 → 已升級 Action 並重跑通過。

## 3. 公開網站（HTTP + 瀏覽器）證據

- `GET https://vansman-bbs.github.io/hk-bookstore-atlas/` → **200**（755 bytes，`text/html; charset=utf-8`）。
- 資產：`index-Cd0REDm1.js`（496,836 bytes）**200**；`index-CsB5r_JQ.css`（37,688 bytes）**200**；`favicon.svg` **200**。
- 深層連結 `/bookstores`、`/bookstores/does-not-exist`、`/login`、`/contribute`：document 為 HTTP 404（GitHub Pages 回 404.html），SPA 正常渲染；`/directory`（非路由）渲染應用內 404。
- 瀏覽器首頁：**console errors 0、warnings 0**；全部請求 200（含 9 張 OSM 瓦片與 `GET /rest/v1/bookstores?...`）；DOM 顯示空狀態「正式資料庫尚未收錄書店」。
- 瀏覽器登入：`/login` 填表 → `POST /auth/v1/token?grant_type=password` **200** → 導向 `/hk-bookstore-atlas` → `localStorage['sb-yexmvjeowzawkrtzlbfs-auth-token']` 存在 → 後續 REST 200；`/contribute` 表單可見；`/bookstores` 顯示「共 0 間已收錄書店」。
- Bundle 安全：只有 project URL 與 publishable key；無 legacy JWT / service_role / DB URL / pooler host（`sb_secret_` 僅為 SDK 常數）。

## 4. Supabase 雲端驗證（70 項真實檢查，全部 PASS）

驗證腳本以真實 HTTPS 呼叫 Supabase Auth / PostgREST / Storage API 與 Management API SQL；測試帳號產生於 `@stage15-hkb-test.org`，測試後全部清除。原始結果 JSON 含臨時 session 片段，**未提交倉庫**。

### 4.1 Auth / Session / Trigger（11 項）

| 檢查                                                     | 結果摘要                                                                                   |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `auth.settings.publishable-key`                          | 200；email provider 啟用、`mailer_autoconfirm=false`、匿名登入關閉                         |
| `auth.signup.fallback-admin-create`                      | 公開 signup 429 後，以 Admin API 建未確認會員（伺服器端替代路徑）                          |
| `auth.admin.create.unconfirmed-member1`                  | 200；user id 建立                                                                          |
| `auth.member1.unconfirmed-state`                         | `email_confirmed_at=null`                                                                  |
| `auth.trigger.profile-created`                           | `profiles` 自動出現，`role=MEMBER`                                                         |
| `auth.signin.blocked-before-email-confirm`               | 400 `email_not_confirmed`                                                                  |
| `auth.confirmation.generate-link`                        | 200；`redirect_to` = Pages URL；action_link host 為專案網域                                |
| `auth.verify.redirects-to-pages-subpath`                 | **303** → `https://vansman-bbs.github.io/hk-bookstore-atlas/#access_token=…`（子路徑正確） |
| `auth.signin.after-confirmation`                         | 200；`token_type=bearer`、`expires_in=3600`                                                |
| `auth.verify.disallowed-redirect-falls-back-to-site-url` | 惡意 `redirect_to=https://evil.example/` → 303 仍回落 Pages URL                            |
| `rest.legacy-anon-key-still-works`                       | legacy anon key 讀 `bookstores` 200（publishable key 為主要使用）                          |

**限制（非缺陷）**：`POST /auth/v1/signup` 回 **429** `{"code":429,"error_code":"over_email_send_rate_limit","msg":"email rate limit exceeded"}` — 內建 SMTP 每小時 2 封額度已耗盡/不可用；需自訂 SMTP 後重測。

### 4.2 RLS / 角色隔離（會員、其他會員、匿名；20 項）

| 檢查                                               | 結果摘要                                                                                   |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `rls.member.reads-own-profile`                     | 200；1 列 `role=MEMBER`                                                                    |
| `rls.member.cannot-self-promote-role`              | **403** `permission denied`（`42501`）；DB 中 role 維持 `MEMBER`（`role-unchanged-in-db`） |
| `rls.member.updates-own-display-name`              | 200；`display_name` 更新成功、role 不變                                                    |
| `rls.member.contributions-initially-empty`         | 200 `[]`                                                                                   |
| `rls.member.creates-pending-contribution`          | **201**，`status=PENDING`                                                                  |
| `rls.member.cannot-update-own-contribution-status` | **403** `permission denied`（無 UPDATE grant）                                             |
| `rls.member.cannot-review-own-contribution-rpc`    | **403** `FORBIDDEN: reviewer role MODERATOR or ADMIN is required`                          |
| `rls.member.cannot-direct-insert-bookstore`        | **403** `new row violates row-level security policy for table "bookstores"`                |
| `rls.member.cannot-insert-reference-category`      | **403** RLS violation                                                                      |
| `rls.member.cannot-read-audit-logs`                | 200 `[]`（member 可見 0 列；同時 service_role 見 3 列）                                    |
| member2/member3/admin 建立與登入                   | 4 項皆 200                                                                                 |
| `rls.other-member.cannot-see-contributions`        | 200 `[]`（看不到 member1 投稿）                                                            |
| `rls.other-member.sees-only-own-profile`           | 200；僅 1 列（自己）                                                                       |
| `rls.other-member.cannot-review-rpc`               | **403** `FORBIDDEN`                                                                        |

### 4.3 審核 RPC / 正式資料 / 角色管理（14 項）

| 檢查                                                             | 結果摘要                                                                                |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `admin.bootstrap.trusted-sql`                                    | 以 `postgres` 角色 `update profiles set role='ADMIN'` 成功（首位 ADMIN 路徑）           |
| `moderation.admin.approves-member-new-bookstore`                 | **200**；contribution `APPROVED`；`target_bookstore_id` 設定；reviewer = admin          |
| `catalog.anonymous-reads-approved-bookstore`                     | anon 200；讀到新書店，`version=1`、`verified_at` 有值                                   |
| `catalog.anonymous-reads-location`                               | anon 200；location `district=CENTRAL_AND_WESTERN`、`is_primary=true`                    |
| `moderation.provenance-data-source-written`                      | 自動寫入 data_sources（≥1 列）                                                          |
| `moderation.audit-rows-linked-to-contribution`                   | 5 列 audit_logs 關聯至該 contribution                                                   |
| `moderation.submitter-sees-approved-status`                      | 投稿者看到 `APPROVED`                                                                   |
| `admin.rpc.promotes-member2-to-moderator`                        | 200；`role=MODERATOR`                                                                   |
| `moderator.cannot-change-roles`                                  | **403** `FORBIDDEN: only an ADMIN can change user roles`                                |
| `rls.member.creates-second-contribution`                         | 201                                                                                     |
| `moderation.moderator-marks-needs-revision`                      | 200；`NEEDS_REVISION`，reviewer = member2（MODERATOR）                                  |
| `moderation.admin.cannot-review-own-submission`                  | 投稿 201；自審 **403** `FORBIDDEN: reviewers cannot review their own contribution`      |
| `rls.admin.direct-formal-write-allowed-by-rls-and-bumps-version` | ADMIN `PATCH /rest/v1/bookstores` → 204；`version` 由 1 → **2**                         |
| `rls.plain-member.cannot-update-bookstore`                       | PATCH（return=representation）回 0 列；`version` 維持 2、description 未被改（RLS 過濾） |

### 4.4 Storage（25 項）

見 [STORAGE_CONFIGURATION.md](STORAGE_CONFIGURATION.md) 第 3 節的完整矩陣（上傳／下載／metadata RLS／MIME／size／兩階段合約／清理，全部通過）。摘要：

- 屬主上傳 pending 200；anon / 其他會員 / 無開放 ADD_IMAGE / 路徑錯誤 / 寫 public bucket 全部拒絕（403）。
- `text/plain` → 415；5 MiB + 10 bytes → 413。
- 屬主下載 200；其他普通會員 404 不可見；MODERATOR 200；anon public URL 讀 pending → 404。
- 會員嘗試登記已公開 metadata → 403；pending metadata 對 anon / 其他會員不可見；對屬主 / MODERATOR 可見。
- 無公開副本時核准 ADD_IMAGE → 500 `STORAGE_NOT_READY`；狀態回滾、public bucket 0 物件。
- 屬主經 API 刪除 pending 物件 200；`storage.objects` 總數 0。

### 4.5 清理（1 項）

`cleanup.staging-restored-empty-catalog` → `{"bookstores":0,"locations":0,"contributions":0,"images":0,"sources":0,"audits":0,"profiles":0,"auth_users":0,"categories":13,"storage_objects":0,"buckets":2}`。

## 5. 其他真實執行

| 項目                                    | 結果                                                                                                             |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 雲端 `pnpm data:export`（pooler + TLS） | exit 0（26.8s）；輸出 JSON 0 書店、schema 1.0.0、data_version 2026.12.31.0、content_hash 71 字元；未改動遠端資料 |
| 瀏覽器 UI 登入                          | 以臨時已確認會員成功登入部署網站；session 建立；之後刪除帳號                                                     |
| 環境保護                                | `data-maintenance` 只允許 `main` 分支部署                                                                        |

## 6. 未在本階段驗證（不可視為通過）

1. **公開註冊 + 真實郵件送達 + 郵件連結 PKCE 交換**（受限於內建 SMTP 配額 429；`generate_link` 驗證了 token/redirect 邏輯，但不等于真實收件匣送達）。
2. Google Maps Embed iframe（缺 `VITE_GOOGLE_MAPS_API_KEY`）。
3. 圖片上載 UI、審核工作台、Storage API 編排器（Stage 2 未實作）；`bookstore-public` 寫入路徑未以真實 service 角色測試（刻意不把未審核圖片放公開 bucket）。
4. `Controlled Data Import` workflow 遠端 dispatch（secret 已設、environment 已保護；未實際跑）；雲端匯入 preview/execute 未跑。
5. 移動端 375px 幾何、Lighthouse、無障礙自動審計。
6. Production Supabase 專案（未建立）。
7. 密碼重設 / 更改電郵 / OAuth / MFA 強制 / CAPTCHA。
