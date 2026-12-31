# Security and Row Level Security

## 1. 身分與角色模型

| 專案角色    | Supabase 實作                                        | 說明                                                                                         |
| ----------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `ANONYMOUS` | PostgreSQL role `anon`（未登入）                     | 只可讀公開目錄與公開圖片；無任何寫入 grant                                                   |
| `MEMBER`    | `authenticated` + `profiles.role = 'MEMBER'`（預設） | 可提交/讀取自己的投稿；可登記自己待審圖片 metadata 與上載至自己的 pending 路徑；不可改正式表 |
| `MODERATOR` | `authenticated` + `profiles.role = 'MODERATOR'`      | 可讀全部投稿/審計/來源、認領及審核（**不可審自己的**）；不可直接改正式表、不可改角色         |
| `ADMIN`     | `authenticated` + `profiles.role = 'ADMIN'`          | MODERATOR 全部權限 + 直接維護正式表、管理角色、刪除圖片（RPC）                               |

> 規格權限表以「管理員」表示審核/維護角色。本實作把日常審核開放給 `MODERATOR` 與 `ADMIN`（兩者皆不可審核自己的投稿），而正式表的直接寫入、角色管理、圖片刪除只限 `ADMIN`。此細分符合角色清單中有 MODERATOR 的設計，並降低日常審核需要共用 ADMIN 的風險。

角色儲存於 `public.profiles.role`，由 `current_app_role()`（SECURITY DEFINER, `STABLE`, `SET search_path=''`）讀取 `auth.uid()` 對應角色。`auth.uid()` 來自 JWT `sub`。

## 2. 權限矩陣（實際 RLS / GRANT）

| 操作                                                                                                       | ANONYMOUS | MEMBER                                            | MODERATOR                | ADMIN                                       |
| ---------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------- | ------------------------ | ------------------------------------------- |
| 讀 bookstores / locations / categories / bookstore_categories / opening_hours                              | ✅        | ✅                                                | ✅                       | ✅                                          |
| 讀已核准＋版權合格＋公開的 `bookstore_images` / 公開 Bucket 物件                                           | ✅        | ✅                                                | ✅                       | ✅                                          |
| 讀自己的 profiles、更新自己的 display_name/avatar_url                                                      | ❌        | ✅（僅自己）                                      | ✅（僅自己）             | ✅（僅自己）                                |
| 讀所有 profiles                                                                                            | ❌        | ❌                                                | ✅                       | ✅                                          |
| 提交 contributions（只可自己、只可 PENDING）                                                               | ❌        | ✅                                                | ✅                       | ✅                                          |
| 讀 contributions                                                                                           | ❌        | 只有自己                                          | 全部                     | 全部                                        |
| 更新/刪除 contributions（直接 SQL）                                                                        | ❌        | ❌                                                | ❌                       | ❌（只可經 RPC）                            |
| 直接 INSERT/UPDATE/DELETE 正式表（bookstores、locations、categories、bookstore_categories、opening_hours） | ❌        | ❌（RLS 拒絕 / 0 rows）                           | ❌（RLS 拒絕 / 0 rows）  | ✅                                          |
| 直接寫 categories                                                                                          | ❌        | ❌                                                | ❌                       | ✅                                          |
| INSERT/UPDATE/DELETE data_sources                                                                          | ❌        | ❌                                                | 可讀，不可寫（RLS 拒絕） | ✅（insert 需 created_by=auth.uid()）       |
| 讀 audit_logs                                                                                              | ❌        | ❌（有 grant 但 policy 過濾 → 0 rows）            | ✅                       | ✅                                          |
| 寫 audit_logs（直接）                                                                                      | ❌        | ❌                                                | ❌                       | ❌（只由 trigger 寫）                       |
| 登記 pending 圖片 metadata（自己、ADD_IMAGE、pending path）                                                | ❌        | ✅                                                | ✅                       | ✅                                          |
| 看自己的 pending 圖片 metadata                                                                             | ❌        | ✅                                                | ✅（看全部）             | ✅（看全部）                                |
| 更新圖片 metadata（直接 SQL）                                                                              | ❌        | ❌（RLS → 0 rows）                                | ❌（RLS → 0 rows）       | ✅（break-glass；正式流程用 RPC）           |
| 刪除自己的 PENDING/REJECTED 圖片 metadata                                                                  | ❌        | ✅                                                | ✅                       | ✅                                          |
| 刪除正式/已核准圖片                                                                                        | ❌        | ❌                                                | ❌                       | ✅（建議經 `admin_delete_bookstore_image`） |
| 上載/刪除自己的 pending Storage 物件                                                                       | ❌        | ✅（須符合路徑與開放中的 ADD_IMAGE contribution） | ✅（僅自己）             | ✅（僅自己）                                |
| 讀 pending Storage 物件                                                                                    | ❌        | 只有自己                                          | 全部                     | 全部                                        |
| 寫入 public Bucket / 更新任何 Bucket 物件                                                                  | ❌        | ❌                                                | ❌                       | ❌（RPC / service role 例外）               |
| 呼叫 `review_contribution`                                                                                 | ❌        | ❌ FORBIDDEN                                      | ✅（非自己投稿）         | ✅（非自己投稿）                            |
| 呼叫 `admin_set_user_role`                                                                                 | ❌        | ❌ FORBIDDEN                                      | ❌ FORBIDDEN             | ✅（不可降級最後 ADMIN）                    |
| 呼叫 `admin_delete_bookstore_image`                                                                        | ❌        | ❌ FORBIDDEN                                      | ❌ FORBIDDEN             | ✅                                          |

