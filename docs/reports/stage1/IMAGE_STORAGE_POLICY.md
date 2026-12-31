# Image Storage Policy

## 1. Buckets

| Bucket              | 公開性           | 用途                                     | file_size_limit          | allowed_mime_types                                    |
| ------------------- | ---------------- | ---------------------------------------- | ------------------------ | ----------------------------------------------------- |
| `bookstore-pending` | `public = false` | 待審核／已退回／版權未清圖片             | 5,242,880 bytes（5 MiB） | `image/jpeg`, `image/png`, `image/webp`, `image/avif` |
| `bookstore-public`  | `public = true`  | 只存放已審核、版權許可、可公開展示的圖片 | 5,242,880 bytes（5 MiB） | 同上                                                  |

Buckets 由 `supabase/migrations/20261231000700_storage.sql` 以 `insert ... on conflict do update` 建立／校正。Storage API 層會拒絕超過大小或不在 allow-list 的 MIME；DB 層另有 `bookstore_images` CHECK（MIME、副檔名一致、size 1..5242880）與 Storage policy 檔名 regex 作為第二、第三道防線。

## 2. 路徑規範

```text
bookstore-pending/{user_id}/{contribution_id}/{filename}
bookstore-public/{bookstore_id}/{image_id}/{filename}
```

- 三段路徑；`storage.objects.name` 不含 bucket 名稱（bucket 在 `bucket_id`）。
- `{user_id}`、`{contribution_id}`、`{bookstore_id}`、`{image_id}` 為小寫 UUID。
- `{filename}`：`[A-Za-z0-9][A-Za-z0-9._-]{0,119}`，副檔名必須是 `.jpg` / `.jpeg` / `.png` / `.webp` / `.avif`，且與 `mime_type` 一致（`bookstore_images_extension_matches_mime`）。
- `bookstore_images.storage_bucket` + `storage_path` 一起構成完整位置；RPC 驗證 pending 圖片 metadata 的 `storage_path` 與 `uploaded_by`/`contribution_id` 符合本人/本次投稿路徑。

> **Supabase `storage.foldername(name)` 的語意**：回傳所有資料夾片段（不含檔名）。對於三段路徑，`foldername(name)` 長度為 **2**：`{user_id, contribution_id}`。Storage INSERT policy 以 `array_length(foldername(name), 1) = 2` 判斷，這是使用真實 Supabase Storage 函式行為（已對照 storage-api v1.112.34 migrations 驗證）；本機 bootstrap 也實作相同語意。

## 3. 圖片中繼資料與四態分離

`public.bookstore_images` 分開記錄：

| 概念          | 欄位                                                                         | 可選值                                                               |
| ------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 上載/來源     | `source_type`, `source_url`, `uploaded_by`, `storage_bucket`, `storage_path` | USER_UPLOAD / ADMIN_UPLOAD / OFFICIAL_WEBSITE / SOCIAL_MEDIA / OTHER |
| 審核          | `review_status`, `reviewed_by`, `reviewed_at`                                | PENDING → APPROVED / REJECTED                                        |
| 版權          | `copyright_status`, `license_note`, `attribution`                            | PENDING / AUTHORIZED / PUBLIC_DOMAIN / LICENSED / REJECTED / UNKNOWN |
| 公開展示      | `is_public`, `is_cover`                                                      | boolean                                                              |
| 類型/內容     | `image_type`（6 種）, `caption`, `alt_text_zh/en`                            | —                                                                    |
| 檔案 metadata | `mime_type`, `size_bytes`, `width`, `height`, `sha256`                       | 5 MiB / 四種 MIME / 可選 SHA-256                                     |

**核心不變量（DB CHECK 強制）**

```text
is_public = true
  ⇔ storage_bucket = 'bookstore-public'
    AND review_status = 'APPROVED'
    AND copyright_status IN ('AUTHORIZED','PUBLIC_DOMAIN','LICENSED')

is_cover = true ⇒ is_public = true
review_status = PENDING ⇒ reviewed_by IS NULL AND reviewed_at IS NULL
review_status = APPROVED/REJECTED ⇒ reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL
```

- 因此 `copyright_status = UNKNOWN` 或 `REJECTED`、或版權尚未確認，都不可能 `is_public = true`，也不可能合法存在於 `bookstore-public`。
- 每間書店最多一張 `is_cover`（`bookstore_images_one_cover_idx` 部分唯一索引）。
- 圖片 URL 本身不代表授權：只有 DB 狀態齊備才會被前端 mapper 與 RLS 輸出。

