# 工作簿與本地圖片庫規格

## 1. 產物位置

- 工作簿：`maintenance/local/bookstore-intake/香港书店资料管理.xlsx`（約 86 KB）。由 `exceljs@4.4.0` 產生真正 `.xlsx`，可用 Excel／LibreOffice 開啟編輯。
- 本地資料集與報告：`maintenance/local/bookstore-intake/{dataset,source-inventory,image-manifest,build-summary}.json`。
- 圖片目錄：`maintenance/local/bookstore-images/`。
- 以上全部位於 `.gitignore` 的 `maintenance/local/` 之下，不被 Git 追蹤；`pnpm repo:check` 會阻擋任何進入版本控制的本地产物。

## 2. 工作表

| 工作表             | 主鍵                 | 列數（本次） | 主要功能                                                             |
| ------------------ | -------------------- | ------------ | -------------------------------------------------------------------- |
| `Master`           | `intake_id`          | 127          | 可編輯主資料、分類、狀態、來源數、覆核註記                           |
| `Sources`          | `source_id`          | 152          | 原始記錄證據、原始名稱／描述／上下文、解析狀態、對應 master          |
| `Duplicates`       | `candidate_group_id` | 82           | 重複候選配對、配對原因、分數、衝突欄位、建議動作、人工覆核狀態與備註 |
| `Data Dictionary`  | `sheet + field`      | 全部欄位     | 中文含義、資料類型、允許值、填寫規則、正式 JSON 對應                 |
| `Change Log`       | —                    | 127          | 建置時每筆候選的建立紀錄（非資料庫 audit log 的替代品）              |
| `Submission Queue` | `intake_id`          | 127          | readiness、缺少欄位、未解衝突、圖片狀態、目標操作、上次匯出時間      |

### Excel 功能

- 每個工作表建立真正 Excel Table（帶樣式與篩選）。
- 凍結首列、自動篩選、欄寬與自動換行。
- 下拉資料驗證：`operating_status`、`verification_status`、`duplicate_status`、`submission_status`、`entity_type`、`district`、分類提示、Queue `readiness_status` / `target_operation`、Duplicates `review_status`。
- 數字驗證：緯度須為 22.1–22.6、經度須為 113.8–114.5（留空允許）。
- 條件格式：未核實／衝突／ready 等狀態以顏色提示。
- 單元格備註說明關鍵欄位用途；所有欄位說明同步收錄於 `Data Dictionary`。

## 3. 欄位規則摘要

- `intake_id` 格式 `HKBA-######`，本地穩定且不重複；`bookstore_id` 留空或填正式 UUID（只用於已存在正式資料的更新／搬遷／結業）。
- `name_zh` 與 `name_en` 至少填一個（英文為主的書店可以只有英文名）。
- `category` 使用官方分類代碼（如 `INDEPENDENT`、`SECOND_HAND`、`FOREIGN_LANGUAGE`），多個以逗號分隔。
- `source_refs` 必須全部對應 `Sources.source_id`。
- `READY_FOR_INTAKE` 必須 `verification_status = VERIFIED`、Queue readiness 為 `READY_FOR_SUBMISSION`，且具備名稱、地區、地址、分類、座標、非 `UNKNOWN` 營業狀態、`last_verified_at`、至少 1 個來源，並解決所有 `UNRESOLVED` / `LIKELY_DUPLICATE`。

## 4. 圖片資料夾與 manifest

- 根目錄：`maintenance/local/bookstore-images/`。
- 每個非「相關場所（非書店）」master 建一個 `HKBA-######__<slug>/`，內含 `exterior`、`interior`、`signage`、`books`、`events`、`other` 六個子目錄；另有 `_unassigned/`。
- 本次建置（清除舊建置殘留空目錄後重建）：122 個頂層資料夾（121 書店候選 + 1 `_unassigned`）、726 個分類子資料夾、0 個檔案。
- 圖片掃描：
  - 以 magic bytes 判斷 JPEG／PNG／WebP／AVIF，並回傳 `file_hash`（`sha256:<hex>`）、大小、MIME。
  - 相同雜湊列入 `duplicate_hash_groups`，日後可避免重複上載。
  - `README.md` 與隱藏檔會被忽略並列於 `ignored_files`。
  - manifest 寫入 `maintenance/local/bookstore-intake/image-manifest.json`。
- 原始 3 張 JPG 是資料表截圖，不是書店照片，因此**沒有**被複製到任何書店圖片資料夾。
- 當前 manifest 中所有圖片欄位（版權、許可、審查、上載狀態）預設 `unknown` / `not_recorded`，圖片不會進入正式 JSON 或 Supabase，直到 Stage 5 圖片流程。

## 5. 讀回與驗證

- `writeIntakeWorkbook` 後以 `readIntakeWorkbook` 重新讀取，確認列數與內容（127 / 152 / 82 / 127 / 127）。
- `pnpm data:intake:validate` 對實際工作簿驗證：0 errors、0 warnings。
- 單元測試（`scripts/data-intake/data-intake.test.ts`）覆蓋：工作簿真實讀寫、六個工作表、凍結／篩選／資料驗證存在、非法數值與枚舉報錯、圖片資料夾與重複雜湊偵測、manifest 輸出。
