# System Architecture

## 1. 架構總覽

```mermaid
flowchart LR
  subgraph Browser["瀏覽器（GitHub Pages 靜態站）"]
    UI["React 19 + Vite 8\n首頁 / 名錄 / 詳情 / 投稿"]
    MAP["Leaflet + OSM 瓦片"]
    EMB["Google Maps Embed\n（有 API key 時）"]
    UI --- MAP
    UI --- EMB
  end

  subgraph Supabase["Supabase 專案"]
    AUTH["Supabase Auth"]
    API["PostgREST / Data API\nRLS + GRANTs"]
    RPC["審核 RPC\nreview_contribution\nadmin_set_user_role\nadmin_delete_bookstore_image"]
    DB[("PostgreSQL\n10 tables / 11 enums\nfunctions + triggers")]
    ST["Storage\nbookstore-pending（私有）\nbookstore-public（公開）"]
    API --> DB
    RPC --> DB
    API --> ST
    ORCH["可信伺服器端編排器\n（Stage 2 Edge Function）\nStorage API copy/remove\n＋呼叫 RPC"] --> RPC
    ORCH --> ST
  end

  subgraph Maintainer["維護者 / GitHub Actions"]
    CLI["scripts/import-data\nscripts/export-data\n（DATABASE_URL，伺服器端）"]
    SNAP["data/snapshots/bookstores.json\ndata/schemas + dictionaries"]
    PR["Pull Request 審核"]
    CI["CI / Deploy Pages / Controlled Import"]
  end

  UI -->|"anon key + JWT"| AUTH
  UI -->|"select / insert"| API
  UI -->|"RPC（MODERATOR/ADMIN）"| RPC
  UI -->|"公開圖片 URL"| ST
  CLI -->|"直接 PostgreSQL 連線"| DB
  CLI -->|"匯出快照"| SNAP
  SNAP --> PR --> CI
  CI -->|"pnpm build"| Browser
  CI -->|"手動 dispatch + 確認"| CLI
```

## 2. 邊界與單一資料來源

| 邊界                   | 規則                                                                                                                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 網站 runtime           | **只讀 Supabase**。首頁地圖、名錄、詳情頁全部透過 `@supabase/supabase-js` + anon key 查詢；沒有 Supabase 環境變數時顯示設定提示與空白地圖，不改讀 GitHub JSON，也不顯示虛構書店。 |
| 社區提交               | 只寫入 `contributions`（PENDING）。MEMBER 沒有正式表的 INSERT/UPDATE/DELETE 權限；審核只能經由 `review_contribution()`。                                                          |
| 正式資料維護           | 有兩條受控路徑：<br>1. **日常社區提交** → Supabase 審核 RPC；<br>2. **管理員批次維護** → GitHub `data/` PR → CLI preview → 明確 confirm → PostgreSQL 交易。                       |
| GitHub `data/`         | 版本化正式快照 + JSON Schema + 字典 + 匯入批次。匯出只讀已審核正式資料與公開圖片 metadata；匯入不直接改寫 Supabase 以外的任何來源。                                               |
| Service Role / DB 連線 | 只存在於維運者本機環境或 GitHub Actions Secrets（`SUPABASE_DB_URL`）；前端 build 只接收 `VITE_*` 公開值。                                                                         |

## 3. Monorepo 責任劃分

| 路徑                    | 責任                                                                  | 主要進入點                                                  |
| ----------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------- |
| `apps/web`              | UI、路由、地圖、Auth session、查詢與投稿呼叫                          | `src/main.tsx`、`src/App.tsx`                               |
| `packages/shared`       | 共用型別、列舉、字典、座標邊界、圖片限制、UUID namespace              | `src/index.ts`                                              |
| `packages/database`     | 對應 migration 的 row 型別與表清單                                    | `src/index.ts`                                              |
| `packages/data-tools`   | JSON Schema 驗證、CSV 轉換、匯入規劃/執行、快照匯出                   | `src/index.ts`                                              |
| `scripts/validate-data` | 驗證 repo 快照、字典或指定 JSON/CSV                                   | `index.ts`                                                  |
| `scripts/import-data`   | Preview / execute CLI；需要 `DATABASE_URL`                            | `index.ts`                                                  |
| `scripts/export-data`   | 匯出 JSON 快照或 mapped CSV                                           | `index.ts`                                                  |
| `supabase/migrations`   | 唯一 schema/function/RLS/Storage 真相來源                             | 7 個排序 SQL                                                |
| `data/`                 | 正式資料檔案入口（目前基線為空快照）                                  | `snapshots/`、`schemas/`、`dictionaries/`、`imports/`       |
| `tests/`                | 真實 DB、RLS、moderation、storage、資料工具整合、workflow/secret 驗證 | `tests/database/`、`tests/data-tools/`、`tests/validation/` |

## 4. 前端架構

- **技術**：React 19.3、TypeScript 5.9、Vite 8.4、Tailwind CSS 4.3（`@tailwindcss/vite`）、React Router 7（BrowserRouter）。
- **路由級 code splitting**：`App.tsx` 以 `React.lazy` 載入各頁；Leaflet 只跟首頁 chunk 載入，主 chunk 496.75 kB（gzip 145.55 kB），建置無 500 kB 警告。
- **頁面**：
  - `/` HomePage：編輯部風格 hero、Leaflet + OSM 真實地圖（只顯示 Supabase 公開書店）、審核流程、類別導覽。
  - `/bookstores`：公開名錄、關鍵字/類別/地區篩選（同步至 URL query）。
  - `/bookstores/:slug`：詳情骨架，門店、營業時間格式化、公開照片、Google Maps Embed（設定 key 時）或真實 Google Maps 連結（未設定時，明確標示未嵌入，不用假圖）。
  - `/login`、`/register`：Supabase Auth 表單與前端驗證、安全 `next` 重新導向。
  - `/contribute`：需登入；表單送出 JSON payload 到 `contributions`；「我的投稿」列表受 RLS 限制；`ADD_IMAGE` 在 UI 停用。
  - `*`：404 頁；`ErrorBoundary` 捕捉 render error。