## 4. 審核／搬移流程（重要：兩階段 Storage 合約）

Supabase Storage 的實體物件 key 是 `{tenant_id}/{bucket_id}/{object_name}`（在 storage-api v1.112.34 的 S3 backend `locator.js` / `s3 adapter` 可見），**單靠 UPDATE `storage.objects` 的 bucket_id/name 不會移動後端位元組**，會令公開 URL 指向不存在的檔案。因此本專案不允許 DB 函式「搬移」Storage 物件。

正確流程由**可信伺服器端編排器**（Stage 2 的 Edge Function／受保護後端，使用 service role 只做 Storage 操作）與 DB RPC 分工：

```text
1. MEMBER 建立 contributions(ADD_IMAGE, target_bookstore_id, PENDING)
2. MEMBER 上載檔案 → bookstore-pending/{member_id}/{contribution_id}/{filename}
3. MEMBER 登記 bookstore_images：
     storage_bucket='bookstore-pending', storage_path 同上,
     review_status='PENDING', copyright_status='PENDING',
     is_public=false, is_cover=false, contribution_id=<id>
4. MODERATOR 認領：review_contribution(id, 'IN_REVIEW')（一般資料庫交易）
5. 核准（僅可信編排器可完成整個流程）：
   a. 編排器以呼叫者 JWT 確認其為 MODERATOR/ADMIN 且非投稿人（RPC 亦會再檢查）。
   b. 編排器用 Storage API（service role）把物件 copy 到：
        bookstore-public/{bookstore_id}/{image_id}/{filename}
      （Storage API 同時寫入後端 bytes 與 storage.objects 新資料列）
   c. 編排器以使用者 JWT 呼叫 DB RPC：
        select * from public.review_contribution(contrib_id, 'APPROVED', note, 'AUTHORIZED'|'PUBLIC_DOMAIN'|'LICENSED')
      RPC 在單一交易內：
        - 驗證 PENDING 圖片 metadata 與 pending 物件存在
        - 驗證 bookstore-public 的目標物件已存在（否則 STORAGE_NOT_READY，整筆 rollback）
        - 更新 is_cover（先取消舊封面）、bookstore_images → APPROVED/public path/is_public
        - 更新 contribution → APPROVED、reviewer、reviewed_at、note
        - 寫入 audit_logs（含 contribution_id）
   d. 若 c 失敗：編排器立即用 Storage API 刪除 b 剛複製的 public 物件（補償）。
   e. 若 c 成功：編排器用 Storage API 刪除 pending 原物件（清理）。
      e 失敗只會留下私有 pending 孤兒，不影響公開正確性，可由清理排程重試。
```

DB 端契約已實作並以真實 PostgreSQL 測試：`private.apply_add_image` **不修改 `storage.objects`**，只檢查公開副本存在；若不存在回 `STORAGE_NOT_READY` 並 rollback（測試已覆蓋）。測試中的 Storage API copy / cleanup 以直接 insert/delete `storage.objects` 列模擬（在 bootstrap 環境代表受信任 service role 的 Storage 操作），不冒充已跑過託管 Storage API。

> **Stage 1 狀態**：DB 兩階段契約、RLS、Bucket 設定、測試已完成；可信編排器（Edge Function）與上載／審核 UI 屬 Stage 2 工作，见 [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)。

### 退回 / 需要修訂

- `review_contribution(id, 'REJECTED', note)`：ADD_IMAGE 的 PENDING metadata 同步設 `review_status='REJECTED'`、reviewer/reviewed_at；檔案留在 `bookstore-pending`，不搬移、不公開。無 note 會回 `REVIEW_NOTE_REQUIRED`。
- `NEEDS_REVISION`：只改 contribution 狀態與 note；圖片 metadata 仍 PENDING。原投稿 payload 不可改，使用者需重新提交（或由編排器擴充修訂流程）。
- 已 APPROVED/REJECTED 為終態，不可再審。

### 刪除 / 替換

- **替換**：新圖片走完整 ADD_IMAGE → 審核流程；核准新封面（`payload.is_cover=true`）時 RPC 先取消舊封面再設新封面（部分唯一索引保持）。之後管理員可刪除舊圖。
- **刪除**：
  1. `select public.admin_delete_bookstore_image(image_id)`（ADMIN；RPC 只刪 metadata 並寫 DELETE audit，**不直接改 storage.objects**）。
  2. 編排器在呼叫 RPC 前先讀取/記錄圖片的 bucket/path，RPC 成功後用 Storage API 刪除對應物件；若 Storage API 刪除失敗，重試清理（公開 URL 可能短暫仍可讀，屬待重試狀態，需監控）。
  - 直接由 RPC 刪 `storage.objects` 而未經 Storage API 會留下後端 orphan bytes；本專案不做此操作。
