# Validation Workflow（自動預檢）

- **Workflow**：`.github/workflows/validate-submission.yml`（名稱 `Validate submission`）
- **進入點**：`pnpm submission:preflight` → `scripts/submission/preflight.ts` → `@hkb/submissions` `runPreflight()`
- **核心程式**：`packages/submissions/src/{issueBody,normalize,hours,validation,duplicates,render,preflightRun}.ts`

## 1. 觸發與執行環境

| 項目     | 設定                                                                                                                  |
| -------- | --------------------------------------------------------------------------------------------------------------------- |
| 觸發     | `issues: [opened, edited, reopened]`（不含 PR；job `if` 亦排除 `github.event.issue.pull_request`）                    |
| 權限     | `contents: read`、`issues: write`（**沒有** `pull-requests`、`actions`、`packages`；無任何 Supabase／DB secret）      |
| 併發     | `concurrency: validate-submission-${{ github.event.issue.number }}`，`cancel-in-progress: false`（同一 Issue 序列化） |
| Runner   | `ubuntu-latest`、Node 24、pnpm 12.18.0、`pnpm install --frozen-lockfile`                                              |
| 輸入     | 只從 `GITHUB_EVENT_PATH` 讀取 webhook JSON；Issue 文字**不**透過 `${{ … }}` 進入任何 shell                            |
| Token    | 只有 `GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}` 傳入 preflight 步驟                                                  |
| Bot 事件 | `sender.login === 'github-actions[bot]'` 直接忽略，避免自觸發                                                         |

## 2. 處理流程

1. 讀取 `data/snapshots/bookstores.json` 並以 `validateSnapshotData()` 驗證；若基線快照本身無效，流程以非零結束（基礎設施錯誤，需要維護者處理）。
2. `parseIssueFormBody(body)`：
   - 以 `### <label>` 分段（trim；忽略使用者自加的未知標題）。
   - 用兩份表單規格（`forms.ts`）的 heading 命中分數判斷表單類型；分數 < 4 → 非提交表單，**跳過且不留言、不改標籤**（普通 Issue 不會被機器人打擾）。
   - 非 checkbox 欄位：`_No response_` → 空字串；checkbox 欄位只取 `[X]`／`[x]` 的選項標籤。
3. 依 template 執行 `validateNewSubmission()` 或 `validateUpdateSubmission(parsed, snapshot)`。
4. 若格式有效且正規化成功 → 重複候選檢測（見 [DUPLICATE_DETECTION.md](DUPLICATE_DETECTION.md)）：比較正式快照與其他**開放中**提交 Issue。
5. 套用標籤（只對現況有差異者操作，避免多餘 label 事件）：
   - 移除 `validation:passed`／`validation:failed` 中不正確的一個，加入正確的一個。
   - 有重複候選 → 加 `duplicate:suspected`；無 → 移除它。
   - 確保 `submission:new`／`submission:update` 存在。
   - **格式未通過時移除 `review:approved`**（避免已編輯成無效內容的 Issue 保留舊核准；維護者需在修正後重新核准）。
6. 以固定標記 `<!-- hkb-preflight:v1 -->` **upsert** 機器人留言：只尋找 `github-actions[bot]` 且 body 含 marker 的留言 → 有則 PATCH 更新、無則建立；使用者自行貼上同一 marker 的留言**不會**被修改。重跑不會重複留言。

> 預檢失敗時 workflow 本身仍為 success（這是使用者輸入問題，不是 CI 故障）；只有基礎設施錯誤（如無法讀取快照、GitHub API 失敗）才令 run 失敗。

## 3. 驗證規則一覽

### 共通

- 文字：先 NFKC、移除零寬／控制字元、trim、壓縮多餘空白；單行／多行分開處理（保留換行語意）。
- 長度上限：名稱 120、其他名稱 200、地址 400、官網 500、社交 800、電話 40、營業時間 800、介紹 2000、圖片 2000、來源 2000、補充 1000、修改原因 1000、當前信息 1500、proposed_changes 2000 等 → `FIELD_TOO_LONG`。
- URL：只接受 `http(s)`、不可含帳號密碼、host 需含 `.`（或 `localhost`）、去 hash、去根路徑尾斜線 → `INVALID_URL`（`normalizeUrl()` 錯誤碼：`URL_SCHEME`/`URL_SYNTAX`/`URL_CREDENTIALS`/`URL_HOST`/`URL_TOO_LONG`）。

