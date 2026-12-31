# Stage 3 已知限制與剩餘風險

## 1. 非空 staging 同步未經雲端驗證（BLOCKED_PENDING_VERIFIED_DATA）

- 本次只對 staging 驗證空快照同步。原因是原始抽取的 127 個候選全部 `UNVERIFIED`、`READY_FOR_SUBMISSION = 0`，依規則不得把未核實或虛構書店寫入正式快照／staging。
- 非空同步所有動作（INSERT、UPDATE、RELOCATE、CLOSE、DEACTIVATE、REACTIVATE、IMAGE_REFERENCE_CHANGE）、交易回滾、advisory lock、idempotency、舊 commit 拒絕、DB 漂移偵測、INTERRUPTED 恢復均已在本機真實 PostgreSQL 16 容器整合測試驗證，但**不能等同雲端 staging 已驗證**。
- 解除條件：人工在 `Master` 核實至少一筆真實書店、通過 `data:intake:validate` 與人工確認匯出，經 Stage 2 Issue/PR 審核合併到 `data/snapshots/bookstores.json` 後，由 `sync-snapshot.yml` 自動同步 staging 並檢視 `sync_runs` / `verify` 結果。

## 2. 原始資料品質

- 127 個 master 全部 `UNVERIFIED`；地址僅 1、電話／網站／社交／座標 0，62 個需補資料、59 個被重複衝突阻擋（`UNRESOLVED` 配對 40）。
- 截圖為人工轉錄、無 OCR；部分營業時間由合併儲存格推讀，已在備註標示「截圖推讀」，可能有誤差。
- 自動去重為保守策略：同名但一方沒地區者不合併，造成較多 `UNRESOLVED` 待人工裁決；`CONFIRMED_DUPLICATE` 一律留待人工。
- 非書店相關場所（6 個）保留於工作簿但排除提交。

## 3. 同步引擎邊界

- 只支援 `local` / `staging`；production 同步與 production 環境設定不在本 Stage。
- 不刪除書店、不新增／移除圖片列；圖片二進位上載、版權審核與公開圖片切換屬 Stage 5。
- 更新採「以快照為準重建子資料」：locations 按 id 更新／新增，categories/hours/sources 刪除後重建；刪除的子列仍保留在 audit trigger 的 `audit_logs` 舊資料，但不再存在於現行子表。這符合快照全量狀態語意，但不同於逐欄 diff patch。
- semantic hash 排除書店 `version`/`updated_at` 並把時間正規化為 `HH:MM`；若資料庫有觸發器以外未預期的資料轉換（例如 timestamp 精度），verify 會報 MISMATCH 而非默默通過。
- 舊 commit 判斷依賴 CLI 呼叫 `git merge-base --is-ancestor`；若在非 git 目錄或以無歷史 shallow clone 執行，舊 commit 偵測能力會下降（workflow 已使用 `fetch-depth: 0`）。非 workflow 環境應確保完整 git 歷史。

## 4. 權限與營運

- Staging `hkb_sync` 使用 `BYPASSRLS` + 表級 GRANT（因 RLS 對非表擁有者角色會阻擋寫入）；若 secret 洩漏可讀寫被授權的表，需輪換密碼（見 handover）。
- 同步 workflow 使用 Supabase Session Pooler 連線；advisory lock 為 session 級，須維持單一 backend session（目前 execute 在單一 `client` 上完成；若未來改用 transaction pooler 需重新驗證）。
- GitHub 單一維護者可繞過 Ruleset 的限制仍存在（平台限制，Stage 2.5 已記錄）；環境保護只能降低意外，不能防止擁有者刻意繞過。
- Staging Free plan 可能休眠；workflow 首次連線可能較慢，CLI timeout 為預設；必要時重試。
- 本機 Docker test container 的 PostgreSQL 與 staging PostgreSQL 17 小版本不同（本機 image 為 postgres:16），SQL 行為已在兩者基本驗證但非完全相同版本。

## 5. 文件與流程

- 工作簿 `Change Log` 只記錄建置時的建立事件；人工在 Excel 內的修改不會自動寫回 `Change Log` 或資料庫，需在提交 PR 時說明。`last_exported_at` 亦不會由 CLI 自動回寫工作簿（匯出報告另存）。
- `data:intake:export` 只產生候選 JSON 報告，不自動開 GitHub Issue/PR；提交仍走既有 Stage 2 流程。
- 本地圖片庫目前只有空目錄與 manifest，沒有任何書店照片；不要將來源截圖當成店面照使用。
