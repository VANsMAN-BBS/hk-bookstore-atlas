# Auth Configuration

- **Supabase 專案**：`hk-bookstore-atlas-staging`（ref `yexmvjeowzawkrtzlbfs`）
- **API**：`https://yexmvjeowzawkrtzlbfs.supabase.co/auth/v1`
- **配置方式**：Supabase Management API `PATCH /v1/projects/{ref}/config/auth`（使用 CLI 登入 token，token 未寫入倉庫）

## 1. 實際生效的 Auth 設定

| 設定                               | 遷移前                  | 現在                                                                                                      | 來源 / 說明                                              |
| ---------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `site_url`                         | `http://localhost:3000` | **`https://vansman-bbs.github.io/hk-bookstore-atlas/`**                                                   | Management API 設定並重新讀取確認                        |
| `uri_allow_list`                   | 空                      | **`https://vansman-bbs.github.io/hk-bookstore-atlas/**,http://localhost:5173/**,http://localhost:4173/**` | 允許 Pages 子路徑深層連結（含 `**`）及本地 dev / preview |
| `external_email_enabled`           | true                    | true                                                                                                      | Email/password 啟用                                      |
| `mailer_autoconfirm`               | false                   | **false**                                                                                                 | 保留郵箱確認要求（未為測試而關閉）                       |
| `disable_signup`                   | false                   | false                                                                                                     | 允許公開註冊（受 SMTP 配額限制，見下）                   |
| `external_anonymous_users_enabled` | false                   | false                                                                                                     | 不允許匿名登入                                           |
| 其他 OAuth providers               | 全部 false              | 全部 false                                                                                                | 未配置第三方登入                                         |
| `jwt_exp`                          | 3600                    | 3600                                                                                                      | 不變                                                     |
| `password_min_length`              | 6                       | 6                                                                                                         | 不變                                                     |
| `rate_limit_email_sent`            | 2                       | 2                                                                                                         | 不變（每小時郵件上限，與內建 SMTP 配額問題相關）         |
| 自訂 SMTP                          | 無                      | **無**                                                                                                    | 本階段未提供 SMTP 憑證，屬主要阻塞（見下）               |
| CAPTCHA / MFA 強制                 | 無                      | 無                                                                                                        | 仍待 Stage 2 / 運維                                      |

## 2. 前端設定一致性

- `apps/web/src/lib/supabase.ts` 使用 `flowType: 'pkce'`、`detectSessionInUrl: true`、`persistSession: true`。
- 前端 `signUp` 的 `emailRedirectTo` / 重定向以 `appPath()`（Vite `BASE_URL`）為準，落在 `/hk-bookstore-atlas/`；本站 `site_url` 與 allow-list 均包含此子路徑與其下所有路徑，避免登入／確認回跳錯到網域根目錄。
- 部署後的網站已用 publishable key 與真實帳號完成登入（見第 5 節）。

## 3. 實際 Auth 驗證（真實雲端 Auth API）

| 檢查                                   | 方法                                                                                                  | 實際結果                                                                                                                             |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `/auth/v1/settings`（publishable key） | GET                                                                                                   | 200；`external.email=true`、`mailer_autoconfirm=false`、`external.anonymous_users=false`                                             |
| 公開註冊                               | `POST /auth/v1/signup`（電郵 `stage15.member1.*@stage15-hkb-test.org`）                               | **HTTP 429** `over_email_send_rate_limit`（內建 SMTP 每小時額度已耗盡）；未建立使用者。**列入阻塞**                                  |
| 郵箱驗證                               | 以 `@example.com` / `@example.org` 測試（較早探測）                                                   | 400 `email_address_invalid`（Supabase 拒絕保留示例網域；不影響真實電郵）                                                             |
| 建立未確認會員（伺服器端）             | Admin API `POST /auth/v1/admin/users`（`email_confirm=false`）                                        | 200；`email_confirmed_at=null`、`confirmation_sent_at=null`                                                                          |
| Profile 自動建立                       | `GET /rest/v1/profiles?id=eq.<uid>`（service_role）                                                   | 200；1 列，`role=MEMBER`，`display_name` 自動帶入                                                                                    |
| 未確認不能登入                         | `POST /auth/v1/token?grant_type=password`                                                             | **400** `email_not_confirmed`「Email not confirmed」                                                                                 |
| 取得確認連結                           | Admin API `POST /auth/v1/admin/generate_link`（type=signup, redirect_to=Pages URL）                   | 200；`redirect_to=https://vansman-bbs.github.io/hk-bookstore-atlas/`；`action_link` host 為專案網域；`hashed_token` 存在             |
| 確認連結重定向                         | `GET /auth/v1/verify?token=…&type=signup&redirect_to=<Pages URL>`（redirect manual）                  | **303**，`Location: https://vansman-bbs.github.io/hk-bookstore-atlas/#access_token=…`（正確落在 Pages 子路徑；**未**錯跳網域根目錄） |
| 確認後登入                             | `POST /auth/v1/token?grant_type=password`                                                             | **200**；`token_type=bearer`、`expires_in=3600`、`user.id` 一致                                                                      |
| 開放重定向防護                         | `generate_link`（type=magiclink, `redirect_to=https://evil.example/`）→ `/verify` 帶同一惡意 redirect | **303**，`Location` 以 Pages URL 開頭（回落 `site_url`），未重定向到 evil.example                                                    |
| 部署後前端登入                         | 真實瀏覽器在 `/login` 輸入臨時會員帳密                                                                | `POST /auth/v1/token?grant_type=password` **200**；跳轉首頁；`localStorage` 建 session；之後 REST 200                                |
| Refresh / logout                       | 未另外以 API 測試 refresh token 輪換與登出撤銷                                                        | 未驗證（Stage 2）                                                                                                                    |

