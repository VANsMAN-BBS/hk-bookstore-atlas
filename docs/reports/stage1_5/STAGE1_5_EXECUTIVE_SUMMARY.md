# Stage 1.5 Executive Summary — Remote Integration & Production Environment Activation

- **日期**：2026-12-31（UTC）
- **專案**：`E:\Opencode_project\hk-bookstore-atlas`
- **GitHub Repository**：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas>（public，預設分支 `main`）
- **GitHub Pages**：<https://vansman-bbs.github.io/hk-bookstore-atlas/>（已啟用、已部署）
- **Supabase 專案**：`hk-bookstore-atlas-staging`（ref `yexmvjeowzawkrtzlbfs`，region `ap-southeast-1`，Free plan）
- **執行模式**：Direct Implementation + Remote Verification
- **最終狀態**：**`PASS_WITH_REVIEW`**

> 狀態理由：GitHub 遠端連接、推送、CI 真實執行（106 項測試通過）、Pages 真實部署與瀏覽器驗證、Supabase 雲端專案建立與 7 個 migration 套用、雲端 schema / RLS / 審核 RPC / Auth 重定向與確認流程 / 兩個 Storage bucket 與 RLS 均已**真實驗證**；但 **Supabase 內建郵件服務的每小時額度已耗盡（HTTP 429 `over_email_send_rate_limit`），且未設定自訂 SMTP**，因此「公開註冊 → 收到確認郵件 → 點擊連結」的完整外部郵件流程未能以真實收件匣驗證。所有驗證用測試資料已從 staging 清除，正式快照仍為空。

---

## 1. 本階段完成的工作（依工作包）

| 工作包           | 內容                                                                                      | 狀態                                        | 實證                                                                                |
| ---------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------- |
| A Git/GitHub     | 驗證認證、連接 remote、分析 SHA-256 遠端、無損轉換本地歷史、合併遠端 Initial commit、推送 | **完成**                                    | 見 [GITHUB_REMOTE_SETUP.md](GITHUB_REMOTE_SETUP.md)                                 |
| B Actions CI     | Action 版本升級（SHA-256 相容）、觸發 CI 並真實通過                                       | **完成**                                    | [GITHUB_ACTIONS_REPORT.md](GITHUB_ACTIONS_REPORT.md)，run `52947928877` success     |
| C Pages          | 以 Actions 為 Source 啟用 Pages、真實部署、HTTP 與瀏覽器驗證                              | **完成**                                    | [GITHUB_PAGES_DEPLOYMENT.md](GITHUB_PAGES_DEPLOYMENT.md)，run `52947919926` success |
| D Supabase 連接  | 瀏覽器授權登入 CLI、建立免費組織與 staging 專案、link                                     | **完成**                                    | [SUPABASE_CLOUD_SETUP.md](SUPABASE_CLOUD_SETUP.md)                                  |
| E 雲端 Migration | 7 個 migration 在 PostgreSQL 17.12 雲端實例全部套用並驗證 catalog                         | **完成**                                    | [CLOUD_MIGRATION_REPORT.md](CLOUD_MIGRATION_REPORT.md)                              |
| F Auth           | Site URL / Redirect URLs、觸發器、確認→登入流程、重定向白名單、ADMIN bootstrap 路徑       | **完成（公開註冊受 SMTP 限制）**            | [AUTH_CONFIGURATION.md](AUTH_CONFIGURATION.md)                                      |
| G Storage        | 2 buckets、4 policies、真實 Storage API 權限矩陣、兩階段合約                              | **完成（編排器屬 Stage 2）**                | [STORAGE_CONFIGURATION.md](STORAGE_CONFIGURATION.md)                                |
| H Secrets        | Repository Secrets、`data-maintenance` / `github-pages` environments、分支政策            | **完成（Google Maps key 缺失，屬可選）**    | [ENVIRONMENT_SECRETS.md](ENVIRONMENT_SECRETS.md)                                    |
| I 遠端端到端驗證 | GitHub → Actions → Pages → Supabase → Auth / Storage 真實鏈路                             | **完成，70/70 雲端檢查通過 + 1 項環境限制** | [REMOTE_VERIFICATION_REPORT.md](REMOTE_VERIFICATION_REPORT.md)                      |
| J 文件交接       | 12 份文件、README 更新                                                                    | **完成**                                    | 本目錄                                                                              |

