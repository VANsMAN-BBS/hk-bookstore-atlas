# Stage 3 Executive Summary

## 最終狀態

`PASS_WITH_REVIEW`

- Stage 3-A（原始資料 → 本地 Excel 管理手冊 + 圖片資料夾）：完成，產物只存在被忽略的 `maintenance/local/`，原始來源唯讀未修改。
- Stage 3-B（GitHub JSON 快照 → Supabase 同步引擎）：完成，包含 migration `20270101000100_sync_state.sql`、`@hkb/data-tools` 同步模組、CLI 與真實 PostgreSQL 整合測試。
- Stage 3-C（Staging 真實驗證）：空快照透過受保護的 `data-sync` environment 與 `Snapshot Sync (Staging)` workflow 實際同步、重複執行 idempotency、verify 與 DB 狀態檢查見 [STAGING_SYNC_VERIFICATION.md](STAGING_SYNC_VERIFICATION.md)。**production 完全未觸及。**
- Stage 3-D（工作簿 → validate → diff → 匯出候選 → 人工確認 → GitHub PR）：完成；候選匯出需要 `--confirm` 與 `--reviewer`，永不改寫正式快照。

## 為何是 `PASS_WITH_REVIEW`

1. 原始 6 個檔案（3 TXT + 3 JPG 表格截圖）經人工轉錄與自動去重後有 **127 個候選 master**，全部仍是 `UNVERIFIED`；**沒有任何一筆已核實的真實書店資料**，因此依規則**沒有**把原始候選寫入正式快照或 staging。非空書店資料的雲端同步只在本機真實 PostgreSQL 測試中覆蓋（INSERT / UPDATE / RELOCATE / CLOSE / DEACTIVATE / REACTIVATE / IMAGE_REFERENCE_CHANGE、回滾、鎖、漂移、舊 commit 拒絕等）。
2. `READY_FOR_SUBMISSION` 為 0；候選要成為正式資料，必須由人工在工作簿核實、通過驗證，再走 Stage 2 的 GitHub 審核流程。
3. 截圖營業時間部分由合併儲存格推讀，已在 `Master.notes` 與來源列標明，需人工覆核。

## 關鍵交付

| 工作包 | 主要檔案                                                                                                                                                                                                    |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3-A    | `scripts/data-intake/{types,normalize,extract,assemble,workbook,images,build,review,cli}.ts`、`scripts/data-intake/data-intake.test.ts`、`docs/DATA_INTAKE.md`                                              |
| 3-B    | `supabase/migrations/20270101000100_sync_state.sql`、`packages/data-tools/src/sync.ts`、`packages/data-tools/tests/sync.test.ts`、`tests/data-tools/sync.integration.test.ts`、`scripts/data-sync/index.ts` |
| 3-C    | `.github/workflows/sync-snapshot.yml`、GitHub protected environment `data-sync`（main 分支政策）、secret `SUPABASE_SYNC_DATABASE_URL`、staging role `hkb_sync`（BYPASSRLS + 最小表權限）                    |
| 3-D    | `scripts/data-intake/review.ts`、`scripts/data-intake/cli.ts`、`package.json` scripts `data:intake:*`、`data:sync:*`                                                                                        |
| 文件   | 本目錄 11 份報告 + `docs/DATA_INTAKE.md`；更新 `README.md`、`docs/README.md`、`docs/ARCHITECTURE.md`、`CONTRIBUTING.md`、`scripts/repo-check/policy.ts`                                                     |

## 關鍵事實（本機資料快照）

- 原始檔案：6（`个人来源-书店原始数据.txt` 66 項、`网络来源-港岛篇.txt` 20 項、`网络来源-新界篇.txt` 9 項、`连锁&出版社书店.jpg` 9 列、`独立旧书店.jpg` 23 列、`独立新书店.jpg` 25 列）。
- 原始記錄：152；去重後候選 master：127；多來源合併 master：22。
- 重複候選配對：82（likely 25、confirmed 0、distinct branch 11、related entity 6、unresolved 40）；master 層狀態：UNRESOLVED 59、LIKELY_DUPLICATE 11、UNREVIEWED 47。
- 覆蓋率：名稱 127、英文名 33、地區代碼 77、地址 1、電話／網站／社交／座標 0、營業時間 57、分類 55、描述 110、已知營業狀態 62。
- 準備度：ready 0、needs enrichment 62、blocked 59、excluded non-bookstore 6。
- 工作簿：6 工作表，實際 Excel Table、凍結、篩選、下拉與條件格式；read-back 127 masters / 152 sources / 82 duplicates / 127 queue。
- 本地圖片庫：122 個頂層資料夾（121 書店候選 + `_unassigned`）、726 個分類子目錄、0 張書店照片；原始截圖僅為資料表，未當作店面圖片。
- `pnpm data:intake:validate`：0 errors / 0 warnings。
- `pnpm data:intake:diff` 對正式空快照：eligible 0、blocked 121、excluded 6（全部正確被核實閘門擋下）。

## 偏離與限制

- 沒有新增 production 同步能力（依規格只允許 `local` / `staging`）。
- Staging 只驗證空快照同步；沒有虛構或匯入任何真實書店資料，見 [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)。
- 圖片上載、版權審核與公開圖片切換屬 Stage 5 邊界；同步引擎只支援既有圖片參照／描述更新（`IMAGE_REFERENCE_CHANGE`），禁止在同步中新增或移除圖片列。
