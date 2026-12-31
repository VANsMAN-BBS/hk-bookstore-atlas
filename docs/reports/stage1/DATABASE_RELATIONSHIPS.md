# Database Relationships

## 1. ER 圖

```mermaid
erDiagram
    AUTH_USERS ||--|| PROFILES : "id (trigger creates)"
    PROFILES ||--o{ CONTRIBUTIONS : "submitted_by (RESTRICT)"
    PROFILES |o--o{ CONTRIBUTIONS : "reviewer_id (SET NULL)"
    PROFILES |o--o{ BOOKSTORE_IMAGES : "uploaded_by / reviewed_by"
    PROFILES |o--o{ DATA_SOURCES : "created_by"
    PROFILES |o--o{ AUDIT_LOGS : "actor_id"

    BOOKSTORES ||--|{ BOOKSTORE_LOCATIONS : "has branches"
    BOOKSTORES ||--o{ BOOKSTORE_CATEGORIES : "tagged"
    CATEGORIES ||--o{ BOOKSTORE_CATEGORIES : "categorises"
    BOOKSTORES ||--o{ OPENING_HOURS : "hours"
    BOOKSTORE_LOCATIONS |o--o{ OPENING_HOURS : "location-specific (composite FK)"

    BOOKSTORES ||--o{ BOOKSTORE_IMAGES : "photos"
    BOOKSTORE_LOCATIONS |o--o{ BOOKSTORE_IMAGES : "optional location (composite FK)"
    CONTRIBUTIONS |o--o| BOOKSTORE_IMAGES : "ADD_IMAGE metadata (UNIQUE)"

    BOOKSTORES ||--o{ DATA_SOURCES : "provenance"
    BOOKSTORE_LOCATIONS |o--o{ DATA_SOURCES : "optional location"
    CONTRIBUTIONS |o--o{ DATA_SOURCES : "originating review/import"
    CONTRIBUTIONS |o--o{ AUDIT_LOGS : "correlated changes"

    BOOKSTORES |o--o{ CONTRIBUTIONS : "target_bookstore_id (RESTRICT)"
    BOOKSTORE_LOCATIONS |o--o{ CONTRIBUTIONS : "target_location_id (RESTRICT)"
```

## 2. 外鍵與刪除行為

| 子表.欄位                                                  | 父表                                     | ON DELETE                | 原因                                                                                                 |
| ---------------------------------------------------------- | ---------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------- |
| `profiles.id`                                              | `auth.users.id`                          | CASCADE                  | 帳戶刪除時移除 profile；但若使用者有 contributions，`submitted_by RESTRICT` 會阻止刪除，保留審核歷史 |
| `bookstore_locations.bookstore_id`                         | `bookstores.id`                          | CASCADE                  | 書店硬刪除時門店一併移除（正式流程不硬刪）                                                           |
| `bookstore_categories.bookstore_id`                        | `bookstores.id`                          | CASCADE                  | 同上                                                                                                 |
| `bookstore_categories.category_id`                         | `categories.id`                          | RESTRICT                 | 不可刪除仍被使用的類別                                                                               |
| `opening_hours (location_id, bookstore_id)`                | `bookstore_locations (id, bookstore_id)` | CASCADE                  | 複合 FK 確保 location 屬於同一 bookstore；刪門店時同步清時段規則                                     |
| `bookstore_images (location_id, bookstore_id)`             | `bookstore_locations (id, bookstore_id)` | SET NULL (`location_id`) | 門店移除後照片仍屬書店，只失去 location 關聯                                                         |
| `bookstore_images.contribution_id`                         | `contributions.id`                       | SET NULL                 | 貢獻紀錄不可因圖片刪除而消失                                                                         |
| `bookstore_images.uploaded_by / reviewed_by`               | `profiles.id`                            | SET NULL                 | 保留圖片，匿名化人員參照                                                                             |
| `data_sources.bookstore_id`                                | `bookstores.id`                          | CASCADE                  | 書店硬刪除時來源一併移除                                                                             |
| `data_sources.location_id`                                 | `bookstore_locations.id`                 | SET NULL                 | 保留來源，失去門店參照                                                                               |
| `data_sources.contribution_id`                             | `contributions.id`                       | SET NULL                 | —                                                                                                    |
| `data_sources.created_by`                                  | `profiles.id`                            | SET NULL                 | —                                                                                                    |
| `contributions.submitted_by`                               | `profiles.id`                            | RESTRICT                 | 不可刪除仍有投稿歷史的使用者（歷史保留）                                                             |
| `contributions.target_bookstore_id`                        | `bookstores.id`                          | RESTRICT                 | 書店若有投稿歷史不可硬刪，且 target shape 保持有效                                                   |
| `contributions.target_location_id`                         | `bookstore_locations.id`                 | RESTRICT                 | 門店若有投稿歷史不可硬刪                                                                             |
| `contributions.reviewer_id`                                | `profiles.id`                            | SET NULL                 | 保留投稿與審核時間，人員參照可匿名化                                                                 |
| `audit_logs.actor_id`                                      | `profiles.id`                            | SET NULL                 | 審計紀錄永久保留                                                                                     |
| `audit_logs.contribution_id`                               | `contributions.id`                       | SET NULL                 | —                                                                                                    |
| `bookstore_images`/`audit`/`data_sources` 對 contributions | 見上                                     | SET NULL                 | 貢獻不會被刪除（沒有 DELETE grant）                                                                  |

