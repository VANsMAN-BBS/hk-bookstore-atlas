# Stage 1 Handover

- **交付狀態**：`PASS_WITH_REVIEW`
- **交接對象**：Stage 2 開發者 / 專案維護者
- **先讀**：[STAGE1_EXECUTIVE_SUMMARY.md](STAGE1_EXECUTIVE_SUMMARY.md)、[TEST_REPORT.md](TEST_REPORT.md)、[KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)、[FINAL_REPORT.md](FINAL_REPORT.md)

## 1. 接手時倉庫的實際狀態

- 完整 pnpm monorepo；`pnpm install --frozen-lockfile` 可重現。
- 7 個 SQL migration 在真實 PostgreSQL 16 全部套用成功；32 個真 DB schema/RLS/moderation/storage 測試通過。
- `data-tools` 21 個單元 + 5 個真實 DB 整合測試通過；手動 CLI preview→execute→export→CSV preview 流程已驗證。
- 前端 41 個 jsdom 測試通過；`pnpm build` 成功，Pages 產物（base `/hk-bookstore-atlas/`、`404.html`、`.nojekyll`）本地驗證通過。
- 正式快照 `data/snapshots/bookstores.json` 是**刻意空**的基線；沒有任何虛構書店被視為正式資料。
- 無 git remote、無 GitHub Secrets、無 Supabase 雲端專案；遠端部署未發生。
- 本地 Docker registry TLS 問題令 Supabase CLI 完整堆疊未能啟動；本地/CI 以 `postgres:16` + `tests/database/supabase-bootstrap.sql` 驗證。

## 2. 你接手後應先做的 6 件事（需要外部權限）

1. **建立 GitHub repository**，初始化 git（若尚未），push `main`。
2. **建立 Supabase project**（建議 staging + production 各一）：
   - `pnpm dlx supabase@3.8.0 link --project-ref <ref>`
   - `pnpm dlx supabase@3.8.0 db push`（套用 7 個 migration；確認 categories 13 筆、buckets 2 個、RLS 啟用）
   - 在 Dashboard 確認 Storage buckets 的 public / size / MIME 與 migration 一致（`bookstore-pending` private、`bookstore-public` public、5 MiB、四種 MIME）
   - Auth → URL Configuration：Site URL 設 Pages URL；Redirect URLs 加 `https://<owner>.github.io/<repo>/**`（本地加 `http://localhost:5173/**`）
3. **建立第一個 ADMIN**：
   - 先在應用 `/register` 註冊帳戶（或 Supabase Dashboard 建 user），再在 SQL Editor 以 trusted owner 執行：
     `update public.profiles set role='ADMIN' where id='<auth user uuid>';`
     （owner session 可直接改；或由既有 ADMIN 呼叫 `select * from public.admin_set_user_role('<uuid>','ADMIN');`）
4. **設定 GitHub Secrets**：`VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`、`VITE_GOOGLE_MAPS_API_KEY`（可選）、`SUPABASE_DB_URL`（只給 data import）。
5. **啟用 Pages**：Settings → Pages → Source = GitHub Actions；push `main` 觸發 `Deploy GitHub Pages`，確認 verify/database/build/deploy 全綠。
6. **在真實 Supabase 重跑/補測試**：
   - 以 staging `DATABASE_URL` 執行 `pnpm data:export -- --out /tmp/staging-export.json`，確認 schema/編排正常。
   - 以真實 Auth 帳號驗證 register → login → contribute → review（可先用 SQL `select * from public.review_contribution(...)`）。
   - 為 Storage API 編排器（見下）加真實 integration test。

## 3. Stage 2 優先工作（建議順序）

### P0 — 令圖片全流程在 hosted Supabase 真正可用

1. 建立可信伺服器端編排器（Edge Function `review-contribution` 或等價受保護後端）：
   - 驗證呼叫者 JWT 與角色；ADD_IMAGE 核准流程：
     `Storage API copy(pending → public)` → 以呼叫者 JWT 呼叫 `review_contribution` → 失敗時刪除 public 副本（補償）→ 成功後刪除 pending 原檔（清理）。
   - `deleteImage` 流程：先取得/記錄 bucket+path → 呼叫 `admin_delete_bookstore_image` → Storage API remove（失敗重試）。
   - 不可把 service role key 放前端；不可用 SQL 直接改 `storage.objects` 當作搬移。
