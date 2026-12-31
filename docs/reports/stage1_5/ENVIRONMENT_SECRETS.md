# Environment & Secrets

- **原則**：瀏覽器只拿到公開的 `VITE_*` 值（URL、publishable key、可選 Maps key）；Service Role Key 與 DB 連線字串永不進前端、倉庫或日誌。
- **狀態**：所需 Secrets 已設定；`VITE_GOOGLE_MAPS_API_KEY` 未提供（可選）。所有值均未寫入本文件或倉庫。

## 1. GitHub Repository Secrets（Settings → Secrets and variables → Actions → Repository）

| Secret                     | 值（來源/形式）                                             | 設定時間（UTC）      | 使用者                                    | 狀態                                       |
| -------------------------- | ----------------------------------------------------------- | -------------------- | ----------------------------------------- | ------------------------------------------ |
| `VITE_SUPABASE_URL`        | `https://yexmvjeowzawkrtzlbfs.supabase.co`                  | 2026-12-31T10:26:35Z | `deploy-pages.yml` build；前端 build-time | **已設定**                                 |
| `VITE_SUPABASE_ANON_KEY`   | Supabase **publishable key**（`sb_publishable_…`，46 字元） | 2026-12-31T10:26:36Z | 同上                                      | **已設定**                                 |
| `VITE_GOOGLE_MAPS_API_KEY` | —                                                           | —                    | 詳情頁 Google Maps Embed（可選）          | **未設定（缺失，不影響部署；需用戶提供）** |

> 這兩個已設定值會被 Vite 內嵌到公開的瀏覽器 JS bundle（預期行為）；安全性依賴 RLS 與 publishable key 設計。

## 2. GitHub Environments 與 Environment Secrets

| Environment        | 保護設定                                                                                                  | Secrets                                   | 狀態                     |
| ------------------ | --------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------ |
| `data-maintenance` | 分支政策：只允許 `main` 分支部署（`custom_branch_policies=true`，policy `main`）；未設 required reviewers | `SUPABASE_DB_URL`（2026-12-31T10:26:38Z） | 已建立                   |
| `github-pages`     | GitHub Pages 自動建立                                                                                     | 無                                        | 已存在（Pages 部署使用） |

- `SUPABASE_DB_URL` 內容形式：`postgresql://postgres.yexmvjeowzawkrtzlbfs:<DB_PASSWORD>@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres?uselibpqcompat=true&sslmode=require`
  - 使用 session pooler（port 5432，IPv4 可達），`uselibpqcompat=true&sslmode=require` 讓現有 `pg` 驅動在不安裝自訂 CA 的情況下啟用 TLS 加密（本機 `sslmode=verify-full` 因憑證鏈驗證失敗；Supabase 官方連線字串慣用 `require`）。
  - 密碼為隨機產生 34 字元，只存在此 secret 與建立時記憶體；**本機暫存密碼檔已刪除**。
- 取得方式（僅限倉庫 admin）：GitHub → Settings → Environments → `data-maintenance` → Secrets，或 `gh secret list` / `gh api` 查看名稱（值不可回讀）。若遺失密碼：Supabase Dashboard → Project Settings → Database → Reset database password，然後更新此 secret。

## 3. Supabase 端設定

| 項目                                            | 狀態                                                       | 備註                                                  |
| ----------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------- |
| Supabase CLI 登入 token                         | 存於 Windows Credential Manager（`Supabase CLI:supabase`） | 由 `supabase login` 寫入；可用 `supabase logout` 移除 |
| `supabase/.temp/`（project-ref、pooler-url 等） | 本機存在、**gitignored**                                   | 不含密碼；`pooler-url` 只有 host/user/db              |
| 自訂 SMTP                                       | **未設定**                                                 | 阻塞公開註冊（429）                                   |
| Auth Site URL / Redirect URLs                   | 已設定                                                     | 見 [AUTH_CONFIGURATION.md](AUTH_CONFIGURATION.md)     |
| Service Role Key / secret keys                  | **未存入 GitHub、未進前端或倉庫**                          | 只在伺服器端驗證腳本使用；本機暫存已刪除              |

## 4. 公開 vs 敏感分類

