# GitHub Issue Forms

- **位置**：`.github/ISSUE_TEMPLATE/`
- **提交入口**：
  - 新增書店：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas/issues/new?template=new-bookstore.yml>
  - 更新書店資料：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas/issues/new?template=update-bookstore.yml>
  - 表單選擇器：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas/issues/new/choose>
- **自訂標籤**：提交者不需要填寫；`labels:` 會自動套用 `submission:*` 與 `review:pending`。使用者亦可使用一般空白 Issue（`blank_issues_enabled: true`）。

## 1. 檔案

| 檔案                   | 用途                                                                                                                                         |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `new-bookstore.yml`    | 提交尚未收錄的實體書店                                                                                                                       |
| `update-bookstore.yml` | 更正／補充已收錄書店（含搬遷、新增門店、關閉、圖片待審線索）                                                                                 |
| `config.yml`           | Issue Template 選擇器設定：**明確保持 `blank_issues_enabled: true`**，加入書店名錄、`CONTRIBUTING.md` 聯絡連結；不會因設定錯誤停用普通 Issue |

## 2. 標籤體系（10 個，已於遠端倉庫建立）

| 標籤                  | 用途                                    | 由誰套用                                             |
| --------------------- | --------------------------------------- | ---------------------------------------------------- |
| `submission:new`      | 新書店提交                              | 表單自動 / preflight 補上                            |
| `submission:update`   | 書店資料更新                            | 表單自動 / preflight 補上                            |
| `review:pending`      | 預設待審核                              | 表單自動                                             |
| `review:needs-info`   | 需要提交者補充／修正                    | 授權維護者（`moderate-submission`）                  |
| `review:approved`     | 核准並觸發正式資料 PR                   | 授權維護者（`publish-approved-submission` 再驗權限） |
| `review:rejected`     | 退回（Issue 自動關閉 not planned）      | 授權維護者                                           |
| `validation:passed`   | 自動格式預檢通過                        | preflight                                            |
| `validation:failed`   | 自動格式預檢未通過                      | preflight                                            |
| `duplicate:suspected` | 發現重複候選（只供人工判斷）            | preflight                                            |
| `sync:pending`        | PR 已合併、等待 Stage 3 同步至 Supabase | PR lifecycle（合併時）                               |

顏色與描述已於 GitHub 建立（例：`submission:new` 綠色、`review:pending` 黃色、`review:rejected` 紅色、`validation:*` 淺藍／淺紅）。標籤若已存在會重用，不重複建立。

## 3. `new-bookstore.yml` 欄位

| 順序 | 欄位 id            | 表單標籤               | 類型       | 必填 | 說明                                                                             |
| ---- | ------------------ | ---------------------- | ---------- | ---- | -------------------------------------------------------------------------------- |
| 1    | `name_zh`          | 書店中文名稱           | input      | ✅   | 主要展示名稱                                                                     |
| 2    | `name_en`          | 書店英文名稱           | input      | —    | 亦用於生成 slug                                                                  |
| 3    | `name_original`    | 其他名稱               | input      | —    | 別名／舊名（以「、」分隔）                                                       |
| 4    | `address`          | 書店地址               | textarea   | ✅   | 完整地址                                                                         |
| 5    | `district`         | 所屬香港地區           | dropdown   | ✅   | **18 區**（見下）                                                                |
| 6    | `categories`       | 經營類別               | checkboxes | ✅   | **13 類別**，可多選                                                              |
| 7    | `coordinates`      | 位置座標（緯度, 經度） | input      | ✅   | **新增欄位（見第 6 節偏離說明）**，例：`22.2819, 114.1582`                       |
| 8    | `official_website` | 官方網站               | input      | —    | http(s) URL                                                                      |
| 9    | `social_links`     | Instagram / Facebook   | textarea   | —    | 每行一個 URL                                                                     |
| 10   | `contact_phone`    | 聯絡電話               | input      | —    | 6–15 位數字                                                                      |
| 11   | `opening_hours`    | 營業時間               | textarea   | —    | 可填「未知」；結構化格式見第 5 節                                                |
| 12   | `description`      | 書店介紹               | textarea   | —    | ≤ 2000 字元                                                                      |
| 13   | `images`           | 圖片附件               | textarea   | —    | 拖放上載或貼 URL；**只屬待審核線索**                                             |
| 14   | `sources`          | 信息來源               | textarea   | ✅   | 至少一項可查證依據                                                               |
| 15   | `verification`     | 信息核實方式           | checkboxes | ✅   | 官方網站／官方社交媒體／政府或機構登記資料／公開出版物或新聞報導／實地到訪／其他 |
| 16   | `notes`            | 補充說明               | textarea   | —    | 例：公眾假期安排、搬遷史                                                         |