2. 上載 UI（`/contribute` ADD_IMAGE）：建 contribution → 上載至 pending 路徑 → 登記 metadata（EXIF 方向、寬高、SHA-256、MIME/size 前端預檢）→ 顯示待審。
3. 與真實 Supabase Storage API 跑 integration/E2E：`.copy()`、`.remove()`、RLS 路徑拒絕、MIME/size 拒絕、public URL 可讀。

### P1 — 審核工作台與社區體驗

- `/moderation` 佇列（PENDING / IN_REVIEW / NEEDS_REVISION）、認領、payload diff 預覽、核准/退回/需修訂表單、圖片 signed URL 預覽（moderator 可讀 pending 路徑）。
- 投稿者通知（email/webhook）、密碼重設、帳戶頁。
- Playwright E2E：首頁地圖、名錄搜尋、詳情 Google Maps（有/無 key）、流動選單、表單、Pages subpath 深層連結刷新。
- 真正載入首批經人工查證的香港書店，經 moderation 或受控匯入進入 Supabase；再 export 更新 `data/snapshots/bookstores.json`。

### P2 — 國際化、運維、資料品質

- 抽取全部頁面文案至 zh-HK / en 字典並加語言切換；<html lang> 同步。
- 定期快照 PR workflow（export → PR）、備份還原演練、Storage 孤兒清理排程。
- 重複書店合併工具（保留舊 slug redirect）、管理員批次操作。
- CAPTCHA/rate limit、CSP/security headers、audit 外部備份。
- 若需要：把 `bookstore_images_update_admin` 直接 UPDATE 權限收緊為只經 RPC/編排器。

## 4. 關鍵實作提示（避免踩坑）

1. **RPC 呼叫方式**：PostgREST 正常用 `supabase.rpc('review_contribution', ...)` 或 SQL `select * from public.review_contribution(...)`。**不要** 在 SQL select list 寫 `select (public.review_contribution(...)).*`：PostgreSQL 可能對複合回傳 volatile 函式求值多次，第一次成功改狀態、第二次即報 `already final`。此坑在測試中實際遇過，已在 `tests/database/moderation.test.ts` 加註解。
2. **Storage 路徑**：`storage.foldername(name)` 不含檔名；pending 三段路徑 → array length **2**。`bookstore-pending` 上載 policy 依賴此語意。
3. **不要直接 UPDATE `storage.objects` 搬檔**：Supabase Storage 後端 key 是 `tenant/bucket/name`；只改 DB 會令檔案失聯。DB RPC 只驗證公開副本存在（`STORAGE_NOT_READY`）。
4. **版號與匯入衝突**：`bookstores.version/updated_at` 會被子表（locations/categories/opening_hours）trigger 提升。新增 child 後再 export 才拿到正確 pin；`apply_new_bookstore`、`apply_update_bookstore`、import apply 以 GUC `app.suppress_bookstore_touch='on'` 防止同一操作重複 bump。改動這些函式時務必跑 `test:db` 與 `test:data:integration`（尤其 stale 與 atomic rollback 測試）。
5. **`updated_at` 精度**：DB timestamptz 為 microseconds，快照/plan 用 JS ISO milliseconds；import 的 UPDATE WHERE 用 `date_trunc('milliseconds', updated_at) = $13::timestamptz`。若改精度處理，請同步 `getCurrentBookstores`、`normalizeTimestamp`、`applyUpdate` 與測試。
6. **RLS 與 GRANT 是雙層**：新增表/函式時要同時：
   - `ALTER TABLE ... ENABLE ROW LEVEL SECURITY`、policy、明確 GRANT/REVOKE。
   - 函式 `SECURITY DEFINER SET search_path=''`、schema-qualified、`REVOKE ALL ... FROM public, anon, authenticated` 後只授權必要 role。
   - 為新表加 audit trigger（如屬正式資料）與測試。