- 使用者可刪除自己仍為 PENDING/REJECTED 的 metadata（RLS）與對應 pending 物件（Storage DELETE policy），適用於重新上載；已送審/已核准的圖片不可由使用者刪除。

## 5. Storage 與 metadata RLS（其實際政策）

### `storage.objects`

| Policy                            | Command / Role             | 條件                                                                                                                                                                                       |
| --------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `hkb_pending_select_own_or_staff` | SELECT authenticated       | `bucket_id='bookstore-pending'` 且（`foldername[1]=auth.uid()` 或 `is_moderator_or_admin()`）                                                                                              |
| `hkb_pending_insert_own`          | INSERT authenticated       | pending bucket；`foldername[1]=auth.uid()`；`array_length(foldername)=2`；`foldername[2]` 是自己的 ADD_IMAGE contribution 且狀態 PENDING/NEEDS_REVISION；名稱符合 UUID/UUID/安全檔名 regex |
| `hkb_pending_delete_own`          | DELETE authenticated       | pending bucket；自己的資料夾；contribution 是自己的 ADD_IMAGE 且 PENDING/NEEDS_REVISION（可清理未送審/需修訂者）                                                                           |
| `hkb_public_select_all`           | SELECT anon, authenticated | `bucket_id='bookstore-public'`（公開讀取；bucket 本身也是 public）                                                                                                                         |

- **沒有** authenticated/anon 對 `bookstore-public` 的 INSERT / UPDATE / DELETE policy：RLS 拒絕；只有 `service_role`（bypass RLS，編排器）可透過 Storage API 寫入。`postgres` 在測試 bootstrap 中模擬 service role。
- `bookstore-pending` 沒有 anon SELECT policy：未知路徑無法列出/讀取；Storage API 需要 authenticated JWT 且符合本人或 staff。
- 不提供 pending UPDATE policy：替換＝刪除後重新上載，或管理員走刪除流程。
- 上載 policy 只按副檔名與路徑驗證；MIME/size 由 bucket allow-list 與 metadata CHECK 把關。

### `public.bookstore_images`

