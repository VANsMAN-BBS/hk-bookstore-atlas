# Known Limitations

本文件只列真實存在的限制；每項都標明是「環境阻塞」、「Stage 1 刻意範圍」或「待 Stage 2 完成」。

## A. 環境 / 部署阻塞

| #   | 限制                                             | 類型            | 影響                                                                                                                                                              | 後續                                                                                                                                   |
| --- | ------------------------------------------------ | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | **遠端 GitHub Pages 尚未部署**                   | 外部配置        | 無實際 Pages URL；CI/Deploy workflow 未在 GitHub runner 執行                                                                                                      | 建 GitHub repo、push `main`、設定 Pages Source=GitHub Actions 與 Secrets（見 GITHUB_DEPLOYMENT.md）                                    |
| A2  | **無真實 Supabase 雲端/本地完整堆疊**            | 外部配置 + 環境 | 未套用 `supabase db push`、未經 PostgREST/Auth/Storage HTTP API 驗證                                                                                              | 建 Supabase project；`supabase link` / `supabase db push`；Auth URL 設定；跑一次真實 copy/RPC E2E                                      |
| A3  | **本機 `supabase start` 無法完成**               | 環境網路        | 拉取 `supabase/postgres:17.12.0.012` 等映像時 Docker TLS `bad record MAC`，重試 12 次仍失敗                                                                       | 換網路/修 Docker registry 後 `pnpm db:start && pnpm db:reset`；或直接用 CI 的 postgres:16 bootstrap 流程                               |
| A4  | **DB/RLS 驗證使用 postgres:16 + 平台 bootstrap** | 驗證範圍        | 驗證了真實 PostgreSQL SQL/RLS/trigger/RPC，但 `auth.users` 為最小介面、`storage.objects` 少了最新版本欄位/多版本索引；未驗證 Storage API 的 MIME/size 拒絕與 CORS | 在真實 Supabase 上重跑 `tests/database`（需把測試的 auth.users insert 與 storage.objects 欄位對齊平台；或加 Supabase 專用 test setup） |
| A5  | **`gh` CLI 憑證失效、工作目錄起初不是 git repo** | 環境            | 無法自動建立 remote/Secrets/Pages                                                                                                                                 | 用戶登入 `gh auth login` 並提供 repo                                                                                                   |
| A6  | **無 Repository Secrets**                        | 外部配置        | deploy `build` job 會以 `Require browser-safe Supabase deployment secrets` 失敗（設計如此）                                                                       | 設定 `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`、可選 `VITE_GOOGLE_MAPS_API_KEY`、`SUPABASE_DB_URL`                                 |

## B. 功能尚未完成（Stage 2+）

| #   | 限制                                          | 影響                                                                                                                                                                                                                      | 建議                                                                                                                                                               |
| --- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| B1  | **圖片核准 / 刪除的可信伺服器端編排器未實作** | `review_contribution` 對 ADD_IMAGE 只接受「公開副本已存在」的兩階段契約；沒有 Edge Function 呼叫 Storage API `.copy()`/`.remove()`，因此端到端圖片核准目前不能在 hosted Supabase 直接完成（RPC 會回 `STORAGE_NOT_READY`） | Stage 2 建立 `supabase/functions/review-contribution` 或受保護後端：JWT 驗證 → Storage API copy → RPC → 失敗補償 / 成功清理；以真實 Supabase integration test 驗證 |
| B2  | **圖片上載 UI 未實作**                        | 投稿頁 `ADD_IMAGE` 選項停用；沒有檔案選取、EXIF/尺寸/SHA-256 計算、進度、壓縮/縮圖                                                                                                                                        | Stage 2 實作上載佇列（先建 contribution → 上載 pending → 登記 metadata → 輪詢審核）                                                                                |
| B3  | **審核工作台 / 管理員介面未實作**             | 目前只能以 SQL/PostgREST 呼叫 `review_contribution`、`admin_set_user_role`、`admin_delete_bookstore_image`；沒有佇列、篩選、預覽 diff、批量操作                                                                           | Stage 2 建 `/moderation`（MODERATOR/ADMIN guard）、待審列表、payload 對照、圖片預覽（signed URL）、核准/退回/需修訂表單                                            |
| B4  | **Google Maps Embed 未以真實 API key 驗證**   | 詳情頁在無 `VITE_GOOGLE_MAPS_API_KEY` 時顯示真實 Google Maps 連結與說明；有 key 的 iframe 路徑未在瀏覽器實測                                                                                                              | 申請 Embed API key、限制 HTTP referrer、在 staging 驗證地址/place_id fallback                                                                                      |
| B5  | **Leaflet 地圖未做真實瀏覽器 E2E / 視覺回歸** | 單元測試把 AtlasMap stub 掉；OSM 瓦片政策、標記叢集、鍵盤操作、mobile 手勢未在瀏覽器自動化                                                                                                                                | Stage 2 加 Playwright（home map、popup、鍵盤、mobile viewport、Pages subpath）                                                                                     |
| B6  | **流動版面只做 jsdom 互動測試**               | Tailwind 響應式 class 已實作，mobile menu 可操作；沒有 CSS layout/overflow/截圖驗證                                                                                                                                       | 用 Playwright 在 375px/768px/1440px 截圖與可訪問性檢查                                                                                                             |
| B7  | **英文介面只有 shell 字典**                   | 所有頁面文案仍為 zh-HK；`en` 只有 nav/footer/common 27 個 key                                                                                                                                                             | 把頁面文案抽成 namespace dictionaries，加 locale 切換與 `<html lang>` 更新                                                                                         |
| B8  | **Auth 功能不完整**                           | 無密碼重設、電郵變更、刪除帳戶、頭像上載、MFA 設定 UI；依賴 Supabase 電郵送達                                                                                                                                             | Stage 2 補帳戶頁與密碼重設流程；設定自訂 SMTP                                                                                                                      |
| B9  | **無審核通知**                                | 提交者不會收到 email；只能回站內「我的投稿」查看                                                                                                                                                                          | 用 DB webhook / Edge Function + Resend 等寄送通知；注意 secrets 管理                                                                                               |
| B10 | **無管理員批次刪除/合併重複書店工具**         | `POSSIBLE_DUPLICATE` 只警告；合併需人工以 SQL/匯入處理                                                                                                                                                                    | Stage 2 建 merge/redirect slug 流程，保留舊 slug 導向                                                                                                              |
| B11 | **正式資料仍為空**                            | 倉庫快照 0 筆、示範資料不存在；首頁地圖只有香港、名錄空白提示                                                                                                                                                             | 以真實查證資料經審核或受控匯入建立第一批正式書店，再 export 更新 `data/snapshots/bookstores.json`                                                                  |
| B12 | **沒有自動快照同步**                          | DB 審核通過後不會自動更新 `data/snapshots/bookstores.json`                                                                                                                                                                | 可加 scheduled/manual workflow：export → 開 PR（需 DB secret 與 commit 權限）                                                                                      |

