# Submission Data Schema

- **核心原則**：Stage 2 **不新增或修改正式資料 schema 版本**（維持 `schema_version: "1.0.0"`），沿用 `data/schemas/bookstore.schema.json` 與 `@hkb/data-tools` 的 Ajv 2020-12 驗證、`validateSnapshotData()`、`computeSnapshotContentHash()`。
- **正式資料位置**：`data/snapshots/bookstores.json`（PR 只修改此檔）。Stage 2 結束時 `main` 上仍為空基線（0 bookstores）。

## 1. 提交 → 正式快照對應（新書店）

| Issue Form 欄位    | 快照 `bookstores[]` 欄位                   | 轉換                                                        |
| ------------------ | ------------------------------------------ | ----------------------------------------------------------- |
| `name_zh`          | `name_zh`                                  | NFKC、trim、壓縮空白，保留原意                              |
| `name_en`          | `name_en`                                  | 同上；空 → `null`                                           |
| `name_original`    | `name_original`                            | 同上（多個別名以原字串保存）                                |
| `address`          | `locations[0].address_zh`                  | NFKC、trim；`address_en` 為 `null`（表單只有一個地址欄）    |
| `district`         | `locations[0].district`                    | 選項 → 18 區 enum code                                      |
| `categories`       | `categories[]`                             | 多選 → 13 類別 code，去重並按 catalog `sort_order` 排序     |
| `coordinates`      | `locations[0].latitude` / `longitude`      | 解析、香港邊界檢查                                          |
| `official_website` | `official_website`                         | URL 正規化（http/https、無帳密、去 fragment、去根路徑斜線） |
| `social_links`     | `sources[]`（`source_type: SOCIAL_MEDIA`） | 快照沒有專用社交欄位；每個有效 URL 一筆來源                 |
| `contact_phone`    | `contact_phone`                            | 格式檢查（6–15 位數字）                                     |
| `opening_hours`    | `opening_hours[]`                          | 確定性解析為每週規則（`day_of_week` 1–7）；「未知」→ `[]`   |
| `description`      | `description`                              | ≤ 2000 字元                                                 |
| `images`           | **不寫入 `images[]`**                      | 只作待審核線索 → 主來源 `notes` 及 PR 說明（見第 4 節）     |
| `sources`          | `sources[]`（主 `COMMUNITY_SUBMISSION`）   | 原文摘要、URL、核實方式、Issue 連結                         |
| `verification`     | 主來源 `notes` + `source_type` 提示        | 只作人工審核參考；`verified_at: null`（未被獨立核實）       |
| `notes`            | 主來源 `notes`（提交者補充）               |                                                             |

### 由 workflow 產生的固定欄位（新書店）

| 欄位                                                                              | 值                                                                                                                                                            |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                                                                              | `uuidv5(ATLAS_UUID_NAMESPACE, "github-issue:<N>:new:bookstore")`                                                                                              |
| `slug`                                                                            | `slugify(name_en)`（若空，用 `slugify(name_zh)`；再空 → `bookstore-<N>`）；若與現有/較早候選衝突 → `<base>-<N>`，再衝突 → `<base>-<N>-<k>`；不改既有書店 slug |
| `status`                                                                          | `OPEN`（新書店表單未收集狀態）                                                                                                                                |
| `operator_name`, `established_at`                                                 | `null`（表單未收集；未來可擴充）                                                                                                                              |
| `verified_at` / `created_at` / `updated_at`                                       | PR 產生時間（ISO）；`version: 1`                                                                                                                              |
| `locations[0].id`                                                                 | `uuidv5(ns, "github-issue:<N>:new:location:primary")`                                                                                                         |
| `locations[0].branch_name`, `address_en`, `google_maps_place_id`, `location_note` | `null`；`is_primary: true`                                                                                                                                    |
| `opening_hours[i].id`                                                             | `uuidv5(ns, "github-issue:<N>:new:hours:<i>:<day_of_week>")`；`location_id: null`（全店規則）、`specific_date: null`                                          |
| `sources[0].id`                                                                   | `uuidv5(ns, "github-issue:<N>:new:source:main")`                                                                                                              |
| `sources[0].source_type / trust_level`                                            | `COMMUNITY_SUBMISSION` / `2`；`collected_at = PR 時間`，`verified_at = null`                                                                                  |
| 額外來源 URL / 社交連結                                                           | `uuidv5(ns, "github-issue:<N>:new:source:url:<k>")` / `...:source:social:<k>`；`trust_level: 1`                                                               |
| `images`                                                                          | `[]`（永遠）                                                                                                                                                  |

- 主來源 `notes` 內容包含：Issue 編號與 URL、提交者 login、核實方式中文標籤、信息來源原文摘要、待審核圖片清單（URL＋類型）、提交者補充。
- 快照頂層：`generated_at = PR 時間`、`generator = "hk-bookstore-atlas submission-tools/0.1.0 (GitHub issue #N)"`、`content_hash = computeSnapshotContentHash(bookstores)`、`data_version` 保持不變（`2026.12.31.0`）。

## 2. 提交 → 正式快照對應（更新）