---

## 2. 關鍵事實

| 項目                   | 值                                                                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 本地最終提交           | 見遠端 `main` HEAD（文件提交後）；功能提交鏈：`11b83a6` → `6c86d30` → `66c0a0a`                                                                                    |
| 遠端 `main` HEAD       | 與本地一致（最後一次 push 後驗證；見交接文件）                                                                                                                     |
| SHA-256 轉換           | 原 SHA-1 `b173c36` → SHA-256 `11b83a6`（metadata 完全相同）；已保留 SHA-1 備份 bundle                                                                              |
| CI Run                 | <https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52947928877> — **success**（48s）                                                                  |
| Deploy Run             | <https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52947919926> — **success**（1m27s）                                                                |
| 初次失敗 Run（已修復） | run `52945000963`：`actions/checkout@v4` 不支援 SHA-256 倉庫 → 升級至 checkout v7 等                                                                               |
| CI 測試總數            | **106 通過**：unit 28、web 41、database 32（真 PostgreSQL 16 service）、data integration 5                                                                         |
| 雲端 migration         | **7 / 7 applied**（`supabase db push --remote`，PostgreSQL 17.12.0.012）                                                                                           |
| 雲端 catalog           | 10 表全 RLS、11 enums、19 functions（14 public + 5 private）、22 public triggers + 1 auth trigger、36 public indexes、2 buckets、4 storage policies、13 categories |
| 雲端驗證               | **70 / 70 檢查通過**，1 項環境限制（公開 signup 429）；測試資料已清理回基線                                                                                        |
| Pages                  | `https://vansman-bbs.github.io/hk-bookstore-atlas/`，build_type=workflow，https enforced                                                                           |
| 瀏覽器驗證             | 首頁 0 console errors、OSM 瓦片 200、Supabase REST 200、深層路由、真實 UI 登入成功                                                                                 |
| 遠端分支保護           | `main` **未設保護**（未啟用 ruleset / branch protection）                                                                                                          |
| 正式書店資料           | 仍為 0（staging 已清理；`data/snapshots/bookstores.json` 未變）                                                                                                    |

---

## 3. 重要偏離 / 決策（皆經用戶確認）

1. **遠端倉庫是 SHA-256 物件格式**：GitHub 遠端 `main` 只有一個 `Initial commit`（`3630faa`，僅 79 bytes `README.md`），本地為 SHA-1（`b173c36`），Git 無法直接 fetch/push（`mismatched algorithms`）。經用戶確認後：備份 SHA-1 倉庫 → 以 `fast-export` / `fast-import` 保留全部 commit metadata 轉換為 SHA-256（`11b83a6`）→ `merge --allow-unrelated-histories` 合併遠端 `Initial commit`（README 衝突保留本地完整 README）→ 普通 fast-forward push（`3630faa..6c86d30`），未 force push、未刪遠端分支。
2. **Actions 版本升級**：`actions/checkout@v4` 不支援 SHA-256 倉庫（初次 push 的 run `52945000963` 在 Checkout 失敗）。已升級為 checkout v7、pnpm/action-setup v6、setup-node v7、configure-pages v6、upload-pages-artifact v5、deploy-pages v5，並新增測試鎖定最低版本。
3. **Supabase 區域**：`ap-east-1`（香港）為私有區域，API 回傳 `ap-east-1 is a private region at the moment; please contact support with your use-case.`；依用戶事先確認的備選方案改用 `ap-southeast-1`（新加坡）。
4. **Supabase CLI 登入**：本機 CLI 3.8.0 在非 TTY/代理環境拒絕自動登入，改以暫時的 PTY 包裝啟動官方瀏覽器授權流程，由用戶完成登入及輸入驗證碼；token 存於 Windows Credential Manager。
5. **測試隔離**：所有雲端驗證資料（測試會員、測試書店、待審圖片、審計列）均於測試後以可信 SQL／Storage API 清除；不留下任何 ADMIN 或測試帳號。
6. **網絡**：本機對 `github.com` 的系統 DNS 解析 IP 不可達，透過本機既有代理 `127.0.0.1:7897` 完成 git 操作；GitHub API、Supabase HTTPS 直連正常；Supabase pooler 直連較慢（約 6–27 秒），因此雲端 catalog 查詢改用 Management API SQL 端點（HTTPS）。

