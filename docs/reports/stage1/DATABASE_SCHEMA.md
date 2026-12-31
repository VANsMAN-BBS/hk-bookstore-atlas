# Database Schema

- 資料庫：PostgreSQL（本機測試 PostgreSQL 16；Supabase 預設 PostgreSQL 17）
- Schema 真相來源：`supabase/migrations/`（依檔名排序執行）
- 所有業務表位於 `public`；內部 helper 位於 `private`；Supabase 平台 schema 為 `auth`、`storage`
- 所有時間戳為 `timestamptz`（UTC 儲存）；日期為 `date`（ISO `YYYY-MM-DD`）

## 1. Migration 清單

| 檔案                                | 內容                                                                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `20261231000100_domain_types.sql`   | `private` schema；11 個受控 enum                                                                                          |
| `20261231000200_core_tables.sql`    | 10 張表、PK/FK/UNIQUE/CHECK、部分唯一索引、效能索引、註解                                                                 |
| `20261231000300_reference_data.sql` | 13 個類別字典 seed（migration 自帶，不依賴 `seed.sql`）                                                                   |
| `20261231000400_functions.sql`      | 19 個函式（14 public + 5 private helper）                                                                                 |
| `20261231000500_triggers.sql`       | updated_at / version / auth provisioning / role guard / contribution guard / hours overlap / child touch / audit triggers |
| `20261231000600_rls_grants.sql`     | 全表 RLS policies、table/column/function GRANT 與 REVOKE                                                                  |
| `20261231000700_storage.sql`        | 兩個 Storage bucket、file_size_limit、MIME allow-list、`storage.objects` policies                                         |

`supabase/config.jsonc` 的 `db.seed.sql_paths` 指向 `./seed/seed.sql`；該檔只含 no-op，不虛構書店。

## 2. Enum 型別（11）

| Enum                  | 值                                                                                                                                                                                                                                                    |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app_role`            | `MEMBER`, `MODERATOR`, `ADMIN`（`ANONYMOUS` 由 Supabase `anon` role 表示，不存入 profiles）                                                                                                                                                           |
| `bookstore_status`    | `OPEN`, `TEMPORARILY_CLOSED`, `MOVED`, `PERMANENTLY_CLOSED`, `UNKNOWN`                                                                                                                                                                                |
| `hk_district`         | 18 區：`CENTRAL_AND_WESTERN`, `WAN_CHAI`, `EASTERN`, `SOUTHERN`, `YAU_TSIM_MONG`, `SHAM_SHUIPO`, `KOWLOON_CITY`, `WONG_TAI_SIN`, `KWUN_TONG`, `KWAI_TSING`, `TSUEN_WAN`, `TUEN_MUN`, `YUEN_LONG`, `NORTH`, `TAI_PO`, `SHA_TIN`, `SAI_KUNG`, `ISLANDS` |
| `category_code`       | 13 類：`GENERAL`, `INDEPENDENT`, `SECOND_HAND`, `FOREIGN_LANGUAGE`, `ACADEMIC`, `ART_DESIGN`, `PHOTOGRAPHY`, `CHILDREN`, `COMIC`, `RELIGIOUS`, `RARE_BOOKS`, `USED_COLLECTIBLES`, `ONLINE_WITH_PHYSICAL_STORE`                                        |
| `image_type`          | `EXTERIOR`, `INTERIOR`, `SHELVES`, `SIGNAGE`, `BOOK_COLLECTION`, `OTHER`                                                                                                                                                                              |
| `image_source_type`   | `USER_UPLOAD`, `ADMIN_UPLOAD`, `OFFICIAL_WEBSITE`, `SOCIAL_MEDIA`, `OTHER`                                                                                                                                                                            |
| `copyright_status`    | `PENDING`, `AUTHORIZED`, `PUBLIC_DOMAIN`, `LICENSED`, `REJECTED`, `UNKNOWN`                                                                                                                                                                           |
| `image_review_status` | `PENDING`, `APPROVED`, `REJECTED`                                                                                                                                                                                                                     |
| `contribution_type`   | `NEW_BOOKSTORE`, `UPDATE_BOOKSTORE`, `ADD_LOCATION`, `UPDATE_LOCATION`, `ADD_IMAGE`, `REPORT_ERROR`                                                                                                                                                   |
| `contribution_status` | `PENDING`, `IN_REVIEW`, `APPROVED`, `REJECTED`, `NEEDS_REVISION`                                                                                                                                                                                      |
| `data_source_type`    | `OFFICIAL_WEBSITE`, `SOCIAL_MEDIA`, `GOVERNMENT_REGISTRY`, `PUBLICATION`, `FIELD_VISIT`, `COMMUNITY_SUBMISSION`, `BULK_IMPORT`, `OTHER`                                                                                                               |

`ISLANDS` 是官方 18 區之一；專案**沒有** `TIN_SHUI_WAI` 這個不存在的區代碼（天水圍屬元朗區）。

## 3. 資料表

### 3.1 `profiles`

| 欄位                       | 型別 / 約束                                            |
| -------------------------- | ------------------------------------------------------ |
| `id`                       | UUID PK，`REFERENCES auth.users(id) ON DELETE CASCADE` |
| `display_name`             | TEXT NOT NULL，trim 後 1–80 字元                       |
| `avatar_url`               | TEXT NULL，只接受 `https://`                           |
| `role`                     | `app_role` NOT NULL DEFAULT `MEMBER`                   |
| `created_at`, `updated_at` | TIMESTAMPTZ NOT NULL DEFAULT now()                     |

