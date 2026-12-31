# Git Exclusion Policy (`.gitignore` & Local Material)

- **權威檔案**：`.gitignore`、`maintenance/README.md`
- **驗證**：`pnpm repo:check`（Git 真實規則引擎：`git check-ignore --no-index`）與 `scripts/repo-check/repo-check.test.ts`（11 測試）

## 1. 排除策略總覽

### 1.1 環境、憑證與私鑰（必須排除）

```gitignore
.env
.env.*
!.env.example
!.env.template
!.env.sample
.npmrc
.netrc
.htpasswd
*.pem
*.key
*.p12
*.p8
*.pfx
*.jks
*.keystore
*.kdbx
id_rsa
id_rsa.*
id_ed25519
id_ed25519.*
supabase/.env
supabase/.temp/
supabase/.branches/
secrets/
credentials/
```

- 只有三個**空白安全模板**被明確允許：`.env.example`、`.env.template`、`.env.sample`（目前 repo 只追蹤 `.env.example`）。
- 明確區分：`.env.example` 的值全空白；`supabase/.temp/` 屬本機 CLI 狀態；`supabase/config.jsonc` 是可公開的專案設定，不被排除。
- `supabase/config.jsonc` 與 `supabase/migrations/*` 不被 `*.json`／`*.sql` 等寬泛規則排除（避免誤傷正式資料）。

### 1.2 依賴、建置、快取與作業系統

```gitignore
node_modules/
.pnpm-store/
dist/
build/
out/
coverage/
.vite/
.turbo/
.cache/
*.tsbuildinfo
playwright-report/
test-results/
*.log
npm-debug.log*
pnpm-debug.log*
.DS_Store
Thumbs.db
desktop.ini
*.swp
*.swo
*~
.vscode/*
!.vscode/extensions.json
.idea/
```

### 1.3 本機開發、上載與資料庫

```gitignore
*.sqlite
*.sqlite3
*.db
*.db-journal
*.db-wal
*.db-shm
tmp/
.tmp/
*.tmp
uploads/
.local/
.import-plans/
*.local.json
__pycache__/
*.py[cod]
.venv/
venv/
.pytest_cache/
.mypy_cache/
.ruff_cache/
```

`uploads/` 與 `tmp/` 覆蓋本地上載圖片與臨時檔；正式的書店圖片未來只會進 Supabase Storage，不會放進 repo。

### 1.4 本地過程／審計資料

```gitignore
maintenance/local/
.audit/
drafts/
scratch/
```

- `maintenance/local/` 是明確的本地保留目錄；`maintenance/README.md` 已追蹤並說明用途（原始掃描輸出、命令紀錄、一次性調查、本地測試快照、草稿、checklist）。
- 正式階段報告仍放在 `docs/reports/stage*/`，**不**把 `docs/reports/` 整棵排除；只有經整理、可公開的最終報告進 repo。
- 不會用 `*.md`、`*.json`、`*.yml`、`*.sql`、`*.ts`、`dist`（無邊界）等過寬規則；所有排除規則都以明確目錄／檔案類型為限。

## 2. 正式檔案保護（避免被誤排除）

`repo:check` 的 `gitignore` section 以 `git check-ignore --no-index` 驗證：

