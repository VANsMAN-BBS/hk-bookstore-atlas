# Data Import / Export Policy and Tooling

## 1. 正式資料的兩個入口與優先級

| 入口                                            | 用途                                    | 權限                                                            | 一致性機制                                                                                      |
| ----------------------------------------------- | --------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **Supabase 審核流程**（日常社區提交）           | 社區新增/更正書店、門店、照片、回報錯誤 | MEMBER 提交 → MODERATOR/ADMIN 以 `review_contribution` 核准     | 單一 PostgreSQL 交易；完成後提升受影響書店 `version` 與 `updated_at`                            |
| **GitHub `data/` + 受控匯入**（管理員批次維護） | 大量新增/更新正式目錄、版本化快照       | 維護者開 PR；有 `SUPABASE_DB_URL` 的環境執行 CLI／手動 workflow | 先 preview 得 `plan_id`，再 `--execute --confirm <plan_id>`；pins + 交易內重算；衝突即 rollback |

**衝突規則：較新的 Supabase 修改永遠優先。** 若 Supabase 在匯入快照產生後改過該書店（任何 `bookstores` 欄位、locations、categories、opening_hours），`version` / `updated_at` 已提升，舊快照的 pins 會變成 stale conflict，批次不能執行；維護者必須重新 `export`、重做變更、再 preview。反過來，GitHub 匯入成功也會提升 version/updated_at，令其他舊快照失效。

GitHub `data/` **不是**網站 runtime 資料源：瀏覽器只讀 Supabase。PR 合併本身不會改資料庫；只有明確確認的匯入才會寫入（或由維護者把 export 快照提交到 PR 作版本記錄）。

## 2. 檔案與 Schema

```text
data/
  snapshots/bookstores.json     正式快照（metadata + bookstores[]）
  schemas/bookstore.schema.json JSON Schema 2020-12：快照格式
  schemas/import.schema.json    JSON Schema 2020-12：匯入批次（records[]）
  dictionaries/districts.json   18 區代碼/中英文名
  dictionaries/categories.json  13 類別代碼/中英文名/sort_order
  dictionaries/statuses.json    所有受控 enum 值
  imports/README.md             批次流程說明
  imports/template.csv          25 欄 CSV 表頭模板（無資料列）
```

### 2.1 快照 metadata

```json
{
  "schema_version": "1.0.0",
  "data_version": "2026.12.31.0",
  "generated_at": "2026-12-31T00:00:00.000Z",
  "generator": "hk-bookstore-atlas data-tools/0.1.0",
  "content_hash": "sha256:4f53cda1…",
  "bookstores": []
}
```

- `schema_version`：目前工具只接受 `1.0.0`；其他 `1.x` 會被語意驗證以 `UNSUPPORTED_SCHEMA_VERSION` 拒絕，`2.x` 亦不符 schema pattern。
- `data_version`：維護者指定的批次版本標籤（必填、1–80 字元）；CLI 預設當前 UTC 日期 `YYYY.MM.DD`（建議同日多次匯出加後綴，如 `2026.12.31.1`）。
- `generated_at`：UTC ISO timestamp。
- `content_hash`：`sha256:` + SHA-256(canonical JSON of `bookstores` 陣列)，鍵遞迴排序；驗證器會重算，不符回 `CONTENT_HASH_MISMATCH`。
- 目前倉庫基線 `data/snapshots/bookstores.json` 的 `bookstores` 為 `[]`，`content_hash` 為空陣列雜湊；**沒有** 任何虛構書店被當作正式資料。

### 2.2 Bookstore 記錄