| Policy                                   | Command / Role             | 條件                                                                                                                                                              |
| ---------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bookstore_images_select_public`         | SELECT anon, authenticated | `is_public AND review_status='APPROVED' AND copyright_status IN (三種) AND storage_bucket='bookstore-public'`                                                     |
| `bookstore_images_select_own`            | SELECT authenticated       | `uploaded_by = auth.uid()`                                                                                                                                        |
| `bookstore_images_select_staff`          | SELECT authenticated       | `is_moderator_or_admin()`                                                                                                                                         |
| `bookstore_images_insert_member_pending` | INSERT authenticated       | 自己上載、pending bucket/path `{uid}/{contribution_id}/...`、PENDING/PENDING、非公開、非封面、contribution 是自己針對同書店的 ADD_IMAGE 且 PENDING/NEEDS_REVISION |
| `bookstore_images_insert_admin`          | INSERT authenticated       | ADMIN 且 `uploaded_by=auth.uid()`（仍受 table CHECK；正式流程仍用 RPC）                                                                                           |
| `bookstore_images_delete_own_pending`    | DELETE authenticated       | 自己、pending、非公開、PENDING/REJECTED                                                                                                                           |
| `bookstore_images_update_admin`          | UPDATE authenticated       | ADMIN break-glass；不能用來搬移實體檔案，正式流程用編排器 + RPC                                                                                                   |
| `bookstore_images_delete_admin`          | DELETE authenticated       | ADMIN；正式流程使用 `admin_delete_bookstore_image`                                                                                                                |

前端 mapper 對 `bookstore_images_select_own/staff` 可能回傳的私有列再做一次 `is_public && APPROVED && bucket==='bookstore-public'` 過濾，避免 staff/上載者在公開目錄看到未核准圖片。

## 6. 遷移與備份設計

### 遷移（環境／Bucket／版本）

1. **Schema/政策**：以 `supabase db push` 套用 migration；bucket 設定 idempotent upsert，policy 重建。切勿在 Dashboard 手改 bucket public 標記（會破壞私有性）。
2. **環境搬遷**（dev → staging → prod）：
   - 先用 `export-data` 匯出公開 metadata 快照（只包含 `bookstore-public` 的 `storage_path`，不含二進位檔）。
   - 用 Storage API/`supabase storage` CLI 依 `bookstore_images` 清單，把 `bookstore-public` 物件逐一複製到新環境相同路徑（保留 `{bookstore_id}/{image_id}/{filename}`），不要搬 `bookstore-pending` 到新環境的公開 Bucket；pending 僅在需要保留待審隊列時搬入新環境 **pending** Bucket。
   - 匯入 PostgreSQL 正式資料（或還原 dump），核對每個 public metadata 的 `storage_path` 在目標 Bucket 存在且大小/SHA-256 相符；缺檔圖片應下架 (`is_public=false`/reject) 而非留下壞連結。
   - 切勿只 `pg_dump`/restore `storage.objects` 而不搬 S3/檔案後端；兩者必須一致。
3. **Bucket 名稱或路徑規範變更**：以新 bucket 並行建立，編排器雙寫/逐步切換，DB migration 更新 `storage_bucket`/`storage_path` 與 constraints；禁止原地大批 UPDATE 路徑。
4. **Storage 後端版本**：本專案針對 storage-api v1.112.34（查驗 `storage.foldername` 及 S3 key `tenant/bucket/name`）設計；升級 Supabase 時應在 staging 跑 storage policy 測試與一次真實 copy 流程。

### 備份與還原

| 對象                                                   | 方法                                                                                        | 頻率建議                        | 還原順序                                                             |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------------------- |
| PostgreSQL（含 `bookstore_images` metadata、RLS、RPC） | Supabase 每日自動備份（PITR 若方案支援）＋定期 `pg_dump`（schema + data，排除 auth secret） | 每日；重大 migration 前手動快照 | 1. 還原 DB                                                           |
| `bookstore-public` 物件                                | Supabase Storage 備份／S3 版本控制或 `rclone`/`supabase storage` 同步至獨立備份 bucket/帳號 | 每日或每次批量匯入後            | 2. 還原 public bucket 物件（同一 tenant/bucket/name 或新專案重對應） |
| `bookstore-pending` 物件                               | 私有備份 bucket（同公開 Bucket 工具，但保持私有）                                           | 每週或按量                      | 3. 還原 pending（如需保留待審）                                      |
| 正式 JSON 快照                                         | Git 歷史（PR 審核）＋ GitHub release/tag                                                    | 每次核准批次後                  | 以 `data-tools` 匯入還原已審核目錄                                   |
| Secrets / Supabase 設定                                | 密碼管理器；不進 Git                                                                        | 變更時                          | 4. 還原環境變數／Secrets、重新部署 Pages                             |

**還原後一致性檢查（Stage 2 可腳本化）**：

- 對每個 `is_public` 圖片：Storage 物件存在、size 相符、`sha256`（若有）相符、可經公開 URL 讀取。
- 對每個 pending metadata：物件存在於 pending Bucket；不存在則標記 cleanup/revise。
- 對每個 `storage.objects` 在 `bookstore-public` 但無對應 approved metadata 的孤兒：列出並依授權狀態刪除（洩漏/版權風險）。
- 備份還原演練應在 staging 進行並記錄；Stage 1 未執行實際雲端備份還原。

## 7. 測試證據

- `tests/database/schema.test.ts`：圖片狀態 CHECK、MIME/副檔名、大小上限 5 MiB+1 拒絕、路徑格式、封面唯一、位置複合 FK。
- `tests/database/moderation.test.ts`：
  - 缺版權 → `COPYRIGHT_REQUIRED`，無變更。
  - 有版權但未先 copy 公開物件 → `STORAGE_NOT_READY`，無變更。
  - 模擬 Storage API copy 後核准 → metadata 轉公開、封面替換、audit、public 物件可見、pending 清理後只剩公開檔。
  - 第二張封面替換舊封面。
  - ADMIN metadata 刪除 + 模擬 Storage API 清理 + audit DELETE。
  - 圖片被拒：metadata REJECTED、檔案留在 pending、anon 不可見。
- `tests/database/storage.test.ts`：pending 上載路徑隔離、他人貢獻/他人資料夾/公開 bucket/非法副檔名/過深路徑/anon 全部拒絕；owner 刪除；metadata RLS；public 只看到 approved+copyright cleared；client 不可改/刪 public 物件或把 pending 改 bucket。
- `tests/database/security.test.ts`：bucket 設定、`storage.objects` RLS 啟用。

全部 32 個 DB 測試通過；**尚未** 在真實 Supabase Storage API 上執行 actual `.copy()`/`.remove()` 或 Edge Function 編排（見 [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)）。