**重要**：`bookstores` 被 contribution 引用時無法硬刪（RESTRICT），這與「結業不刪歷史」一致；結業用狀態。

## 3. 唯一性與部分唯一索引

| 約束                                                 | 範圍                                  | 目的                               |
| ---------------------------------------------------- | ------------------------------------- | ---------------------------------- |
| `bookstores.slug UNIQUE`                             | 全表                                  | 穩定 URL 鍵                        |
| `categories.code UNIQUE`                             | 全表                                  | 受控字典鍵                         |
| `bookstore_locations_one_primary_idx`                | `(bookstore_id) WHERE is_primary`     | 每店最多一個主要門店               |
| `bookstore_locations_id_bookstore_key`               | `(id, bookstore_id)`                  | 複合 FK 目標                       |
| `bookstore_categories PK(bookstore_id, category_id)` | 組合                                  | 不可重複分類                       |
| `bookstore_images.contribution_id UNIQUE`            | 非 NULL 有效                          | 一筆 ADD_IMAGE ↔ 一張圖片          |
| `bookstore_images_one_cover_idx`                     | `(bookstore_id) WHERE is_cover`       | 每店最多一張封面                   |
| `opening_hours` 重疊防護                             | trigger `check_opening_hours_overlap` | 同 scope/selector/生效區間不可重疊 |

## 4. Contribution 類型 → 正式資料效果（`review_contribution` 核准時）

| 類型               | target 需求                                                                                                                                                                              | 核准動作                                                                                                                                                                                                                                                                                            | 版本影響                                           |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `NEW_BOOKSTORE`    | 無（核准後系統寫入新書店 id）                                                                                                                                                            | 建 `bookstores`（v1）、`locations[]`、`categories[]`（選填）、`opening_hours[]`（選填）；建 `data_sources` 一筆 COMMUNITY_SUBMISSION；設定 contribution.target_bookstore_id                                                                                                                         | 新書店 version = 1（child touch 被抑制）           |
| `UPDATE_BOOKSTORE` | bookstore                                                                                                                                                                                | 以 payload 更新允許欄位（slug、names、description、operator、website、phone、status、established_at、categories）；不存在的 key 保留原值；`verified_at=now()`；如 payload 有 `expected_version` 且不等於現行版本 → `CONFLICT` 回滾                                                                  | version +1；categories 替換期間 child touch 被抑制 |
| `ADD_LOCATION`     | bookstore                                                                                                                                                                                | 插入新 location（可帶 `id`，否則 gen_random_uuid）；若 `is_primary=true` 先取消其他 primary                                                                                                                                                                                                         | child touch 令父書店 version +1                    |
| `UPDATE_LOCATION`  | bookstore + location（必須同屬）                                                                                                                                                         | 更新 branch/address/district/座標/place id/note/is_primary；`is_primary=true` 先取消其他 primary                                                                                                                                                                                                    | child touch 令父書店 version +1                    |
| `ADD_IMAGE`        | bookstore；必須存在連結此 contribution 的 PENDING 圖片 metadata 與 pending Storage 物件；且公開副本必須已由可信編排器經 Storage API 複製到 `bookstore-public/{bookstore}/{image}/{file}` | 需 `p_copyright_status` 或 payload.copyright_status ∈ 授權/公有領域/授權取得之一；RPC **只驗證**公開副本存在（否則 `STORAGE_NOT_READY`），更新 metadata → APPROVED、copyright、public path、is_public=true；若 `is_cover=true` 先取消舊封面。RPC 不改 `storage.objects`；複製／補償清理由編排器負責 | 書店 version 不變（圖片不在快照匯入範圍）          |
| `REPORT_ERROR`     | bookstore                                                                                                                                                                                | 不改正式書店資料；只把 contribution 設為 APPROVED 並留審計                                                                                                                                                                                                                                          | 不變                                               |