```json
{
  "id": "uuid",
  "slug": "lowercase-slug",
  "name_zh": "…",
  "name_en": null,
  "name_original": null,
  "description": null,
  "operator_name": null,
  "official_website": null,
  "contact_phone": null,
  "status": "OPEN",
  "established_at": "2020-01-02",
  "verified_at": "2026-12-01T00:00:00.000Z",
  "created_at": "2026-11-01T00:00:00.000Z",
  "updated_at": "2026-12-01T00:00:00.000Z",
  "version": 2,
  "locations": [
    {
      "id": "uuid",
      "branch_name": "…",
      "district": "CENTRAL_AND_WESTERN",
      "address_zh": "…",
      "address_en": null,
      "latitude": 22.2819,
      "longitude": 114.1582,
      "google_maps_place_id": null,
      "location_note": null,
      "is_primary": true
    }
  ],
  "categories": ["INDEPENDENT", "SECOND_HAND"],
  "opening_hours": [
    {
      "id": "uuid",
      "location_id": null,
      "day_of_week": 1,
      "specific_date": null,
      "is_closed": false,
      "is_24_hours": false,
      "opens_at": "10:00:00",
      "closes_at": "19:00:00",
      "closes_next_day": false,
      "valid_from": null,
      "valid_until": null,
      "note": null
    }
  ],
  "images": [
    {
      "id": "uuid",
      "location_id": "uuid|null",
      "image_type": "EXTERIOR",
      "storage_path": "{bookstore_id}/{image_id}/filename.jpg",
      "source_type": "USER_UPLOAD",
      "source_url": null,
      "copyright_status": "AUTHORIZED",
      "caption": null,
      "alt_text_zh": null,
      "alt_text_en": null,
      "attribution": null,
      "license_note": null,
      "is_cover": true,
      "created_at": "2026-12-01T00:00:00.000Z"
    }
  ],
  "sources": [
    {
      "id": "uuid",
      "location_id": null,
      "field_name": "*",
      "source_type": "FIELD_VISIT",
      "source_url": null,
      "source_title": "…",
      "publisher": null,
      "collected_at": "2026-11-20T00:00:00.000Z",
      "verified_at": "2026-12-01T00:00:00.000Z",
      "trust_level": 5,
      "notes": null
    }
  ]
}
```

- 匯出快照的 `images` **只包含** `is_public=true`、`review_status=APPROVED`、`copyright_status ∈ {AUTHORIZED, PUBLIC_DOMAIN, LICENSED}`、bucket 為 `bookstore-public` 的圖片；`sources` 包含所有來源紀錄。圖片／來源只是證據，**匯入不會修改**這兩個表。
- 快照 Schema 驗證：UUID、slug regex、至少一個名稱、至少一個門店、至少一個類別、18 區 enum、13 類別 enum、座標 `lat 18.0–22.6 / lng 113.8–114.5`、時間 `HH:MM[:SS]`、網址 `http(s)://`、日期/日期時間格式。
- 語意驗證（JSON Schema 做不到的）：重複 bookstore id/slug、location/opening-hours/image/source id 全域唯一、`opening_hours.location_id` 必須屬同一書店、至多一個 primary 門店、跨午夜規則（`closes_next_day` 必須與 `opens_at`/`closes_at` 大小關係一致）、重疊時段/有效期檢查、至多一張封面、`content_hash` 重算、schema 版本支援。

### 2.3 匯入批次格式（JSON）

`import.schema.json` 接受 `records[]`，每筆是上述 Bookstore 的可匯入部分：

- 必要：`id`, `slug`, 至少一個 name, `status`, `locations[]` (≥1), `categories[]` (≥1, unique), `opening_hours[]`（可空）。
- 選填 pins：`version`（整數 ≥0）、`updated_at`（date-time）。**更新既有書店時兩者皆必須存在且等於資料庫現值**；`version=0` 視為未提供有效 pin（`MISSING_VERSION_PIN`）。
- 不接受 `images`、`sources`、`created_at`、`verified_at`（`additionalProperties: false`）。
- CLI 的 `--format json` 同時接受：
  1. **快照 JSON**（有 `bookstores[]`）：先通過完整快照驗證（含 content_hash），再抽出匯入記錄（pins 取自 `version`/`updated_at`）；`data_version` 取自快照並用於 provenance。
  2. **匯入批次 JSON**（有 `records[]`）：直接依 import schema 驗證。

## 3. CSV 映射規則

Template：`data/imports/template.csv`（25 欄）。

```text
id,slug,name_zh,name_en,name_original,description,operator_name,official_website,
contact_phone,status,established_at,version,updated_at,categories,
location_id,district,branch_name,address_zh,address_en,latitude,longitude,
google_maps_place_id,location_note,is_primary,opening_hours
```

