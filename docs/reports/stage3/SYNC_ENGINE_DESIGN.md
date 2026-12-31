# GitHub JSON 快照 → Supabase 同步引擎設計（Stage 3-B）

## 1. 邊界與原則

- 正式資料唯一來源是 Git 的 `data/snapshots/bookstores.json`；同步引擎以指定 commit 的 Git blob 為輸入（`git show <commit>:data/snapshots/bookstores.json`），不讀取可變的本機工作檔。
- 只允許 `local` 與 `staging`；`production` 在 validate 與 CLI 層都被拒絕。Stage 3 未開通 production 同步。
- 同步**永不刪除**書店；缺少於目標快照的現有書店會產生衝突 `REMOVED_BOOKSTORE_UNSUPPORTED`，結業／停業只能透過快照中的正式狀態欄位表達。
- 保留所有歷史：`bookstores` 與子表更新仍會觸發既有 `audit_logs` 審計觸發器；同步自身另有不可覆寫的 `sync_runs` 審計列。
- 不新增或移除圖片列：新書店帶圖片、或既有書店在資料庫有圖片但目標快照移除，會被拒絕（`IMAGE_SYNC_UNSUPPORTED` / `IMAGE_REMOVAL_UNSUPPORTED`），屬 Stage 5 圖片中繼資料邊界；既有圖片的描述／版權等欄位更新允許，分類為 `IMAGE_REFERENCE_CHANGE`。

## 2. 資料庫 migration

`supabase/migrations/20270101000100_sync_state.sql` 新增兩張伺服器專用表，啟用 RLS 並撤銷 `public, anon, authenticated` 全部權限：

### `public.sync_runs`

| 欄位                                                                                                                                  | 說明                                  |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `sync_id` (PK, uuid)                                                                                                                  | 每次嘗試的唯一編號                    |
| `git_commit_sha`                                                                                                                      | 目標 commit（40 或 64 位小寫 hex）    |
| `data_version`, `schema_version`, `snapshot_hash`                                                                                     | 快照 metadata 與內容雜湊              |
| `semantic_hash`                                                                                                                       | 去除易變欄位後的業務語意雜湊          |
| `target_environment`                                                                                                                  | `local` / `staging`                   |
| `snapshot_path`                                                                                                                       | 預設 `data/snapshots/bookstores.json` |
| `status`                                                                                                                              | 見下方狀態機                          |
| `started_at`, `completed_at`                                                                                                          | 起訖時間                              |
| `inserted_count`, `updated_count`, `deactivated_count`, `relocated_count`, `closed_count`, `reactivated_count`, `image_changed_count` | plan 摘要計數                         |
| `error_code`, `error_summary`                                                                                                         | 失敗代碼與去識別化摘要                |
| `plan_hash`                                                                                                                           | 已確認的 plan id                      |

索引：`(target_environment, started_at desc)`、`(status)`。

### `public.sync_state`

每個環境一列（`environment` PK）：`last_commit_sha`、`last_snapshot_hash`、`last_semantic_hash`、`last_data_version`、`last_sync_id`（參照 `sync_runs`）、`updated_at`。只用於冪等判斷、舊 commit 拒絕與漂移偵測。

### 權限

- 遷移不授予任何用戶端角色存取。
- Staging 只建立專用 `hkb_sync` 登入角色（`BYPASSRLS` 以越過 RLS，但以明確 table GRANT 限制可存取表：書店／位置／分類關聯／營業時間／來源可讀寫，圖片只讀寫更新，`sync_runs`／`sync_state` 可讀寫，`categories` 唯讀）；`profiles` 與 `contributions` 無權限。密碼只存於 GitHub environment secret `SUPABASE_SYNC_DATABASE_URL`。

## 3. 快照驗證（validate）

`validateSyncSnapshot()` 重用 `@hkb/data-tools` 既有快照驗證與 canonical hash：

1. 環境只能是 `local` / `staging`（`TARGET_ENVIRONMENT_FORBIDDEN` / `INVALID_TARGET_ENVIRONMENT`）。
2. commit 必須是完整 40 或 64 字元小寫 hex（`INVALID_COMMIT_SHA`）。
3. 快照必須符合 JSON Schema（`validateSnapshotData`）、`schema_version` 相符（`UNSUPPORTED_SCHEMA_VERSION`）、`content_hash` 相符（`CONTENT_HASH_MISMATCH`）。
4. 計算 **semantic hash**：`normalizeSnapshotForSync` 移除每間書店的 `version`、`updated_at`（由資料庫觸發器維護的易變值）、將 `opening_hours` 的 `HH:MM:SS` 正規化為 `HH:MM`、按 id 排序所有集合，再以 canonical JSON 做 SHA-256。資料庫匯出結果因此可與 Git 快照直接比較。

## 4. 差異與 plan

`buildSyncPlan(target, current, meta)` 對正式資料庫目前的匯出快照（與目標相同 schema）逐間比較，輸出：

- `INSERT`：新書店。
- `UPDATE`：純文字／分類／來源／營業時間等欄位更新。
- `RELOCATE`：主要地點（district、address、lat/lng、place id、branch_name 等）改變。
- `CLOSE`：狀態轉為 `PERMANENTLY_CLOSED`。
- `DEACTIVATE`：狀態轉為 `TEMPORARILY_CLOSED` / `MOVED` / `UNKNOWN`。
- `REACTIVATE`：由非 `OPEN` 轉回 `OPEN`。
- `IMAGE_REFERENCE_CHANGE`：既有圖片列欄位更新。
- 多個動作可同時出現在 `actions`（例如 `CLOSE` + `UPDATE`、`RELOCATE` + `UPDATE`），`action` 取主要動作。