> 測試帳號均建立於保留測試網域 `stage15-hkb-test.org`，測試後全部刪除；staging 現時 `auth.users=0`、`profiles=0`。

## 4. 首位正式 ADMIN 初始化程序（尚未在 staging 留下 ADMIN）

**現狀**：staging 目前沒有任何帳號或 ADMIN（測試用 ADMIN 已刪除）。**首位正式 ADMIN 需由維護者建立**，步骤如下（不可由客戶端自行改 role）：

1. 解決 SMTP 後，在部署網站的 `/register` 註冊（或由 Supabase Dashboard → Authentication → Users 建立並確認電郵）。
2. 以 **Supabase Dashboard → SQL Editor**（以 `postgres` 角色執行；或可信 DB owner 連線）執行：
   ```sql
   update public.profiles set role = 'ADMIN' where id = '<auth user uuid>';
   ```
   `profiles_protect_role` trigger 允許 `current_user in ('postgres','supabase_admin')` 的 role 變更；一般 `authenticated` 無 `UPDATE(role)` 欄位權限，且 `admin_set_user_role()` 需要現有 ADMIN，故此為文件化的 bootstrap 路徑。
3. 以該帳號登入，之後角色變更一律經 RPC：
   ```sql
   select * from public.admin_set_user_role('<user uuid>', 'MODERATOR');
   ```
   （不要寫成 `select (public.admin_set_user_role(...)).*`；複合回傳 volatile 函式可能被求值兩次。）
4. 啟用 MFA（Supabase Dashboard 帳戶設定；應用層未強制）。

**已驗證的相關事實（雲端真實測試）**：

- 以 `postgres` 角色執行上述 SQL 後 `role=ADMIN` 生效；`admin_set_user_role` RPC 可將會員提升為 `MODERATOR`（HTTP 200）。
- MODERATOR 呼叫 `admin_set_user_role` → 403 `FORBIDDEN: only an ADMIN can change user roles`。
- 會員嘗試直接 `PATCH /rest/v1/profiles` 設 `role=ADMIN` → 403 `permission denied`（`42501`）；DB 中 role 維持 `MEMBER`。
- ADMIN 不能審核自己的投稿 → 403 `FORBIDDEN: reviewers cannot review their own contribution`。

## 5. 登入 / 註冊流程結論

| 流程                                              | 狀態                                                                |
| ------------------------------------------------- | ------------------------------------------------------------------- |
| 電郵+密碼登入（已確認帳號）                       | **已驗證**（API + 部署網站真實瀏覽器）                              |
| 未確認帳號不可登入                                | **已驗證**                                                          |
| 確認連結生成、重定向到 Pages 子路徑、確認後可登入 | **已驗證**（以 Admin generate_link 代替收件匣；未經真實 SMTP 投遞） |
| 公開註冊自服務（寄出確認信）                      | **阻塞**：內建郵件服務配額耗盡（429）；需設定自訂 SMTP              |
| 密碼重設 / 更改電郵 / 帳戶頁                      | 未實作（Stage 2，Stage 1 已列）                                     |
| OAuth（GitHub/Google）                            | 未配置                                                              |

## 6. 待辦 / 建議

1. 在 Supabase Dashboard → Authentication → SMTP Settings 設定自訂 SMTP（例如 Resend、Amazon SES、Postmark；需 verified sender domain）。設定後把 `rate_limit_email_sent` 調整至合理值，並以真實收件匣重測：公開 signup → 收信 → 點擊連結（PKCE `?code=` 交換）→ 登入。
2. 建立首位 ADMIN 並啟用 MFA（見第 4 節）。
3. 考慮啟用 CAPTCHA（hCaptcha/Turnstile）與更嚴格的密碼政策（目前 min length 6）。
4. 將 staging 的 Site URL / Redirect URLs 在正式 production 專案以正式網域重新設定；不要把 staging 設定當 production。
