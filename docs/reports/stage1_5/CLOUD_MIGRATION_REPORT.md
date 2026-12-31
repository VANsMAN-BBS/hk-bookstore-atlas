# Cloud Migration Report

- **目標**：`hk-bookstore-atlas-staging`（`yexmvjeowzawkrtzlbfs`，`ap-southeast-1`）
- **執行方式**：`pnpm dlx supabase@3.8.0 db push --remote --password <from env> --yes`
- **結果**：**7 / 7 migration 成功套用**（exit 0，約 22.7 秒）
- **未使用**：`db reset`、`supabase/seed.sql`、本地 bootstrap 檔（bootstrap 只用於測試，不是 migration）

## 1. 遷移前檢查（實際雲端狀態）

以 `supabase/.temp/pooler-url` + 密碼連線查詢（SSL），結果：

| 檢查                                    | 結果                                                                       |
| --------------------------------------- | -------------------------------------------------------------------------- |
| PostgreSQL 版本                         | `17.12`（`PostgreSQL 17.12 on x86_64-pc-linux-gnu, gcc 15.2.0`）           |
| `current_user` / DB                     | `postgres` / `postgres`                                                    |
| `public` tables                         | **空**（0 個）                                                             |
| `supabase_migrations.schema_migrations` | 不存在（0 套用）                                                           |
| `storage.buckets`                       | **0**                                                                      |
| `auth.users`                            | 0                                                                          |
| `storage.objects`                       | 0                                                                          |
| `auth.users` triggers                   | 無                                                                         |
| `public` / `private` functions          | 0                                                                          |
| Extensions                              | `pg_stat_statements`, `pgcrypto`, `plpgsql`, `supabase_vault`, `uuid-ossp` |
| 業務資料                                | 無                                                                         |

→ 目標為乾淨的全新專案，無衝突物件或既有資料；可安全套用 migration。

## 2. Migration 清單與執行

| #   | 檔案                                | 內容摘要                                                                                                                                                    | 結果    |
| --- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| 1   | `20261231000100_domain_types.sql`   | 11 個 domain enum（app role、bookstore status、18 區、13 類別、image type/source、copyright、review status、contribution type/status、data source type 等） | applied |
| 2   | `20261231000200_core_tables.sql`    | 10 張表、PK/FK/UNIQUE/CHECK、索引、註解                                                                                                                     | applied |
| 3   | `20261231000300_reference_data.sql` | 13 個 categories seed                                                                                                                                       | applied |
| 4   | `20261231000400_functions.sql`      | 14 個 public + 5 個 private functions（含審核 RPC、bootstrap triggers、匯入 touch 等）                                                                      | applied |
| 5   | `20261231000500_triggers.sql`       | 業務觸發器（審計、guard、role protect、hours overlap、version bump 等）                                                                                     | applied |
| 6   | `20261231000600_rls_grants.sql`     | RLS、policies、table/column/function GRANT 與 REVOKE                                                                                                        | applied |
| 7   | `20261231000700_storage.sql`        | 2 個 buckets、5 MiB / 4 MIME 限制、`storage.objects` policies                                                                                               | applied |

- **Dry-run**（`db push --remote --dry-run --password …`）先列出全部 7 個 migration，未發現已套用或衝突版本；`upToDate=false`。
- **實際執行**：`Applying migration …` 7 行全部成功；`migrations` 陣列含全部 7 個檔案；`“seeds”:[]`、`“roles”:[]`。
- **History**：`supabase_migrations.schema_migrations` 7 列：`20261231000100 domain_types`、`…0200 core_tables`、`…0300 reference_data`、`…0400 functions`、`…0500 triggers`、`…0600 rls_grants`、`…0700 storage`。

## 3. 雲端 Schema 驗證（真實實例 catalog）

以 Management API SQL 端點（`read_only=true`，role `supabase_read_only_user`；特權查詢以 `read_only=false` 的 `postgres` 執行，僅用於 bootstrap 測試與清理）查詢雲端實例：

