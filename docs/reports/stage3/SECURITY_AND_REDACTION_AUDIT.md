# Stage 3 安全與脫敏審計

## 1. 憑證與秘密

- 新增的唯一秘密是 GitHub protected environment `data-sync` 的 `SUPABASE_SYNC_DATABASE_URL`（staging `hkb_sync` 角色連線字串）；不存在於 repo、lockfile、workflow 明文、文件或測試 fixture。
- Staging 密碼由隨機 192-bit base64url 產生，只寫入 Supabase 角色與 GitHub secret；建置腳本跑完即刪除，未輸出密碼或完整 URL。
- `sync-snapshot.yml`：

  - `permissions: contents: read`；無 `contents: write`、`pull_request_target`、`id-token` 或 packages 權限。
  - 使用 protected environment `data-sync`（deployment branch policy：只允許 `main`），secret 只在 job env 注入。
  - Checkout `persist-credentials: false`；所有第三方 actions 以完整 40 字元 SHA 固定並附 `# vX` 註解（與既有 workflow 相同版本）。
  - 不列印 secret；同步 CLI 錯誤輸出會把任何 `postgresql://...` 替換成 `[REDACTED_DATABASE_URL]`。
  - `workflow_dispatch` 的 `commit` 輸入必須是 main 的可達 commit（`git merge-base --is-ancestor`）；workflow ref 必須是 `refs/heads/main`；不接受任意分支或未合併 commit。
  - 自動觸發只限 `push` 到 `main` 且改動 `data/snapshots/bookstores.json`；production 不在任何允許清單。

## 2. 資料庫權限（最小權限）

- Migration `20270101000100_sync_state.sql`：

  - `sync_runs`、`sync_state` 啟用 RLS，並 `REVOKE ALL ... FROM public, anon, authenticated`；沒有新增任何用戶端政策或 grant。
  - 不改動既有表的 RLS／grant／policy。

- Staging `hkb_sync` 角色：

  - 非 superuser、非 service_role；`BYPASSRLS` 只為讓伺服器端同步器可讀寫 RLS 保護的資料表，實際表權限以 GRANT 限制。
  - 只授予：`categories` SELECT；`bookstores` SELECT/INSERT/UPDATE；`bookstore_locations`、`bookstore_categories`、`opening_hours`、`data_sources` SELECT/INSERT/UPDATE/DELETE；`bookstore_images` SELECT/UPDATE；`sync_runs`、`sync_state` SELECT/INSERT/UPDATE；`audit_logs` SELECT/INSERT；`profiles` 與 `contributions` 明確 REVOKE 且未授予。
  - 沒有 CREATE、DDL、角色管理或 auth schema 權限。

- 審計觸發器為 `SECURITY DEFINER`，所以同步器不會繞過應用層審計。

## 3. 敏感內容與隱私

- 原始來源目錄（`<SOURCE_DIR>`）唯讀；來源截圖只作手動轉錄，不發佈截圖檔或個人資料。
- 公開 repo 只包含合成測試資料（虛構「示例書店」）與空正式快照；原始書店資料、人工轉錄檔、工作簿、產生的 JSON、diff 與候選匯出全部在 ignored 的 `maintenance/local/`。
- 文件使用 `<PROJECT_ROOT>`、`<SOURCE_DIR>`、`<REVIEWER>` 等佔位符；沒有本地絕對路徑、個人電郵、proxy 設定、token、JWT、密碼或 service-role key。
- `pnpm-lock.yaml` 中第三方 deprecation 訊息含作者電郵者已移除非必要 metadata 行，`pnpm install --frozen-lockfile` 仍通過。
- `pnpm repo:check` 五個 section（paths、secrets、gitignore、markdown、health）為最終閘門；本 Stage 未放寬任何偵測規則，只新增依賴白名單 `exceljs` 及必要檔案清單。

## 4. 未驗證／殘餘風險

- GitHub 單人維護者仍可繞過 Ruleset（平台限制，見 `KNOWN_LIMITATIONS.md`）。
- `BYPASSRLS` 角色若 secret 洩漏可讀寫上述表；密碼輪換流程見 `STAGE3_HANDOVER.md`。未使用 Supabase service_role key。
- 非空 staging 寫入未經雲端驗證（沒有已核實真實資料），但本機真實 PostgreSQL 已驗證所有動作與 rollback。
- 原始截圖轉錄由人工完成，可能含轉錄誤差；資料全部標示未核實，需人工覆核。