| 欄位                                    | 規則                                                                                                                                                                                                                                                                |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                                    | 書店 UUID。空白＝以 `uuidv5(slug, ATLAS_UUID_NAMESPACE)` 產生**確定性** UUID（同一 slug 每次轉換相同）。格式錯誤由 schema 拒絕                                                                                                                                      |
| `slug`, names, description…             | 純文字；空白 optional 欄位→`null`；至少一個名稱；`slug` 必填                                                                                                                                                                                                        |
| `status`                                | 必填 enum 代碼                                                                                                                                                                                                                                                      |
| `established_at`                        | `YYYY-MM-DD` 或空白                                                                                                                                                                                                                                                 |
| `version`, `updated_at`                 | 併發 pins。**同一書店的所有列必須相同**；空白＝未 pin（只可新增；更新既有書店會被 `MISSING_VERSION_PIN` 阻擋）                                                                                                                                                      |
| `categories`                            | 以 `                                                                                                                                                                                                                                                                | `分隔的類別代碼（例`INDEPENDENT | SECOND_HAND`）；同一書店多列取聯集 |
| 每列 = 一個門店                         | `district` 必填 enum；`branch_name/address_zh/address_en` 至少一個非空；`latitude`, `longitude` 必填且在港界內；`is_primary` 接受 `true/false/1/0/yes/no`（空白＝false）                                                                                            |
| `location_id`                           | 可空白；空白＝`uuidv5(bookstore_id, district, addressKey, branch_name)`。`snapshotToCsv` 匯出時保留原 UUID 並解出所有欄位，可完整 round-trip                                                                                                                        |
| `google_maps_place_id`, `location_note` | 可空白                                                                                                                                                                                                                                                              |
| `opening_hours`                         | 一個 JSON 陣列字串（cell 內為 JSON），格式與快照 `opening_hours[]` 相同；可省略 id（產生確定性 UUID）、可省略布林（預設 false）、`opens_at`/`closes_at` 支援 `H:MM` 正規化為 `HH:MM`。同一書店多列必須使用**相同** JSON（或只在一列填寫，其餘空白）                 |
| 分組                                    | 同 `id`（或 id 空白時同 `slug`）的多列合併為一間書店；相同書店的 scalar 欄位必須一致，否則 `CONFLICTING_BOOKSTORE_COLUMNS`                                                                                                                                          |
| 未知/缺少欄位                           | 未知表頭→`UNKNOWN_CSV_COLUMN`；必要表頭缺少→`MISSING_CSV_COLUMN`；空檔/無資料列→`EMPTY_CSV`                                                                                                                                                                         |
| 錯誤回報                                | 每列有 `row N` 路徑；`LOCATION_REQUIRED`、`INVALID_LATITUDE`、`INVALID_LONGITUDE`、`DISTRICT_REQUIRED`、`LOCATION_ADDRESS_REQUIRED`、`INVALID_OPENING_HOURS_JSON`、`INVALID_VERSION_PIN`、`DUPLICATE_LOCATION_ROW` 等；轉換後仍再跑完整 import schema/semantic 驗證 |

**CSV 範例（單列，`opening_hours` 需在 CSV 中正確加引號）**

```csv
slug,name_zh,status,categories,district,address_zh,latitude,longitude,is_primary,opening_hours
example-bookshop,示例書店,OPEN,INDEPENDENT|SECOND_HAND,CENTRAL_AND_WESTERN,香港中環示例街 1 號,22.2819,114.1582,true,"[{""day_of_week"":1,""opens_at"":""10:00"",""closes_at"":""19:00""}]"
```

（上例只列出必要與常用欄位；實際 CSV 可包含全部 25 欄。`opening_hours` 省略的 `id` 會穩定生成。）

### 匯出 CSV

`pnpm data:export -- --format csv --out data/imports/current.csv --data-version …` 會把快照攤平：每間書店每個門店一列；`categories` 以 `|` 連接；`opening_hours` 為完整 JSON 字串；保留 `id`/`location_id`/`version`/`updated_at`，因此由匯出 CSV 再 preview 會得到 `update` 計畫（測試已驗證）。

## 4. 匯入流程（Preview → Validate → Confirm → Execute）

```bash
# 0) 先驗證檔案（不連 DB）
pnpm validate:data -- --file data/imports/batch.csv
pnpm validate:data -- --file data/imports/batch.json

# 1) Preview：只讀，不寫入；印出 JSON（含 plan_id、actions、conflicts、warnings）
DATABASE_URL=postgresql://... pnpm data:import -- --file data/imports/batch.csv --format csv

# 2) Execute：必須帶精確 plan_id；plan_id 不符或 conflicts 即拒絕
DATABASE_URL=postgresql://... pnpm data:import -- --file data/imports/batch.csv --format csv \
  --execute --confirm sha256:<preview 的 plan_id>
```