## C. 資料工具限制

| #   | 限制                                                           | 影響                                                                                 | 備註                                                          |
| --- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| C1  | 匯入只覆蓋 bookstores + locations + categories + opening_hours | `images`/`sources` 不會由批次匯入變更                                                | 圖片與來源由 Supabase RPC/審核管理；快照只作證據              |
| C2  | 衝突偵測只看父書店 version 與 updated_at（毫秒）               | 若有人繞過 trigger 直接改 DB 或改子表時停用 suppression，可能偵測不到                | 正常 RPC/管理員操作都會 bump；DB owner 手動繞過屬 break-glass |
| C3  | 批次更新會刪除再重建子資料列                                   | 被 `contributions.target_location_id` RESTRICT 引用的 location 會令整個批次 rollback | 屬安全失敗；需先處理相關 contribution 或改為只更新欄位        |
| C4  | CSV 的 `opening_hours` 是 JSON cell                            | 不是正規化 CSV 欄位；Excel 使用者需小心引號                                          | 文件已提供映射規則與完整範例；JSON 批次更適合複雜資料         |
| C5  | 大型批次一次載入記憶體、單一交易                               | 極大檔案可能佔記憶體/長交易                                                          | 建議每批 < 數千筆；未來可串流 CSV 或分批                      |
| C6  | 無 dry-run SQL 或差異視覺化                                    | Preview 只列 create/update 與 conflicts/warnings，不列每欄 diff                      | Stage 2 可加 `--diff` 輸出                                    |
| C7  | 匯入直接連 PostgreSQL，不經 Supabase RPC                       | 需要 DB 密碼，CI/local 才能執行                                                      | 只適合受控維護者；DB URL 必須視為最高敏感 secret              |
| C8  | 無 `data/imports` 自動執行 workflow on merge                   | 合併 PR 不會自動改 DB（刻意安全）                                                    | 由手動 dispatch 執行                                          |

## D. 安全 / 運維限制

| #   | 限制                                                              | 說明                                                                                                                                    |
| --- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | 沒有 CAPTCHA / 應用層 rate limiting                               | 依賴 Supabase Auth rate limit；Stage 2 可在 Edge Function 或前端加 Turnstile（需 secret）                                               |
| D2  | 沒有 MFA 強制                                                     | ADMIN 帳戶建議在 Supabase 啟用 MFA；應用未強制                                                                                          |
| D3  | `bookstore_images_update_admin` 直接 UPDATE policy 是 break-glass | 可能造成 metadata 與 Storage 物件不同步；正式流程應只經 RPC/編排器。可在未來以更嚴格 policy/撤銷直接 UPDATE 取代                        |
| D4  | 審計非 WORM/防篡改簽章                                            | 只有 DB owner 可改；沒有 hash chain/外部 immutable log                                                                                  |
| D5  | 未執行雲端備份還原演練                                            | 備份設計見 IMAGE_STORAGE_POLICY.md；需在 staging 驗證                                                                                   |
| D6  | `auth.users` 自動 profile trigger 在 hosted Supabase 未實測       | 與本地 bootstrap 的 `raw_user_meta_data` 欄位相同，但 Supabase Auth 建立使用者流程（email confirm、OAuth metadata）需在真實環境驗證     |
| D7  | 無 CSP / security headers 設定                                    | GitHub Pages 靜態站無法自訂 response headers；可用 meta CSP（Leaflet/OSM/Google Maps/Supabase domains 需 allow-list）或 Cloudflare 前置 |
| D8  | 只有 anon key 在瀏覽器；金鑰輪換流程未自動化                      | Supabase key 輪換需同步更新 GitHub Secrets 並重新部署                                                                                   |

## E. 文件 / 介面小差異

- 規格建議 `supabase/config.toml`；Supabase CLI 3.8.0 已改用 `supabase/config.jsonc`，本專案使用官方新格式。
- 規格權限表「管理員可審核」；本專案把審核開放給 `MODERATOR` 與 `ADMIN`，直接正式表寫入/角色管理/刪圖只限 `ADMIN`（見 SECURITY_AND_RLS.md 說明）。
- 規格沒有指定行政區清單；本專案使用香港官方 18 區，未包含不存在的 `TIN_SHUI_WAI`。
- 圖片審核的兩階段 Storage 合約（B1）是比規格文字更嚴謹的實作，但也意味 hosted 圖片全流程需等 Stage 2 編排器才可運作。