- `auth.users` AFTER INSERT trigger `handle_new_user()` 自動建立 profile；`display_name` 取 `raw_user_meta_data.display_name` → email local part → `'member'`，截斷至 80 字元。
- 角色修改只能由 `public.admin_set_user_role()` 或資料庫擁有者執行；trigger `protect_profile_role()`、column-level GRANT、RLS 三重保護。
- 最後一位 `ADMIN` 不可被降級（`CONFLICT: cannot remove the last ADMIN`）。

### 3.2 `bookstores`

| 欄位                                            | 型別 / 約束                                                     |
| ----------------------------------------------- | --------------------------------------------------------------- |
| `id`                                            | UUID PK DEFAULT `gen_random_uuid()`                             |
| `slug`                                          | TEXT NOT NULL UNIQUE，`^[a-z0-9]+(?:-[a-z0-9]+)*$`，最長 120    |
| `name_zh`, `name_en`, `name_original`           | TEXT NULL；三個至少一個非空（`bookstores_has_a_name`）          |
| `description`, `operator_name`, `contact_phone` | TEXT NULL                                                       |
| `official_website`                              | TEXT NULL，`^https?://`                                         |
| `status`                                        | `bookstore_status` NOT NULL DEFAULT `OPEN`                      |
| `established_at`                                | DATE NULL                                                       |
| `created_at`, `updated_at`                      | TIMESTAMPTZ NOT NULL DEFAULT now()                              |
| `verified_at`                                   | TIMESTAMPTZ NULL（審核/匯入時設定）                             |
| `version`                                       | INTEGER NOT NULL DEFAULT 1 CHECK ≥ 1；每次 UPDATE 由 trigger +1 |

- **不刪除歷史**：結業是 `status = 'PERMANENTLY_CLOSED'`；正式 UI 與 API 沒有刪除書店的流程。
- 父書店變更來源：任何 UPDATE、locations / bookstore_categories / opening_hours 的任何 INSERT/UPDATE/DELETE（child touch trigger）。純圖片或 data_source 變更**不**提升版本（它們不屬快照匯入範圍）。
- 書店若被 contributions 的 `target_bookstore_id` 引用，FK `ON DELETE RESTRICT` 阻止刪除，保留審核歷史。

### 3.3 `bookstore_locations`

| 欄位                       | 型別 / 約束                                            |
| -------------------------- | ------------------------------------------------------ |
| `id`                       | UUID PK                                                |
| `bookstore_id`             | UUID NOT NULL → `bookstores(id) ON DELETE CASCADE`     |
| `branch_name`              | TEXT NULL                                              |
| `district`                 | `hk_district` NOT NULL（受控字典）                     |
| `address_zh`, `address_en` | TEXT NULL；與 `branch_name` 三者至少一個非空           |
| `latitude`                 | DOUBLE PRECISION NOT NULL，CHECK `18.0 ≤ lat ≤ 22.6`   |
| `longitude`                | DOUBLE PRECISION NOT NULL，CHECK `113.8 ≤ lng ≤ 114.5` |
| `google_maps_place_id`     | TEXT NULL                                              |
| `location_note`            | TEXT NULL                                              |
| `is_primary`               | BOOLEAN NOT NULL DEFAULT false                         |
| `created_at`, `updated_at` | TIMESTAMPTZ NOT NULL DEFAULT now()                     |