| 驗證項目                              | 實際結果                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public tables                         | **10**：audit_logs, bookstore_categories, bookstore_images, bookstore_locations, bookstores, categories, contributions, data_sources, opening_hours, profiles                                                                                                                                                              |
| RLS                                   | 10/10 `relrowsecurity=true`（`relforcerowsecurity=false`）；`storage.objects` `relrowsecurity=true`                                                                                                                                                                                                                        |
| Enums                                 | `public` 下 **11** 個 enum types                                                                                                                                                                                                                                                                                           |
| Functions                             | `public` **14**、`private` **5**（合計 19）                                                                                                                                                                                                                                                                                |
| Triggers                              | `public` **22** + `auth.users` 上 1 個（`on_auth_user_created`）= **23** 非內部觸發器；`storage` 無自訂 trigger                                                                                                                                                                                                            |
| Public indexes                        | **36**                                                                                                                                                                                                                                                                                                                     |
| Categories                            | **13** 列（seed 完整）                                                                                                                                                                                                                                                                                                     |
| Public policies                       | audit_logs 1、bookstore_categories 4、bookstore_images 8、bookstore_locations 4、bookstores 4、categories 4、contributions 3、data_sources 4、opening_hours 4、profiles 2（合計 38）                                                                                                                                       |
| Storage buckets                       | `bookstore-pending`：private（public=false）、5,242,880 bytes、`image/jpeg                                                                                                                                                                                                                                                 | png | webp | avif`；`bookstore-public`：public=true、同樣限制 |
| Storage policies（`storage.objects`） | `hkb_pending_delete_own`（DELETE）、`hkb_pending_insert_own`（INSERT）、`hkb_pending_select_own_or_staff`（SELECT）、`hkb_public_select_all`（SELECT）                                                                                                                                                                     |
| Anon 可執行 public functions          | `current_app_role`, `is_admin`, `is_moderator_or_admin`（RLS helper，函式內部以 auth.uid() 判斷）                                                                                                                                                                                                                          |
| Authenticated 可執行 public functions | 上述 3 個 + `admin_delete_bookstore_image`, `admin_set_user_role`, `review_contribution`                                                                                                                                                                                                                                   |
| Anon table privileges                 | 只對 6 張公開目錄表有 SELECT（bookstores, bookstore_locations, categories, bookstore_categories, opening_hours, bookstore_images）；無 INSERT/UPDATE/DELETE；profiles / data_sources / contributions / audit_logs 無 SELECT                                                                                                |
| Authenticated table privileges        | 10 表 SELECT；6 目錄表 INSERT/UPDATE/DELETE（由 RLS 只允許 ADMIN）；profiles 只 SELECT（無表級 UPDATE，僅欄位級 `display_name`/`avatar_url`）；contributions 只 SELECT+INSERT（**無 UPDATE/DELETE**）；data_sources SELECT/INSERT/UPDATE/DELETE；audit_logs 只 SELECT（無 INSERT/UPDATE/DELETE，寫入只經 DEFINER trigger） |

### 3.1 Auth trigger 在真實平台的驗證

- `on_auth_user_created` 成功建於 `auth.users`；實際建立使用者後，`public.profiles` 自動出現對應列，`role='MEMBER'`、`display_name` 取自 email local part（例如 `stage15.member1`）。
- 以上為真實 Supabase Auth 服務建立使用者後的行為，非 bootstrap。

## 4. 平台差異 / 注意事項

- 雲端為 PostgreSQL **17.12** 與真實 `auth`/`storage` schema；本機／CI 的 postgres:16 + bootstrap 仍作為快速回歸測試，兩者互補。雲端驗證結果以此報告為準。
- 雲端 `storage.objects` 為真實 Storage 服務使用；本階段所有 Storage 操作均經真實 Storage HTTP API（見 [STORAGE_CONFIGURATION.md](STORAGE_CONFIGURATION.md)），未以 SQL 搬移或刪除物件。
- 未執行 `supabase db reset`（雲端禁止）；未套用 `seed.sql`（no-op）。
- 遷移未修改任何專案 migration；雲端與倉庫版本一致（7 個檔案）。

## 5. 雲端資料狀態（遷移後與測試後）

- 遷移後：業務表 0 列（categories 13 列 seed）；auth.users 0；storage.objects 0。
- 驗證測試後：所有測試資料已清除；最終 counts：`bookstores=0, locations=0, contributions=0, images=0, sources=0, audits=0, profiles=0, auth_users=0, storage_objects=0, categories=13, buckets=2`。
- 沒有把任何虛構書店寫入 `data/snapshots/bookstores.json`。
