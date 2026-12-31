# GitHub Actions & GitHub Pages Deployment

## 1. Workflows 一覽

| 檔案                                 | 名稱                   | 觸發                                  | 目的                                                                                                     |
| ------------------------------------ | ---------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `.github/workflows/ci.yml`           | CI                     | `pull_request`、`workflow_dispatch`   | PR 品質閘門：lint/typecheck/format/data validation/unit/web/build/Pages artifact + 真實 PostgreSQL tests |
| `.github/workflows/deploy-pages.yml` | Deploy GitHub Pages    | `push` 到 `main`、`workflow_dispatch` | 主分支專用：所有檢查通過後才建置並部署 Pages                                                             |
| `.github/workflows/data-import.yml`  | Controlled Data Import | 僅 `workflow_dispatch`                | 維護者手動預覽/執行 `data/imports` 批次（預設只 preview）                                                |

三個 workflow 都沒有 `pull_request_target`，也不在任何前端 build env 使用 service-role key。資料匯入 workflow 的 `SUPABASE_DB_URL` 只存在 job env，供 CLI 直接連 PostgreSQL。

## 2. CI（PR）

`ci.yml` 兩個平行 job：

### 2.1 `quality`

1. `actions/checkout@v4`
2. `pnpm/action-setup@v4`（version `12.18.0`）
3. `actions/setup-node@v4`（Node 24，pnpm cache）
4. `pnpm install --frozen-lockfile`
5. `pnpm typecheck`
6. `pnpm lint`
7. `pnpm format:check`
8. `pnpm validate:data`
9. `pnpm test:unit`
10. `pnpm test:web`
11. `pnpm build`（`VITE_BASE_PATH=/${{ github.event.repository.name }}/`）
12. `pnpm verify:pages`

### 2.2 `database`

- GitHub Actions service container `postgres:16`，host port `55432`，health check `pg_isready`。
- `TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55432/atlas_test`
- Steps：install → `pnpm db:test:reset`（bootstrap + 7 migrations）→ `pnpm test:db` → `pnpm test:data:integration`。

> 為何用 bootstrap 而非 `supabase start`？本機 Supabase CLI 映像拉取受網路 TLS 錯誤阻塞（見 [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)）。`tests/database/supabase-bootstrap.sql` 只建立 Supabase 平台提供的 `auth` / `storage` schema 與角色，不改任何 migration，然後在真實 PostgreSQL 執行完整 RLS/SQL。這確保 CI 與本地驗證環境一致，且不把 mock 當成 DB。

## 3. Deploy GitHub Pages（main）

```
push main / workflow_dispatch
        │
        ├─ verify（typecheck, lint, format, validate:data, unit, web）
        ├─ database（postgres:16 service, test:db, test:data:integration）
        └─ build（needs: [verify, database]）
              ├─ 檢查 secrets VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY 存在
              ├─ pnpm build（頁面 base 跟隨 repo 名稱）
              ├─ pnpm verify:pages
              ├─ actions/configure-pages@v5
              └─ actions/upload-pages-artifact@v3（path: apps/web/dist）
                    │
                    └─ deploy（needs: build；environment: github-pages）
                          └─ actions/deploy-pages@v4
```

- 觸發僅限 `main` 或手動；PR 不會部署。
- `deploy` 必須等 `build`，`build` 必須等 `verify` 與 `database` 都成功：**任何核心檢查失敗都不會部署**。
- 併發：`group: pages`, `cancel-in-progress: false`，避免中斷中的 Pages 部署。
- 權限：top-level `contents: read`, `pages: write`, `id-token: write`（OIDC 供 Pages 部署）。

### 3.1 Repository Secrets

在 GitHub Repository → Settings → Secrets and variables → Actions → **Secrets** 新增：

