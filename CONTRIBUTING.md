# 貢獻指南 · Contributing to HK Bookstore Atlas

HK Bookstore Atlas 是一個**由 GitHub 驅動提交、人工審核與版本管理**的香港實體書店資料庫。你**不需要** HK Bookstore Atlas 網站帳號——只需要一個 GitHub 帳號，透過結構化 Issue Forms 提交新書店或更正資料。

> 詳細技術文件：[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [Stage 2 報告](docs/reports/stage2/README.md) · [Stage 2.5 治理與安全](docs/reports/stage2_5/README.md) · [本地保留約定](maintenance/README.md)

## 目錄

1. [提交資料（公眾）](#1-提交資料公眾)
2. [新增書店](#2-新增書店)
3. [更正書店資料](#3-更正書店資料)
4. [自動預檢與人工審核](#4-自動預檢與人工審核)
5. [如何提供可靠的來源](#5-如何提供可靠的來源)
6. [圖片與版權](#6-圖片與版權)
7. [維護者審核指南](#7-維護者審核指南)
8. [開發與測試](#8-開發與測試)
9. [倉庫治理、文件與推送邊界](#9-倉庫治理文件與推送邊界)

---

## 1. 提交資料（公眾）

| 我想…                              | 使用這個表單                                                                                                          |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 提交一間**尚未收錄**的實體書店     | [新增書店 Issue Form](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/issues/new?template=new-bookstore.yml)        |
| **更正／補充**一間已收錄書店的資料 | [更新書店資料 Issue Form](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/issues/new?template=update-bookstore.yml) |
| 先看已收錄的書店                   | [書店名錄](https://vansman-bbs.github.io/hk-bookstore-atlas/bookstores)                                               |

**本專案的網站不提供帳號註冊、登入、投稿表單或個人中心**；一切提交、討論與審核進度都在 GitHub Issue 上公開進行。

提交前請注意：

- 只提交**真實存在**的香港實體書店或你查證過的資料；不確定就不要填，**不要編造**。
- 先確認書店是否已收錄（見書店名錄）；已收錄的書店請用「更新書店資料」表單。
- 自動預檢通過**不代表**資料已核實或已通過審核。
- 所有提交會保留在 GitHub 歷史中；請勿在 Issue 填寫個人敏感資料（例如非公開的個人電話）。

## 2. 新增書店

使用 [新增書店 Issue Form](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/issues/new?template=new-bookstore.yml)。表單會自動加上 `submission:new` 與 `review:pending` 標籤，你不需要自行加標籤。

| 欄位                       | 必填 | 填寫提示                                                                                                                                                   |
| -------------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 書店中文名稱               | ✅   | 書店正式中文名稱；不要只填「書店」                                                                                                                         |
| 書店英文名稱               | —    | 常用英文名；有助於產生網址 slug                                                                                                                            |
| 其他名稱                   | —    | 別名或舊名，例如「田園書店（舊名）」                                                                                                                       |
| 書店地址                   | ✅   | 盡量完整：街道、門牌、樓層／舖位                                                                                                                           |
| 所屬香港地區               | ✅   | 18 區之一（與資料庫定義一致）                                                                                                                              |
| 經營類別                   | ✅   | 13 類別可多選；只選真正符合的類別                                                                                                                          |
| **位置座標（緯度, 經度）** | ✅   | 在 Google Maps 開啟書店位置 → 右鍵點擊 → 點擊座標複製 → 貼上 `22.2819, 114.1582`。必須在香港範圍內（緯度 18.0–22.6、經度 113.8–114.5）。**不要用猜的座標** |
| 官方網站                   | —    | 完整 `https://` 網址                                                                                                                                       |
| Instagram / Facebook       | —    | 官方帳號完整連結，每行一個                                                                                                                                 |
| 聯絡電話                   | —    | 可公開的電話，6–15 位數字                                                                                                                                  |
| 營業時間                   | —    | 見下方格式；不確定可直接填「未知」                                                                                                                         |
| 書店介紹                   | —    | 簡短介紹選書方向或空間（≤2000 字元）                                                                                                                       |
| 圖片附件                   | —    | 可把圖片拖放到欄位（GitHub 會插入連結）或貼圖片 URL；只是待審核線索                                                                                        |
| 信息來源                   | ✅   | 至少一項可查證依據＋網址或具體說明                                                                                                                         |
| 信息核實方式               | ✅   | 可多選：官方網站、官方社交媒體、政府／機構登記資料、公開出版物／新聞報導、實地到訪、其他                                                                   |
| 補充說明                   | —    | 公眾假期安排、搬遷歷史等                                                                                                                                   |

### 營業時間格式

每行一項，或用 `;`／`；` 分隔。支援（24 小時制 `HH:MM`）：

```text
星期一至五 10:00-19:00
星期六 10:00-18:00；星期日休息
每日 11:00-21:00
每日 24小時
星期五 22:00-02:00
每日 10:00-14:00, 15:00-19:00
Mon-Fri 10:00-19:00; Sat 10:00-18:00; Sun closed
```

- 不確定 → 直接填 **`未知`**（不要編造）。
- 公眾假期／特別安排（例：`公眾假期休息`）會保留為備註，不會建立固定每週規則。
- 無法識別的格式（例：`每天開門`）會被預檢拒絕，請改成上面的格式。

## 3. 更正書店資料

使用 [更新書店資料 Issue Form](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/issues/new?template=update-bookstore.yml)，或直接由網站書店詳情頁點「透過 GitHub 提交更正」（會嘗試預填書店名稱與 slug）。

表單會自動加上 `submission:update` 與 `review:pending`。

1. **書店名稱**與**書店詳情頁連結或 Bookstore ID**：貼上詳情頁 URL、slug 或 UUID 任一。找不到對應書店會被預檢拒絕（若書店尚未收錄，請用「新增書店」）。
2. **修改類型**（可多選）與**需要修改的欄位**（可多選）：你列出的每個欄位都必須在「需要修改的欄位」勾選對應組別，否則預檢失敗。
3. **當前信息**（可選）：目前看到的資料，只作審核參考。
4. **建議修改後的內容**：每行一項 `欄位: 新值`，**只會修改你明確列出的欄位**；未列出的欄位、圖片與既有來源記錄都會保留。只更新圖片時可留空。
5. **修改原因**與**信息來源**：必填。
6. **圖片附件**、**補充說明**：可選。

### `建議修改後的內容` 可用欄位

```text
# 名稱與介紹（name_en / name_original / description / operator_name 可用 null 清除）
name_zh: 新中文名稱
name_en: New English Name
name_original: 別名或舊名
description: 新的書店介紹
operator_name: 營運者名稱

# 聯絡與狀態
official_website: https://example.com
contact_phone: +852 2123 4567
status: PERMANENTLY_CLOSED

# 主要門店
district: 中西區
branch_name: 中環店
address_zh: 香港中環新地址 9 號
address_en: 9 New Street, Central, Hong Kong
coordinates: 22.2867, 114.1501

# 新增門店（需勾選修改類型「新增門店」及欄位組別「地址／門店資料」）
new_branch_name: 沙田店
new_district: 沙田區
new_address_zh: 香港沙田新街 3 號
new_coordinates: 22.382, 114.188

# 營業時間（只適用於單一門店書店；格式同新增書店；不可填「未知」）
opening_hours: 星期一至五 11:00-20:00；星期六 11:00-19:00；星期日休息

# 經營類別（完全取代，需勾選「經營類別變更」）
categories: GENERAL, INDEPENDENT
```

常見修改類型對應：

| 情境               | 修改類型                    | 提示                                                                                                                            |
| ------------------ | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 改電話／網站／介紹 | 基礎信息修正 / 書店介紹更新 | 列出對應 key，勾選對應欄位組別                                                                                                  |
| 營業時間變了       | 營業時間變更                | `opening_hours: …`；單一門店書店適用                                                                                            |
| 改類別             | 經營類別變更                | `categories: …`（完全取代）                                                                                                     |
| 地址變更           | 地址變更                    | `address_zh` / `district` / `coordinates` 等                                                                                    |
| 門店搬遷           | 門店搬遷                    | 必須提供新座標＋至少一項地址；現有門店不會被刪，會加搬遷備註；不會自動改 `status`（如同時想標示 `MOVED`，另加 `status: MOVED`） |
| 新增分店           | 新增門店                    | `new_district` + `new_coordinates` + 至少一項 `new_address_*`／`new_branch_name`；新門店標記為非主要位置                        |
| 門店關閉           | 門店關閉                    | 不需其他 key；`status` 設為 `PERMANENTLY_CLOSED`，在主要門店加「門店關閉」備註；**不刪除**門店、圖片或歷史；不可同時填 `status` |
| 更新照片           | 圖片更新                    | 只在「圖片附件」貼連結／拖放；不會改正式圖片，只登記待審核線索                                                                  |

> 改名不會更改網址 slug；書店 ID 與 slug 保持不變以維持永久連結。

## 4. 自動預檢與人工審核

```text
你提交／編輯 Issue
   ↓ 幾十秒內（GitHub Actions）
自動預檢機器人留言 + 標籤 validation:passed / validation:failed（+ duplicate:suspected）
   ↓
維護者人工審核（review:pending → review:needs-info → review:approved / review:rejected）
   ↓ review:approved 且操作者是授權維護者
Workflow 建立只修改 data/snapshots/bookstores.json 的 Pull Request
   ↓ 維護者檢視並合併
正式 JSON 更新；Issue 加上 sync:pending 並關閉；同步 workflow 會把已合併快照套用到 Supabase staging（production 未開放）
```

| 標籤                                   | 意思                                                   |
| -------------------------------------- | ------------------------------------------------------ |
| `submission:new` / `submission:update` | 提交類型（表單自動加）                                 |
| `review:pending`                       | 等待維護者審核                                         |
| `review:needs-info`                    | 需要你補充／修正；請直接編輯 Issue 內容                |
| `review:approved`                      | 維護者已核准，系統會嘗試建立正式資料 PR                |
| `review:rejected`                      | 未通過審核（Issue 會自動關閉）                         |
| `validation:passed`                    | **自動格式檢查**通過（不代表事實已核實）               |
| `validation:failed`                    | 格式檢查未通過；請修正 Issue 內容                      |
| `duplicate:suspected`                  | 系統找到疑似重複書店候選；只供維護者判斷，不會自動拒絕 |
| `sync:pending`                         | PR 已合併至正式 JSON，等待後續同步至 Supabase          |

**收到預檢留言後怎樣做？**

- **未通過**：直接編輯 Issue 的標題下方表單內容（不用開新 Issue），儲存後會自動重新預檢；機器人會**更新同一則留言**，不會重複張貼。
- **通過**：等待維護者審核。維護者可能加 `review:needs-info` 並留言要求補充；補充後由維護者重新核准。
- **不要自行加 `review:approved`**：只有具備倉庫 maintain/admin 權限的維護者可以核准；其他人加上的審核標籤會被系統移除，也不會產生任何資料變更。
- 不要自行修改正式 JSON 或開 PR 取代審核流程；未經審核的內容不會進入正式資料或網站。
- 若 PR 被關閉而未合併，Issue 會回到 `review:needs-info`；修正後由維護者重新加 `review:approved`，系統會建立新的修訂 PR（`submission/issue-<N>-r2`）。

自動預檢會檢查：必填欄位、URL 格式、18 區／13 類別是否合規、座標範圍、電話格式、營業時間格式、圖片連結、長度限制、更新欄位與修改類型是否一致，以及重複候選（中文／英文名稱、別名、官網、社交帳號、同區地址、電話；分店變體列為疑似）。

## 5. 如何提供可靠的來源

- 優先：書店**官方網站**（關於／分店／聯絡頁）或**官方社交媒體**（Instagram／Facebook 的官方公告）。
- 其次：政府或機構登記資料、公開出版物或新聞報導。
- 實地到訪：請在來源註明日期與觀察到的內容（例如門面、營業時間告示）。
- 請在「信息來源」貼上具體 **https 網址**或清楚說明；「我記得是这样」不算可查證來源。
- 不確定時寧可留空，也不要在營業時間／電話／座標填猜測值。
- 多個來源可同時列出；維護者會以可信度較高的來源為準。

## 6. 圖片與版權

- Issue 的圖片欄位只屬**待審核線索**：可以用 GitHub 拖放上載（會產生臨時附件連結）或貼上圖片 URL。
- **未經審核的圖片不會出現在網站、不會進入 `bookstore-public`、不會被標記為已授權。** Stage 2 不會下載或複製任何 Issue 圖片。
- GitHub 附件連結可能過期，不是永久圖片網址；正式圖片需要另行審核與版權確認（後續階段）。
- 請只提交你有權分享的圖片；不要在 Issue 上載他人受版權保護的照片並聲稱擁有版權。

## 7. 維護者審核指南

**權限**：只有倉庫 `admin` 或 `maintain` 角色的操作者可以設定審核結果；`github-actions[bot]` 會以 GitHub API 驗證。

**操作**：在 Issue 右側 Labels 選單（或 `gh issue edit <N> --add-label …`）：

| 想做的決定 | 加上的標籤          | 系統行為                                   |
| ---------- | ------------------- | ------------------------------------------ |
| 需要補充   | `review:needs-info` | 移除 pending/approved/rejected，留言說明   |
| 退回       | `review:rejected`   | 關閉 Issue（not planned），留言；不建立 PR |
| 核准       | `review:approved`   | 重新預檢 → 產生 PR（或指向現有 PR）        |

**核准前檢查清單**：

1. 最新預檢為 `validation:passed`；看留言中的「疑似重複書店」候選（DEFINITE / SUSPECTED）並到書店名錄或開放 Issue 查證。
2. 書店真實存在；名稱、地址、地區、座標合理（座標與地址相符）。
3. 來源可查證；營業時間沒有被編造（「未知」可接受）；類別合理。
4. 若是更新：確認目標書店正確、只改必要欄位、關閉／搬遷符合歷史保留原則。
5. 圖片只是待審核線索——不要在核準時假設圖片已授權或已公開。
6. 加上 `review:approved` 後，等待 workflow 留言 PR 連結；**不要**直接手動修改 `data/snapshots/bookstores.json` 繞過流程（緊急情況除外，並需在 PR/commit 說明）。

**PR 合併前**：

- 確認 PR 只改 `data/snapshots/bookstores.json`，且 `pnpm validate:data` 會通過（publish workflow 已先驗證）。
- 確認 PR 描述中的來源、變更摘要及待審核圖片清單符合 Issue。
- 自動 PR 的 CI：Stage 2.5 起，`publish` workflow 建立 PR 後會以內建 `GITHUB_TOKEN` 核准該 `submission/issue-<N>` 分支的 pending `pull_request` CI run（`actions: write`；無 PAT）。正常情況下原生 CI 會以 run_attempt 2 完成兩個必要檢查，PR 變為 `mergeable_state=clean`，**通過後才可合併**（Ruleset 要求）。若 log 出現 `ci-approval-failed` 或 PR 停在 `action_required`／`blocked`，請手動 `gh api repos/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/<id>/approve -X POST`；若 `main` 已更新，依 Ruleset 的 strict 要求把最新 `main` 併入 PR 分支後重跑 CI。**不要**只用手動 `gh workflow run ci.yml --ref <branch>`：`workflow_dispatch` 的 check suite 不關聯 PR，Ruleset 仍會卡住。
- 合併後 Issue 會自動加 `sync:pending` 並關閉；PR 關閉未合併則 Issue 回到 `review:needs-info`。
- Stage 2 **沒有** Supabase 自動同步；合併只更新 GitHub 正式 JSON。

## 8. 開發與測試

```bash
pnpm install --frozen-lockfile
pnpm repo:check       # 與 CI 相同：路徑／憑證／Git 排除／Markdown／受保護檔案與依賴
pnpm typecheck && pnpm lint && pnpm format:check && pnpm validate:data
pnpm test:unit        # @hkb/data-tools、@hkb/submissions、repo-check、workflow/issue-form/產品變更靜態測試
pnpm test:web         # 前端 jsdom 測試
pnpm build && pnpm verify:pages

# 單獨執行 repo 檢查（排查時）
pnpm repo:check:paths
pnpm repo:check:secrets
pnpm repo:check:gitignore
pnpm repo:check:markdown
pnpm repo:check:health

# 真實 PostgreSQL 回歸（需要 Docker pull postgres:16；本專案 Stage 2/2.5 未改 DB schema）
pnpm db:test:start && pnpm db:test:reset && pnpm test:db && pnpm test:data:integration && pnpm db:test:stop
```

- 修改 Issue Form 時，請同步更新 `packages/submissions/src/forms.ts`（label／選項／必填）；`tests/validation/issue-forms.test.ts` 會比對 YAML 與程式常數。
- 不要新增任何在 `run:` 中使用 `${{ github.event.issue.* }}` 的 workflow；所有 Issue 文字只可讀取 `GITHUB_EVENT_PATH` 並當資料處理。禁止 `eval`、`pull_request_target`、把 `inputs` 直接插進 `run:`。
- 第三方 Actions 必須固定到 full commit SHA 並附 `# vX` 註解（測試會檢查）；repo 已設 `sha_pinning_required=true` 與 `allowed_actions=selected`（GitHub-owned／verified／`pnpm/action-setup@*`），新增 action 需先更新 repo 白名單並經 review。
- 自動 PR 的 CI 依賴 `publish` job 的 `actions: write` 與 `listWorkflowRuns`／`approveWorkflowRun`（只核准該生成分支的 `pull_request` `ci.yml` run）；不要改成 PAT、放寬 workflow 權限或只 dispatch CI 而不經 review。
- 安全與權限說明見 [docs/reports/stage2/GITHUB_ACTIONS_SECURITY.md](docs/reports/stage2/GITHUB_ACTIONS_SECURITY.md) 與 [docs/reports/stage2_5/WORKFLOW_SECURITY_AUDIT.md](docs/reports/stage2_5/WORKFLOW_SECURITY_AUDIT.md)。

## 9. 倉庫治理、文件與推送邊界

- **推送邊界**：`main` 由 Ruleset `Protect main (Stage 2.5)` 保護；**禁止直接推送、force push、刪除**。所有變更走 feature branch → Pull Request → CI 兩個必要檢查 → 合併。勿用 `git reset --hard`、未授權 `git clean -fd` 或 force push。
- **本地忽略與過程資料**：`maintenance/local/` 已被 `.gitignore` 排除；原始審計、命令輸出、草稿、臨時測試資料、checklist 放這裡，不要提交。正式文件放 `README.md`、`CONTRIBUTING.md`、`docs/**`、套件 README；階段最終報告放 `docs/reports/stage*/` 並只保留整理後版本。完整規範見 [maintenance/README.md](maintenance/README.md) 與 [docs/reports/stage2_5/REGRESSION_PREVENTION.md](docs/reports/stage2_5/REGRESSION_PREVENTION.md)。
- **提交前脫敏**：公開文件不得有本機絕對路徑、個人電郵、個人帳號 ID、真實憑證或本地代理設定；用 `<PROJECT_ROOT>`、`%LOCALAPPDATA%`、`%USERPROFILE%`、`<LOCAL_TEMP>`、`127.0.0.1:<LOCAL_PROXY_PORT>` 等佔位符。`pnpm repo:check` 會在本地與 CI 掃描追蹤清單與未追蹤未忽略檔案，**不要用 `.gitignore` 當唯一防線**；已追蹤的 `.env`／金鑰即使命中 ignore 規則仍會被偵測。
- **新增依賴**：先確認必要性；更新 `package.json`／lockfile 並把套件名加入 `scripts/repo-check/policy.ts` 的 `ALLOWED_DEPENDENCIES`（連同測試）；`pnpm repo:check` 會阻擋未審核依賴。
- **新增 migration**：保留現有 8 個 migrations 不改；新檔依序編號並受追蹤；不修改正式快照內容（除經 Issue → 審核 → PR 流程）。
- **`.env` 模板**：只允許空白 `.env.example`、`.env.template`、`.env.sample`；`.env`／`.env.local` 等永不提交。GitHub Actions 只在 `data-maintenance`（`SUPABASE_DB_URL`）與受保護 `data-sync`（`SUPABASE_SYNC_DATABASE_URL`，僅 staging）environment 使用 DB secret；Issue 提交流程與前端不得引用任何 DB／Supabase secret。
- **本地書店資料採集**：原始資料唯讀抽取到 ignored 的 `maintenance/local/`，工作簿候選需經 `pnpm data:intake:validate`、`diff`、人工確認 `export` 後，再走本文件的 Issue／PR 流程；不可把未核實候選直接寫入正式快照或 staging。詳見 [docs/DATA_INTAKE.md](docs/DATA_INTAKE.md)。
- **已付費／付費功能**：本專案不需升級 GitHub plan 即可維持此治理設定；不要為了觸發 CI 引入長期 PAT（本階段以內建 `GITHUB_TOKEN` 核准 PR 的原生 `pull_request` CI run 解決）。

## 授權

本專案程式碼以 MIT 授權（見 [LICENSE](LICENSE)）。提交的書店資料與圖片須符合來源授權；一經合併，資料以開放資料形式保存於版本化快照，並保留來源記錄。