`REJECTED` 與 `NEEDS_REVISION` 只改 contribution（與 ADD_IMAGE 圖片 metadata review_status=REJECTED）；`IN_REVIEW` 只認領。

Payload 契約由 `packages/data-tools` 的快照 Schema 與審核 RPC 共同約束；RPC 內對 slug、locations、categories、opening_hours、hours 重疊等仍有 DB 約束把關，任何錯誤令整個交易回滾，不會留下半完成核准。

## 5. 版本 / 衝突偵測語意

```text
bookstores.version / updated_at
  ▲
  │ UPDATE bookstores（任何直接 UPDATE 或審核 UPDATE_BOOKSTORE）
  │ INSERT/UPDATE/DELETE bookstore_locations        (child touch trigger)
  │ INSERT/UPDATE/DELETE bookstore_categories       (child touch trigger)
  │ INSERT/UPDATE/DELETE opening_hours              (child touch trigger)
  └── 不包含：bookstore_images、data_sources、contributions、audit_logs
```

- 內部建立新書店或 `apply_update_bookstore` 替換 categories 時，以交易內 GUC `app.suppress_bookstore_touch='on'` 抑制重複 bump；其餘 Supabase 審核（ADD/UPDATE_LOCATION）及管理員直接改 child 都會 bump 父書店。
- 這使 GitHub 匯入的 `version` + `updated_at` pins 能涵蓋門店/分類/營業時間變更；較新的 Supabase 修改永遠優先，舊批次必須重新匯出快照後再匯入。
- 圖片、來源、投稿狀態不影響快照 pins（匯入不覆蓋這些表）。

## 6. 典型資料流

### 社區新增書店

```text
MEMBER → INSERT contributions(NEW_BOOKSTORE, PENDING, payload)
MODERATOR → review_contribution(id, 'IN_REVIEW')
MODERATOR → review_contribution(id, 'APPROVED', note)
  ├─ INSERT bookstores (v1) + locations + categories + opening_hours
  ├─ INSERT data_sources(COMMUNITY_SUBMISSION, contribution_id)
  ├─ INSERT audit_logs（每張正式表，contribution_id 串連）
  └─ UPDATE contributions SET status='APPROVED', target_bookstore_id=<new id>, reviewer_id, reviewed_at
```

### 社區上載圖片

```text
MEMBER → INSERT contributions(ADD_IMAGE, target bookstore, PENDING)
MEMBER → Storage API upload  bookstore-pending/{member_id}/{contribution_id}/{filename}
MEMBER → INSERT bookstore_images(PENDING, PENDING copyright, pending bucket, pending path, contribution_id)
TRUSTED ORCHESTRATOR / MODERATOR (Stage 2 Edge Function):
  1. Storage API copy pending object → bookstore-public/{bookstore_id}/{image_id}/{filename}
     (moves bytes AND creates the public storage.objects row)
  2. review_contribution(id, 'APPROVED', note, 'AUTHORIZED')  ← single DB transaction
       ├─ verify pending metadata + pending object + public copy exist (else STORAGE_NOT_READY rollback)
       ├─ UPDATE bookstore_images → APPROVED, copyright, public path, is_public=true, (cover handling)
       ├─ audit_logs（bookstore_images）
       └─ UPDATE contributions → APPROVED
  3. if RPC failed → Storage API remove public copy (compensation)
     if RPC succeeded → Storage API remove pending original (cleanup; retryable)
```

`review_contribution` 永不直接改寫 `storage.objects`；若 `COPYRIGHT_REQUIRED`、pending 物件不存在或公開副本未就緒，全部 DB 變更 rollback。

### 批次維護

```text
Maintainer → data/imports 新增/修改檔案 → Pull Request
CI → pnpm validate:data + tests
Maintainer → pnpm data:import（preview，不寫入）→ 取得 plan_id
Maintainer → pnpm data:import --execute --confirm <plan_id>
  ├─ BEGIN; advisory xact lock; reload current rows
  ├─ 重算 plan；plan_id 不同或 conflicts → rollback
  └─ 逐筆 create/update；全部成功才 COMMIT
```

## 7. 測試對應

- 表/外鍵/唯一/座標/營業時間/圖片狀態：`tests/database/schema.test.ts`（9 tests）
- 角色、RLS、RPC 權限、審計唯讀：`tests/database/security.test.ts`（13 tests）
- 審核交易、回滾、圖片搬移、封面替換：`tests/database/moderation.test.ts`（6 tests）
- Storage 路徑與 metadata RLS：`tests/database/storage.test.ts`（4 tests）
- 匯入規劃/衝突/匯出：`tests/data-tools/import-export.integration.test.ts`（5 tests）

全部依賴真實 PostgreSQL，不使用 SQL mock。
