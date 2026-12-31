# Security & Redaction Audit (Stage 2.5)

- **範圍**：`main` 上所有受 Git 追蹤檔案、工作區未跟蹤但未忽略檔案、以及全部可達 Git 歷史（9 個 commit，`11b83a6..ddcf0ed`）。
- **原則**：只保留公開且必要的識別資料；不把「公開 URL／Project ref」誤當憑證；不把「從目前版本刪除」視為「歷史已清除」。
- **本報告不包含任何真實憑證、個人電郵或本機完整路徑。**

## 1. 掃描方法與分類

1. **Git 追蹤清單**：以 `git ls-files -z` 取得真實追蹤檔案（不是掃描目錄樹猜測）；涵蓋所有狀態（包含 staged／已修改）。
2. **未跟蹤檔案**：以 `git ls-files --others --exclude-standard -z` 檢查會被 `git add .` 加入的檔案；已忽略的本地 `.env`／`maintenance/local/` 不視為風險（另由 `.gitignore` 規則確認）。
3. **內容規則**（`scripts/repo-check/patterns.ts`，CI 與本地共用）：
   - 本機絕對路徑：Windows drive 絕對路徑（磁碟機代號後接反斜線／斜線）、Unix `/Users/<name>/`、`/home/<name>/`、`/root/<name>/`、`/mnt/data` 掛載路徑。
   - 個人電郵：排除 `example.com/org/net`、`.test`、`.example`、`.invalid`、`users.noreply.github.com` 等佔位／公開 noreply 網域。
   - 非標準 localhost 端口（白名單：3000、4173、5173、5432、54321、54322、54323、55432）。
   - 憑證：GitHub token（`gh[pousr]_…`／`github_pat_…`）、JWT 形狀、private key block、AWS access key、`sb_secret_…`、通用 `*SECRET/*TOKEN/*PASSWORD/*API_KEY` 賦值（排除佔位符、環境變數、CI 測試用 `postgres` 憑證、範例字串）。
   - 憑證檔名：`.env`／`.env.*`（僅允許空白模板 `.env.example`、`.env.template`、`.env.sample`）、`*.pem/key/p12/p8/pfx/jks/kdbx`、`id_rsa*`、`id_ed25519*`、`.npmrc`、`.netrc`、`.htpasswd`、`secrets/`、`credentials/`。
4. **歷史掃描**：逐一讀取 9 個可達 commit 的所有文字檔 blob，套用同一組憑證 regex 與隱私 regex；另列出歷史曾出現的敏感檔名。

## 2. 目前追蹤／未跟蹤檔案的發現與修復

### 2.1 修復前發現（Stage 2.5 基線 `ddcf0ed`）

| 類別                                                                         | 發現數量              | 位置類型                                          |
| ---------------------------------------------------------------------------- | --------------------- | ------------------------------------------------- |
| 本機絕對路徑（專案根目錄、Windows 使用者目錄、系統暫存、截圖路徑）           | **13 行 / 11 份文件** | Stage 1／1.5／2 報告                              |
| 個人電郵                                                                     | **1**                 | Stage 1.5 `SUPABASE_CLOUD_SETUP.md`               |
| Supabase 個人 user id                                                        | **1**                 | 同上                                              |
| Supabase org id（非憑證，但非必要公開）                                      | **3 處**              | 同上                                              |
| 本機代理端口 `127.0.0.1:<port>`                                              | **5 處 / 4 份文件**   | Stage 1.5 遠端 setup／verification／handover 文件 |
| 本機代理工具名稱／GitHub 解析 IP                                             | **2 處 + 1 處**       | Stage 1.5 文件                                    |
| 本機截圖檔案路徑                                                             | **2 處**              | Stage 1.5、Stage 2 TEST_REPORT                    |
| 真實憑證（API key、JWT、DB 密碼、service role key、PAT、私鑰、OAuth secret） | **0**                 | —                                                 |
| 追蹤中的 `.env`／私鑰檔                                                      | **0**                 | —                                                 |

- 共 **12 份公開 Markdown 文件**需要脫敏（Stage 1 ×3、Stage 1.5 ×7、Stage 2 ×2）。所有命中均在本機測試／操作記錄，不涉及憑證值。
- 其餘掃描到的 localhost 端口、`postgres:postgres@127.0.0.1` 等屬公開的本地開發預設或 CI 測試資料庫（無真實密碼）；`example.test` 等測試電郵屬明確佔位。

### 2.2 已實施的脫敏

| 類型                                 | 處理方式                                                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------------------------- |
| 專案根目錄（Windows drive 絕對路徑） | 改為 `<PROJECT_ROOT>`                                                                             |
| Windows 使用者暫存／家目錄           | 改為 `%LOCALAPPDATA%\Temp\...`、`%USERPROFILE%\.cache\...` 或 `<USER_HOME>`；不保留任何使用者名稱 |
| 個人電郵、Supabase user id           | 從 `SUPABASE_CLOUD_SETUP.md` 移除，改為「GitHub 公開帳號；個人電郵與帳號 ID 已移除」              |
| Supabase org id                      | 改為 `<SUPABASE_ORG_ID>`                                                                          |
| 本機代理端口／工具／GitHub 解析 IP   | 端口改為 `127.0.0.1:<LOCAL_PROXY_PORT>`；移除代理工具名稱與解析 IP 具體值，改為通用描述           |
| 本機截圖路徑                         | 改為 `%USERPROFILE%\.cache\opencode\browser-exports\...`                                          |
| 文件狀態註記                         | `docs/reports/stage1_5/README.md` 加上歷史／脫敏備註；`docs/reports/stage2_5` 記錄完整政策        |

