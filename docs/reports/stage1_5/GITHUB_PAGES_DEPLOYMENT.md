# GitHub Pages Deployment

- **實際 URL**：<https://vansman-bbs.github.io/hk-bookstore-atlas/>
- **部署狀態**：**已上線且可訪問**
- **部署 Run**：`52947919926`（push `66c0a0a`，success，Deploy job 2026-12-31T10:28:09–10:28:18Z）

## 1. Pages 設定（實際狀態）

| 設定          | 值                                                                                                                                       |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 啟用方式      | 經 GitHub API `POST /repos/VANsMAN-BBS/hk-bookstore-atlas/pages`，`build_type=workflow`                                                  |
| Source        | **GitHub Actions**（非 branch）                                                                                                          |
| 部署 Workflow | `.github/workflows/deploy-pages.yml`（`Deploy GitHub Pages`）                                                                            |
| 部署分支      | `main`（push 觸發）+ `workflow_dispatch`                                                                                                 |
| html_url      | `https://vansman-bbs.github.io/hk-bookstore-atlas/`                                                                                      |
| HTTPS         | `https_enforced=true`                                                                                                                    |
| 自訂網域      | 無                                                                                                                                       |
| Environment   | `github-pages`（由 Pages 自動建立）                                                                                                      |
| Vite Base     | `/hk-bookstore-atlas/`（workflow env `VITE_BASE_PATH: /${{ github.event.repository.name }}/`；Vite 建置預設亦為 `/hk-bookstore-atlas/`） |

## 2. 建置與 Artifact

- `Build Pages artifact` job：required secrets 檢查（`VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY` 存在）→ `pnpm build` → `pnpm verify:pages` → `actions/configure-pages@v6` → `actions/upload-pages-artifact@v5`（`apps/web/dist`）。
- `postbuild` 產生 `dist/404.html`（index 副本）與 `dist/.nojekyll`。
- 部署產物內主要檔案（由實際 HTTP 量測）：
  - `index.html`：755 bytes
  - `assets/index-Cd0REDm1.js`：496,836 bytes
  - `assets/index-CsB5r_JQ.css`：37,688 bytes
  - `favicon.svg`：561 bytes
- 首頁 response headers 摘要：`HTTP/2 200`、`Content-Type: text/html; charset=utf-8`、`Strict-Transport-Security: max-age=31556952`、`Access-Control-Allow-Origin: *`、`Server: GitHub.com`。

## 3. HTTP 驗證（真實遠端請求）

| 請求                                                  | 結果                                                                                                                                 |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /hk-bookstore-atlas/`                            | **200** `text/html; charset=utf-8`，755 bytes                                                                                        |
| `GET /hk-bookstore-atlas/assets/index-Cd0REDm1.js`    | **200** `application/javascript`，496,836 bytes                                                                                      |
| `GET /hk-bookstore-atlas/assets/index-CsB5r_JQ.css`   | **200** `text/css`，37,688 bytes                                                                                                     |
| `GET /hk-bookstore-atlas/favicon.svg`                 | **200** `image/svg+xml`，561 bytes                                                                                                   |
| `GET /hk-bookstore-atlas/bookstores`（深層路由刷新）  | HTTP **404**（GitHub Pages 回傳 `404.html`，755 bytes，含 `#root` 與相同 `/hk-bookstore-atlas/assets/...` 路徑）→ SPA 正常渲染目錄頁 |
| `GET /hk-bookstore-atlas/bookstores/nonexistent-slug` | HTTP 404 + SPA fallback → 應用內「書架上找不到這間書店」頁                                                                           |
| `<title>` / `<html lang>`                             | `香港書店圖譜 · HK Bookstore Atlas` / `zh-HK`                                                                                        |

> 深層路由由 GitHub Pages 以 404 狀態回傳 `404.html`（SPA fallback）屬靜態主機的正常行為；瀏覽器 console 會有一條 document 404 記錄，但應用可正常渲染。

## 4. 真實瀏覽器驗證（OpenCode 內建 Chromium，viewport 764×970）

### 4.1 首頁