- **地區選項**（值 = 現有 SQL enum／`@hkb/shared` `DISTRICTS`）：中西區、灣仔區、東區、南區、油尖旺區、深水埗區、九龍城區、黃大仙區、觀塘區、葵青區、荃灣區、屯門區、元朗區、北區、大埔區、沙田區、西貢區、離島區。每個選項標籤為 `中文名（CODE）`（例：`中西區（CENTRAL_AND_WESTERN）`）。**沒有**不存在的 `TIN_SHU_WAI`。
- **類別選項**（值 = `@hkb/shared` `CATEGORIES` 與 DB seed 13 類）：`GENERAL, INDEPENDENT, SECOND_HAND, FOREIGN_LANGUAGE, ACADEMIC, ART_DESIGN, PHOTOGRAPHY, CHILDREN, COMIC, RELIGIOUS, RARE_BOOKS, USED_COLLECTIBLES, ONLINE_WITH_PHYSICAL_STORE`，標籤 `中文名（CODE）`（例：`漫畫店（COMIC）`）。

## 4. `update-bookstore.yml` 欄位

| 順序 | 欄位 id            | 表單標籤                      | 類型       | 必填 | 說明                                                                                                                  |
| ---- | ------------------ | ----------------------------- | ---------- | ---- | --------------------------------------------------------------------------------------------------------------------- |
| 1    | `bookstore_name`   | 書店名稱                      | input      | ✅   | 核對用；與快照不符只會警告                                                                                            |
| 2    | `bookstore_ref`    | 書店詳情頁連結或 Bookstore ID | input      | ✅   | 接受詳情頁 URL、slug 或 UUID                                                                                          |
| 3    | `change_types`     | 修改類型                      | checkboxes | ✅   | 10 種：基礎信息修正、地址變更、營業時間變更、經營類別變更、門店搬遷、新增門店、門店關閉、圖片更新、書店介紹更新、其他 |
| 4    | `modified_fields`  | 需要修改的欄位                | checkboxes | ✅   | 10 組（名稱／介紹／營運者／官網／電話／狀態／地址門店／營業時間／類別／圖片）                                         |
| 5    | `current_info`     | 當前信息                      | textarea   | —    | 只作審核參考                                                                                                          |
| 6    | `proposed_changes` | 建議修改後的內容              | textarea   | —    | **結構化 `欄位: 新值` 每行一項**；只更新圖片時可留空                                                                  |
| 7    | `reason`           | 修改原因                      | textarea   | ✅   |                                                                                                                       |
| 8    | `sources`          | 信息來源                      | textarea   | ✅   |                                                                                                                       |
| 9    | `images`           | 圖片附件                      | textarea   | —    | 只屬待審核線索                                                                                                        |
| 10   | `notes`            | 補充說明                      | textarea   | —    |                                                                                                                       |

### `proposed_changes` 支援的欄位（白名單）

| 群組         | 可用 key                                                                                 | 值                                                                        |
| ------------ | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 名稱         | `name_zh`, `name_en`, `name_original`                                                    | 文字；`name_en`/`name_original` 可用 `null` 清除                          |
| 介紹／營運者 | `description`, `operator_name`                                                           | 文字或 `null`                                                             |
| 聯絡／狀態   | `official_website`, `contact_phone`, `status`                                            | URL／電話／`OPEN｜TEMPORARILY_CLOSED｜MOVED｜PERMANENTLY_CLOSED｜UNKNOWN` |
| 主要門店     | `district`, `branch_name`, `address_zh`, `address_en`, `coordinates`                     | 地區中文名或 CODE、文字（可 `null`）、`緯度, 經度`                        |
| 新增門店     | `new_district`, `new_coordinates`, `new_address_zh`, `new_address_en`, `new_branch_name` | 需完整（地區＋座標＋至少一項地址／名稱）且勾選「新增門店」                |
| 營業時間     | `opening_hours`                                                                          | 同新書店格式；只適用單一門店書店                                          |
| 經營類別     | `categories`                                                                             | 逗號分隔，例 `GENERAL, INDEPENDENT`                                       |

