# Stage 3-A 資料採集報告

## 1. 來源唯讀盤點

原始目錄由建置參數 `--source` 指向（文件以 `<SOURCE_DIR>` 表示），工具只讀取。共 6 個檔案，全部成功進入來源清單：

| 來源 ID | 檔名                        | 類型 | 解析方式           | 抽取項數 |
| ------- | --------------------------- | ---- | ------------------ | -------- |
| SRC-001 | `个人来源-书店原始数据.txt` | TXT  | 文字解析（UTF-8）  | 66       |
| SRC-002 | `网络来源-港岛篇.txt`       | TXT  | 文字解析（UTF-8）  | 20       |
| SRC-003 | `网络来源-新界篇.txt`       | TXT  | 文字解析（UTF-8）  | 9        |
| SRC-004 | `连锁&出版社书店.jpg`       | JPG  | 人工轉錄（非 OCR） | 9        |
| SRC-005 | `独立旧书店.jpg`            | JPG  | 人工轉錄（非 OCR） | 23       |
| SRC-006 | `独立新书店.jpg`            | JPG  | 人工轉錄（非 OCR） | 25       |

- 截圖是表格畫面，不是書店店面照片；本地轉錄檔在 `maintenance/local/bookstore-intake/source-transcriptions.json`，按原截圖欄位列明原始名稱、地區、營業時間、備註、星號與異常欄位，並註明推讀原因。
- 原始檔案未被修改、重新命名或刪除；`unsupported_format`／`unsupported_image` 規則保留給未來未知格式。

## 2. 抽取與正規化

- 簡體轉繁體字元映射（含地區名如 `湾仔` → `灣仔`、`鲗鱼涌` → `鰂魚涌`）；混合中英／日文假名名稱保留完整顯示（例如 `本漏れ日无人书店`、`流動風景x莉莉書屋` 不再被誤切）。
- 地區由 `region_text` 正規化至官方 18 區代碼（`DistrictCode`）；名稱括號內的區域名（如 `精神書局（灣仔）`）可解析成人員地區，並由名稱抽離。
- 營業狀態由文字明示判斷：永久停業／已結業 → `PERMANENTLY_CLOSED`；暫停營業 → `TEMPORARILY_CLOSED`；營業中 → `OPEN`；「未開門」等含糊用語保留 `UNKNOWN` 並註記，不臆測永久停業。
- 分類提示、網址／社交連結、地址樣式、非書店關鍵字（圖書館、社區中心、大廈、相關場所等）各自抽取，未能確認時留空而非猜測。

## 3. 去重、分店與衝突

流程：

1. **強鍵分組**：正規化中文名、英文名、策展別名。同名且明確不同地區 → 分成不同分店（`DISTINCT_BRANCH`），建立 `brand_id` 與分店名；同名但只有一方有地區 → 保留兩條獨立候選並產生 `UNRESOLVED` 配對，交由人工核對，不以模糊比對強行合併。
2. **模糊配對**：只在分數達門檻且不與精確同名分組決策矛盾時合併；跨區合併被阻止，改記 `DISTINCT_BRANCH`。
3. **相關實體**：例如同一大廈內的不同書店、出版社與書店等，配對標記 `RELATED_ENTITY`，永不自動合併。
4. **衝突**：地區、地址、營業狀態等欄位不一致會列在衝突欄與 `Duplicates.conflicting_fields`；自動流程永不自行把配對標成 `CONFIRMED_DUPLICATE`（confirmed 為 0，需人工確認）。

## 4. 建置統計（未核實候選）

| 指標                                    | 數值         |
| --------------------------------------- | ------------ |
| 原始記錄                                | 152          |
| 去重後 master 候選                      | 127          |
| 多來源合併 master                       | 22           |
| 有分店名 / brand_id 的 master           | 8 / 15       |
| 非書店相關場所                          | 6            |
| 重複候選配對總數                        | 82           |
| — LIKELY_DUPLICATE                      | 25           |
| — CONFIRMED_DUPLICATE                   | 0            |
| — DISTINCT_BRANCH                       | 11           |
| — RELATED_ENTITY                        | 6            |
| — UNRESOLVED                            | 40           |
| master UNRESOLVED / LIKELY / UNREVIEWED | 59 / 11 / 47 |

### 覆蓋率

名稱 127、英文名 33、地區代碼 77、地址 1、電話 0、網站 0、Instagram 0、Facebook 0、緯度 0、經度 0、營業時間 57、分類 55、描述 110、已知營業狀態 62。

### 提交準備度

`READY_FOR_SUBMISSION` 0、`NEEDS_ENRICHMENT` 62、`BLOCKED_UNRESOLVED_CONFLICT` 59、`EXCLUDED_NON_BOOKSTORE` 6。

## 5. 對正式快照的差異

正式快照 `data/snapshots/bookstores.json` 目前為 0 間書店（content hash `sha256:4f53cda1...`）。`pnpm data:intake:diff` 結果：

- eligible：0
- blocked：121（未核實、缺地址／座標／分類／核實日期等）
- excluded：6（非書店相關場所）
- snapshot_only：0

這表示沒有任何原始候選可直接匯出或寫入 Supabase，符合「不可把未核實資料寫入正式快照／staging」的要求。

## 6. 人工後續

在 `Master` 工作表逐列：核對名稱與分店、處理 `UNRESOLVED`／`LIKELY_DUPLICATE` 配對、補地址與座標、核實營業狀態與時間（尤其截圖推讀列）、填 `last_verified_at`，再把 `verification_status` 改為 `VERIFIED`、`submission_status` 改為 `READY_FOR_INTAKE`，並同步更新 `Submission Queue`。詳細欄位規則見 [`docs/DATA_INTAKE.md`](../../DATA_INTAKE.md)。
