# 香港書店資料採集與管理工作簿（Stage 3-A / 3-D）

本文件說明如何把唯讀的原始香港書店資料整理成可人工編輯的 Excel 管理工作簿、本地圖片資料夾，並經由「工作簿 → 驗證 → 對比正式快照 → 匯出候選變更 → 人工確認 → GitHub PR」流程提交。所有本地產物一律放在被 Git 忽略的 `maintenance/local/`，**絕不直接寫入 `data/snapshots/bookstores.json` 或 Supabase**。

> 重要：由原始資料自動抽取的書店數目只是「去重後的候選 master」數量，未經人工核實，不可稱為「香港書店總量」。正式資料仍以 `data/snapshots/bookstores.json` 為唯一版本來源。

## 1. 原始資料邊界

- 原始目錄：由 `--source <dir>` 指定，預設為專案相鄰的 `<SOURCE_DIR>`（例如 `../sample/香港书店`）。工具只讀取，不寫入、不重新命名、不刪除任何原始檔。
- 本次來源共 6 個檔案（3 個文字檔 + 3 個表格截圖 JPG）；截圖是**資料表格**，不是書店店面照片。
- 截圖沒有 OCR 引擎自動辨識：由人工逐格轉錄到本地 `maintenance/local/bookstore-intake/source-transcriptions.json`，合併儲存格推導的營業時間在備註標明「截圖推讀」。
- 未能安全解析的格式會保留在 `source-inventory.json`，狀態為 `unsupported_format` / `unsupported_image`，不會被丟棄或默默成功。

## 2. 產生命令

```bash
# 1) 重建本地資料集、Excel 工作簿、圖片資料夾與 manifest（需要本地截圖轉錄檔）
pnpm data:intake:build

# 2) 驗證可編輯工作簿
pnpm data:intake:validate

# 3) 對比正式 JSON 快照，產生候選差異報告（不寫正式快照）
pnpm data:intake:diff -- --out maintenance/local/bookstore-intake/diff-vs-formal-snapshot.json

# 4) 人工檢閱、修改並核實工作簿後，才可匯出候選變更
pnpm data:intake:export -- --confirm --reviewer "<REVIEWER>" \
  --out maintenance/local/bookstore-intake/exports/candidate-changes.json
```

`data:intake:export` 必須同時提供 `--confirm` 與 `--reviewer`，而且工作簿驗證必須零錯誤；輸出格式為 `hkb-intake-candidate-export-v1`，內含 `formal_snapshot_modified: false`，並會拒絕寫到位於 `maintenance/local/` 以外的任何路徑（包括正式快照）。

## 3. 本地檔案結構

```text
<PROJECT_ROOT>/maintenance/local/bookstore-intake/
  香港书店资料管理.xlsx      # 可人工編輯的工作簿
  dataset.json               # 建置時產生的完整本地資料集（ignored）
  source-inventory.json      # 來源檔案清單、編碼、解析狀態
  image-manifest.json        # 本地圖片雜湊 manifest
  source-transcriptions.json # 截圖人工轉錄（輸入，ignored）
  diff-vs-formal-snapshot.json
  exports/                   # 經確認的候選變更

<PROJECT_ROOT>/maintenance/local/bookstore-images/
  HKBA-000001__<slug>/
    exterior/ interior/ signage/ books/ events/ other/
  _unassigned/               # 未對應到 master 的圖片
```

## 4. 工作簿（`香港书店资料管理.xlsx`）

工作簿包含 6 個工作表，全部為真正 Excel Table，含凍結首列、自動篩選、下拉驗證、數字／座標驗證、條件格式與欄位備註：

| 工作表             | 用途                                                                                |
| ------------------ | ----------------------------------------------------------------------------------- |
| `Master`           | 一個候選書店一列；可編輯核心資料、狀態、分類、分店、來源數、提交狀態。              |
| `Sources`          | 每個原始記錄一列（唯讀追溯用），保留原始名稱、描述、上下文、解析狀態與對應 master。 |
| `Duplicates`       | 候選重複配對／自動合併候選，含配對原因、分數、衝突欄位、建議動作與人工覆核欄。      |
| `Data Dictionary`  | 每個欄位的含義、資料類型、允許值、填寫規則、正式 JSON 對應欄位。                    |
| `Change Log`       | 建置與人工修改紀錄（本地工作簿為準；不假裝是資料庫 audit log）。                    |
| `Submission Queue` | 每個 master 的提交準備度、缺少欄位、衝突、圖片狀態、目標操作與上次匯出時間。        |

