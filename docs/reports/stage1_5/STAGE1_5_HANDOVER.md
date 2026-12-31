# Stage 1.5 Handover

- **交付狀態**：`PASS_WITH_REVIEW`
- **交接對象**：Stage 2 開發者 / 專案維護者
- **先讀**：[STAGE1_5_EXECUTIVE_SUMMARY.md](STAGE1_5_EXECUTIVE_SUMMARY.md)、[KNOWN_BLOCKERS.md](KNOWN_BLOCKERS.md)、[REMOTE_VERIFICATION_REPORT.md](REMOTE_VERIFICATION_REPORT.md)

## 1. 接手時的遠端實際狀態

| 項目               | 狀態                                                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------------- |
| GitHub repo        | `VANsMAN-BBS/hk-bookstore-atlas`（public，`main`，已推送至最新文件提交）                                         |
| GitHub Actions     | CI 已於 run `52947928877` 全綠（106 tests）；Deploy 已於 run `52947919926` 全綠                                  |
| GitHub Pages       | 已啟用（Source: GitHub Actions），<https://vansman-bbs.github.io/hk-bookstore-atlas/> 可訪問                     |
| Repository Secrets | `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`（publishable）；`VITE_GOOGLE_MAPS_API_KEY` **未設**                |
| Environments       | `data-maintenance`（只允許 `main`；secret `SUPABASE_DB_URL`）、`github-pages`                                    |
| Supabase 專案      | `hk-bookstore-atlas-staging`（ref `yexmvjeowzawkrtzlbfs`，`ap-southeast-1`，Free plan，`ACTIVE_HEALTHY`）        |
| 雲端 DB            | PG 17.12；7/7 migrations；10 表全 RLS；23 triggers；19 functions；2 buckets；資料已清回基線（categories 13）     |
| Auth               | Site URL / Redirect URLs 已設；`mailer_autoconfirm=false`；**無自訂 SMTP**；**0 個使用者 / 0 個 ADMIN**          |
| 正式資料           | 0 筆；`data/snapshots/bookstores.json` 未改                                                                      |
| 分支保護           | `main` 未設保護                                                                                                  |
| 本機               | 專案 `.git` 已轉為 SHA-256 並連結 `origin`；`supabase/.temp` 已 linked；CLI 已登入（Windows Credential Manager） |

## 2. 接手後應先做的 5 件事（需外部權限 / 用戶操作）

1. **設定自訂 SMTP（解除 A1 阻塞）**
   - Supabase Dashboard → Project `hk-bookstore-atlas-staging` → Authentication → SMTP Settings：填入 SMTP host/port/user/pass/sender；儲存。
   - 建議同時檢視 `rate_limit_email_sent`（目前 2/小時）。
   - 用未註冊電郵於網站 `/register` 或 `POST /auth/v1/signup` 重測：預期 200 → 收到確認郵件 → 點連結（PKCE）→ 帳號啟用 → 可登入；並確認 `handle_new_user` 建立 profile。
2. **建立首位 ADMIN 並啟用 MFA**
   - 在 `/register` 或 Dashboard 建立帳號並確認電郵；
   - Dashboard → SQL Editor（postgres）：
     `update public.profiles set role = 'ADMIN' where id = '<auth user uuid>';`
   - 登入後（可選）以 `select * from public.admin_set_user_role('<uuid>', 'MODERATOR');` 指派其他角色；所有操作會寫 audit_logs。
3. **（可選）設定 Google Maps Embed**
   - Google Cloud 啟用 Maps Embed API，建立只能由 `https://vansman-bbs.github.io/hk-bookstore-atlas/*` 參照的 key；
   - `gh secret set VITE_GOOGLE_MAPS_API_KEY --repo VANsMAN-BBS/hk-bookstore-atlas`，再手動 `gh workflow run deploy-pages.yml`。
4. **啟用 `main` 分支保護（推薦）**
   - GitHub Ruleset：要求 PR + status checks（CI 的 `quality` / `database`；deploy workflow 的檢查）、禁止 force push / 刪除分支、線性歷史。
5. **建立 Production 環境（staging 驗證通過後）**
   - 另建 Supabase 專案（建議同 org、`ap-southeast-1`），`supabase link` 後 `supabase db push --remote`，設定 production Auth Site URL / Redirect URLs 與 secrets；不要把 staging key 用於 production。

## 3. Stage 2 優先順序