- 未提供 `--execute` 時永遠只 preview；`--execute` 未帶 `--confirm` 會失敗並提示 preview plan_id。
- `--data-version <v>` 可為 preview/execute 標籤；JSON 快照的 `data_version` 優先。
- **preview 不做任何寫入**：`previewImportAgainstDatabase()` 只 SELECT 現有 bookstores + 位置摘要。
- **plan_id** = `sha256:` + SHA-256(canonical JSON of `{format_version:1, schema_version, data_version, source_fingerprint, items, conflicts, warnings}`)。`source_fingerprint` 是批次 records 的 canonical hash；`items` 包含 current/incoming version 與 updated_at。因此輸入、data_version 或資料庫現況任何變動都會改變 plan_id。`created_at` 不參與 plan_id。
- **execute**：`BEGIN` → `pg_advisory_xact_lock(hashtext('hkb-bookstore-import'))` → 重新驗證、重讀目前書店、重算 plan → 有 conflicts 拋 `ImportPlanConflictError`；`plan_id` 不符拋 `ImportPlanMismatchError` → 逐筆 create/update；任何 SQL 錯誤 rollback 整個批次；全部成功才 COMMIT。UPDATE 以 `WHERE id = ... AND version = ... AND date_trunc('milliseconds', updated_at) = ...` 再檢查一次 pins（防止繞過 advisory lock 的並發修改）。
- **Create**：插入 `bookstores`（新 row 一律 `version=1`、`created_at/updated_at/verified_at=now()`；忽略 incoming pins 除 id/slug 外）；插入 locations/categories/opening_hours；插入 `data_sources`（`BULK_IMPORT`, trust 4, field `*`, source title `Bulk import <data_version>`, notes 記錄 plan_id）。建立期間 child-touch trigger 由 GUC 抑制，version 保持 1。
- **Update**：更新書店 scalar 欄位與 `verified_at=now()`（version trigger +1）；抑制 child touch 下刪除再重建 locations/categories/opening_hours（以批次內容為權威）；新增一筆 BULK_IMPORT provenance。**不修改** images、既有 data_sources、contributions、audit 以外的資料；舊 audit 永久保留。
- 若刪除/重建 location 被貢獻的 `target_location_id` FK RESTRICT 阻擋，交易 rollback（安全失敗）。

### Conflict / Warning codes

| Code                                                                                                                                         | 意義                                                  | 是否阻擋            |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------- |
| `STALE_VERSION`                                                                                                                              | incoming `version` ≠ DB version                       | ✅                  |
| `STALE_UPDATED_AT`                                                                                                                           | incoming `updated_at` ≠ DB updated_at（正規化至毫秒） | ✅                  |
| `MISSING_VERSION_PIN`                                                                                                                        | 更新既有書店但缺 version 或 version < 1               | ✅                  |
| `MISSING_UPDATED_AT_PIN` / `INVALID_UPDATED_AT_PIN`                                                                                          | 缺 updated_at 或無法解析                              | ✅                  |
| `SLUG_OWNED_BY_OTHER_ID`                                                                                                                     | slug 已屬另一 id（不能用 slug 冒充更新）              | ✅                  |
| `SLUG_IN_USE` / `ID_SLUG_MISMATCH`                                                                                                           | 新 slug 被其他書店使用 / id 與 slug 指向不同書店      | ✅                  |
| `DUPLICATE_INCOMING_ID` / `DUPLICATE_INCOMING_SLUG`                                                                                          | 批次內重複 id/slug                                    | ✅                  |
| `POSSIBLE_DUPLICATE`                                                                                                                         | 與現有書店正規化名稱相同且同區或 50 米內              | ⚠️ 只警告，人工判斷 |
| Schema/semantic errors（`SCHEMA_*`, `DUPLICATE_SLUG`, `UNKNOWN_HOURS_LOCATION`, `OPENING_HOURS_OVERLAP`, `CROSS_MIDNIGHT_FLAG_REQUIRED`, …） | 輸入本身不合法                                        | ✅（不產生 plan）   |

## 5. 匯出流程

```bash
DATABASE_URL=... pnpm data:export -- --out data/snapshots/bookstores.json --data-version 2026.12.31.0
DATABASE_URL=... pnpm data:export -- --format csv --out data/imports/current.csv --data-version 2026.12.31.0
DATABASE_URL=... pnpm data:export -- --out -      # JSON 到 stdout，摘要到 stderr
```

