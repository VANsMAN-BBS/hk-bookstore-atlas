# Staging 真實驗證報告

> 本文件在合併到 `main` 後以受保護的 `data-sync` environment 與 `Snapshot Sync (Staging)` workflow 實際驗證空快照同步；以下數值於驗證完成後更新。

## 1. 環境與保護

- Supabase project：`hk-bookstore-atlas-staging`，ref `yexmvjeowzawkrtzlbfs`，region `ap-southeast-1`，狀態 `ACTIVE_HEALTHY`。
- **production 從未使用**；同步 CLI 亦硬性拒絕 `production`。
- GitHub Environment：`data-sync`，deployment branch policy 只允許 `main`。
- Secret：`SUPABASE_SYNC_DATABASE_URL`（environment secret，只存在於 GitHub；文件與日誌不出現密碼或完整 URL）。
- DB 角色：`hkb_sync`（專用登入角色，`BYPASSRLS` + 明確 table GRANT，非 superuser / 非 service_role）。
- Migration `20270101000100_sync_state` 已套用至 staging，`supabase_migrations.schema_migrations` 版本為 `20270101000100`。
- 在同步前，staging `bookstores` 關聯表為 0 筆，`sync_runs` 為 0 筆，`sync_state` 為 0 筆。

## 2. 驗證方法

1. 合併 Stage 3 至 `main`（快照仍為 0 間書店；不寫入任何原始或未核實書店）。
2. `gh workflow run sync-snapshot.yml --ref main` 觸發 staging workflow；workflow 在 `data-sync` environment 執行：
   - 驗證 workflow ref 必須為 `refs/heads/main`；
   - 以 `git show <commit>:data/snapshots/bookstores.json` 讀取快照；
   - `pnpm repo:check`、`pnpm validate:data`；
   - `data:sync:validate` → `data:sync:plan`（取得 planId）→ `data:sync:execute --plan-id` → `data:sync:verify` → `data:sync:status`。
3. 再次以同一 commit dispatch，驗證第二次為 `ALREADY_SYNCED` 且 `verify` 仍 `VALID`。
4. 透過 Supabase Management API 查詢 staging `sync_runs`、`sync_state` 與書店關聯表列數作獨立佐證。

## 3. 驗證結果

| 項目                                              | 結果                                |
| ------------------------------------------------- | ----------------------------------- |
| Workflow run（第一次，空快照）                    | `<待填：run id / URL / conclusion>` |
| Execute 狀態                                      | `<待填：SYNCED>`                    |
| Plan items / inserted / updated                   | `0 / 0 / 0`（空快照）               |
| Verify                                            | `<待填：VALID>`                     |
| Workflow run（第二次，idempotency）               | `<待填：run id / URL / conclusion>` |
| 第二次 Execute 狀態                               | `<待填：ALREADY_SYNCED>`            |
| `sync_state` last_commit_sha / last_snapshot_hash | `<待填>`                            |
| `sync_runs` 狀態列表                              | `<待填：SYNCED, ALREADY_SYNCED>`    |
| `bookstores` 列數（staging）                      | 0（空快照，無未核實資料寫入）       |
| `schema_migrations` 最大版本                      | `20270101000100`                    |

## 4. 非空資料的邊界

本次**沒有**在 staging 寫入任何非空書店資料：原始抽取的 127 個候選全部 `UNVERIFIED`、`READY_FOR_SUBMISSION = 0`，依規則不得寫入正式快照或 staging。非空同步（INSERT / UPDATE / RELOCATE / CLOSE / DEACTIVATE / REACTIVATE / IMAGE_REFERENCE_CHANGE、交易回滾、併發鎖、舊 commit、漂移、恢復）已在本機真實 PostgreSQL 16 測試容器驗證，見 [TEST_REPORT.md](TEST_REPORT.md)；雲端非空同步維持 **未驗證（BLOCKED_PENDING_VERIFIED_DATA）**，見 [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)。

## 5. 自動同步觸發

`sync-snapshot.yml` 在 `main` 上的 `data/snapshots/bookstores.json` 變更時自動觸發（push path filter），亦可由維護者在 `main` 上手動 dispatch 指定既有 main commit。未來經 Stage 2 審核合併第一批已核實書店到正式快照時，workflow 會自動把它們同步到 staging；本次交付不預先建立任何虛構書店資料。