### Master 狀態語意

- `verification_status`：`UNVERIFIED` / `VERIFIED` / `REJECTED`。
- `duplicate_status`：`UNREVIEWED` / `LIKELY_DUPLICATE` / `CONFIRMED_DUPLICATE` / `DISTINCT_BRANCH` / `RELATED_ENTITY` / `UNRESOLVED` / `MERGED`。
- `submission_status`：`NOT_READY` / `READY_FOR_INTAKE` / `SUBMITTED` / `IN_REVIEW` / `MERGED` / `ON_HOLD` / `EXCLUDED_NON_BOOKSTORE`。
- `intake_id`（`HKBA-######`）是本地穩定候選編號，**不是**正式 `bookstore_id`；只有經 Stage 2 審核流程建立正式資料後，才由 UUID v5 規則產生正式 `bookstore_id`，兩者不可混用。

## 5. 去重與衝突策略

- 先以正規化中文名、英文名、策展別名分組；同名但不同地區會分為分店（`DISTINCT_BRANCH`）並保留 `brand_id`。
- 同名但一方完全沒有地區資料時，不自動合併，保留為獨立候選並產生 `UNRESOLVED` 配對供人工核對。
- 不同名稱只在分數達門檻且地區不衝突時才作模糊合併候選（`LIKELY_DUPLICATE`）；跨區同名不會被強行合併。
- 非書店實體（大廈、相關場所等）保留作 `相關場所（非書店）`，不進入提交佇列。
- 任何衝突（地區、地址、營業狀態）都保留於 `Duplicates` 及 `Master.notes`；自動化永遠不會把未覆核配對標成 `CONFIRMED_DUPLICATE`。

## 6. 驗證、差異與匯出閘門

- `validate`：檢查重複 `intake_id`、缺名、枚舉值、香港座標範圍、來源參照存在、Queue 一致性；任何 `VERIFIED` / `READY_FOR_INTAKE` 列都必須有地區、地址、分類、座標、營業狀態、最後核實時間、至少一個來源，且不得仍有 `UNRESOLVED` / `LIKELY_DUPLICATE` 衝突。
- `diff`：讀取正式快照，逐個 master 判定 `CREATE_NEW` / `UPDATE` / `RELOCATE` / `CLOSE` / `DEACTIVATE` / `REACTIVATE` / `UNCHANGED` / `BLOCKED` / `EXCLUDED`；未核實、未齊資料或有重複衝突者一律 `BLOCKED`，不可匯出。名稱或英文名與正式快照重複的新增候選會被擋下（`POSSIBLE_DUPLICATE`）。
- `export`：只輸出 `eligible_for_export` 的候選與其來源證據，不修改正式快照、不呼叫 Supabase；候選仍需依 Stage 2 的 GitHub Issue／PR 審核流程提交與合併。

## 7. 圖片資料夾與 manifest

- 每個書店候選有 `<INTAKE_ID>__<slug>/`，內含 `exterior`、`interior`、`signage`、`books`、`events`、`other` 六個分類目錄；未指派圖片放 `_unassigned/`。
- 掃描時以 SHA-256 計算 `file_hash`，重複雜湊會列入 `duplicate_hash_groups`；`README.md` 與隱藏檔會被忽略。
- 本次原始資料沒有書店店面照片，所以本地圖片伺服器只有空目錄結構與 manifest，沒有匯入任何未授權圖片；版權／許可狀態預設為 `unknown` / `not_recorded`，不得直接公開。

## 8. 與其他文件的關係

- 完整 Stage 3 交付報告：[`docs/reports/stage3/README.md`](reports/stage3/README.md)
- 同步引擎（工作簿候選經 PR 合併後）：[`docs/reports/stage3/SYNC_ENGINE_DESIGN.md`](reports/stage3/SYNC_ENGINE_DESIGN.md)
- 架構：[`docs/ARCHITECTURE.md`](ARCHITECTURE.md)