- 一家書店可有多個門店。
- 部分唯一索引 `bookstore_locations_one_primary_idx (bookstore_id) WHERE is_primary` 確保最多一個主要位置。
- 複合唯一 `(id, bookstore_id)` 供 opening_hours / bookstore_images 的複合 FK 使用，防止跨書店引用。
- 香港座標邊界同時在 JSON Schema、CSV 轉換、語意驗證與 DB CHECK 中實施。

### 3.4 `categories` 與 `bookstore_categories`

`categories`：`id` UUID PK、`code category_code` UNIQUE NOT NULL、`name_zh`/`name_en` NOT NULL、`description`、`sort_order` INTEGER DEFAULT 0、`created_at`/`updated_at`。由 migration seed 13 筆；程式不可自行新增未知類別（enum 限制）。

`bookstore_categories`：`bookstore_id` + `category_id` 複合 PK、各自 FK（bookstore cascade、category restrict）、`created_at`。多對多關聯。

### 3.5 `opening_hours`

| 欄位                        | 型別 / 說明                                                                                                                                           |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                        | UUID PK                                                                                                                                               |
| `bookstore_id`              | UUID NOT NULL → `bookstores(id) ON DELETE CASCADE`                                                                                                    |
| `location_id`               | UUID NULL；複合 FK `(location_id, bookstore_id)` → `bookstore_locations(id, bookstore_id) ON DELETE CASCADE`。NULL = 全書店適用；非 NULL = 特定門店。 |
| `day_of_week`               | SMALLINT NULL；ISO 星期一=1 … 星期日=7                                                                                                                |
| `specific_date`             | DATE NULL；特別日期安排                                                                                                                               |
| `is_closed`                 | BOOLEAN NOT NULL DEFAULT false                                                                                                                        |
| `is_24_hours`               | BOOLEAN NOT NULL DEFAULT false                                                                                                                        |
| `opens_at`, `closes_at`     | TIME NULL                                                                                                                                             |
| `closes_next_day`           | BOOLEAN NOT NULL DEFAULT false；明確跨午夜標記                                                                                                        |
| `valid_from`, `valid_until` | DATE NULL；生效區間（含端點）                                                                                                                         |
| `note`                      | TEXT NULL                                                                                                                                             |
| `created_at`, `updated_at`  | TIMESTAMPTZ NOT NULL DEFAULT now()                                                                                                                    |

規則：

1. **選擇器互斥**：`day_of_week`（每週規則）與 `specific_date`（特別日期）必須剛好設定一個（`opening_hours_selector`）。
2. **每天多個營業時段**：以多行表示（例如一 09:00–13:00、一 14:00–19:00 兩行）。
3. **休息日**：`is_closed = true` 的當日列；不可與同時段其他規則重疊。
4. **全天營業**：`is_24_hours = true`；不可與時段或休息日重疊，不可有時間。
5. **跨午夜**：`closes_next_day = true` 時 `closes_at < opens_at`（例 22:00 → 翌日 02:00）；`false` 時 `closes_at > opens_at`；相等不允許，全天請用 `is_24_hours`。DB CHECK `opening_hours_state` 與 JSON Schema/語意驗證一致。
6. **生效/失效日期**：`valid_until >= valid_from`。Trigger `check_opening_hours_overlap()` 禁止同一 bookstore + 同一 location scope + 同一 selector + 重疊生效區間內有重疊時段/休息/24h 標記（SQLSTATE `23P01`）。`location_id = NULL` 的全店規則與特定門店規則被視為不同 scope，可並存。
7. 特別日期安排優先於每週規則（前端展示慣例；DB 只禁止同一 specific_date 重疊）。

### 3.6 `bookstore_images`