衝突會令 `plan.valid = false`：`REMOVED_BOOKSTORE_UNSUPPORTED`、`SLUG_OWNED_BY_OTHER_ID`、`IMAGE_SYNC_UNSUPPORTED`、`IMAGE_REMOVAL_UNSUPPORTED`。`planId` 是 plan 內容（含環境、commit、snapshot hash、semantic hash、base semantic hash、items、conflicts）的 canonical SHA-256，可供 execute 以 `--plan-id` 確認沒有中途變更。

## 5. Execute 流程與狀態機

狀態：`RUNNING` → `SYNCED` / `VALIDATION_FAILED` / `VERSION_CONFLICT` / `EXECUTION_FAILED` / `VERIFY_FAILED` / `INTERRUPTED`，另有 `ALREADY_SYNCED`（重複執行）。

流程：

1. 取得 PostgreSQL session advisory lock（`pg_try_advisory_lock(hashtext('hkb-bookstore-sync'))`）。取不到鎖時不寫入資料，回傳 `EXECUTION_FAILED` / `SYNC_LOCKED`。
2. 取得鎖後，把同一環境仍停在 `RUNNING` 的殘留 run 標記為 `INTERRUPTED`（崩潰恢復）。
3. 驗證快照；不合法時記錄 `VALIDATION_FAILED`（不修改業務資料）。
4. 在同一資料庫連線以 repeatable-read 匯出目前 DB 快照，計算目前 semantic hash；讀取 `sync_state`：
   - 若 DB 業務狀態 ≠ 上次同步記錄的 semantic hash → `VERSION_CONFLICT` / `DATABASE_DRIFT`，拒絕覆寫外部修改。
   - 若 `last_snapshot_hash` 相同 → 記錄 `ALREADY_SYNCED`，不做任何寫入。
   - 若同一 commit 但快照雜湊不同 → `VERSION_CONFLICT` / `COMMIT_HASH_MISMATCH`。
   - 若 `isAncestor(targetCommit, lastSyncedCommit)` 為真（舊 commit）→ `VERSION_CONFLICT` / `OLD_COMMIT_REJECTED`。
5. 建立 plan；有衝突 → `VALIDATION_FAILED` / `PLAN_CONFLICT`。若呼叫端提供 `expectedPlanId` 而不同 → `VERSION_CONFLICT` / `PLAN_MISMATCH`。
6. 先寫入 `sync_runs` (`RUNNING`)（此列在業務交易之外，所以失敗時仍能記錄結果）。
7. 在單一交易中套用所有 item：
   - `INSERT`：插入 `bookstores`（帶入快照的 id、slug、version、時間等）及 locations／categories／opening_hours／data_sources；以 `app.suppress_bookstore_touch` 避免子表插入重複 bump 版本。
   - 既有書店：更新書店欄位，重設／更新 locations，重建 categories／opening_hours／data_sources，更新既有圖片欄位；保留同 id 的主鍵與審計歷史。
   - 交易內重新匯出快照，計算 semantic hash；不相等即丟 `SyncVerifyError` 並回滾整個業務交易。
   - 全部成功才更新 `sync_state` 並把 `sync_runs` 改為 `SYNCED`，提交交易。
8. 失敗時 rollback 業務交易；`sync_runs` 更新為 `EXECUTION_FAILED` 或 `VERIFY_FAILED`，含錯誤摘要（資料庫 URL 於 CLI 輸出前會被替換為 `[REDACTED_DATABASE_URL]`）。

## 6. Verify 與 Status

- `verify`：重新驗證目標快照，匯出目前 DB 並比較 semantic hash；相同回 `VALID`，否則 `MISMATCH`。不做寫入。
- `status`：只顯示最近 20 筆該環境 `sync_runs` 與 `sync_state` 指標。

## 7. CLI

```bash
pnpm data:sync:validate -- --env staging --commit <SHA>
pnpm data:sync:diff     -- --env local   --commit <SHA>
pnpm data:sync:plan     -- --env staging --commit <SHA>
pnpm data:sync:execute  -- --env staging --commit <SHA> --plan-id <sha256:...>
pnpm data:sync:verify   -- --env staging --commit <SHA>
pnpm data:sync:status   -- --env staging
```

環境變數：`DATABASE_URL`（本機）或 `SUPABASE_SYNC_DATABASE_URL`（GitHub environment `data-sync` secret，優先使用）。`--snapshot-path` 可覆寫快照路徑但會納入驗證／記錄。CLI 以 `git show <commit>:<snapshot-path>` 讀取不可變內容。

## 8. 遷移與舊功能相容

- 既有 `exportSnapshot` 重構為 `exportSnapshotFromClient(client)` + 交易外層 wrapper，公開 API 與輸出格式不變；`import`、`validate`、`schema` 等 Stage 1/2 功能保留，所有舊整合測試通過。
- 新增 migration 不更改任何既有表結構或約束，只新增兩張表與索引；local DB 測試 migration 數由 7 增至 8。
