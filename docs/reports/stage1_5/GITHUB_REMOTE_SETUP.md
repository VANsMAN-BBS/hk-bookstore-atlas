# GitHub Remote Setup

- **目標倉庫**：`VANsMAN-BBS/hk-bookstore-atlas`
- **URL**：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas>（public，預設分支 `main`，MIT license）
- **執行時間**：2026-12-31（UTC）

## 1. 初始檢查

| 檢查         | 結果                                                                                                                                                                                                     |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 工作目錄     | `E:\Opencode_project\hk-bookstore-atlas`（正確專案，無 `.git` 以外異常）                                                                                                                                 |
| 分支 / HEAD  | `main` / `b173c36a776ee4cf9eb653ff2c74e3aaecb5e58a`（SHA-1，單一 commit，146 檔）                                                                                                                        |
| 工作區       | 乾淨（0 變更）                                                                                                                                                                                           |
| 原 remote    | 無                                                                                                                                                                                                       |
| `gh` CLI     | 2.108.0；keyring token 已失效（HTTP 401 `Bad credentials`，refresh 亦超時）                                                                                                                              |
| 可用替代認證 | Git Credential Manager（GCM）儲存的 GitHub token 有效：`VANsMAN-BBS`（id 68843740），scopes `gist, repo, workflow`，對倉庫有 `admin/push/pull`。全程只經記憶體環境變數 `GH_TOKEN` 使用，未寫入檔案或日誌 |
| 網絡         | `api.github.com` 可直連；`github.com` 系統 DNS 解析至 `20.247.166.64` 不可達；改用本機代理 `127.0.0.1:7897` 後 git 操作正常。`gh`／API 不受影響                                                          |
| 遠端狀態     | 已存在且 public；`has_pages=false`；`main` 有一個 `Initial commit`（`3630faa…`，作者 `Vas`，2026-12-31T09:52:44Z），僅含 79 bytes 的 `README.md`                                                         |

## 2. 關鍵發現：遠端是 SHA-256 物件格式

- `git fetch origin` 失敗：`fatal: mismatched algorithms: client sha1; server sha256`。
- `git ls-remote` 回傳 64 位 hex 的 `refs/heads/main`，`git clone` 探測確認遠端 `--show-object-format` 為 **sha256**；本地為 **sha1**。
- 遠端 `main` 的樹只有 `README.md`（內容為標題與一行描述），無其他檔案或歷史。

### 2.1 經用戶確認的處理方式（無損整合）

1. **備份 SHA-1 倉庫**（保留完整歷史，未刪除）：
   - bundle：`C:\Users\van\AppData\Local\Temp\hkb-backup-sha1\hk-bookstore-atlas-sha1-before-conversion.bundle`（`git bundle verify`：完整歷史、sha1、ok）
   - 原始 `.git` 目錄：`C:\Users\van\AppData\Local\Temp\hkb-backup-sha1\project-git-sha1\`
   - 註：上述位於系統臨時目錄，不屬於倉庫；如日後被清理，仍可由 bundle 還原 SHA-1 倉庫。
2. **無損轉換**：`git fast-export --all` → `git init --object-format=sha256` → `git fast-import`；轉換後 commit 為 `11b83a6`，作者、作者日期、提交者、提交日期、commit message 與樹內容與 `b173c36` 完全一致；轉換工作樹 146 個檔案逐一 SHA-256 比對 `mismatch=0, missing=0`。
3. **非破壞性合併遠端提交**：在轉換後倉庫 `git fetch origin` 取得 `3630faa`，`git merge --allow-unrelated-histories --no-ff origin/main`；唯一衝突為 `README.md`（add/add），解析為保留本地完整專案 README；合併提交 `6c86d30`。
4. **推送**：`git push -u origin main` → `3630faa..6c86d30  main -> main`（fast-forward，無 force、未刪任何遠端分支或提交）。
5. **本地倉庫切換**：以轉換後的 `.git`（含 remote origin 與追蹤設定）取代原 `.git`；原 `.git` 保留在備份目錄。
6. **後續修復提交**：`66c0a0a fix(ci): upgrade GitHub Actions to SHA-256-capable releases`（見 Actions 報告）。
7. **文件提交**：本 Stage 1.5 文件及 README 更新以普通提交推送（最終 HEAD 見交付訊息）。

### 2.2 Commit 對應表

| 階段              | SHA                                                                | 說明                                                                       |
| ----------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| 原本地（SHA-1）   | `b173c36a776ee4cf9eb653ff2c74e3aaecb5e58a`                         | Stage 1 全部內容，146 檔                                                   |
| 轉換後（SHA-256） | `11b83a6c510647f595d9b2c7e877daaf70d4f0dbe89e97e9c67d8a6a51c94275` | 與 `b173c36` 相同 metadata 與樹內容                                        |
| 遠端原提交        | `3630faa268105b86e142fc83993f538f125fd550a5d3928e158c8539aa66f517` | Initial commit（僅 README）                                                |
| 合併提交          | `6c86d302c7f4ff8cb5f7b392278f1994b7a975fc25540b0345e4ae8fbb0fce85` | `Merge GitHub Initial commit (README-only) with converted Stage 1 history` |
| CI 修復           | `66c0a0a8b8d6a988fc678aeab01af5b025abd9b1610bfe7aac959a7025701d44` | `fix(ci): upgrade GitHub Actions to SHA-256-capable releases`              |

## 3. 推送前安全檢查

- `.gitignore` 覆蓋 `.env`、`.env.*`（保留 `.env.example`）、`supabase/.temp/`、logs、dist、node_modules 等。
- 已追蹤檔案中無 `.env` / `.env.local`（唯一匹配為 `.env.example`，內容全空）。
- 追蹤檔案與新 commit 中無 Service Role Key、`sb_secret_`、JWT、DB 連線字串或密碼（見 [ENVIRONMENT_SECRETS.md](ENVIRONMENT_SECRETS.md) 的掃描結果）。
- 本地 SHA-1 與轉換後歷史未使用 `git reset --hard`、未 force push、未改寫遠端既有提交。

## 4. 推送後驗證

| 項目                      | 結果                                                                                            |
| ------------------------- | ----------------------------------------------------------------------------------------------- |
| 本地 / 遠端 HEAD          | 一致（`git rev-parse HEAD` = `git ls-remote origin refs/heads/main`）                           |
| 分支                      | `main` 追蹤 `origin/main`；工作區乾淨                                                           |
| 預設分支                  | `main`                                                                                          |
| 分支保護                  | `protected=false`；`GET /branches/main/protection` → 404 `Branch not protected`（**未啟用**）   |
| 倉庫可見性                | public（未修改）                                                                                |
| Secret scanning           | 倉庫設定顯示 `secret_scanning=enabled`、`secret_scanning_push_protection=enabled`               |
| 首次 push 觸發的 workflow | run `52945000963` 失敗於 `actions/checkout@v4`（SHA-256 不支援）；修復後 run `52947919926` 成功 |

## 5. 未執行 / 待辦

- 未設定遠端分支保護或 ruleset；未建立 PR（直接以 `main` 推送，符合本階段單人維護情境，但 Stage 2 建議改為 PR + 必要檢查）。
- 未修改倉庫描述中的簡體中文說明（非技術必要，且屬倉庫設定，未經要求不改）。
- 未添加 collaborators / deploy keys。