- **Console errors：0；warnings：0**。
- 網路請求全部 200：document、主 JS/CSS、lazy chunks（`HomePage-*.js`、`useBookstores-*.js`、`HomePage-*.css`）、favicon、**9 張 OpenStreetMap 瓦片（`tile.openstreetmap.org`，naturalWidth=256）**、**Supabase PostgREST `/rest/v1/bookstores?...` 200**。
- DOM：`#root` 有內容、`.leaflet-container` 存在；文案顯示「正式資料庫尚未收錄書店 / 這不是錯誤，而是真實的起始狀態」——正確反映 Supabase 為唯一資料源且目前 0 筆正式書店。
- 截圖（本地暫存）：`%USERPROFILE%\.cache\opencode\browser-exports\...\screenshot.jpg`（不屬於倉庫）。

### 4.2 深層連結與路由

| 路徑                         | 結果                                                                                                  |
| ---------------------------- | ----------------------------------------------------------------------------------------------------- |
| `/bookstores`                | 目錄頁正常渲染：「香港的書店，按圖可尋」、搜尋框、13 類別、18 區、**共 0 間已收錄書店**、空白名錄提示 |
| `/bookstores/does-not-exist` | 應用內 404 詳情頁：「書架上找不到這間書店」                                                           |
| `/directory`（非應用路由）   | 應用內 404 頁：「這一頁，不在書架上。」                                                               |
| `/login`                     | 登入頁正常渲染（電郵、密碼、登入、立即註冊）                                                          |

### 4.3 真實登入流程（部署後的網站 + 雲端 Auth）

1. 以 Admin API 建立臨時已確認會員 `stage15.browser.*@stage15-hkb-test.org`。
2. 在部署後的 `/login` 填入電郵／密碼並點擊「登入」。
3. 觀察結果：`POST /auth/v1/token?grant_type=password` → **200**；自動導向 `/hk-bookstore-atlas`；`localStorage` 出現 `sb-yexmvjeowzawkrtzlbfs-auth-token`；後續 `GET /rest/v1/bookstores` 200。
4. 以登入狀態前往 `/contribute`：顯示表單「由你引路，補上一間書店」；投稿類型包含「新增門店照片（照片上載介面籌備中）」（如實標示 Stage 2 未完成）。
5. 清除 browser `localStorage`/`sessionStorage`；經 Admin API 刪除臨時帳號，SQL 確認 `auth.users=0`、`profiles=0`。

> 以上 console 的 "Failed to load resource: 404" 全部來自深層路由的 document 404（Pages fallback），無 JavaScript 例外或資產 404。

## 5. Bundle 安全檢查（實際下載部署 JS）

| 檢查                                                    | 結果                                                                                                                |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 含 Supabase 專案 URL `yexmvjeowzawkrtzlbfs.supabase.co` | 是（預期，瀏覽器用）                                                                                                |
| 含 publishable key（`sb_publishable_...`）              | 是（預期，瀏覽器用）                                                                                                |
| 含 legacy JWT（`eyJhbGciOi...`）                        | 否                                                                                                                  |
| 含 `service_role` / `SUPABASE_SERVICE`                  | 否                                                                                                                  |
| 含 `postgresql://` / `DATABASE_URL` / pooler host       | 否                                                                                                                  |
| 含 `sb_secret_` 字串                                    | 是（**僅為 `@supabase/supabase-js` 內部金鑰格式偵測常數**，非任何實際 secret 值；未使用或注入 `sb_secret_...` key） |

## 6. 未驗證 / 限制

- **Google Maps Embed**：`VITE_GOOGLE_MAPS_API_KEY` 未提供，詳情頁 iframe 路徑未在遠端啟用；僅 fallback 連結/說明（Stage 1 設計）。
- **移動端幾何**：764px viewport 截圖正常；未在 375px/768px 等真實 mobile viewport 做截圖回歸或觸控測試（Stage 1 已列）。
- **Lighthouse / 無障礙自動審計**：未執行。
- **英文文案**：頁面仍以 zh-HK 為主（既有 Stage 2 範圍）。
- **自訂網域 / CSP**：未設定；GitHub Pages 無法自訂 response headers。