| 欄位                                                                   | 型別 / 約束                                                                                           |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `id`                                                                   | UUID PK                                                                                               |
| `bookstore_id`                                                         | UUID NOT NULL → `bookstores(id) ON DELETE CASCADE`                                                    |
| `location_id`                                                          | UUID NULL；複合 FK `(location_id, bookstore_id)` → locations，`ON DELETE SET NULL (location_id)`      |
| `contribution_id`                                                      | UUID NULL UNIQUE → `contributions(id) ON DELETE SET NULL`（一筆 ADD_IMAGE contribution 對應一張圖片） |
| `storage_bucket`                                                       | `'bookstore-pending'` / `'bookstore-public'`，預設 pending                                            |
| `storage_path`                                                         | 相對路徑（不含 bucket）；必須符合 `{uuid}/{uuid}/{filename}`，只允許安全檔名字元                      |
| `image_type`, `source_type`                                            | 受控 enum                                                                                             |
| `source_url`                                                           | TEXT NULL（http/https）                                                                               |
| `copyright_status`                                                     | `copyright_status` NOT NULL DEFAULT `PENDING`                                                         |
| `review_status`                                                        | `image_review_status` NOT NULL DEFAULT `PENDING`                                                      |
| `is_public`                                                            | BOOLEAN NOT NULL DEFAULT false（明確公開展示權）                                                      |
| `is_cover`                                                             | BOOLEAN NOT NULL DEFAULT false；只可為 true 當 `is_public`                                            |
| `caption`, `alt_text_zh`, `alt_text_en`, `attribution`, `license_note` | TEXT NULL                                                                                             |
| `mime_type`                                                            | `image/jpeg` / `image/png` / `image/webp` / `image/avif`，且與檔名副檔名一致                          |
| `size_bytes`                                                           | BIGINT NOT NULL，`1..5242880`（5 MiB）                                                                |
| `width`, `height`                                                      | INTEGER NULL，> 0                                                                                     |
| `sha256`                                                               | TEXT NULL，64 位小寫 hex                                                                              |
| `uploaded_by`, `reviewed_by`                                           | UUID NULL → `profiles(id) ON DELETE SET NULL`                                                         |
| `reviewed_at`                                                          | TIMESTAMPTZ NULL                                                                                      |
| `created_at`, `updated_at`                                             | TIMESTAMPTZ NOT NULL DEFAULT now()                                                                    |

核心 CHECK：

- `bookstore_images_public_state`：`is_public = true` ⇔ `storage_bucket = 'bookstore-public' AND review_status = 'APPROVED' AND copyright_status IN ('AUTHORIZED','PUBLIC_DOMAIN','LICENSED')`。
- `bookstore_images_review_consistency`：PENDING 時不可有 reviewer/reviewed_at；APPROVED/REJECTED 必須兩者都有。
- `bookstore_images_cover_is_public`：`is_cover = true` 只能是公開圖片。
- 部分唯一索引 `bookstore_images_one_cover_idx (bookstore_id) WHERE is_cover`：每店最多一張封面。
- 圖片上載、審核、版權、公開展示四個概念分離；詳見 [IMAGE_STORAGE_POLICY.md](IMAGE_STORAGE_POLICY.md)。

### 3.7 `contributions`

| 欄位                       | 型別 / 約束                                              |
| -------------------------- | -------------------------------------------------------- |
| `id`                       | UUID PK                                                  |
| `contribution_type`        | `contribution_type` NOT NULL                             |
| `submitted_by`             | UUID NOT NULL → `profiles(id) ON DELETE RESTRICT`        |
| `target_bookstore_id`      | UUID NULL → `bookstores(id) ON DELETE RESTRICT`          |
| `target_location_id`       | UUID NULL → `bookstore_locations(id) ON DELETE RESTRICT` |
| `payload`                  | JSONB NOT NULL DEFAULT `{}`，必須是 object；**不可修改** |
| `status`                   | `contribution_status` NOT NULL DEFAULT `PENDING`         |
| `reviewer_id`              | UUID NULL → `profiles(id) ON DELETE SET NULL`            |
| `reviewed_at`              | TIMESTAMPTZ NULL（最終決定時間；IN_REVIEW 時為 NULL）    |
| `review_note`              | TEXT NULL；REJECTED / NEEDS_REVISION 時必填              |
| `created_at`, `updated_at` | TIMESTAMPTZ NOT NULL DEFAULT now()                       |

- 目標形狀（`contributions_target_shape`）：`NEW_BOOKSTORE` 不可有 target location（建立前 target bookstore 為 NULL；核准時由 RPC 原子設定為新書店 id）；`UPDATE_BOOKSTORE` / `ADD_LOCATION` / `ADD_IMAGE` / `REPORT_ERROR` 必須有 target bookstore；`UPDATE_LOCATION` 必須同時有 bookstore 與 location。
- Trigger `guard_contribution()`：新投稿必須 PENDING、無 reviewer；`submitted_by`、type、targets、payload、created_at 不可改（唯一例外：核准 NEW_BOOKSTORE 時系統在同一 UPDATE 設定 `target_bookstore_id`）；location 必須屬於 target bookstore。
- 審核一致性 CHECK：PENDING 無 reviewer/reviewed_at；IN_REVIEW 有 reviewer、無 reviewed_at；終態三者一致；REJECTED / NEEDS_REVISION 必須有非空 `review_note`。
- 無 client UPDATE/DELETE GRANT；所有狀態轉移只經 `review_contribution()`。原始提交內容永久保留；需要修改＝新投稿。

