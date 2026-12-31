# Stage 2.5 Executive Summary — Repository Governance, Security Hardening & Hygiene

- **日期**：2026-12-31
- **專案**：`<PROJECT_ROOT>`
- **GitHub**：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas>（public）
- **GitHub Pages**：<https://vansman-bbs.github.io/hk-bookstore-atlas/>
- **Stage 2.5 基線**：`ddcf0ed464b3dc0801796a4ac2f69b02bd3e808548a90ff949f1def14f091be0`
- **最終狀態**：**`PASS_WITH_REVIEW`**

> **狀態理由**：工作包 A–G 的授權範圍內工作已完成並驗證：倉庫審計、程式／文件精簡、目前追蹤檔案全部脫敏、`.gitignore` 與 `pnpm repo:check` 建立並接上 CI、main Ruleset 與 Actions 權限限制已實際套用、直接推送已被拒絕、自動 PR 的 CI 觸發已修復並遠端驗證。保留 `PASS_WITH_REVIEW` 是因為：(1) **Git 歷史**中仍包含 Stage 2.5 之前的本機路徑與個人帳號資料（無憑證；依規則不重寫公共歷史）；(2) 單人維護模式下 Ruleset 不設必要審批數、`can_approve_pull_request_reviews=true` 仍為 `GITHUB_TOKEN` 建立 PR 所需；(3) 部分 Stage 2 邊界（非維護者遠端測試、成功更新 PR 等）不變。詳見 [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)。

## 1. 工作包完成度

| 工作包                | 結果 | 主要交付                                                                                                                               |
| --------------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------------- |
| A 倉庫現況與 Git 審計 | 完成 | [REPOSITORY_HYGIENE_AUDIT.md](REPOSITORY_HYGIENE_AUDIT.md)；刪除未使用檔案／函式／依賴，保留 migrations 與 DB 合約                     |
| B 文件治理            | 完成 | Markdown 分類；`maintenance/local/` 本地保留約定；Stage 2.5 報告；README／ARCHITECTURE／CONTRIBUTING 與現況同步                        |
| C 脫敏與隱私          | 完成 | 12 份文件脫敏、`repo:check` 掃描器、歷史掃描；無真實憑證；殘餘歷史風險記錄                                                             |
| D Git 排除與推送邊界  | 完成 | `.gitignore` 重整、`.env.example/.template/.sample` 白名單、受保護檔案／大文件／依賴／Markdown 檢查                                    |
| E GitHub 治理         | 完成 | Ruleset `Protect main (Stage 2.5)`（id `30977410`）、SHA 固定要求、受限 Actions 白名單、自動 PR CI 核准修復（原生 `pull_request` run） |
| F 防回歸              | 完成 | `pnpm repo:check`（5 個 section + 單獨入口）、CI 兩個 workflow 接入、11 個偵測器測試、文件維護規範                                     |
| G 遠端設定與驗證      | 完成 | Ruleset API 實測、直接推送被拒、PR 合併流程、CI／Deploy、自動 PR CI 實測、Pages 回歸（詳見 [TEST_REPORT.md](TEST_REPORT.md)）          |

## 2. 關鍵事實