| Secret                     | 用途                                     | 備註                                                                                                  |
| -------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `VITE_SUPABASE_URL`        | 瀏覽器 Supabase URL                      | 會被嵌入公開 JS，屬公開設定；以 secret 管理避免在 workflow 硬編碼                                     |
| `VITE_SUPABASE_ANON_KEY`   | 瀏覽器 anon/publishable key              | 同上；**不可** 換成 service role key                                                                  |
| `VITE_GOOGLE_MAPS_API_KEY` | Google Maps Embed API key                | 可選；未設定時詳情頁顯示 Google Maps 連結與說明，不假裝嵌入地圖。建議限制 HTTP referrer 為 Pages 網域 |
| `SUPABASE_DB_URL`          | 僅供 `data-import.yml` 直接連 PostgreSQL | 只在 `data-maintenance` environment/job env 使用；絕不加 `VITE_` 前綴                                 |

`build` job 的環境變數只允許這四個名稱：`VITE_BASE_PATH`、`VITE_GOOGLE_MAPS_API_KEY`、`VITE_SUPABASE_ANON_KEY`、`VITE_SUPABASE_URL`（workflow 測試斷言）。secret 值只在 env 注入，不會被 `echo`；Vite 只把 `VITE_*` 內嵌公開 bundle（預期）。

### 3.2 GitHub Pages 設定（需在倉庫 Settings 手動完成）

1. 建立 GitHub repository 並 push 本專案（`main` branch）。
2. Settings → Pages → Build and deployment → **Source: GitHub Actions**。
3. 確認 Actions 允許執行 workflows；視需要建立 `github-pages` environment（通常由 Pages 自動建立）。
4. 在 Supabase 專案 Auth → URL Configuration：
   - Site URL：`https://<owner>.github.io/<repo>/`
   - Redirect URLs：加入 `https://<owner>.github.io/<repo>/**`（或實際註冊後回跳 URL）。
5. 首次 push main 後觀察 `Deploy GitHub Pages` workflow；成功後 `deploy` job 會輸出 Pages URL。
6. 如使用自訂網域／user site（`<owner>.github.io`）：在 repository variable 或 workflow env 把 `VITE_BASE_PATH` 改為 `/`；本專案預設 project site `/<repo>/`。

### 3.3 Base path 與 SPA refresh

- `apps/web/vite.config.ts`：production build 讀 `VITE_BASE_PATH`（預設 `/hk-bookstore-atlas/`），normalize 成前後帶 `/`；dev 固定 `/`。
- `index.html` 用 `%BASE_URL%favicon.svg`；Vite 產生 `/hk-bookstore-atlas/assets/…` 絕對資產 URL。
- React Router `basename` 來自 `ROUTER_BASENAME`（`import.meta.env.BASE_URL` 去尾斜線）。
- `apps/web/scripts/postbuild.mjs` 複製 `dist/index.html` → `dist/404.html` 並寫入 `.nojekyll`。GitHub Pages 對深層路徑（如 `/hk-bookstore-atlas/bookstores/sample-bookshop` 重新整理）回傳 `404.html`，即 SPA shell；絕對資產 URL 仍正確載入，Router 依 pathname 顯示詳情頁。
- `scripts/verify-pages-build.mjs` 驗證：必要檔案存在、`404.html` 等於 `index.html`、所有本地 asset URL 以 base 開頭、資產檔案存在、有 JS/CSS entry、bundle 不含 service-role 標識（以分段組合 pattern 避免掃描器自身出現字面值）。

本地驗證：

```bash
pnpm build                       # base=/hk-bookstore-atlas/
pnpm verify:pages
# 或自訂 base：
VITE_BASE_PATH=/my-repo/ pnpm build && VITE_BASE_PATH=/my-repo/ pnpm verify:pages
pnpm preview                     # http://127.0.0.1:4173/hk-bookstore-atlas/
```

`apps/web/dist` 為 build 產物（gitignored），不提交。

## 4. 受控資料匯入 workflow

`data-import.yml` 使用 `workflow_dispatch` inputs：

