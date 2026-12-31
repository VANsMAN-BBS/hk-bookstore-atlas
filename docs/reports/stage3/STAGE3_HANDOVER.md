# Stage 3 接手與維護指南

## 1. 日常流程（資料管理員）

1. 在專案根目錄（`<PROJECT_ROOT>`）執行 `pnpm data:intake:build`（如無截圖轉錄檔，需先依 `docs/DATA_INTAKE.md` 準備 `maintenance/local/bookstore-intake/source-transcriptions.json`；原始來源唯讀）。
2. 開啟 `maintenance/local/bookstore-intake/香港书店资料管理.xlsx`，在 `Master`、`Duplicates`、`Submission Queue` 工作表核實及編輯；把 `verification_status` 改 `VERIFIED`、`submission_status` 改 `READY_FOR_INTAKE`，並更新 Queue readiness。
3. 執行閘門：

   ```bash
   pnpm data:intake:validate
   pnpm data:intake:diff -- --out maintenance/local/bookstore-intake/diff-vs-formal-snapshot.json
   pnpm data:intake:export -- --confirm --reviewer "<REVIEWER>" \
     --out maintenance/local/bookstore-intake/exports/candidate-changes.json
   ```

4. 將已確認候選依 Stage 2 流程（Issue Form 或適合的審核 PR）提交，讓維護者審核合併到 `data/snapshots/bookstores.json`；`intake_id` 只作本地對照，不可當正式 `bookstore_id`。

## 2. 自動同步與手動觸發

- 合併到 `main` 且快照檔有變更時，`Snapshot Sync (Staging)` 會自動把快照同步到 staging。
- 手動重跑（只限 main 上已存在 commit）：

  ```bash
  gh workflow run sync-snapshot.yml --ref main -f commit=<40-or-64-char-main-commit>
  gh run list --workflow sync-snapshot.yml --limit 5
  gh run view <run-id> --log
  ```

- 本機對 staging 唯讀檢查（需自行設定 `SUPABASE_SYNC_DATABASE_URL`，不要寫入 repo）：

  ```bash
  pnpm data:sync:status -- --env staging
  pnpm data:sync:verify -- --env staging --commit <commit>
  ```

- `sync_runs` 狀態解讀：

  - `SYNCED`：本次成功套用。
  - `ALREADY_SYNCED`：快照內容與上次同步相同，未重複寫入。
  - `VALIDATION_FAILED`：快照或 plan 衝突；看 `error_code`（`VALIDATION_FAILED` / `PLAN_CONFLICT`）。
  - `VERSION_CONFLICT`：`DATABASE_DRIFT`（DB 被外部修改）、`OLD_COMMIT_REJECTED`、`COMMIT_HASH_MISMATCH`、`PLAN_MISMATCH`；需人工調查，不會覆寫。
  - `EXECUTION_FAILED`：交易已回滾（或 `SYNC_LOCKED` 未進交易）。
  - `VERIFY_FAILED`：交易內讀回不一致，已回滾。
  - `INTERRUPTED`：前次中斷的 `RUNNING` 在下次取得鎖時被標記。

## 3. Staging 設定與密鑰輪換

- 專案：`hk-bookstore-atlas-staging`（ref `yexmvjeowzawkrtzlbfs`）。**不要**在此流程使用 production。
- GitHub environment `data-sync`：只允許 `main` branch；secret `SUPABASE_SYNC_DATABASE_URL`。
- 輪換 DB 密碼：

  1. 以 Supabase Management API SQL 執行 `alter role hkb_sync with password '<NEW_STRONG_PASSWORD>';`（或重新建立角色密碼）。
  2. 以 `gh secret set SUPABASE_SYNC_DATABASE_URL --env data-sync` 更新連線字串（Session Pooler 格式：`postgresql://hkb_sync.<PROJECT_REF>:<PASSWORD>@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres`；`<PROJECT_REF>` 為 `yexmvjeowzawkrtzlbfs`）。
  3. 不把密碼寫入任何檔案、指令紀錄或報告。

- 套用新 migration 至 staging 前，先確認 migration 已在 local DB 測試 `pnpm db:test:reset && pnpm test:integration`，再以 Management API 套用並在 `supabase_migrations.schema_migrations` 記錄版本。

## 4. 本機測試指令

```bash
pnpm install --frozen-lockfile
pnpm repo:check
pnpm typecheck
pnpm lint
pnpm format:check
pnpm validate:data
pnpm test:unit
pnpm test:web
pnpm build
pnpm verify:pages

# 真實 PostgreSQL（Docker）
pnpm db:test:start
pnpm db:test:reset
pnpm test:db
pnpm test:data:integration
pnpm db:test:stop
```

- 本機同步 CLI 需 `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55432/atlas_test`（僅測試 DB），例如：

  ```bash
  pnpm data:sync:validate -- --env local --commit <sha>
  pnpm --silent data:sync:plan -- --env local --commit <sha>
  pnpm data:sync:execute -- --env local --commit <sha> --plan-id <plan-id>
  pnpm data:sync:verify -- --env local --commit <sha>
  pnpm data:sync:status -- --env local
  ```

- `pnpm` 指令可能把 `$ tsx ...` 回顯寫到 stdout；需要解析 JSON 時加 `--silent`。

## 5. 故障排除

| 症狀                                  | 處理                                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Workflow 被環境保護擋住               | 確認 workflow run 的 ref 是 `main`，且 dispatch 的 commit 是 main 的祖先                                |
| `SYNC_LOCKED`                         | 另一個同步正在執行；等其結束或檢查是否有殘留連線持有 advisory lock                                      |
| `DATABASE_DRIFT`                      | 不要直接重試覆寫；先比較 DB 現況（`pnpm data:export` 或查詢）與最後同步快照，人工確認後再走正式變更流程 |
| `OLD_COMMIT_REJECTED`                 | 目標 commit 比最後同步 commit 舊；改 dispatch 最新 main commit                                          |
| `VALIDATION_FAILED` / `PLAN_CONFLICT` | 看 `error_code` 與 plan.conflicts；常見是圖片新增／移除或快照移除書店                                   |
| `pnpm data:intake:validate` 報錯      | 修正工作簿紅字欄位（枚舉、座標範圍、來源參照、已核實必填）後重跑                                        |
| Staging 沒有自動同步                  | 確認 push 是否真的改到 `data/snapshots/bookstores.json`，或手動 dispatch；檢查 Actions 是否停用         |

## 6. 下一步建議

1. 人工核實第一批真實書店（優先補地址、座標、分類與營業狀態），處理 `Duplicates` 的 40 個 UNRESOLVED 配對與 25 個合併候選覆核。
2. 首個已核實候選合併到正式快照後，觀察 staging workflow 的非空 INSERT/UPDATE 結果與 `sync_runs`，補上非空雲端驗證證據。
3. Stage 5 再處理圖片二進位、版權審核與公開圖片切換；不要在同步層繞過 Stage 5 邊界。
4. 依 Stage 2.5 既有方針，未來再評估 production 同步、備份／還原演練與雙人覆核。