- 連線後 `BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY`，所有查詢讀取同一 DB 快照，最後 commit（唯讀）。
- 匯出順序：bookstores by slug；locations by `is_primary desc, id`；categories by `sort_order, code`；opening_hours by sibling/location/weekday/date/time/id；images 只取公開已核准 by cover desc, id；data_sources by field/collected_at/id。
- 日期以 `to_char(...,'YYYY-MM-DD')`、時間以 Postgres `time::text`（`HH:MM:SS`）、timestamps 以 JS `toISOString()`（毫秒 UTC）。
- 匯出後在程式內再跑 `validateSnapshotData`；若 DB 資料不合法（例如歷史壞資料）寧可失敗也不產出無效快照。
- 同 `generatedAt` + 同 DB 狀態 + 同 dataVersion 的匯出結果完全一致（測試驗證兩次 deep equal）。
- 匯出只讀正式表；**不包含** contributions、audit logs、profiles、pending/rejected/版權未清圖片。

## 6. GitHub 管理流程

1. 維護者在本機或 trusted workflow 以 `data:export` 產生新快照／CSV 範本。
2. 在 `data/imports/` 準備批次（JSON 快照或 CSV），開 PR。
3. PR CI 跑 `validate:data`、unit/web tests、DB tests、build；不執行匯入。
4. 合併後由維護者在有 `SUPABASE_DB_URL` 的環境（或 GitHub Actions 手動 `Controlled Data Import` workflow）先 preview，再以 plan_id 執行。
5. 執行成功後可重新 export 並以另一個 PR 更新 `data/snapshots/bookstores.json` 作版本記錄。

`Controlled Data Import` workflow 使用 `data-maintenance` environment（可設 required reviewers）；`execute` 預設 false；`SUPABASE_DB_URL` 只存在該 job env，不進前端。若 secret 未設定，匯入會安全失敗。

## 7. 實作位置

| 功能                            | 檔案                                                                                             |
| ------------------------------- | ------------------------------------------------------------------------------------------------ |
| Canonical JSON / SHA-256        | `packages/data-tools/src/canonical.ts`                                                           |
| JSON Schema 載入 + Ajv          | `packages/data-tools/src/schema.ts`                                                              |
| Schema + 語意驗證、content hash | `packages/data-tools/src/validate.ts`                                                            |
| CSV 映射 / 匯出 CSV             | `packages/data-tools/src/csv.ts`                                                                 |
| JSON 匯入解析（快照或批次）     | `packages/data-tools/src/input.ts`                                                               |
| Plan / preview / execute / DB   | `packages/data-tools/src/import-plan.ts`                                                         |
| 快照匯出                        | `packages/data-tools/src/export.ts`                                                              |
| CLI                             | `scripts/validate-data/index.ts`, `scripts/import-data/index.ts`, `scripts/export-data/index.ts` |
| 字典                            | `data/dictionaries/*.json`（與 `@hkb/shared` 一致性由測試保證）                                  |

## 8. 測試與已驗證 CLI 流程

- Unit（`packages/data-tools/tests/`）：21 個（validation 8、CSV 5、import plan 8）— 涵蓋合法/非法 JSON、缺必要欄位、重複 slug、無效 UUID、無效座標、未知類別、跨午夜、重疊、字典一致、CSV 轉換/錯誤、plan/conflicts/stable plan id。
- Integration（`tests/data-tools/import-export.integration.test.ts`，真實 PostgreSQL）：
  - 空 DB 匯出有效空快照。
  - Preview 不寫入；錯 confirm → `ImportPlanMismatchError`；正確 execute create；重放同一批次 → conflict；匯出 canonical/deterministic 快照（2 locations、2 categories、5 hours、BULK_IMPORT source，images 空）。
  - 以新鮮快照更新（version 1→2、分類替換、結業狀態保留）；stale v1 批次與缺 pins 被拒；模擬 Supabase 修改 location（父書店 version 2→3）後，已 preview 的 GitHub 批次執行被 `ImportPlanConflictError` 拒絕且地址不被覆蓋。
  - 批次中第一筆成功、第二筆 location PK 衝突 → 整批 rollback（bookstores/locations/audit 無新增）。
  - CSV 匯出→轉換→preview→execute→export 全流程。
- 手動 CLI 驗證（2026-12-31，對 `postgres:16` 測試 DB）：
  - `validate:data --file import.csv` OK；`data:import` preview `create:1` → execute 成功（plan `sha256:23649b42…`）→ export JSON/CSV（1 bookstore）→ 兩者 validate OK → 匯出 CSV preview 為 `update:1`。
  - `template.csv`（只有表頭）被 `validate:data`/preview 以 `EMPTY_CSV` 拒絕（符合預期）。