## 3. RLS Policies（`20261231000600_rls_grants.sql`）

所有 10 張 public 表均 `ENABLE ROW LEVEL SECURITY`（由測試查 `pg_class.relrowsecurity` 驗證），`storage.objects` 亦啟用。

| 表                                                                                   | Policy                                                | Command / Role                     | 條件摘要                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| profiles                                                                             | `profiles_select_own_or_staff`                        | SELECT authenticated               | `id = auth.uid() OR is_moderator_or_admin()`                                                                                                                                                     |
|                                                                                      | `profiles_update_own`                                 | UPDATE authenticated               | USING/CHECK `id = auth.uid()`；再受 column GRANT 限制                                                                                                                                            |
| bookstores / bookstore_locations / categories / bookstore_categories / opening_hours | `*_select_public`                                     | SELECT anon, authenticated         | `true`（正式目錄全公開）                                                                                                                                                                         |
|                                                                                      | `*_admin_insert/update/delete`                        | INSERT/UPDATE/DELETE authenticated | `is_admin()`（USING + WITH CHECK）                                                                                                                                                               |
| bookstore_images                                                                     | `bookstore_images_select_public`                      | SELECT anon, authenticated         | `is_public AND review_status='APPROVED' AND copyright_status IN (AUTHORIZED,PUBLIC_DOMAIN,LICENSED) AND storage_bucket='bookstore-public'`                                                       |
|                                                                                      | `bookstore_images_select_own`                         | SELECT authenticated               | `uploaded_by = auth.uid()`                                                                                                                                                                       |
|                                                                                      | `bookstore_images_select_staff`                       | SELECT authenticated               | `is_moderator_or_admin()`                                                                                                                                                                        |
|                                                                                      | `bookstore_images_insert_member_pending`              | INSERT authenticated               | `uploaded_by=auth.uid()`、pending bucket/path `{uid}/{contribution_id}/...`、PENDING/PENDING、非公開、非封面、`contribution_id` 為自己的 ADD_IMAGE 且 target=此書店且狀態 PENDING/NEEDS_REVISION |
|                                                                                      | `bookstore_images_insert_admin`                       | INSERT authenticated               | `is_admin() AND uploaded_by=auth.uid()`（仍受 table CHECK）                                                                                                                                      |
|                                                                                      | `bookstore_images_delete_own_pending`                 | DELETE authenticated               | 自己、pending bucket、非公開、PENDING/REJECTED                                                                                                                                                   |
|                                                                                      | `bookstore_images_update_admin`                       | UPDATE authenticated               | `is_admin()`                                                                                                                                                                                     |
|                                                                                      | `bookstore_images_delete_admin`                       | DELETE authenticated               | `is_admin()`                                                                                                                                                                                     |
| contributions                                                                        | `contributions_insert_own`                            | INSERT authenticated               | `submitted_by=auth.uid() AND status='PENDING' AND reviewer_id IS NULL AND reviewed_at IS NULL`                                                                                                   |
|                                                                                      | `contributions_select_own`                            | SELECT authenticated               | `submitted_by=auth.uid()`                                                                                                                                                                        |
|                                                                                      | `contributions_select_staff`                          | SELECT authenticated               | `is_moderator_or_admin()`                                                                                                                                                                        |
| data_sources                                                                         | `data_sources_select_staff`                           | SELECT authenticated               | `is_moderator_or_admin()`                                                                                                                                                                        |
|                                                                                      | `data_sources_admin_insert`                           | INSERT authenticated               | `is_admin() AND created_by=auth.uid()`                                                                                                                                                           |
|                                                                                      | `data_sources_admin_update`                           | UPDATE authenticated               | `is_admin()`                                                                                                                                                                                     |
|                                                                                      | `data_sources_admin_delete`                           | DELETE authenticated               | `is_admin()`                                                                                                                                                                                     |
| audit_logs                                                                           | `audit_logs_select_staff`                             | SELECT authenticated               | `is_moderator_or_admin()`                                                                                                                                                                        |
| storage.objects                                                                      | 見 [IMAGE_STORAGE_POLICY.md](IMAGE_STORAGE_POLICY.md) |                                    |                                                                                                                                                                                                  |