- **視覺方向**：暖紙色 `#f3efe6`、墨綠 `#1e2a25`、鏽紅 `#9a4f34`；Noto Serif 系標題 + 無襯線正文；細邊框、編輯部式網格、無 SaaS 儀表板元件；桌面與流動版面以 Tailwind breakpoint 及 mobile menu 處理。
- **i18n 預留**：`lib/i18n.ts` 提供 `zh-HK` / `en` key-complete shell 字典、`I18nContext`、`useI18n()`；`<html lang="zh-HK">`。頁面正文目前只提供繁體中文，尚未抽取全部頁面文案。
- **環境設定**：`lib/env.ts` 只讀 `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`、`VITE_GOOGLE_MAPS_API_KEY`（`VITE_GOOGLE_MAPS_API_KEY` 為 Embed API 瀏覽器 key，需在 Google Cloud 限制 HTTP referrer）。

### 地圖資料流

1. `useBookstoreList()` → `fetchBookstores()` → Supabase `select` 關聯資料（locations、categories、opening_hours、bookstore_images）。
2. `bookstoreMapper.mapBookstoreRow()` 再次過濾圖片：只接受 `is_public && review_status === 'APPROVED' && storage_bucket === 'bookstore-public'`，避免 staff/上載者 RLS 可見的私有 metadata 洩漏到公開卡片。
3. 公開圖片 URL 由 `supabase.storage.from('bookstore-public').getPublicUrl(path)` 產生。
4. Leaflet 以 DOM API（`textContent`）建立 popup，避免把資料庫內容當 HTML 注入。
5. OSM 瓦片：`https://tile.openstreetmap.org/{z}/{x}/{y}.png`，保留 attribution，單次瀏覽載入，無批量下載；高流量正式站應考慮自架/商用瓦片方案。

## 5. 後端架構（Supabase）

- **PostgreSQL Schema**：全部業務物件在 `public`；內部 helper 在 `private`（不暴露給 PostgREST，已撤銷 public/anon/authenticated 執行權）。
- **Data API 存取路徑**：PostgREST 以 `anon` / `authenticated` role 執行；RLS + 明確 table/column GRANT 雙重限制。
- **RPC**：三個公開函式（見 [SECURITY_AND_RLS.md](SECURITY_AND_RLS.md)），全部 `SECURITY DEFINER SET search_path = ''`，內部檢查 `auth.uid()` 與角色；審核、角色變更、圖片刪除都在單一交易中完成。
- **審計**：`audit_logs` 只由 SECURITY DEFINER trigger 寫入；審核 RPC 以 `app.current_contribution_id` GUC 把正式表變更關聯回 contribution。
- **Storage**：兩個 bucket（詳細見 [IMAGE_STORAGE_POLICY.md](IMAGE_STORAGE_POLICY.md)）。DB 函式**不會**直接改寫 `storage.objects` 來「搬移」檔案（Supabase Storage 後端 key 為 tenant/bucket/name，只改 metadata 會造成檔案失聯）。核准圖片採兩階段合約：可信伺服器端編排器先以 Storage API 把物件複製到 `bookstore-public`，再呼叫 `review_contribution()`；RPC 在單一交易驗證公開副本存在（否則 `STORAGE_NOT_READY`）並更新圖片 metadata、貢獻狀態與審計；RPC 失敗時編排器刪除剛複製的公開物件，成功後清理 pending 原檔。編排器與上載 UI 屬 Stage 2，Stage 1 已完成並測試 DB 端合約與 RLS。

## 6. 版本控制與 CI/CD 架構

| Workflow                             | 觸發                                  | 工作                                                                                                                                                                                         |
| ------------------------------------ | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.github/workflows/ci.yml`           | `pull_request`、`workflow_dispatch`   | `quality`（install frozen、typecheck、lint、format、validate:data、unit、web、build、verify:pages）＋ `database`（postgres:16 service、`db:test:reset`、`test:db`、`test:data:integration`） |
| `.github/workflows/deploy-pages.yml` | `push` 到 `main`、`workflow_dispatch` | `verify` + `database` 全通過 → `build`（檢查 Supabase secrets、build、verify:pages、上傳 Pages artifact）→ `deploy`（`github-pages` environment、`actions/deploy-pages@v4`）                 |
| `.github/workflows/data-import.yml`  | 僅 `workflow_dispatch`                | `data-maintenance` environment；驗證選定檔案；預設只 preview；execute=true 時必須提供 confirm_plan；使用 secret `SUPABASE_DB_URL`                                                            |

GitHub Pages 路徑：Vite `base` 由 `VITE_BASE_PATH` 控制（build 預設 `/hk-bookstore-atlas/`，工作流用 `/${{ github.event.repository.name }}/`）；React Router `basename` 跟隨 `BASE_URL`；postbuild 複製 `index.html` → `404.html` 並產生 `.nojekyll`。

## 7. 部署後的執行環境

```text
GitHub Repository
  ├─ main push ──► deploy-pages workflow ──► GitHub Pages (static SPA)
  ├─ PR ─────────► ci workflow（不部署）
  └─ manual ─────► data-import workflow（preview / confirmed execute）
GitHub Pages Browser
  └─ HTTPS fetch ─► Supabase URL（Auth / REST / RPC / Storage public URLs）
```

沒有自建微服務、沒有伺服器端 API 層；所有受保護寫入都由 PostgreSQL 函式、RLS 與 Storage 政策強制執行。