1. **Storage API 編排器**（Edge Function `review-contribution`）：JWT/角色驗證 → Storage copy pending→public → 呼叫 `review_contribution` → 失敗刪 public 副本（補償）→ 成功刪 pending 原檔；`deleteImage`：RPC → Storage remove。以真實 Storage API integration test 驗證（含 service 角色寫 public bucket、public URL 可讀 approved 圖片）。
2. **圖片上載 UI + 審核工作台**：`/contribute` ADD_IMAGE 上載佇列、metadata 登記；`/moderation` 佇列（MODERATOR/ADMIN）、payload 對照、圖片預覽、核准 / 退回 / 需修訂。
3. **真實資料導入**：人工查證首批香港書店 → 經 moderation 或 `Controlled Data Import` workflow（preview → confirm → execute）→ `pnpm data:export` 更新 `data/snapshots/bookstores.json` 並開 PR。
4. **Playwright E2E / 視覺 / 無障礙**：首頁 Leaflet、深層路由刷新、Google Maps 有/無 key、流動選單、登入流程、Pages subpath、375/768/1440 截圖。
5. **帳戶與通知**：密碼重設、更改電郵、通知（email/webhook）。
6. **國際化**：完整 zh-HK / en 文案與切換。
7. **運維**：定期快照 PR、備份還原演練、孤兒物件清理、CAPTCHA、CSP/headers、secret 輪換手冊。

## 4. 常用指令（接手備忘）

```powershell
# 本機 GitHub 操作：gh CLI 的 keyring token 已失效；git 需經本機代理
$env:HTTPS_PROXY = 'http://127.0.0.1:<LOCAL_PROXY_PORT>'; $env:HTTP_PROXY = 'http://127.0.0.1:<LOCAL_PROXY_PORT>'
git fetch origin; git status -sb; git push origin main

# gh 操作（若 gh auth status 仍失效）：以 GCM token 注入 GH_TOKEN（不要寫入檔案）
$pw = (("protocol=https`nhost=github.com`n`n" | git credential fill 2>$null | Where-Object { $_ -match '^password=' }) -replace '^password=',''
$env:GH_TOKEN = $pw
gh run list --repo VANsMAN-BBS/hk-bookstore-atlas --limit 5
gh run view <run-id> --repo VANsMAN-BBS/hk-bookstore-atlas
gh workflow run ci.yml --repo VANsMAN-BBS/hk-bookstore-atlas --ref main
gh workflow run deploy-pages.yml --repo VANsMAN-BBS/hk-bookstore-atlas --ref main

# Supabase（CLI 3.8.0，未全域安裝）
pnpm dlx supabase@3.8.0 projects list
pnpm dlx supabase@3.8.0 link --project-ref yexmvjeowzawkrtzlbfs --yes   # 需 SUPABASE_DB_PASSWORD
pnpm dlx supabase@3.8.0 db push --remote --dry-run --password $env:SUPABASE_DB_PASSWORD
pnpm dlx supabase@3.8.0 migration list --linked

# 本地品質檢查（不需 DB）
pnpm install --frozen-lockfile; pnpm typecheck; pnpm lint; pnpm format:check; pnpm validate:data; pnpm test:unit; pnpm test:web; pnpm build; pnpm verify:pages

# 本地真實 PostgreSQL 回歸（postgres:16 + bootstrap）
pnpm db:test:start; pnpm db:test:reset; pnpm test:db; pnpm test:data:integration; pnpm db:test:stop
```

- 雲端 DB URL（`SUPABASE_DB_URL`）只在 GitHub `data-maintenance` environment secret；本機要用 `data:export`/`data:import` 時，從 Dashboard 取得／重設 DB 密碼後在 `.env.local` 設 `DATABASE_URL=postgresql://postgres.yexmvjeowzawkrtzlbfs:<pw>@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres?uselibpqcompat=true&sslmode=require`（伺服器端專用，永不 `VITE_` 前綴、不提交）。
- 本機系統 DNS 對 `github.com` 不可靠；若 git 連不上，確認 本機代理 `127.0.0.1:<LOCAL_PROXY_PORT>` 正在運行。
- `supabase/.temp/` 是 linked 狀態，已 gitignored。

## 5. 重要注意事項（踩坑紀錄）