RLS 是 permissive policy 的 OR 組合；前端 service 仍會在 `bookstoreMapper` 再過濾只輸出公開圖片，避免 staff/上載者同時符合 public + private policy 時把私有 metadata 帶到公開卡片。

## 4. GRANT 作為第二道防線

- `20261231000600_rls_grants.sql` 先 `REVOKE ALL` 於 10 張表及 `audit_logs_id_seq`，再逐項授予：
  - `anon`：SELECT bookstores、bookstore_locations、categories、bookstore_categories、opening_hours、bookstore_images。
  - `authenticated`：上述 + SELECT profiles、data_sources、contributions、audit_logs。
  - `profiles` 只 `GRANT UPDATE (display_name, avatar_url)`；`role`、`id`、時間戳沒有 column UPDATE 權限。
  - `contributions`：只 SELECT、INSERT；**沒有 UPDATE/DELETE grant**。
  - `bookstore_images`：SELECT、INSERT、UPDATE、DELETE（RLS 嚴格限制）。
  - 正式目錄表（bookstores 等）：INSERT/UPDATE/DELETE grant 給 authenticated，由 `is_admin()` RLS 把關。
  - `audit_logs`：只有 SELECT grant；寫入只經 SECURITY DEFINER trigger。
- Schema hardening：`REVOKE CREATE ON SCHEMA public FROM public, anon, authenticated`；`private` schema 及所有 private helper 對 public/anon/authenticated 全面撤銷。
- Function 權限：helper 函式授權 anon/authenticated 執行（RLS 需要）；三個公開 RPC 只授權 authenticated，anon 無；trigger 函式全部撤銷 direct execute。

## 5. SECURITY DEFINER 函式安全

所有 DEFINER 函式（含 private helper）皆 `SET search_path = ''`，物件全部 schema-qualified，函式 owner 為 migration 執行者（Supabase `postgres`，具 bypass RLS 及正式表寫入能力）：

| 函式                           | 安全檢查                                                                                                                                                                                                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `review_contribution`          | `auth.uid()` 非空且 `is_moderator_or_admin()`；不可 `submitted_by = auth.uid()`；狀態機限制；交易內完成所有寫入；`app.current_contribution_id` 只用於審計關聯                                                                                                       |
| `admin_set_user_role`          | `is_admin()`；目標存在；不可降級最後 ADMIN；GUC `app.role_change_authorized='on'` 短暫允許 profile role 變更；最後清空 GUC                                                                                                                                          |
| `admin_delete_bookstore_image` | `is_admin()`；只刪 metadata 並由 audit trigger 留痕；實體 Storage 物件由可信編排器在 RPC 成功後經 Storage API 刪除（RPC 不改 `storage.objects`）                                                                                                                    |
| `apply_update_bookstore`       | 僅由 review RPC 呼叫；檢查 `expected_version`；只更新白名單欄位                                                                                                                                                                                                     |
| `apply_add_image`              | 僅由 review RPC 呼叫；必須 copyright ∈ 三種可公開狀態、metadata 為 PENDING 且非公開、pending 物件存在，且公開副本（由編排器經 Storage API 建立）已存在於 `bookstore-public/{bookstore_id}/{image_id}/{filename}`；只更新 `bookstore_images`，不改 `storage.objects` |
| `audit_row_change`             | 僅 trigger 呼叫；所有錯誤安全降級為 null actor/contribution                                                                                                                                                                                                         |
| `handle_new_user`              | 僅 auth.users trigger 呼叫；只 insert profiles（不含角色提升）                                                                                                                                                                                                      |

`private` helper 函式在 `20261231000400_functions.sql` 結尾 `REVOKE ALL ... FROM public, anon, authenticated`，PostgREST 亦不暴露 `private` schema。

## 6. 關鍵攻擊面與對應控制