- 任何未列出的 key → `UNKNOWN_UPDATE_FIELD`；同一 key 重複 → `DUPLICATE_UPDATE_FIELD`。
- 修改某 key 但未在「需要修改的欄位」勾選對應組別 → `FIELD_NOT_DECLARED`。
- `close_location` 語意：不需欄位；把 `status` 設為 `PERMANENTLY_CLOSED` 並在主要門店 `location_note` 追加「門店關閉（GitHub Issue #N 經審核回報）」，**不刪除**門店、圖片或歷史。

## 5. 營業時間格式（表單與 parser 共用）

- 每行一項或以 `;`／`；` 分隔。支援：`星期一至五 10:00-19:00`、`星期六 10:00-18:00`、`星期日休息`、`每日 11:00-21:00`、`每日 24小時`、`星期五 22:00-02:00`（跨午夜）、`每日 10:00-14:00, 15:00-19:00`、英文 `Mon-Fri 10:00-19:00; Sat 10:00-18:00; Sun closed`、`weekdays`、`weekends`。
- 新書店可填 `未知`／`不確定`／`unknown`（建立空 `opening_hours`，於來源備註記錄「未知」）。
- 公眾假期／特別安排（含「假期」「holiday」字樣）**不會**被猜成每週規則：保留為提交備註與警告，不阻擋通過。
- 無法確定的格式（例：「每天開門」）→ `INVALID_OPENING_HOURS` 並要求修正，不會擅自編造時間。

## 6. 設計決定 / 偏離說明

1. **新增必填「位置座標（緯度, 經度）」欄位**：現有 `bookstore_locations.latitude/longitude` 為 `NOT NULL` 且快照 schema 要求香港範圍數字座標；Issue Form 不提供座標就無法在不偽造的情況下產生合規格的正式資料。因此表單要求提交者由 Google Maps 複製座標（必填）；解析時接受全形逗號、空白，並限制於 `緯度 18.0–22.6、經度 113.8–114.5`。
2. **圖片附件是 textarea，不是檔案上載欄位**：GitHub Issue Forms 沒有檔案上載欄位類型。提交者可把圖片拖放到 textarea（GitHub 會插入 `github.com/user-attachments/assets/...` 或 `user-images.githubusercontent.com/...` 臨時連結）或貼上圖片 URL。parser 以 `https://` 正則與 Markdown 圖片語法識別；非 http(s)（例如 `javascript:`）會被拒絕。**不把 GitHub 臨時附件 URL 當作永久圖片地址**，也**不自動下載或複製**到任何 Storage。
3. **類別與地區以中英對照＋CODE 顯示**：減少提交者選錯；parser 先做 Unicode NFKC 再精確比對，容許全形／半形括號差異。
4. **所有欄位標籤與選項以 `packages/submissions/src/forms.ts` 為單一規格**：`tests/validation/issue-forms.test.ts` 直接解析 `.github/ISSUE_TEMPLATE/*.yml` 比對 label、id、類型、必填與選項；任何一邊改動不一致會令 CI 失敗。
5. **`proposed_changes` 必須是結構化資料**：為避免以自然語言猜測修改內容，更新表單要求 `欄位: 新值` 行；`當前信息` 只作審核上下文，不會直接寫入。

## 7. 未在遠端逐項互動測試的部分

- 表單在 GitHub 頁面的實際渲染由 GitHub 負責；本階段以「遠端檔案存在 + YAML 解析比對 + 真實 API 建立同格式 Issue 驅動 workflow」驗證；沒有以瀏覽器逐步點擊每個表單欄位（見 [TEST_REPORT.md](TEST_REPORT.md) 的遠端驗證範圍）。