1. **Action 版本**：`actions/checkout` 必須 ≥ v6.0.3（建議 v7）才能 checkout SHA-256 倉庫；`workflows.test.ts` 已鎖定最低主版本。不要降級。
2. **SHA-256 倉庫**：本地 `.git` 是 SHA-256。原本 SHA-1 commit `b173c36` 對應 `11b83a6`；SHA-1 備份在 `%LOCALAPPDATA%\Temp\hkb-backup-sha1\`（bundle + 舊 `.git`）。不要把 sha1 物件 push 回 SHA-256 remote（Git 會拒絕 `mismatched algorithms`）。
3. **Supabase CLI 3.8.0**：非 TTY 不支援自動 login；token 存 Windows Credential Manager；`link` 需要 `SUPABASE_DB_PASSWORD` 環境變數；`orgs create`／`projects create` 是 agent 模式時要 `--yes`。
4. **DB 連線**：雲端 catalog 查詢建議用 Management API `POST /v1/projects/{ref}/database/query`（`read_only=true` → `supabase_read_only_user`；`read_only=false` → `postgres`，可作 bootstrap/緊急修復）。pooler 直連慢，且 pg `sslmode=require` 在本機需加 `uselibpqcompat=true`。
5. **Auth 測試**：`example.com` / `example.org` 會被 GoTrue 拒絕（`email_address_invalid`）；測試可用非公開的保留網域；GoTrue 內建 SMTP 每小時只容許極少郵件，設定自訂 SMTP 前不要用公開 signup 做自動化測試。
6. **測試資料清理**：`audit_logs` 的觸發器會在刪除 rows 時再寫入審計列；清理順序要把 `delete from public.audit_logs` 放最後再執行一次。`authenticated` 對 `audit_logs` 有 SELECT grant 但 RLS 讓非 staff 看到 0 列（不是 401）。PostgREST 對 RLS 過濾的 UPDATE 可能回 204（0 列受影響）或 200 `[]`，需查資料確認是否真的改動。
7. **Storage 兩階段合約**：不要用 SQL 直接改 `storage.objects` 當作搬檔；ADR 已定：編排器以 Storage API copy/remove，RPC 只驗證與更新 metadata。批准圖片前 public bucket 不應有任何物件。
8. **文件維護**：`docs/reports/stage1_5/` 是遠端現況的單一真實來源；Stage 1 文件是當時本地交付的歷史記錄。更新認證、Secrets、環境或工作流設定時，請同步修訂本目錄對應文件。

## 6. 最終驗收對照

| #   | 驗收標準                          | 狀態                         | 證據                                                                                                   |
| --- | --------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1   | GitHub 遠端倉庫正確連接           | **通過**                     | origin 指向 VANsMAN-BBS/hk-bookstore-atlas；HEAD 一致                                                  |
| 2   | 代碼正常推送                      | **通過**                     | 普通 push（fast-forward），無 force；工作區乾淨                                                        |
| 3   | GitHub CI 真實運行並通過          | **通過**                     | run `52947928877` success；106 tests                                                                   |
| 4   | GitHub Pages 真實部署並可訪問     | **通過**                     | run `52947919926` success；`https://vansman-bbs.github.io/hk-bookstore-atlas/` 200；瀏覽器實測         |
| 5   | Supabase 雲端專案正確連接         | **通過**                     | 專案 `yexmvjeowzawkrtzlbfs` ACTIVE_HEALTHY；CLI link；db push                                          |
| 6   | 所有 Migration 在目標雲端成功執行 | **通過**                     | 7/7 applied；history 7 列                                                                              |
| 7   | RLS 與基礎權限真實雲端驗證        | **通過**                     | 20 項 RLS/角色隔離 + 14 項審核/管理檢查                                                                |
| 8   | Auth 基礎配置通過實際測試         | **部分（PASS_WITH_REVIEW）** | Site URL/Redirect、確認 token、登入、trigger 已驗證；**公開 signup 因內建 SMTP 配額 429、無自訂 SMTP** |
| 9   | Storage Bucket 與權限真實驗證     | **通過**（編排器 Stage 2）   | 25 項 Storage 檢查；public bucket 0 未審核物件                                                         |
| 10  | 無敏感憑據洩露                    | **通過**                     | 秘密掃描、bundle 掃描、git 掃描；暫存憑證已刪                                                          |
| 11  | 文件與實際環境一致                | **通過**                     | `docs/reports/stage1_5/` 12 份文件；README 更新                                                        |

**最終狀態：`PASS_WITH_REVIEW`**（A1 SMTP 阻塞公開註冊；其餘遠端鏈路已真實驗證）。