| 威脅                                         | 控制                                                                                                                                                          | 測試                                                        |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 匿名者提交資料                               | contributions 無 anon INSERT grant；RLS 無 anon insert policy                                                                                                 | `security.test.ts`                                          |
| MEMBER 偽造 `submitted_by` / 直接 APPROVED   | RLS WITH CHECK + `contributions_guard` trigger + status CHECK                                                                                                 | `security.test.ts`                                          |
| MEMBER 直接改正式書店                        | 正式表 admin-only policy；UPDATE 對 member 回傳 0 rows、INSERT 拋 RLS error                                                                                   | `security.test.ts`                                          |
| 自我審核 / 審核員濫權                        | `submitted_by != auth.uid()`；MEMBER 不可呼叫 RPC；MODERATOR 不可改角色/刪圖                                                                                  | `moderation.test.ts`、`security.test.ts`                    |
| MEMBER 自行升級角色                          | column-level GRANT 不含 role；RLS 只允許自己列；`protect_profile_role` trigger；只有 `admin_set_user_role`                                                    | `security.test.ts`                                          |
| 讀取他人私有投稿                             | `contributions_select_own` + staff policy；anon 無 grant                                                                                                      | `security.test.ts`                                          |
| 讀取他人 pending 圖片/metadata               | RLS own/staff；前端 mapper 再過濾                                                                                                                             | `storage.test.ts`、`bookstoreMapper.test.ts`                |
| 未審核圖片進入 public 或被公開讀取           | 分離 Bucket；public Bucket 無 client INSERT policy；pending Bucket 無 anon SELECT；metadata CHECK 綁定 is_public 與 review/copyright/bucket                   | `storage.test.ts`、`moderation.test.ts`                     |
| 上載非圖片/超大檔案/惡意檔名                 | Bucket file_size_limit=5 MiB、allowed_mime_types 四種；Storage policy 檢查 2 段 folder + 安全檔名 regex + 允許副檔名；metadata CHECK mime/size/extension/path | `storage.test.ts`、`schema.test.ts`                         |
| 上載到他人目錄                               | Storage INSERT policy 要求 folder[1]=auth.uid() 且 folder[2] 是自己的開放 ADD_IMAGE contribution                                                              | `storage.test.ts`                                           |
| 審核只成功一半（貢獻 APPROVED 但正式表失敗） | 單一 PostgreSQL 函式交易；任何例外 rollback                                                                                                                   | `moderation.test.ts` 重複 slug/壞座標/缺版權/copyright 測試 |
| 角色被直接 SQL 改動                          | trigger + column grant；owner session 除外                                                                                                                    | `security.test.ts`                                          |
| 刪除歷史資料                                 | contributions 無 DELETE grant；FK RESTRICT；書店結業用 status                                                                                                 | `schema.test.ts`、`security.test.ts`                        |
| 審計被篡改                                   | audit_logs 無 client write grant；只讀 staff；trigger 以 DEFINER 寫入                                                                                         | `security.test.ts`                                          |
| 前端洩漏 Service Role                        | 只讀 `VITE_SUPABASE_*` public env；build 掃描 service-role 字樣；workflow 只傳 anon key                                                                       | `workflows.test.ts`、`verify:pages`                         |

## 7. 已知限制 / 待加強

- **未在真實 Supabase Auth/Storage HTTP 堆疊上跑 end-to-end**：本地用 PostgreSQL role + `request.jwt.claims` 模擬 PostgREST 上下文（與 Supabase 相同 RLS 機制），Auth token 簽發、Storage API 的 MIME/size 真正拒絕、CORS、rate limit 待接上真實 Supabase 後以 E2E 驗證。Bucket 設定（size/MIME）已寫入 DB，但 Storage API 層限制屬平台行為。
- `bookstore_images_update_admin` 允許 ADMIN 直接 UPDATE metadata（break-glass）；正式流程應使用 `review_contribution` 或 `admin_delete_bookstore_image`，避免 metadata 與 Storage 物件不同步。
- 審核 UI 尚未存在；所有審核需以 RPC（SQL/PostgREST）操作，待 Stage 2 建工作台。
- `profiles` 沒有讓 ADMIN 直接更新他人 profile 的 policy（角色以外資料由本人管理）；若需要停權，Stage 2 可加 `suspended` 狀態。
- 沒有 rate limiting / CAPTCHA；依賴 Supabase Auth rate limit 與後續在 RPC/API 層加保護。
- Email 通知、審核隊列分配（鎖定）只有 `IN_REVIEW` 認領與衝突檢查，沒有 UI/通知。

## 8. 驗證命令

```bash
pnpm db:test:start && pnpm db:test:reset
pnpm test:db
```

實際結果：schema 9、security 13、moderation 6、storage 4 = **32/32 passed**（詳見 [TEST_REPORT.md](TEST_REPORT.md)）。