### 3.8 `data_sources`

| 欄位                                      | 型別 / 約束                                                             |
| ----------------------------------------- | ----------------------------------------------------------------------- |
| `id`                                      | UUID PK                                                                 |
| `bookstore_id`                            | UUID NOT NULL → `bookstores(id) ON DELETE CASCADE`                      |
| `location_id`                             | UUID NULL → locations ON DELETE SET NULL                                |
| `field_name`                              | TEXT NOT NULL DEFAULT `'*'`；`*` 或 `^[a-z][a-z0-9_]*$`，支援逐欄位來源 |
| `source_type`                             | `data_source_type` NOT NULL                                             |
| `source_url`, `source_title`, `publisher` | TEXT / URL 驗證                                                         |
| `collected_at`                            | TIMESTAMPTZ NOT NULL DEFAULT now()                                      |
| `verified_at`                             | TIMESTAMPTZ NULL                                                        |
| `trust_level`                             | SMALLINT NOT NULL DEFAULT 3，CHECK `1..5`（5 最高）                     |
| `notes`                                   | TEXT NULL                                                               |
| `contribution_id`                         | UUID NULL → contributions ON DELETE SET NULL                            |
| `created_by`                              | UUID NULL → profiles ON DELETE SET NULL                                 |
| `created_at`                              | TIMESTAMPTZ NOT NULL DEFAULT now()                                      |

NEW_BOOKSTORE 審核時自動建立一筆 `field_name='*'`, `source_type='COMMUNITY_SUBMISSION'`, `trust_level=3` 的來源紀錄。批次匯入為每筆書店建立 `BULK_IMPORT`, `trust_level=4` 來源。

### 3.9 `audit_logs`

| 欄位                   | 型別                                                                      |
| ---------------------- | ------------------------------------------------------------------------- |
| `id`                   | BIGINT GENERATED ALWAYS AS IDENTITY PK                                    |
| `table_name`           | TEXT NOT NULL                                                             |
| `record_id`            | UUID NULL（join table 無單一 id 時為 NULL，`old_data`/`new_data` 仍完整） |
| `action`               | TEXT CHECK `INSERT` / `UPDATE` / `DELETE`                                 |
| `actor_id`             | UUID NULL → profiles ON DELETE SET NULL（`auth.uid()`）                   |
| `actor_role`           | TEXT NOT NULL（`auth.role()`，無 JWT 時為 DB role）                       |
| `old_data`, `new_data` | JSONB（完整列）                                                           |
| `changed_fields`       | TEXT[]（UPDATE 時有變更的欄位，排序）                                     |
| `contribution_id`      | UUID NULL → contributions ON DELETE SET NULL                              |
| `occurred_at`          | TIMESTAMPTZ NOT NULL DEFAULT now()                                        |

- Trigger 掛在：profiles、bookstores、bookstore_locations、bookstore_categories、opening_hours、bookstore_images、data_sources、contributions、categories。
- Append-only：沒有 UPDATE/DELETE policy；anon/authenticated 沒有 INSERT/UPDATE/DELETE grant；只有 trigger（SECURITY DEFINER）可寫。
- 審核 RPC 設定交易內 GUC `app.current_contribution_id`，因此由審核產生的正式資料與關聯表變更（含 child-touch 對父書店的 version 更新）都帶有同一 `contribution_id`，可完整追溯。
- 子表變更觸發父書店更新會多一筆 `bookstores` UPDATE audit（`changed_fields` 含 version/updated_at），此為刻意設計。

## 4. 函式清單（19）

**Public（14）**