| 必須不被忽略                                                                                                                                                                                                              | 必須被忽略（樣本）                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.env.example`、`.env.template`、`.env.sample`                                                                                                                                                                            | `.env`、`.env.local`、`.env.production`                                                                                                                                                |
| `data/snapshots/bookstores.json`、`data/schemas/*`、`data/dictionaries/*`                                                                                                                                                 | `node_modules/...`、`dist/...`、`coverage/...`、`.vite/...`                                                                                                                            |
| `.github/ISSUE_TEMPLATE/*.yml`、`.github/workflows/*.yml`                                                                                                                                                                 | `maintenance/local/...`、`.audit/...`                                                                                                                                                  |
| `supabase/migrations/20261231000100_domain_types.sql`（及全部現有 migrations）                                                                                                                                            | `supabase/.temp/...`、`supabase/.env`                                                                                                                                                  |
| `tests/**/*.test.ts`、`README.md`、`CONTRIBUTING.md`、`docs/ARCHITECTURE.md`、`docs/reports/stage2_5/README.md`、`pnpm-lock.yaml`、`apps/web/src/App.tsx`、`packages/data-tools/src/validate.ts`、`maintenance/README.md` | `private.pem`、`server.key`、`id_rsa`、`id_ed25519`、`app.log`、`*.sqlite`、`uploads/...`、`tmp/...`、`credentials/...`、`secrets/...`、`*.local.json`、`__pycache__/...`、`.venv/...` |

`health` section 另外檢查：

- `REQUIRED_TRACKED_FILES`（60+ 核心檔案，包含 7 個 workflow、3 個 Issue Forms、7 個 migration、schema／dictionaries、核心測試、全部正式文件、`scripts/repo-check`、`maintenance/README.md`）必須存在且受 Git 追蹤。
- `.github/workflows/*.ya?ml` 與 `supabase/migrations/*.sql` 目錄中每個檔案都必須被追蹤（避免漏 commit 新 migration／workflow）。
- `packages/data-tools/tests/`、`packages/submissions/tests/`、`apps/web/src/` 必須有受追蹤的 `.test.ts(x)`。
- 受追蹤路徑不可有大小寫碰撞、不可有 symlink（index mode `120000`）、不可有 build/cache artifact。
- 受追蹤大檔：> 1 MiB → FAIL；> 512 KiB → WARN（目前最大為 `pnpm-lock.yaml`，約 120 KB）。
- 依賴 allowlist：所有 workspace `package.json` 的 dependencies／devDependencies／peerDependencies／optionalDependencies 名稱必須在 `ALLOWED_DEPENDENCIES` 內；新增依賴需先人工審核並更新 `scripts/repo-check/policy.ts`。

## 3. `.gitignore` 不能單獨保護什麼

`.gitignore` 只影響**尚未被追蹤**的檔案；一旦檔案被 `git add -f` 或過去 commit 追蹤，它就不會因 `.gitignore` 而停止被提交。因此 `repo:check`：

1. 以 `git ls-files` 的真實追蹤清單掃描所有追蹤檔案（包含 `.env`、密鑰、路徑、個資、大型檔、artifact）。
2. 用 `git check-ignore --no-index` 找出**已追蹤但命中 `.gitignore` 規則**的檔案（FAIL；目前 0 個）。
3. 檢查未跟蹤且未被忽略的檔案（`git ls-files --others --exclude-standard`）：敏感檔名或秘密內容 → FAIL，避免 `git add .` 意外提交。
4. 在 `maintenance/local/` 放檔案不會被追蹤；若有人強制加入 index，`health`／`secrets`／`gitignore` 會報 FAIL。

## 4. 本地保留與清理

- `maintenance/local/stage2_5/AUDIT_DRAFT.md` 是本次審計草稿（ignored；不提交）；原始掃描輸出留在系統暫存 `%LOCALAPPDATA%\Temp\opencode\`，不屬 repo。
- 不執行 `git clean -fd` 清除本地檔案；`pnpm repo:check` 只讀取狀態，不會修改／刪除檔案。
- 若需要清除本地暫存／ignored 資料，由維護者手動確認後執行；不要用會誤刪未提交工作的指令。

## 5. 驗證結果

- `pnpm repo:check:gitignore`：**PASS**（所有必須排除樣本被忽略、所有受保護樣本未被忽略、追蹤命中 0）。
- 11 個 `scripts/repo-check/repo-check.test.ts` 測試涵蓋：`.env` tracked 即使命中 ignore 也偵測、`.env.example/.template` 允許、untracked 非 ignored `.env.production` 偵測、`*.json/*.yml/*.md` 過寬規則導致受保護路徑被忽略、本地流程目錄追蹤／未忽略偵測。
- 詳細輸出與次數見 [TEST_REPORT.md](TEST_REPORT.md)。