### 新書店（`validateNewSubmission`）

| 檢查     | 規則                                                                                       | 錯誤碼                                                                      |
| -------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| 必填     | `name_zh`、`address`、`district`、`categories`、`coordinates`、`sources`、`verification`   | `REQUIRED_FIELD`                                                            |
| 地區     | 必須對應 18 區選項（中文名／CODE／含 CODE 的括號字串）                                     | `INVALID_DISTRICT`                                                          |
| 類別     | 至少一項且全部在 13 類別白名單                                                             | `INVALID_CATEGORY`                                                          |
| 座標     | `緯度, 經度`（接受全形逗號／空白）；需於 18.0–22.6 / 113.8–114.5                           | `INVALID_COORDINATES`、`COORDINATES_OUT_OF_BOUNDS`                          |
| 電話     | `+`、數字、空格、`-`、`()`、`.`；6–15 位數字                                               | `INVALID_PHONE`                                                             |
| 官網     | 可選；有效 http(s) URL                                                                     | `INVALID_URL`                                                               |
| 社交     | 可選；抽取 http(s) URL；無有效連結但有文字 → 警告（保留在 Issue，不阻擋）                  | `INVALID_URL`、`SOCIAL_LINKS_UNRECOGNIZED`                                  |
| 營業時間 | 見 [hours.ts 規則](#4-營業時間-parser)；無效 → 阻擋；`未知` → 允許並警告；公眾假期 → 警告  | `INVALID_OPENING_HOURS`、`HOURS_UNKNOWN`、`HOURS_NOTE`                      |
| 圖片     | 以 Markdown 圖片／URL 抽取；非 http(s) → 阻擋；GitHub 附件 → 警告；無圖片副檔名 URL → 警告 | `IMAGE_LINK_INVALID`、`IMAGE_ATTACHMENT_EPHEMERAL`、`IMAGE_LINK_UNVERIFIED` |
| 來源     | 必填、長度；文中任何 URL 必須可正規化                                                      | `REQUIRED_FIELD`、`INVALID_URL`                                             |
| 核實方式 | 至少一項且在 6 個選項內                                                                    | `REQUIRED_FIELD`、`INVALID_OPTION`                                          |

### 更新書店（`validateUpdateSubmission`）

| 檢查               | 規則                                                                                                                                                                                                             | 錯誤碼                                                                                                                                                                                                                                            |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 必填               | `bookstore_name`、`bookstore_ref`、`change_types`、`modified_fields`、`reason`、`sources`                                                                                                                        | `REQUIRED_FIELD`                                                                                                                                                                                                                                  |
| 目標解析           | UUID、詳情頁 URL（`/bookstores/<slug>`）、slug；找不到 → 阻擋                                                                                                                                                    | `TARGET_NOT_FOUND`                                                                                                                                                                                                                                |
| 名稱核對           | 與目標現有名稱不符 → 只警告（以 ref 為準）                                                                                                                                                                       | `TARGET_NAME_MISMATCH`                                                                                                                                                                                                                            |
| `proposed_changes` | 每行 `key: value`；key 白名單；重複 key 禁止；值不可空                                                                                                                                                           | `PROPOSED_CHANGE_FORMAT`、`UNKNOWN_UPDATE_FIELD`、`DUPLICATE_UPDATE_FIELD`、`EMPTY_VALUE`                                                                                                                                                         |
| 宣告一致           | key 所屬組別必須在 `modified_fields` 勾選                                                                                                                                                                        | `FIELD_NOT_DECLARED`                                                                                                                                                                                                                              |
| 值驗證             | 同新書店的 URL／電話／地區／類別／座標／長度；`status` 必須在 enum 內；`null` 可清除 nullable 欄位                                                                                                               | `INVALID_*`、`INVALID_STATUS`、`FIELD_TOO_LONG`                                                                                                                                                                                                   |
| 修改類型一致       | `HOURS_CHANGE ↔ opening_hours`、`CATEGORIES_CHANGE ↔ categories`、`ADD_LOCATION ↔ new_*`、`IMAGE_UPDATE ↔ images`、`ADDRESS_CHANGE` 需地址欄位、`RELOCATION` 需座標＋地址、`CLOSE_LOCATION` 不可與 `status` 並用 | `CHANGE_TYPE_MISMATCH`、`HOURS_CHANGE_REQUIRED`、`CATEGORIES_CHANGE_REQUIRED`、`CONFLICTING_CHANGES`、`ADDRESS_CHANGE_INCOMPLETE`、`RELOCATION_DATA_INCOMPLETE`、`NEW_LOCATION_INCOMPLETE`、`NEW_LOCATION_REQUIRED`、`IMAGE_UPDATE_WITHOUT_LINKS` |
| 名稱不變量         | 更新後至少要有一個非空名稱                                                                                                                                                                                       | `NAME_REQUIRED`                                                                                                                                                                                                                                   |
| 門店不變量         | 主要門店更新後至少保留 `address_zh`／`address_en`／`branch_name` 之一                                                                                                                                            | `LOCATION_ADDRESS_REQUIRED`                                                                                                                                                                                                                       |
| 營業時間更新       | 只允許單一門店書店；不可填「未知」                                                                                                                                                                               | `HOURS_MULTI_LOCATION_UNSUPPORTED`、`HOURS_UPDATE_UNKNOWN`                                                                                                                                                                                        |
| 無變更             | 結構值與現有相同且無待審核圖片                                                                                                                                                                                   | `NO_CHANGES`                                                                                                                                                                                                                                      |

## 4. 營業時間 parser

- 規則分隔：換行、`;`、`；`。未知：`未知／不確定／不詳／待確認／不清楚／unknown／not sure／n/a｜na｜tbd`（可帶尾隨標點／括號說明）。
- 日期：`每日/每天/everyday/daily`、`平日/weekdays`、`週末/weekends`、`星期一至五`、`星期一至日`、`星期一、三、五`、`Mon-Fri`、`Mon to Fri`、`Mon, Wed, Fri`、`一至五` 等。
- 時段：`HH:MM-HH:MM`（亦接受 `H:MM`、`H`、`~`、`to`、`至`、`到`、`–`、`—`）；`24小時/全日/24 hours`；`休息/closed`；`24:00` 收尾轉為 `00:00`＋`closes_next_day`；`closes_at < opens_at` → 跨午夜 `closes_next_day: true`；多時段以 `,`、`，`、`、`、`/` 分隔。
- 衝突：同日同時有標記（休息／24h）＋其他規則、或時段重疊 → 錯誤。
- 公眾假期／假期／holiday 句子 → 警告＋保留在備註，不生成假規則。
- 輸出：`ParsedHoursRule[]`（`day_of_week`、`is_closed`、`is_24_hours`、`opens_at`、`closes_at`、`closes_next_day`）；`buildOpeningHours()` 賦予 uuid v5 並轉為快照 `opening_hours[]`。

## 5. 留言內容（`renderPreflightComment`）

- 固定首行 marker `<!-- hkb-preflight:v1 -->`；標題 `## 自動預檢結果：✅ 格式檢查通過` 或 `❌ 格式檢查未通過`。
- 顯著聲明：**「這是自動格式檢查，不是事實核實」**、「預檢通過只代表欄位格式基本合格，不代表書店真實存在、資料正確、圖片已授權，或已通過人工審核」。
- 表單類型、Issue 編號、提交者、時間、自動標籤。
- 阻擋項目表（欄位／代碼／說明）或「無」；提醒表（如有）。
- 疑似重複書店候選（DEFINITE／SUSPECTED、來源、分數、原因），並註明只供人工判斷、不會自動拒絕。
- 下一步：通過 → 等待維護者人工審核（可能加 `review:needs-info`）；未通過 → 直接編輯 Issue 內容儲存即自動重新預檢；只有授權維護者可加 `review:approved`；系統更新同一留言。
- 所有 Issue 文字以 `escapeMarkdown()` 處理：`&`→`&amp;`、`<`→`&lt;`、`>`→`&gt;`，再反斜線轉義 Markdown 標點；不渲染使用者提供的 HTML，不嵌入圖片。

## 6. 已測試

- 單元：`packages/submissions/tests/parsing-validation.test.ts`（37）、`orchestration.test.ts`（preflight 6 個情境）等，覆蓋解析、必填、URL、地區、類別、座標、電話、營業時間、圖片、更新一致性、Unicode、惡意輸入與留言 upsert。
- 工作流靜態：`tests/validation/submission-workflows.test.ts`（觸發、權限、併發、無 untrusted interpolation、無 eval）。
- 真實 GitHub：以真實 Issue 的 opened／edited／reopened 事件驗證預檢留言、標籤切換、重複候選與非表單跳過（見 [TEST_REPORT.md](TEST_REPORT.md)）。
