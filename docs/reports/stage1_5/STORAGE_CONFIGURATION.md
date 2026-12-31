# Storage Configuration

- **Supabase 專案**：`hk-bookstore-atlas-staging`（ref `yexmvjeowzawkrtzlbfs`）
- **狀態**：Buckets、限制、RLS policies 已由 migration `20261231000700_storage.sql` 部署；本階段以**真實 Storage HTTP API** 驗證權限矩陣；未實作/未宣稱完成圖片審核編排器（Stage 2）。

## 1. 雲端 Buckets（實際查詢 `storage.buckets`）

| Bucket              | public                   | file_size_limit    | allowed_mime_types                                    |
| ------------------- | ------------------------ | ------------------ | ----------------------------------------------------- |
| `bookstore-pending` | **false**（私有）        | 5,242,880（5 MiB） | `image/jpeg`, `image/png`, `image/webp`, `image/avif` |
| `bookstore-public`  | **true**（公開唯讀展示） | 5,242,880          | 同上                                                  |

- 路徑規範：pending `{user_id}/{contribution_id}/{filename}`；public `{bookstore_id}/{image_id}/{filename}`。
- `storage.objects` RLS 已啟用。

## 2. Storage Policies（實際存在於雲端）

| Policy                            | Command | 對象 / 條件（摘要）                                                                                                                                                       |
| --------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hkb_pending_select_own_or_staff` | SELECT  | 物件屬主（路徑 `foldername[1] = auth.uid()`）或 `is_moderator_or_admin()`                                                                                                 |
| `hkb_pending_insert_own`          | INSERT  | authenticated；`foldername[1] = auth.uid()`、路徑三段（`foldername` 長度 2）、第二段為自己仍處於 PENDING/NEEDS_REVISION 的 `ADD_IMAGE` contribution、檔名安全且為允許圖檔 |
| `hkb_pending_delete_own`          | DELETE  | 屬主且對應 contribution 仍開放                                                                                                                                            |
| `hkb_public_select_all`           | SELECT  | 允許讀取（bucket public）——**無任何 client INSERT/UPDATE/DELETE policy**；只有 service_role/編排器可寫 public bucket                                                      |

- 說明：真實 Supabase `storage.foldername(name)` 不含檔名，故 pending 三段路徑的 `foldername` 陣列長度為 **2**（Stage 1 設計）。

## 3. 真實 Storage API 驗證（70 項雲端檢查中的 Storage 部分，全部通過）

測試用 member1（MEMBER，擁有待審 `ADD_IMAGE` contribution）、member2（MODERATOR，由 ADMIN 以 RPC 提升）、member3（普通 MEMBER）、admin（ADMIN）；1×1 JPEG（160 bytes）與無害測試內容。**全程未上傳任何檔案到 `bookstore-public`**；staging 最後 `storage.objects=0`。

### 3.1 上傳權限矩陣

| 測試                                                                 | 實際回應                                                                              | 結果                                 |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------ |
| 屬主上傳到自己的 pending 路徑（有開放 ADD_IMAGE contribution）       | HTTP 200，回傳 `Key: bookstore-pending/<uid>/<cid>/stage15-test.jpg` 與 Id            | **允許（符合設計）**                 |
| anon（只帶 apikey）上傳 pending                                      | HTTP 400（內部 `statusCode 403`，`row-level security policy`，`AccessDenied`）        | **拒絕**                             |
| 其他普通會員（member3）上傳到 member1 的資料夾                       | 400 / 403 `row-level security policy`                                                 | **拒絕**                             |
| 普通會員在自己的資料夾但沒有開放 ADD_IMAGE contribution              | 400 / 403 `row-level security policy`                                                 | **拒絕**                             |
| member1 用「書店公開路徑形狀」上傳到 pending（無對應開放 ADD_IMAGE） | 400 / 403 `row-level security policy`                                                 | **拒絕**                             |
| member1 上傳到 `bookstore-public` bucket                             | 400（內部 403 `row-level security policy`）                                           | **拒絕**（client 不可寫公開 bucket） |
| 不允許 MIME：`text/plain`（`.txt`）上傳 pending                      | 400（內部 415 `invalid_mime_type`，「mime type text/plain is not supported」）        | **拒絕**                             |
| 超過 5 MiB（5 MiB + 10 bytes，`image/jpeg`）                         | 400（內部 413 `Payload too large`，「The object exceeded the maximum allowed size」） | **拒絕**                             |

### 3.2 下載 / 私有性

| 測試                                                           | 實際回應                                        | 結果               |
| -------------------------------------------------------------- | ----------------------------------------------- | ------------------ |
| 屬主經 authenticated endpoint 下載 pending                     | 200，160 bytes（JFIF）                          | 允許               |
| 其他普通會員（member3）下載同一 pending 物件                   | 400（內部 404 `Object not found`，`NoSuchKey`） | **拒絕（不可見）** |
| MODERATOR 下載 pending 物件（審核用途）                        | 200，160 bytes                                  | 允許（staff）      |
| anon 經 `/storage/v1/object/public/bookstore-pending/...` 讀取 | 400（內部 404 `Bucket not found`）              | **拒絕**           |

### 3.3 圖片 metadata RLS 與兩階段合約

| 測試                                                                                                                                           | 實際回應                                                                                                                              | 結果                        |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| 會員嘗試登記「已公開」metadata（`storage_bucket=bookstore-public`、`is_public=true`、`review_status=APPROVED`、`copyright_status=AUTHORIZED`） | 403 `new row violates row-level security policy for table "bookstore_images"`                                                         | **拒絕**                    |
| 屬主登記 pending metadata（`is_public=false`、`review_status=PENDING`、`copyright_status=PENDING`）                                            | 201                                                                                                                                   | 允許                        |
| anon 讀取該 pending metadata                                                                                                                   | 200 `[]`                                                                                                                              | 不可見                      |
| 其他普通會員（member3）讀取                                                                                                                    | 200 `[]`                                                                                                                              | 不可見                      |
| 屬主讀取                                                                                                                                       | 200，1 列 pending                                                                                                                     | 可見                        |
| MODERATOR 讀取                                                                                                                                 | 200，1 列                                                                                                                             | staff 可見                  |
| ADMIN 在**沒有公開副本**下呼叫 `review_contribution` 核准 ADD_IMAGE（`p_copyright_status=AUTHORIZED`）                                         | **HTTP 500 `STORAGE_NOT_READY`**（`P0002`，訊息要求先以 Storage API copy 至 `bookstore-public/<bookstore_id>/<image_id>/<filename>`） | **符合兩階段契約**          |
| 上述失敗後狀態                                                                                                                                 | contribution `status=PENDING`；metadata `review_status=PENDING, is_public=false, storage_bucket=bookstore-pending`                    | **交易回滾，無部分寫入**    |
| 公開 bucket 物件數                                                                                                                             | `storage.objects where bucket_id='bookstore-public'` → **0**                                                                          | 無未審核圖片公開            |
| 屬主經 Storage API 刪除 pending 物件                                                                                                           | 200 `Successfully deleted`                                                                                                            | 允許（開放中 contribution） |
| 刪除後 `storage.objects` 總數                                                                                                                  | **0**                                                                                                                                 | 已清理                      |

## 4. 尚未實作 / Stage 2 範圍（不可宣稱可用）

1. **可信伺服器端編排器未實作**：核准 ADD_IMAGE 需要在 Edge Function／受保護後端以 service 權限呼叫 Storage API（copy pending → public，再呼叫 `review_contribution`；失敗補償、成功清理 pending）。目前資料庫層已完備並經真實雲端驗證（缺副本即 `STORAGE_NOT_READY` 並回滾），但沒有該編排器時，**圖片核准流程在 hosted Supabase 尚未端到端可用**。
2. **圖片上載 UI 未實作**：投稿頁的「新增門店照片」標示「照片上載介面籌備中」；沒有檔案選取、EXIF、SHA-256、進度或 metadata 登記流程。
3. **審核工作台未實作**：無圖片預覽、核准／退回／需修訂 UI。
4. **管理員刪除圖片**：`admin_delete_bookstore_image` 只刪 metadata；Storage 實體清理需編排器（未實作）。
5. **未測試**：公開 bucket 經 Storage API 由 service 角色寫入／讀取（Stage 2 編排器完成後測試）；孤兒物件清理排程；備份還原演練。
6. **Service Role Key**：未存入 GitHub、未進入任何前端建置或倉庫；僅在本次伺服器端驗證腳本以記憶體/暫存檔短暫使用，暫存檔已刪除。

## 5. 結論

- Bucket 建立、私有／公開屬性、5 MiB 與 4 種 MIME 限制、4 條 Storage policies、路徑隔離、未審核圖片不可公開、兩階段核准契約在**真實 Supabase 雲端**全部驗證通過。
- 圖片端到端（上載 UI → 審核 → 公開）仍屬 Stage 2；本階段沒有將任何未審核圖片放入 `bookstore-public`。