### 2.3 刻意保留的公開識別資料（非敏感）

| 項目                                                                                                | 保留理由                                                                      |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| GitHub repo URL、`VANsMAN-BBS` 公開帳號                                                             | 公開專案與提交入口必需                                                        |
| Supabase Project URL `https://yexmvjeowzawkrtzlbfs.supabase.co`、project ref `yexmvjeowzawkrtzlbfs` | 公開的瀏覽器設定（publishable key 導向的專案 URL；RLS 保護）；非秘密          |
| Supabase region、方案（Free）                                                                       | 公開架構資訊；便於審計                                                        |
| 本機／CI 測試用 `postgresql://postgres:postgres@127.0.0.1:55432/atlas_test`、127.0.0.1:54322 等     | 公開的 disposable 測試／本機預設，非真實密碼（CI service container 每次丟棄） |
| `example.test`／`example.com` 等測試電郵                                                            | 佔位資料，非個人資訊                                                          |
| Supabase org id 之外的公開 dashboard 連結樣式                                                       | 僅保留 project ref 連結；org id 已替換                                        |

### 2.4 修復後驗證

- `pnpm repo:check` 的 `paths`、`secrets` sections 對全部 **221 個受追蹤檔案**（58 份 Markdown）與未跟蹤未忽略檔案 **0 FAIL、0 WARN**（精確輸出見 [TEST_REPORT.md](TEST_REPORT.md)）。
- 新增 `scripts/repo-check/patterns.ts` 以回歸測試覆蓋：追蹤 `.env`（即使被 `.gitignore` 忽略）、未跟蹤未忽略 `.env`、模板檔允許、本機 Windows／Unix 路徑、個人電郵、非標準端口、GitHub token／JWT／private key／通用密鑰賦值、佔位符允許。測試樣本以執行期組合產生，不含真實憑證。
- GitHub 原生 Secret scanning 與 Push protection 維持 enabled；本階段未新增任何 secret 到倉庫或 GitHub Secrets。

## 3. Git 歷史檢查

| 檢查                                                       | 結果                                                                                                                                                                                  |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 可達 commit 數                                             | **9**（`11b83a6`、`3630faa`、`6c86d30`、`66c0a0a`、`ca7ff77`、`1376e70`、`a103ea1`、`7e46cce`、`ddcf0ed`；Stage 2.5 新 commit 由 pnpm repo:check 掃描，不含舊本機路徑或個人帳號資料） |
| 憑證／私鑰／JWT／API key／GitHub token                     | **0 命中**                                                                                                                                                                            |
| 歷史曾追蹤的敏感檔名（`.env` 非模板、`.pem`、`id_rsa` 等） | **0**                                                                                                                                                                                 |
| 歷史中的本機絕對路徑                                       | **存在於 8 個 commit**（3～13 行／commit；`3630faa` 無）                                                                                                                              |
| 歷史中的個人電郵                                           | **存在於 5 個 commit**（每 commit 1 行，位於 Stage 1.5 文件）                                                                                                                         |
| 歷史中的 Supabase user id／org id                          | 存在於含 Stage 1.5 文件的 commit（與上述重疊）                                                                                                                                        |
| 真實憑證輪換需求                                           | **不需要**（未發現任何 credential）                                                                                                                                                   |

### 3.1 歷史殘餘與處理決定

- 以上個人資料與機器路徑已存在於 public 遠端歷史（`ca7ff77` 之後的 commit），任何 clone／fork／GitHub 快取都可能保留；**目前版本已脫敏不等於歷史已清除**。
- 依 Stage 2.5 邊界（禁止 force push、禁止未授權重寫公共歷史），本階段**沒有**執行 `git filter-repo`／BFG／force push。
- 風險評估：歷史中沒有密碼、token、私鑰或 service role key；殘餘為已移除的個人電郵、Supabase user id／org id、本機使用者路徑與代理設定。屬低至中隱私風險（可被用於關聯帳號或環境）。
- 建議：若維護者要求完整清除歷史，應另開工作項，先備份所有 clone／協作分支、協調所有協作者重新 clone、評估 GitHub Support 清除快取與 fork，取得明確授權後再重寫並 force push；本階段不擅自進行。
- Stage 2.5 後續新 commit 不含舊個人資訊（提交前以 `pnpm repo:check` 與完整歷史掃描確認）。

## 4. 未處理／需注意

- 掃描器為規則式啟發法，不能保證找到所有可能憑證格式；GitHub 原生 secret scanning／push protection 為第二層防線。
- 未對 GitHub Actions 日誌做外部歸檔掃描（Stage 2 workflow 從不輸出 token；`GITHUB_TOKEN` 只存在於 process env，不寫入 log）。
- 未掃描本機系統目錄、`.git` 內的 reflog／備份 bundle（它們不屬於 repo 追蹤內容）；本地 SHA-1 備份與 audit 草稿留在系統暫存／`maintenance/local/`，不推送。
- 個人頭像／GitHub 公開 commit 作者資訊（公開 GitHub 帳號）屬平台公開資料，不在此次脫敏範圍。