| Input          | 預設                        | 說明                                                     |
| -------------- | --------------------------- | -------------------------------------------------------- |
| `file`         | `data/imports/template.csv` | repo 相對路徑（必須已存在於 checkout；通常先在 PR 合併） |
| `format`       | `csv`                       | `csv` 或 `json`                                          |
| `data_version` | 空                          | 選填 provenance 標籤                                     |
| `execute`      | `false`                     | false＝只 preview；true＝執行                            |
| `confirm_plan` | 空                          | execute=true 時必填 preview 的 `plan_id`                 |

流程：checkout → 安裝 → `pnpm validate:data -- --file "$IMPORT_FILE"` → `pnpm data:import ...`（execute 時加 `--execute --confirm "$IMPORT_CONFIRM"`）。

- 建議在 Settings → Environments 建立 **`data-maintenance`**，設定 required reviewers、限制 branch 為 `main`，並把 `SUPABASE_DB_URL` 只放在此 environment。
- `execute=false` 不需要 DB 寫入權限，只需要可讀的 DB secret；若 secret 未設定會以「DATABASE_URL is not set」安全失敗。
- 因為 execute 必須提供 preview 在**相同 DB 現況**計出的 plan_id，DB 在兩次 dispatch 之間若有新修改，第二次會以 `PLAN_MISMATCH`/`CONFLICT` 拒絕，不會覆蓋較新資料。

## 5. 本地已驗證 vs 遠端未執行

| 項目                                                           | 狀態                                                                                              |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| YAML 結構、觸發器、job 依賴、必要 steps、秘密使用              | ✅ `tests/validation/workflows.test.ts` 6 個測試（含 secret hygiene）                             |
| `pnpm build` + `verify:pages`（base `/hk-bookstore-atlas/`）   | ✅ 本地通過                                                                                       |
| `test:unit` / `test:web` / `test:db` / `test:data:integration` | ✅ 本地真實執行（105 tests）                                                                      |
| GitHub Actions 遠端執行                                        | ❌ 未執行：工作目錄不是 git repo、無 remote、`gh auth` 憑證無效、無 Repository Secrets/Pages 設定 |
| GitHub Pages 實際部署與 HTTPS 訪問                             | ❌ 未執行；需用戶完成上述設定後 push main                                                         |

因此在沒有完成遠端設定前，不宣稱部署成功；Stage 1 狀態為 `PASS_WITH_REVIEW`。

## 6. 常見部署問題排查

| 症狀                                                    | 原因 / 處理                                                                                                               |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Pages 深層連結 404 / 資產 404                           | 確認 build 時 `VITE_BASE_PATH` 等於 `/<repo>/`；`pnpm verify:pages` 應通過；Settings → Pages Source 必須是 GitHub Actions |
| 部署在 `build` 失敗：「Repository secrets … required」  | 設定 `VITE_SUPABASE_URL` 與 `VITE_SUPABASE_ANON_KEY`；確認不是放在 Variables 而是 Secrets（workflow 讀 `secrets.*`）      |
| 登入後被導向 localhost 或 redirect 被拒                 | 在 Supabase Auth URL Configuration 加入 Pages URL 與 redirect allow-list                                                  |
| 地圖/名錄顯示「尚未連接 Supabase」                      | build 時 secrets 為空（例如在 PR workflow 不會用 secrets；只有 deploy build 有）；確認 main deploy 的 build env           |
| data-import preview 有效但 execute 失敗 `PLAN_MISMATCH` | DB 在 preview 後有變動（或 data_version 不同）；重新 preview 取得新 plan_id                                               |
| data-import 失敗 `DATABASE_URL is not set`              | `data-maintenance` environment 未設定 `SUPABASE_DB_URL` 或 environment 保護規則未放行                                     |
| `pnpm install --frozen-lockfile` 失敗                   | lockfile 與 package.json 不同步；本地 `pnpm install` 後提交 `pnpm-lock.yaml`                                              |
| 本地 Supabase CLI `start` 卡在 image pull               | Docker registry 網路/TLS 問題；改用 `pnpm db:test:start` / `db:test:reset` 測試流程（見 LOCAL_DEVELOPMENT.md）            |