| 函式                                                                     | 用途                                                                                                    |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `set_updated_at()`                                                       | BEFORE UPDATE 設定 `updated_at = now()`                                                                 |
| `bump_bookstore_version()`                                               | 書店 UPDATE 時 `version + 1`、`updated_at = now()`                                                      |
| `touch_bookstore_from_child()`                                           | 子表變更時提升父書店版本（可用 GUC `app.suppress_bookstore_touch='on'` 暫停）                           |
| `current_app_role()`                                                     | 取 `auth.uid()` 對應 profiles.role                                                                      |
| `is_admin()` / `is_moderator_or_admin()`                                 | RLS/policy 判斷                                                                                         |
| `handle_new_user()`                                                      | auth.users → profiles                                                                                   |
| `protect_profile_role()`                                                 | 阻擋非授權角色變更                                                                                      |
| `guard_contribution()`                                                   | 投稿不可變性、初始狀態、target 合法性                                                                   |
| `check_opening_hours_overlap()`                                          | 營業時間重疊檢查                                                                                        |
| `audit_row_change()`                                                     | 通用審計 trigger                                                                                        |
| `admin_set_user_role(uuid, app_role)`                                    | ADMIN 改角色；最後 ADMIN 保護；回傳 profile                                                             |
| `review_contribution(uuid, contribution_status, text, copyright_status)` | 審核 RPC（claim / approve / reject / needs revision）                                                   |
| `admin_delete_bookstore_image(uuid)`                                     | ADMIN 刪除圖片 metadata（實體 Storage 物件由可信編排器經 Storage API 清理；函式不改 `storage.objects`） |

**Private（5，PostgREST 不暴露）**：`apply_new_bookstore`、`apply_update_bookstore`、`apply_add_location`、`apply_update_location`、`apply_add_image`。

## 5. Trigger 摘要

| 類別       | Triggers                                                                                                                                                                                                          |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| updated_at | profiles, bookstore_locations, categories, contributions, opening_hours, bookstore_images                                                                                                                         |
| version    | `bookstores_bump_version` BEFORE UPDATE on bookstores                                                                                                                                                             |
| Auth       | `on_auth_user_created` AFTER INSERT on auth.users（`DROP TRIGGER IF EXISTS` 後建立）                                                                                                                              |
| 防護       | `profiles_protect_role`, `contributions_guard`, `opening_hours_check_overlap`                                                                                                                                     |
| 子表同步   | `touch_bookstore_from_locations`, `touch_bookstore_from_categories`, `touch_bookstore_from_opening_hours`                                                                                                         |
| 審計       | `audit_profiles`, `audit_bookstores`, `audit_bookstore_locations`, `audit_categories`, `audit_bookstore_categories`, `audit_opening_hours`, `audit_bookstore_images`, `audit_data_sources`, `audit_contributions` |

## 6. 審核 RPC 的交易行為

`review_contribution(p_contribution_id, p_decision, p_review_note, p_copyright_status)`：

- 呼叫者必須是 MODERATOR/ADMIN 且**不是** `submitted_by`；找不到回傳 `NOT_FOUND`；已 APPROVED/REJECTED 為 `CONFLICT: already final`。
- `IN_REVIEW`：PENDING / NEEDS_REVISION 可認領；已被其他審核員認領回 `CONFLICT: already being reviewed`。
- `REJECTED` / `NEEDS_REVISION`：必須有非空 note；ADD_IMAGE 被拒時同步把 PENDING 圖片 metadata 設為 REJECTED（檔案留在私有 pending Bucket）。REJECTED 為終態；NEEDS_REVISION 可由審核員再決定。
- `APPROVED`：設定 `app.current_contribution_id`，按類型套用（見 [DATABASE_RELATIONSHIPS.md](DATABASE_RELATIONSHIPS.md)），最後把 contribution 設為 APPROVED、reviewer、reviewed_at、note（未提供時 `'Approved'`），NEW_BOOKSTORE 同時寫入 `target_bookstore_id`。任何例外令整個交易回滾。對 `ADD_IMAGE`，核准前必須先由可信編排器經 Storage API 把物件複製到 `bookstore-public/{bookstore_id}/{image_id}/{filename}`；RPC 只驗證公開副本存在（否則 `STORAGE_NOT_READY`）並原子更新 metadata/contribution/audit，**不會**直接改寫 `storage.objects`（避免後端位元組與 metadata 不一致）。
- 回傳 `public.contributions` 複合列；PostgREST 呼叫請用 `select * from review_contribution(...)`。**注意**：在 SQL select list 使用 `(review_contribution(...)).*` 可能令 PostgreSQL 對複合回傳函式求值多次（本次測試曾因此誤判，已改用 `select * from`）。

## 7. 執行與驗證

```bash
pnpm db:test:start
pnpm db:test:reset     # 套用 tests/database/supabase-bootstrap.sql + 全部 migration
pnpm test:db
```

或在可正常使用 Docker 的環境：`pnpm db:start && pnpm db:reset`。實際測試結果見 [TEST_REPORT.md](TEST_REPORT.md)。