| 項目                  | 值                                                                                                                                                                                                                                                                                                                     |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stage 2.5 PR（實作）  | [#15](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/pull/15)（治理主體）、[#18](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/pull/18)（快照測試修正）、[#29](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/pull/29)（CI 核准修正）及最終文件更新 PR；全部經 PR CI 合併（非直接推送，見 TEST_REPORT §3.3） |
| 最終 main HEAD        | 見 GitHub `main`；交付訊息列出 merge commit                                                                                                                                                                                                                                                                            |
| 新增依賴              | **無**（只移除 apps/web 未使用的 `@hkb/database` 宣告；lockfile 同步）                                                                                                                                                                                                                                                 |
| DB migrations／schema | 未修改（仍 7 個 migrations、schema 1.0.0、快照 0 書店、data_version `2026.12.31.0`）                                                                                                                                                                                                                                   |
| 正式快照              | `data/snapshots/bookstores.json` 仍為 0 書店，內容未變                                                                                                                                                                                                                                                                 |
| Supabase              | staging 仍為基線，Stage 2.5 未寫入任何資料、未改 table/migration/Storage                                                                                                                                                                                                                                               |
| Ruleset               | id `30977410`、`Protect main (Stage 2.5)`、enforcement `active`、target `refs/heads/main`、bypass `[]`                                                                                                                                                                                                                 |
| 必要檢查              | `Quality, data validation, tests and build`；`Real PostgreSQL migrations, RLS and data-tool integration`（與 CI job 名稱逐字一致）                                                                                                                                                                                     |
| Actions 設定          | `default_workflow_permissions=read`；`can_approve_pull_request_reviews=true`（保留，建立 PR 所需）；`sha_pinning_required=true`；`allowed_actions=selected`（GitHub-owned + verified + `pnpm/action-setup@*`）                                                                                                         |
| 自動 PR CI 修復       | `publish` job 新增受限 `actions: write`，建立 PR 後以內建 `GITHUB_TOKEN` 核准該生成分支的 pending `pull_request` `ci.yml` run；Issue #34 → PR #35 實測兩個必要 checks success、`mergeable_state=clean`（無 PAT、無新增 secret）                                                                                        |
| Git 歷史              | 9 個歷史 commit 掃描：無 token／JWT／私鑰；舊本機路徑與個人帳號資料仍在歷史（未重寫）                                                                                                                                                                                                                                  |
| 遠端測試資料殘留      | 已關閉的 `[TEST]` Issue／PR（Stage 2.5：#16/#17、#19/#20、#21/#22、#23/#24、#25/#26、#27/#28、#30/#31、#32/#33、#34/#35 等，全部未合併）與已刪除分支；正式快照仍 0 書店                                                                                                                                                |

## 3. 驗收標準對照

| 要求                                         | 狀態 | 實證                                                                                                                                                                      |
| -------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 先完成唯讀審計再修復                         | 通過 | `maintenance/local/stage2_5/AUDIT_DRAFT.md`（本地、忽略）→ [REPOSITORY_HYGIENE_AUDIT.md](REPOSITORY_HYGIENE_AUDIT.md)                                                     |
| 網站產品方向不變                             | 通過 | 只讀瀏覽；無登入／註冊／站內投稿；未新增功能                                                                                                                              |
| 移除未使用程式與依賴                         | 通過 | 刪除 `apps/web/src/lib/errors.ts`、`formatDateTime`、未使用 UI labels／`SLUG_PATTERN`、未使用 `@hkb/database` 宣告；保留 migration／DB row contract／必要歷史文件         |
| 正式／階段／過程文件分類                     | 通過 | 45 份既有 md 全屬正式或階段最終報告；無追蹤中的過程草稿；`maintenance/local/` 本地 ignored 約定                                                                           |
| 目前受追蹤檔案無敏感資訊                     | 通過 | `pnpm repo:check`：paths／secrets／gitignore／markdown／health 全部 PASS                                                                                                  |
| 脫敏完整（不含真實憑證、個人電郵、本機路徑） | 通過 | 13 個絕對路徑、個人電郵／user id、org id、代理設定、截圖路徑全數替換為佔位符；詳見 SECURITY_AND_REDACTION_AUDIT                                                           |
| Git 歷史檢查                                 | 部分 | 無真實密鑰；舊個人資料存在歷史；未 force push／未重寫（需另行授權的歷史清理評估）                                                                                         |
| `.gitignore` 邊界安全                        | 通過 | `.env`／憑證／建置／快取／本地流程目錄排除；模板與正式資料受保護；`--no-index` 追蹤命中偵測                                                                               |
| `pnpm repo:check` 統一入口                   | 通過 | 五個 section + 五個單獨入口；回傳非零碼；CI 與本地共用同一 TypeScript 邏輯                                                                                                |
| 正式資料保護                                 | 通過 | 快照、schema、dictionary、migrations、7 個 workflow、Issue Forms、測試、文件存在且追蹤；`repo:check` 實測                                                                 |
| 無害測試樣本驗證偵測器                       | 通過 | 11 個 `repo-check` 測試（`.env` tracked/untracked、模板、路徑、電郵、端口、token、私鑰、通用賦值、忽略規則、大型檔、依賴、Markdown、連結、受保護檔）                      |
| GitHub Ruleset 實際生效                      | 通過 | API 建立 + effective rules；直接推送探針被拒（PR + 2 checks 規則訊息）；一般 PR 經 CI 後合併                                                                              |
| 必要 CI 檢查名稱一致                         | 通過 | check-runs API 實測兩個 job 名稱與 Ruleset contexts 完全一致                                                                                                              |
| Actions 最小權限／SHA 固定／安全             | 通過 | 見 [WORKFLOW_SECURITY_AUDIT.md](WORKFLOW_SECURITY_AUDIT.md)；repo `sha_pinning_required=true`，CI 在受限 Actions 下成功                                                   |
| 自動 PR CI 問題（D1）                        | 通過 | Issue #34 → PR #35：publish 核准 pending `pull_request` CI run `52984725703` success；兩個必要 check-runs success、`mergeable_state=clean`；無 PAT（見 TEST_REPORT §3.4） |
| 正式 Issue Forms／審核 workflow 仍正常       | 通過 | 遠端 `[TEST]` 新書店 Issue → 預檢 → 核准 → 自動 PR + CI；其餘以既有測試與靜態檢查確認                                                                                     |
| Pages 部署正常                               | 通過 | merge 後 Deploy workflow success；Pages 首頁 200、`/contribute` 404；見 TEST_REPORT                                                                                       |
| 本地測試全數通過                             | 通過 | unit／web／DB／integration／typecheck／lint／format／validate:data／build／verify:pages／repo:check；數字見 TEST_REPORT                                                   |
| 未使用付費資源、未升級 plan                  | 通過 | 全部使用 GitHub 免費功能（Ruleset、Actions、Secrets 掃描）                                                                                                                |

## 4. 重要決定與偏離

1. **不採用長期 PAT／不新增秘密**處理自動 PR CI：第一版嘗試以內建 `GITHUB_TOKEN` `workflow_dispatch` `ci.yml`，雖可執行 CI，但實測其 check suite 不關聯 PR，Ruleset 仍 blocked；最終改為 `publish` job 新增受限 `actions: write`，在建立 PR 後以內建 `GITHUB_TOKEN` 核准該生成分支的 pending `pull_request` `ci.yml` run（只限 `ci.yml`、`pull_request`、生成分支）。實測 Issue #34 → PR #35 兩項必要 checks success 且 `mergeable_state=clean`。GitHub App／專用機器人為未來多倉庫或更嚴格隔離時的建議升級路徑（見 GITHUB_GOVERNANCE.md），本階段未實作以免新增私鑰／安裝管理。
2. **Ruleset `bypass_actors=[]`、必要審批數 `0`、`require_extra_approval_for_unattributed_changes=false`**：禁止直接推送與 force push 對所有人（含 admin）生效；同時允許單一維護者在 CI 通過後合併自己的 PR（包括 bot 建立的自動資料 PR），不設置無法滿足的審批要求。管理員仍具修改／停用 Ruleset 的設定權（GitHub 固有），需以帳號安全與雙人維護降低風險。
3. **保留 `can_approve_pull_request_reviews=true`**：`GITHUB_TOKEN` 建立 PR 必需；以 `publish` workflow 的權限限制、API 權限檢查、無事件文字插值與 Ruleset 控制擴散。若關閉會令 Stage 2 核准 PR 流程失效。
4. **保留 `packages/database`**：雖無直接 import，仍是對應 SQL migrations 的手寫 row 型別合約，Stage 3 同步可重用；只移除 `apps/web` 的未使用宣告。
5. **保留 Stage 1／1.5／2 報告**：屬有長期審計價值的最終階段報告；不刪除，僅加上歷史／脫敏註記，避免與現況矛盾。
6. **不重寫 Git 歷史**：Stage 2.5 前的舊 commit 仍含本機路徑與個人帳號資料（無憑證）。依本階段禁止 force push／重寫公共歷史的邊界，不執行 `filter-repo`；列為需另行授權評估的隱私殘餘風險。
7. **`.env.template`／`.env.sample` 僅列白名單**：不新增重複模板檔，但 `.gitignore` 與 `repo:check` 明確允許未來提交安全空白模板。

## 5. 最終交付

最終 commit、CI／Deploy run、PR 編號、遠端測試 Issue／PR 與瀏覽器驗證結果記錄於 [TEST_REPORT.md](TEST_REPORT.md)；維護者下一步見 [STAGE2_5_HANDOVER.md](STAGE2_5_HANDOVER.md)。Stage 3（GitHub JSON → Supabase 正式同步）在 Stage 2.5 完成後才開始。