7. **profiles.role 變更**：只經 `admin_set_user_role()`（或 owner）；`protect_profile_role` trigger 用 GUC `app.role_change_authorized='on'` 短暫放行；不要給 authenticated `UPDATE(role)` column grant。
8. **貢獻不可變**：`payload`、`submitted_by`、type、targets（除 NEW_BOOKSTORE 核准時系統設定 target_bookstore_id）由 `guard_contribution` 禁止修改；修訂＝新投稿。
9. **新類別/行政區**：需同時改 SQL enum + migration、`packages/shared` 常數、`data/dictionaries/*.json`、JSON Schema enum、`@hkb/database` 型別；`validation.test.ts` 會檢查字典 vs shared（SQL enum 需自行同步測試或加 pg 查詢）。
10. **pnpm 12**：build script 白名單在 `pnpm-workspace.yaml` 的 `allowBuilds`；lockfile 必須提交；CI 用 `--frozen-lockfile`。
11. **Pages base**：新增前端資產時用 `appPath()` 或 Vite `BASE_URL`；不要硬編碼 `/`。`pnpm build && pnpm verify:pages` 會檢查 `index.html` 資產前綴與 404 fallback（注意 dynamic import 的 chunk 由 Vite 自動加 base；verify 只直接檢查 index.html 內的 URL）。
12. **Supabase config**：CLI 3.8 用 `config.jsonc`；`seed.sql` 在 `supabase/seed/seed.sql`（已在 config 設定）。新增 seed 資料時切勿放入虛構書店。

## 5. 測試/驗證指令速查

```bash
# 無 DB 的快速檢查
pnpm typecheck && pnpm lint && pnpm format:check && pnpm validate:data
pnpm test                                   # unit 27 + web 41

# 真實 DB（本機/CI 已驗證的 postgres:16 + bootstrap 路徑）
pnpm db:test:start
pnpm db:test:reset
pnpm test:integration                       # db 32 + data integration 5
pnpm db:test:stop

# 建置與 Pages 產物
pnpm build && pnpm verify:pages

# Supabase CLI 路徑（網路正常時）
pnpm db:start && pnpm db:reset
TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres pnpm test:db
```

## 6. 驗收清單（A–L）

| 項目                 | 狀態             | 備註                                                                                          |
| -------------------- | ---------------- | --------------------------------------------------------------------------------------------- |
| A 工程初始化         | PASS             | monorepo、strict TS、ESLint、Prettier、pnpm workspace、env 模板、鎖定版本/lockfile、gitignore |
| B 前端安裝/建置      | PASS             | frozen install 成功；`pnpm build` 與 `verify:pages` 成功                                      |
| C Migration 真實執行 | PASS             | 7 migrations 在真實 PostgreSQL 16 執行成功；未在託管 Supabase/CLI stack 執行（見限制）        |
| D 核心表/外鍵        | PASS             | 10 表、PK/FK/unique/check/partial indexes；schema tests                                       |
| E RLS 權限測試       | PASS             | 32 個真 DB tests；匿名/會員/審核員/管理員矩陣                                                 |
| F 圖片私有/公開策略  | PASS             | buckets/RLS/兩階段契約/狀態不變量已測試；編排器待 Stage 2                                     |
| G JSON Schema 驗證   | PASS             | Ajv 2020-12 + semantic + content hash；snapshot/import 都驗證                                 |
| H CSV/JSON 工具      | PASS             | unit + integration + manual CLI                                                               |
| I GitHub Actions     | PASS_WITH_REVIEW | YAML/secret 自動測試、本地 build/verify；無遠端 runner 執行                                   |
| J 文件與實作一致     | PASS             | 12 文件 + 最終報告，以實際代碼/測試為準                                                       |
| K 無敏感密鑰         | PASS             | secret hygiene 測試、build 掃描、`.env.example` 空值                                          |
| L 無虛構測試結果     | PASS             | 所有通過數字來自真實執行；未執行項目全部列出                                                  |

## 7. 交接完成定義

Stage 2 開始前，建議維護者確認：

- [ ] GitHub Actions `CI` 在首個 PR 全綠（quality + database jobs）
- [ ] `Deploy GitHub Pages` 在 main 全綠，Pages URL 可開；深層連結 refresh 正常
- [ ] Supabase staging 已套 migration，RLS 以真實 PostgREST/Auth 抽樣驗證
- [ ] 第一個 ADMIN 已設定，MFA 已啟用
- [ ] Edge Function 編排器上線前，`ADD_IMAGE` UI 保持停用，避免送出無法核准的圖片投稿
- [ ] 正式快照 `data/snapshots/bookstores.json` 在首批真實審核資料匯出前保持空或只含已查證資料