---

## 4. 區分明確的驗證狀態

| 分類                         | 項目                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **已真實執行並通過遠端驗證** | GitHub push 與 HEAD 一致；CI run 52947928877（106 tests）；Deploy run 52947919926；Pages HTTP 200 / 資源 200 / 深層路由；瀏覽器首頁、目錄、登入、投稿頁；Supabase DB 連線與 7 migrations；雲端 catalog；RLS 矩陣；審核 RPC（核准 / NEEDS_REVISION / 不可自審 / 角色提升）；Auth site URL / redirect 白名單 / verify 303 重定向 / 錯 redirect fallback / 未確認不可登入 / 確認後可登入；Profile 自動建立 trigger；Storage buckets、upload / download / delete / RLS / MIME / size 矩陣；首頁→Supabase REST 真實讀取；雲端 `pnpm data:export` |
| **僅本地驗證**               | 「Actions 版本最低需求」測試；`pnpm data:import` preview/execute 對本地 PostgreSQL（Stage 1）；Playwright 等級的 mobile layout 幾何（未做）                                                                                                                                                                                                                                                                                                                                                                                                 |
| **已配置但未完成端到端驗證** | `VITE_GOOGLE_MAPS_API_KEY` 未提供（詳情頁維持 fallback 連結）；`data-import.yml` 已設定 environment secret 但未實際 dispatch；`main` 分支保護未啟用                                                                                                                                                                                                                                                                                                                                                                                         |
| **需要用戶提供 / 操作**      | 自訂 SMTP（Resend / SES / 其他）以恢復公開註冊及確認郵件；Google Maps Embed API key；首個正式 ADMIN 帳號建立（SMTP 可用後）；（可選）正式 production Supabase 專案                                                                                                                                                                                                                                                                                                                                                                          |
| **尚未實作（Stage 2）**      | Storage API 圖片審核編排器（Edge Function）；圖片上載 UI；審核工作台 `/moderation`；管理員介面；Playwright E2E；完整英文文案；密碼重設/通知等                                                                                                                                                                                                                                                                                                                                                                                               |

---

## 5. 阻塞與風險（摘要）

見 [KNOWN_BLOCKERS.md](KNOWN_BLOCKERS.md)。最關鍵：

1. **公開註冊暫時不可用**：`POST /auth/v1/signup` 回 `429 over_email_send_rate_limit`（內建 SMTP 每小時額度耗盡，且無自訂 SMTP）。需在 Supabase Dashboard 設定自訂 SMTP 後重測。
2. **首個正式 ADMIN 尚未建立**：staging 現時 0 個使用者；建立程序已寫入 [AUTH_CONFIGURATION.md](AUTH_CONFIGURATION.md) 並經測試驗證可行。
3. **Stage 2 圖片編排器未實作**：雲端已實測在沒有公開副本時核准 ADD_IMAGE 會回 `STORAGE_NOT_READY` 並回滾，屬預期設計。
4. **`main` 無分支保護**：建議 Stage 2 以 ruleset 要求 PR + 必要檢查後再合併。

---

## 6. 相關文件

- [GITHUB_REMOTE_SETUP.md](GITHUB_REMOTE_SETUP.md)
- [GITHUB_ACTIONS_REPORT.md](GITHUB_ACTIONS_REPORT.md)
- [GITHUB_PAGES_DEPLOYMENT.md](GITHUB_PAGES_DEPLOYMENT.md)
- [SUPABASE_CLOUD_SETUP.md](SUPABASE_CLOUD_SETUP.md)
- [CLOUD_MIGRATION_REPORT.md](CLOUD_MIGRATION_REPORT.md)
- [AUTH_CONFIGURATION.md](AUTH_CONFIGURATION.md)
- [STORAGE_CONFIGURATION.md](STORAGE_CONFIGURATION.md)
- [ENVIRONMENT_SECRETS.md](ENVIRONMENT_SECRETS.md)
- [REMOTE_VERIFICATION_REPORT.md](REMOTE_VERIFICATION_REPORT.md)
- [KNOWN_BLOCKERS.md](KNOWN_BLOCKERS.md)
- [STAGE1_5_HANDOVER.md](STAGE1_5_HANDOVER.md)