| 分類           | 變數                                                                                                               | 可進瀏覽器 bundle？      | 可進 Git？                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------ | ------------------------------------------- |
| 公開瀏覽器變數 | `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`（publishable）、`VITE_GOOGLE_MAPS_API_KEY`（建議限制 HTTP referrer） | 可（僅 build-time 注入） | secrets 值不進 Git；`.env.example` 只留空值 |
| 伺服器敏感     | `SUPABASE_DB_URL`（含 DB 密碼）、`SUPABASE_SERVICE_ROLE_KEY`（未來後端功能如需要）                                 | **不可**                 | **不可**                                    |
| 其他           | GitHub token（GCM/gh）、Supabase CLI access token                                                                  | 不可                     | 不可                                        |

## 5. 本機開發設定（不提交）

```powershell
Copy-Item .env.example .env.local
# 在 .env.local（gitignored）填入：
# VITE_SUPABASE_URL=https://yexmvjeowzawkrtzlbfs.supabase.co
# VITE_SUPABASE_ANON_KEY=<Supabase Dashboard 的 publishable key>
# VITE_GOOGLE_MAPS_API_KEY=<可選；未設定時詳情頁走 fallback>
# DATABASE_URL=<pooler URL 含密碼與 ?uselibpqcompat=true&sslmode=require>（僅 CLI/資料工具用）
```

- `.gitignore` 已忽略 `.env`、`.env.*`（除 `.env.example`）、`supabase/.temp/`、`.import-plans/`、`*.local.json`。
- 本階段沒有建立或提交 `.env.local`；倉庫中不存在 `.env` / `.env.local` / `.env.production`（由自動測試檢查）。

## 6. 密鑰衛生驗證

- `tests/validation/workflows.test.ts`（CI 中執行）：
  - `.env.example` 的 `VITE_*` 與 `DATABASE_URL` 全為空值；不存在 service role 字樣。
  - 掃描 `apps/web/src`、`vite.config.ts`、`packages/`、`scripts/`、`data/snapshots/`、`.github/workflows/`、`.env.example`：禁止 `VITE_*SERVICE_ROLE`、`VITE_*DATABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY`、`sb_secret_<8+>`、JWT 形態字串 → 0 違規。
  - snapshot 不含 `service_role` 或 `supabase.co`。
- 部署 bundle 掃描（實際下載）：無 legacy JWT、無 `service_role`、無 `postgresql://`、無 pooler host、無 `DATABASE_URL`；只有 Supabase URL 與 publishable key；`sb_secret_` 僅作為 SDK 內部金鑰前綴常數出現（非實際 key）。
- Git 追蹤檔案與 commit 歷史掃描：無 DB 密碼、無 service_role/secret key、無 GitHub token（提交前後均檢查）。

## 7. 本機臨時檔清理紀錄

驗證完成後已刪除以下暫存（位於 `C:\Users\van\AppData\Local\Temp\opencode\` 等系統暫存，不屬於倉庫）：DB 密碼檔、GitHub/Supabase 金鑰擷取檔、service role / secret / anon / publishable key 檔、Supabase access token 檔、瀏覽器測試帳號檔、PTY 登入腳本與日誌、臨時 clone（`hkb-sha256-work` 內含 remote 設定但無密鑰）、探測用檔案。保留：SHA-1 備份 bundle 與舊 `.git`（`hkb-backup-sha1`，供歷史審計／還原）。

## 8. 缺失清單（需用戶提供）

| 項目                                                    | 必要性                   | 用途                            | 設定位置                                                                   |
| ------------------------------------------------------- | ------------------------ | ------------------------------- | -------------------------------------------------------------------------- |
| 自訂 SMTP 憑證（host/port/user/pass/from）              | **必要（恢復公開註冊）** | Supabase Auth 確認信 / 密碼重設 | Supabase Dashboard → Authentication → SMTP Settings（不進 GitHub secrets） |
| `VITE_GOOGLE_MAPS_API_KEY`                              | 可選（功能增強）         | 詳情頁 Google Maps Embed        | GitHub Repository Secret；Google Cloud 限制 HTTP referrer 為 Pages URL     |
| Production Supabase 專案 URL / publishable key / DB URL | 正式上線前必要           | 切換正式環境                    | 建議用 GitHub Environment `production` 或在 production 分支/部署流程注入   |
