# Stage 1 Executive Summary

- **專案**：HK Bookstore Atlas（香港書店圖譜）
- **階段**：Stage 1 — Foundation, Database Architecture & Deployment Infrastructure
- **完成日期**：2026-12-31
- **最終狀態**：**`PASS_WITH_REVIEW`**
- **工作目錄**：`E:\Opencode_project\hk-bookstore-atlas`（Windows x64）

> `PASS_WITH_REVIEW` 的含義：Stage 1 的工程、資料庫遷移、RLS、Storage 政策、資料工具、前端、Pages 建置產物與自動化測試均已在本地真實驗證；但**遠端 GitHub Pages 部署、Supabase 雲端專案與正式密鑰尚未設定**，且本機 Docker 無法完整拉取 Supabase CLI 所需映像，因此真實驗證改用 Supabase 平台介面相容的 `postgres:16` 容器 + 未修改的專案 migration。詳見 [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) 與 [TEST_REPORT.md](TEST_REPORT.md)。

## 已交付內容

| 工作包          | 成果                                                                                                                                                                                                                                     |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A 專案初始化    | pnpm workspace monorepo；TypeScript 嚴格模式；ESLint 9 flat config；Prettier；`.env.example`；`.gitignore`；`pnpm-lock.yaml`；MIT License                                                                                                |
| B 資料庫 Schema | 10 張表、11 個 enum、7 個依序可執行的 SQL migration；18 區 enum、13 類別字典；座標/行政區/營業時間/圖片狀態/來源/審計約束                                                                                                                |
| C 安全與權限    | 全表 RLS；明確 GRANT；`review_contribution`、`admin_set_user_role`、`admin_delete_bookstore_image` 等 SECURITY DEFINER RPC；頭像/角色/貢獻防篡改；審計觸發器                                                                             |
| D 圖片存儲      | `bookstore-pending`（私有）與 `bookstore-public`（公開）Buckets；5 MiB 與四種 MIME 限制；使用者/貢獻/書店路徑隔離；兩階段核准契約（編排器經 Storage API 複製 → RPC 原子更新 metadata/審核，否則 rollback；RPC 不改寫 `storage.objects`） |
| E 正式資料規範  | JSON Schema 2020-12（快照 + 匯入）、CSV 映射、確定性 UUID、preview → confirm(plan_id) → execute、版本/時間戳 pins、較新 Supabase 修改優先、交易回滾                                                                                      |
| F 前端基礎      | 編輯部風格響應式 UI；首頁 Leaflet + OpenStreetMap 真實地圖；名錄、詳情骨架（Google Maps Embed 可選）、登入、註冊、投稿、404、ErrorBoundary；zh-HK 預設 + 英文 shell 字典                                                                 |
| G GitHub 部署   | PR CI（quality + database jobs）、main 專用 deploy-pages 工作流、手動受控 data-import 工作流；Pages base 與 `404.html` SPA fallback；產物驗證腳本                                                                                        |
| H 自動化測試    | **105 個自動測試全部通過**（27 unit、41 web、32 real-PostgreSQL/RLS、5 DB 整合）＋ 手動 CLI 流程驗證、lint/typecheck/format、build/verify                                                                                                |
| I 文件          | 12 份必要文件 + 最終報告，全部位於 `docs/reports/stage1/`                                                                                                                                                                                |

## 驗收清單

| 項目                 | 狀態             | 依據                                                                                         |
| -------------------- | ---------------- | -------------------------------------------------------------------------------------------- |
| A 工程初始化         | PASS             | workspace、lockfile、linter/formatter、env 模板                                              |
| B 前端安裝與建置     | PASS             | `pnpm install --frozen-lockfile`、`pnpm build`、`pnpm verify:pages`                          |
| C Migration 真實執行 | PASS             | 7 個 migration 在真實 PostgreSQL 16 全部成功；Supabase CLI 映像拉取受阻已明載                |
| D 核心表與外鍵       | PASS             | `schema.test.ts`：主鍵、外鍵、唯一、check、partial unique、複合 FK                           |
| E RLS 權限測試       | PASS             | `security.test.ts`、`moderation.test.ts`、`storage.test.ts` 共 32 個真 DB 測試               |
| F 圖片私有/公開策略  | PASS             | Bucket 設定、Storage/中繼資料 RLS、兩階段 Storage 合約、版權/審核/公開三態                   |
| G JSON Schema 驗證   | PASS             | Ajv 2020-12 + 語意驗證（重複、參照、跨午夜、重疊、content hash）                             |
| H CSV / JSON 工具    | PASS             | 21 個資料工具單元測試 + 5 個真實 DB 整合測試 + CLI 手動流程                                  |
| I GitHub Actions     | PASS_WITH_REVIEW | YAML 結構與秘密使用有自動測試；建置/Pages 產物本地驗證；遠端 workflow 尚未在 GitHub 實際執行 |
| J 文件與實作一致     | PASS             | 文件以實際 migration、程式碼與測試輸出為準                                                   |
| K 無敏感密鑰         | PASS             | secret hygiene 自動測試 + build 掃描；`.env.example` 全部留空                                |
| L 無虛構測試結果     | PASS             | 全部結果來自真實執行；遠端未執行項目明確標示                                                 |