| `proposed_changes` key                                                | 快照變更                                                                                                            | 備註                                                    |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `name_zh`, `name_en`, `name_original`, `description`, `operator_name` | 對應欄位                                                                                                            | `null` 可清除（`name_zh` 除外；更新後至少保留一個名稱） |
| `official_website`, `contact_phone`                                   | 對應欄位                                                                                                            | `null` 可清除                                           |
| `status`                                                              | `status`                                                                                                            | enum 白名單                                             |
| `district`, `branch_name`, `address_zh`, `address_en`, `coordinates`  | 主要門店（`is_primary` 或第一個）對應欄位                                                                           | 地址三欄不可同時清空；`google_maps_place_id` 不變       |
| `new_*`                                                               | 追加新 `locations[]`（`is_primary: false`，id = `uuidv5(ns, "github-issue:<N>:update:location:new:<目前位置數>")`） | 需 `ADD_LOCATION` 且在 modified_fields 勾選 LOCATION    |
| `opening_hours`                                                       | 取代整個 `opening_hours[]`（id 前綴 `github-issue:<N>:update:hours:<i>:<dow>`）                                     | 只允許單一門店書店；多門店會被拒                        |
| `categories`                                                          | 取代 `categories[]`                                                                                                 | 排序同新書店                                            |
| `CLOSE_LOCATION`（修改類型）                                          | `status = PERMANENTLY_CLOSED`；主要門店 `location_note` 追加「門店關閉（GitHub Issue #N 經審核回報）」              | 不刪除任何位置／圖片／來源                              |
| `RELOCATION`（修改類型）                                              | 主要門店 `location_note` 追加「門店搬遷（GitHub Issue #N 經審核更新）」＋ 要求新座標及地址                          | 不自動改 slug                                           |
| `IMAGE_UPDATE`                                                        | **不改 `images[]`**；在來源 `notes`／PR 說明記錄待審核圖片                                                          | 只新增來源                                              |

- 更新一定：`version = 舊 version + 1`、`updated_at = verified_at = PR 時間`、`created_at` 不變、`slug` 不變、`images` 及既有 `sources` 完整保留、`locations` 除指定變更外保留。
- 追加一筆主 `COMMUNITY_SUBMISSION` 來源（id `github-issue:<N>:update:source:main`），notes 含：Issue 編號、提交者、修改類型、修改原因、結構化變更欄位、當前信息摘要、信息來源原文、待審核圖片清單。
- 更新若與現有值完全相同且無待審核圖片 → `NO_CHANGES` 錯誤，不產生 PR。

## 3. 時間戳 / 冪等 / 指紋

- **同一 Issue 重複執行**：在相同 base 快照與時間下，所有 ID、slug、opening_hours 均為確定性（uuid v5）；PR 層另有分支與 open PR 檢查（見 PULL_REQUEST_GENERATION.md）。
- **Submission fingerprint**：`sha256(canonicalStringify({ issueNumber, template, input, baseContentHash }))`，寫入 PR body，便於追蹤提案與基準快照；與 commit 時間無關。
- **舊資料不可被無聲覆蓋**：PR 以當次 `main` 的完整快照為基礎重建；若期間有其他 PR 合併導致 `bookstores.json` 衝突，GitHub 會要求維護者解衝突／重新核准，不會自動覆寫。

## 4. 圖片邊界與 Stage 5 預留介面（**未寫入正式 images**）

Stage 2 **不**建立任何 `bookstore_images` 記錄或 Storage 物件；`images[]` 只會包含之前已審核並同步的公開圖片。

| Stage 5 所需欄位                          | Stage 2 的暫存位置                                       | 正式快照狀態                                           |
| ----------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------ |
| 原始圖片來源 URL                          | 主來源 `notes` 的「待審核圖片」清單；Issue 原文；PR body | 不在 `images[]`                                        |
| 圖片檔案／附件標識（GitHub 臨時附件 URL） | 同上（標示 `github_attachment`）                         | 非永久 URL，不寫入 `storage_path`                      |
| 圖片版權狀態                              | 無（提交者未聲明；未經審核）                             | 不建立 `images[]` 記錄                                 |
| 授權狀態                                  | 無                                                       | 同上                                                   |
| 審核狀態                                  | `pending` 概念上存在於 Issue／PR（**未有** DB 記錄）     | `images[]` 不出現                                      |
| 正式 Storage 物件路徑                     | 無                                                       | `bookstore-images.storage_path` 只作既有已核准圖片之用 |

- 未審核圖片不會進入 Supabase Storage `bookstore-public`、不會出現在網站、也不會被標記為已授權。
- Stage 5 可以從 Issue 的圖片欄位與來源 notes 回溯待審核線索，再以專用圖片審核流程（Storage pending → public、`storage_path`、版權狀態）產生正式 `images[]`／Supabase 記錄。屆時若需新欄位（例如來源附件 ID），應以新 schema 版本（`1.1.0`）加欄位及測試，而不是在現有 schema 加臨時欄位。

## 5. Schema 未擴充的理由

新書店與更新表單所需的所有正式欄位（名稱、地址／地區、座標、類別、營業時間、網站、電話、介紹、狀態、來源）都能在既有 `bookstore.schema.json` 找到對應；社交連結以來源記錄承載；圖片以待審核線索承載。因此 Stage 2 不需要也不應該修改 schema 版本。相關映射的單元測試見 `packages/submissions/tests/build.test.ts` 與 `parsing-validation.test.ts`。
