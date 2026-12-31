# Stage 3 測試與驗證報告

> 權威結果以最終 `main` HEAD 的 CI／Deploy run 與 staging workflow run 為準；以下數值於合併與 staging 驗證後更新。

## 1. 測試策略

- **單元測試**（`pnpm test:unit`）：既有資料工具、字典、workflow 靜態安全測試，加上 Stage 3 新測試：

  - `packages/data-tools/tests/sync.test.ts`：快照驗證、production 拒絕、commit 格式、semantic hash 易變欄位、plan 動作分類（INSERT / UPDATE / RELOCATE / CLOSE / DEACTIVATE / REACTIVATE / IMAGE_REFERENCE_CHANGE）、圖片限制、移除書店與 slug 衝突。
  - `scripts/data-intake/data-intake.test.ts`：簡繁／地區正規化、陳列名稱、狀態判斷、去重與模糊合併邊界、工作簿真實讀寫與驗證、圖片目錄與重複雜湊、validate/diff/export 閘門與人工確認。

- **Web 測試**（`pnpm test:web`）：既有前端測試，無 Stage 3 前端改動。
- **真實 PostgreSQL 資料庫測試**（`pnpm test:db`）：migration、約束、審計、RLS、storage、既有 moderation 等；Stage 3 新增第 8 個 migration 後全部重跑。
- **資料工具整合測試**（`pnpm test:data:integration`）：既有 import/export + 新 `tests/data-tools/sync.integration.test.ts`（11 個測試情境）：

  1. 空快照 validate/diff/execute/verify/status，重複執行 `SYNCED` → `ALREADY_SYNCED`。
  2. 插入完整書店、read-back、audit 與 idempotency。
  3. UPDATE（metadata、categories、hours、sources）+ RELOCATE（主要地點）並確認 audit 保留舊地址。
  4. CLOSE → REACTIVATE → DEACTIVATE，書店與子資料不刪除、version 提升。
  5. IMAGE_REFERENCE_CHANGE 更新既有圖片 metadata；新增圖片被拒絕。
  6. Advisory lock 擋下併發同步，解鎖後可同步。
  7. 以暫時 trigger 模擬執行失敗，整筆交易 rollback 並記錄 `EXECUTION_FAILED` 與錯誤摘要。
  8. 舊 commit 拒絕、同 commit 不同快照拒絕、plan mismatch 拒絕、資料庫外部修改（drift）拒絕。
  9. 無效快照／production／移除書店衝突記錄失敗且不改資料。
  10. 殘留 `RUNNING` 被標為 `INTERRUPTED` 並在下一次 execute 恢復。
  11. 同步後外部修改令 verify 回報 `MISMATCH`。

- **建置與 Pages 驗證**：`pnpm build`、`pnpm verify:pages`。
- **Repo 檢查**：`pnpm repo:check`（paths、secrets、gitignore、markdown、health）。
- **靜態檢查**：`pnpm typecheck`、`pnpm lint`、`pnpm format:check`。

## 2. 本機結果

| 檢查                                            | 結果                                                                                         |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                | PASS                                                                                         |
| `pnpm repo:check`                               | PASS（5 sections：paths / secrets / gitignore / markdown / health；0 failures / 0 warnings） |
| `pnpm typecheck`                                | PASS                                                                                         |
| `pnpm lint`                                     | PASS                                                                                         |
| `pnpm format:check`                             | PASS                                                                                         |
| `pnpm validate:data`                            | PASS（正式快照仍為 0 間、hash 有效）                                                         |
| `pnpm test:unit`                                | 15 files / 169 tests PASS                                                                    |
| `pnpm test:web`                                 | 9 files / 30 tests PASS                                                                      |
| `pnpm test:db`（真實 PostgreSQL，8 migrations） | 4 files / 32 tests PASS                                                                      |
| `pnpm test:data:integration`                    | 2 files / 16 tests PASS（既有 import/export 5 + 同步 11）                                    |
| `pnpm build`                                    | PASS                                                                                         |
| `pnpm verify:pages`                             | PASS（base `/hk-bookstore-atlas/`，404 fallback 存在）                                       |
| `pnpm data:intake:validate`（實際工作簿）       | PASS：0 errors / 0 warnings（127 masters / 152 sources / 82 duplicates / 127 queue）         |
| `pnpm data:intake:diff`（對正式空快照）         | eligible 0 / blocked 121 / excluded 6（預期：全部未核實）                                    |
| 本機 `data:sync:*` CLI（local test DB，空快照） | validate/plan/execute/verify/status 全部成功；第二次 `ALREADY_SYNCED`                        |
| Staging 空快照 workflow                         | 見 [STAGING_SYNC_VERIFICATION.md](STAGING_SYNC_VERIFICATION.md)                              |

## 3. Staging 真實驗證

- 專案：`yexmvjeowzawkrtzlbfs`（`hk-bookstore-atlas-staging`）。
- 首次 dispatch（run `53001204990`，commit `e3349533…`）因 Linux 下 `--` 分隔符傳遞失敗（未連線／未寫入）；修正於 PR #38（commit `f2bbe0f…`）。
- 第一次成功 workflow dispatch（空快照，run `53001551198`）：結論 `success`，execute `SYNCED`，verify `VALID`，plan/inserted/updated 均 0。
- 第二次 workflow dispatch（同一 commit，run `53001702429`）：結論 `success`，execute `ALREADY_SYNCED`，verify `VALID`。
- Staging DB 查詢證據：`sync_runs` 2 列（`SYNCED`、`ALREADY_SYNCED`）、`sync_state` 1 列（`last_commit_sha=f2bbe0f…`、`last_snapshot_hash=sha256:4f53cda1…`）、`bookstores=0`、`bookstore_locations=0`、`audit_logs=0`、`max_migration=20270101000100`。
- 詳細見 [STAGING_SYNC_VERIFICATION.md](STAGING_SYNC_VERIFICATION.md)。

## 4. CI / Deploy 與最終狀態

- 程式與同步驗證基準 `main` commit：`f2bbe0fc1a4c3b7dff146864ced134f0f29c3c493b3879acb80508fd023f8ab1`（PR #37 合併commit `e3349533…` + PR #38 修正 `f2bbe0f…`）；其後只有文件更新提交。
- PR #37 CI run：`53000995444`（quality + database jobs 均 success）。
- PR #38 CI run：`53001373387`（quality + database jobs 均 success）。
- Deploy workflow 於每次合併到 `main` 自動執行；文件更新 PR 的 CI 與 main Deploy 結果以 GitHub Actions 該次 run 為準（本文件不在自動同步 workflow 的觸發路徑內，不影響 staging 快照）。
- 最終結論：`PASS_WITH_REVIEW`（空快照 staging 已驗證；非空 staging 未驗證且無未核實資料寫入）。