## 關鍵數據

- 資料表：10；enum：11；SQL migration：7；PostgreSQL functions：19（14 public + 5 private helpers）；非內部 trigger：23。
- 類別字典：13；行政區：18（官方 18 區，包含離島區 `ISLANDS`，沒有虛構的「天水圍區」代碼）。
- 前端路由：`/`、`/bookstores`、`/bookstores/:slug`、`/login`、`/register`、`/contribute`、`*`。
- 正式快照基線：`data/snapshots/bookstores.json` 刻意為 0 筆；沒有用虛構書店充當正式資料。
- 依賴版本全部鎖定於 `pnpm-lock.yaml`（例如 Vite 8.4.6、React 19.3.1、Supabase JS 2.121.0、Leaflet 1.9.4、Vitest 5.1.2）。

## 重要設計決定

1. **單一正式資料來源**：網站 runtime 只讀 Supabase；`data/` 是審核資料的快照/匯入證據，不會在瀏覽器被當作後端讀取。
2. **審核交易一體化**：`review_contribution()` 在同一交易內寫入正式表、更新貢獻狀態、寫入資料來源與審計記錄；任何一步失敗全部回滾。
3. **角色細分**：`ANONYMOUS` 對應 Supabase `anon`；`MEMBER`、`MODERATOR`、`ADMIN` 存於 `profiles.role`。`MODERATOR` 與 `ADMIN` 可審核（不可審自己的投稿），只有 `ADMIN` 可直接修改正式表、管理角色、刪除圖片。
4. **兒童表變更也會使快照失效**：locations / categories / opening_hours 的新增、修改、刪除會透過 trigger 提升父書店 `version` 與 `updated_at`，因此 GitHub 舊快照不能覆蓋較新的 Supabase 修改。
5. **圖片四態分離**：上傳、審核、版權、公開展示各自有欄位；DB check 約束保證 `is_public=true` 必然同時是 `APPROVED` + 合法版權 + 公開 Bucket。
6. **不假裝完成外部部署**：Pages 工作流與產物已驗證，但在沒有 GitHub 遠端、有效 `gh` 憑證與 Repository Secrets 的情況下，不宣稱遠端部署成功。

## 主要偏離 / 阻塞

| 項目                                       | 說明                                                                                                        | 影響                                                                                                                               |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `supabase/config.jsonc` 取代 `config.toml` | Supabase CLI 3.8.0 `supabase init` 產生 JSONC 設定                                                          | 設定內容完整；指令改用 v3 格式                                                                                                     |
| 本機 Supabase CLI 堆疊未啟動               | Docker 拉取 `supabase/postgres:17.12.0.012` 等映像時持續 TLS `bad record MAC`（重試多次失敗）               | 真 DB 測試改用 `postgres:16` + `tests/database/supabase-bootstrap.sql`；CI 使用同一 bootstrap，託管 Supabase 則使用真實平台 schema |
| 遠端 GitHub Pages 未部署                   | 無 git remote、`gh auth` 憑證失效、無 Repository Secrets                                                    | 部署工作流已寫好但未遠端執行                                                                                                       |
| 圖片上載 UI 與編排器未實作                 | Stage 1 只交投稿頁骨架；Storage/RLS/RPC 兩階段契約已完成並測試，但沒有實際呼叫 Storage API 的 Edge Function | `ADD_IMAGE` 選項在 UI 中停用；託管環境的圖片核准需待 Stage 2 補上編排器                                                            |
| 英文介面僅 shell 字典                      | 所有頁面文案為 zh-HK；`i18n.ts` 保留 key-complete 英文 shell 字典                                           | 完整英文頁面文案待後續抽取                                                                                                         |

## 下一步（Stage 2 建議）

1. 建立/連接真實 Supabase 專案，`supabase db push` 套用 7 個 migration，設定 Auth redirect URLs。
2. 設定 GitHub remote、Repository Secrets、Pages（Source: GitHub Actions），讓 CI 與 deploy-pages 真正跑一次。
3. 實作審核工作台（使用既有的 RPC 與 RLS）與圖片上載介面（建立 ADD_IMAGE contribution → 上載 pending Bucket → 登記 metadata → 審核）。
4. 匯入第一批經人工查證的香港書店資料，匯出正式快照並開 PR。
5. 為 Supabase 真實 Auth/Storage HTTP 流程加 end-to-end 測試（Playwright + 本地 Supabase 或預覽環境）。

詳細交付格式見 [FINAL_REPORT.md](FINAL_REPORT.md)。
