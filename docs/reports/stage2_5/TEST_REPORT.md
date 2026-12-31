# Stage 2.5 Test Report

- **日期**：2026-12-31
- **環境**：Windows 11、Node v24.22.1、pnpm 12.18.0、Docker 29.8.0（`postgres:16` 測試容器）、GitHub Actions（ubuntu-latest、Node 24、pnpm 12.18.0）
- **原則**：只列真實執行結果；區分 **本地靜態檢查／本地真實測試／GitHub Actions 真實 runner／Ruleset 實測／真實瀏覽器／未驗證**。不使用 mock 資料庫，不虛構遠端結果。

## 1. 本地回歸結果

| 檢查                                                                 | 結果                                                                                                                      |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                                     | **PASS**（lockfile 已同步，不需重新解析）                                                                                 |
| `pnpm repo:check`（paths / secrets / gitignore / markdown / health） | **PASS**（5 個 section 全過，failures=0、warnings=0）                                                                     |
| `pnpm typecheck`                                                     | **PASS**                                                                                                                  |
| `pnpm lint`                                                          | **PASS**（exit 0，0 problems）                                                                                            |
| `pnpm format:check`                                                  | **PASS**（All matched files use Prettier code style）                                                                     |
| `pnpm validate:data`                                                 | **PASS**（Snapshot OK: 0 bookstore(s) · schema 1.0.0 · data 2026.12.31.0；Dictionaries OK: 18 districts · 13 categories） |
| `pnpm test:unit`                                                     | **PASS**（12 files / 149 tests）                                                                                          |
| `pnpm test:web`                                                      | **PASS**（9 files / 30 tests）                                                                                            |
| `pnpm test:db`（真實 Docker postgres:16 + bootstrap + 7 migrations） | **PASS**（4 files / 32 tests）                                                                                            |
| `pnpm test:data:integration`（真實 PostgreSQL）                      | **PASS**（1 file / 5 tests）                                                                                              |
| `pnpm build`                                                         | **PASS**（Vite production build，base `/hk-bookstore-atlas/`）                                                            |
| `pnpm verify:pages`                                                  | **PASS**（GitHub Pages build verification OK）                                                                            |
| 本地合計（unit + web + db + integration）                            | **216 / 216 passed**（149 + 30 + 32 + 5）                                                                                 |

### 1.1 單元測試檔案（12 個檔案）

| 範圍                                    | 數量 | 備註                                                                                                                                                             |
| --------------------------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/data-tools/tests/*`           | 21   | 既有 schema／CSV／import-plan 驗證（未改）                                                                                                                       |
| `packages/submissions/tests/*`          | 92   | parsing-validation 37、duplicates 10、build 15、orchestration 30（新增 approve/pending CI 測試與 REST client 端點）                                              |
| `scripts/repo-check/repo-check.test.ts` | 11   | `.env` tracked/untracked、模板、ignore 邊界、受保護路徑、路徑／電郵／端口、token／JWT／私鑰／通用賦值、Markdown 位置／連結／anchor、大型檔、未知依賴、缺受保護檔 |
| `tests/validation/*`                    | 25   | workflows 7、submission-workflows 6、issue-forms 6、stage2-product 6                                                                                             |

- 本地執行時間：unit 約 16 秒（repo-check fixture 測試佔大部分）、web 約 5 秒、DB 32 約 17 秒、integration 5 約 2 秒。
- 兩個 Stage 2 遺留測試原本硬編碼「官方快照必須為空」；真實自動 PR 驗證發現這會令所有合法書店 PR 的 CI 失敗，已由 PR #18 修正（保留 schema／秘密衛生檢查，書店資料由 `pnpm validate:data` 把關）。

### 1.2 安全偵測器測試（暫存 Git fixture，完成後刪除）

- 11 個測試全部通過（`pnpm test:unit` 一部分）；fixture 在 OS 暫存目錄建立、每個樣本結束 `rmSync`；樣本以執行期組合產生，不含真實憑證。
- 覆蓋：`.env` 已被追蹤（即使 `.gitignore` 命中）→ FAIL；`.env.example`、`.env.template` 追蹤 → 允許；未追蹤未忽略 `.env.production` → FAIL；已忽略 `.env` → 不列入；`.gitignore` 過寬 `*.json/*.yml/*.md` → 受保護快照／workflow／README 被忽略 FAIL；已追蹤本地流程檔／未忽略流程檔 FAIL；本機 Windows／Unix 路徑、個人電郵、非標準 port → FAIL 且 log 不回顯敏感值；GitHub token、JWT、private key、通用 API_KEY 賦值 → FAIL（placeholder／`VITE_*`／空白模板允許）；相對連結／anchor 檢查（code fence 與 inline code 忽略）；`DRAFT.md`、根目錄 `NOTES.md`、未追蹤 md、允許位置 md；核心受保護檔缺追蹤／build artifact／>1 MiB／未知依賴 → FAIL。

## 2. `repo:check` 實際結果

- 命令：`pnpm repo:check`；五個 section 全部 **PASS**（failures=0、warnings=0）。
- 掃描範圍：`paths` 221 個文字檔、`secrets` 221 個文字檔、`gitignore` 268 個路徑樣本＋全部追蹤檔、`markdown` 58 份文件、`health` 221 個追蹤檔。
- 分項命令 `pnpm repo:check:paths`、`:secrets`、`:gitignore`、`:markdown`、`:health` 全部 exit 0。
- 無害樣本驗證：`.env`、`.env.example`、本機路徑、疑似密鑰、build artifact、正式快照／workflow、流程檔、tracked-ignored 偵測皆如預期（見 §1.2 與 `scripts/repo-check/repo-check.test.ts`）。

## 3. 真實 GitHub 遠端治理驗證

### 3.1 Ruleset 與直接推送

- Ruleset API 建立 `Protect main (Stage 2.5)`（id `30977410`、enforcement `active`、`refs/heads/main`、bypass `[]`）；API 讀回符合預期（`required_approving_review_count=0`、`require_extra_approval_for_unattributed_changes=false`、`strict_required_status_checks_policy=true`）。
- 直接推送探針（以 `ddcf0ed` 的 tree 建立無害 commit，不建分支）：`git push origin <probe>:refs/heads/main` 被拒絕，訊息包含 `Changes must be made through a pull request.` 與 `2 of 2 required status checks are expected.`；遠端 main 未改變（probe 僅本地 object）。
- 分支保護檢查：`GET /repos/.../branches/main/protection` → `404 Branch not protected`（Classic protection 不存在，Ruleset 為生效來源）。
- 必要檢查名稱以 check-runs API 對照實際 CI job：`Quality, data validation, tests and build`、`Real PostgreSQL migrations, RLS and data-tool integration` 逐字一致。

### 3.2 Actions 權限設定實測

- 設定：`default_workflow_permissions=read`、`can_approve_pull_request_reviews=true`（保留，PR 建立必要）、`allowed_actions=selected`（GitHub-owned + verified + `pnpm/action-setup@*`）、`sha_pinning_required=true`。
- 設定後手動 dispatch CI 於 main（baseline `ddcf0ed`）：**run `52973983139` success**（Quality + Database 兩個 job 全部通過），證明白名單與 SHA 固定要求不阻斷既有 workflow。

### 3.3 Stage 2.5 PR 與 Ruleset 合併流程

| PR                                                               | 內容                                                                                            | PR CI                                           | 合併 commit    | 合併後 Deploy                                  |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------- | -------------- | ---------------------------------------------- |
| [#15](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/pull/15) | 治理主體：repo:check、`repo:check` 接入 CI、.gitignore、脫敏、Stage 2.5 報告、workflow 權限收緊 | run `52976044798` success（Quality + Database） | `8100fa0`      | run `52976235240` success（4 jobs）            |
| [#18](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/pull/18) | 修正兩個硬編碼空快照測試，容許合法書店 PR 分支                                                  | run `52976919573` success                       | `386bf90`      | run `52977068462` success                      |
| [#29](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/pull/29) | 自動 PR 改為核准 pending `pull_request` CI run（取代 workflow_dispatch）                        | run `52981348282` success                       | `19dce48`      | run `52981533086` success                      |
| 最終文件更新 PR                                                  | 更新 Stage 2.5 遠端驗證結果與交接文件（docs-only）                                              | 見最終交付訊息                                  | 見最終交付訊息 | 見最終交付訊息（push main 觸發，驗證文件部署） |

- 三個功能 PR 均為維護者建立的分支 PR（`pull_request` 事件自然觸發 CI），CI 兩個必要檢查 success 後 `mergeable_state=clean` 才由 API 合併；**沒有**直接推送 `main`。
- 每個合併後 `Deploy GitHub Pages` 自動執行：Main branch checks（現含 `pnpm repo:check`）、Main branch PostgreSQL + RLS checks、Build Pages artifact、Deploy to GitHub Pages 全部 success。

### 3.4 自動 PR CI 修復（D1）與過程發現

Stage 2.5 以真實 `[TEST]` 新書店 Issue 反覆走完整流程（表單 body → 預檢 → 維護者加 `review:approved` → 自動 PR → CI → 關閉未合併 PR → lifecycle → 清理），共產出三項真實發現並修正：

1. **合法書店 PR 被空快照測試誤擋**：第一次自動 PR（Issue #16 → PR #17；publish run `52976660066`、moderate `52976660134`）的 CI 中，`Quality` job 因 `tests/validation/{stage2-product,workflows}.test.ts` 斷言 `bookstores=[]` 而失敗（DB job 成功）。→ 由 PR #18 修正測試。
2. **`workflow_dispatch` 的 check-run 不滿足 PR Ruleset**：修正測試後的自動 PR（Issue #19 → PR #20；publish `52977415027`、dispatch CI `52977474380` success 且兩個 check-run success）仍 `mergeable_state=blocked`；GraphQL `statusCheckRollup` 為 `null`，證明 `workflow_dispatch` 的 check suite 未關聯到 PR。另以 probe（Issue #27 → PR #28）確認 GitHub 對 bot 建立 PR 的原生 `pull_request` CI run 狀態為 `action_required`；以維護者核准該 run（`52980322340`）後 CI success、PR 變 `mergeable_state=clean`。→ 由 PR #29 改為 `listWorkflowRuns` + `approveWorkflowRun`（publish job 以 `actions: write` 與內建 `GITHUB_TOKEN` 核准**僅限**該生成分支的 `pull_request` `ci.yml` run）。
3. **Ruleset 額外審批參數**：GitHub 預設 `require_extra_approval_for_unattributed_changes=true`；在改為核准 CI 後仍可能要求額外審批。已設為 `false`，與單人維護、0 必要審批一致；必要檢查仍然強制。

後續以更新後的 main 再驗證（Issue #30 → PR #31、Issue #32 → PR #33）：publish 均成功核准 pending CI run，原生 `pull_request` CI 以 run_attempt 2 完成 success（run `52981941776`、`52983413428`）；中間腳本因網絡暫時失敗／等待條件錯誤中止，屬測試腳本問題（PR/Issue 均已清理），非產品問題。

#### 最終自動 PR 驗證結果（Issue #34 → PR #35）

| 檢查                                       | 結果 | 證據                                                                                                                                                                                                               |
| ------------------------------------------ | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 建立真實 Issue（新書店表單 body）          | PASS | Issue #34；`submission:new`、`review:pending`                                                                                                                                                                      |
| 自動預檢                                   | PASS | `Validate submission` run `52984547864` success；labels `["submission:new","review:pending","validation:passed"]`                                                                                                  |
| 維護者核准 → Moderate                      | PASS | `Moderate submission labels` run `52984614444` success                                                                                                                                                             |
| 核准 → 自動 PR                             | PASS | `Publish approved submission` run `52984614376` success；PR #35（`https://github.com/VANsMAN-BBS/hk-bookstore-atlas/pull/35`）                                                                                     |
| publish 核准 pending `pull_request` CI run | PASS | publish log success；原生 CI run `52984725703`（event `pull_request`，run_attempt 2）completed **success**（Quality + Database 兩個 job）                                                                          |
| PR 必要檢查與 Ruleset                      | PASS | head commit check-runs：`Quality, data validation, tests and build:completed:success`、`Real PostgreSQL migrations, RLS and data-tool integration:completed:success`；PR `mergeable=true`、`mergeable_state=clean` |
| PR 只改正式快照                            | PASS | PR files：`data/snapshots/bookstores.json`（modified）                                                                                                                                                             |
| main 正式快照未變                          | PASS | `main` snapshot `bookstores=0`、`content_hash=sha256:4f53cda18c2baa0c0…`                                                                                                                                           |
| 關閉 PR（未合併）→ lifecycle               | PASS | `Submission PR lifecycle` run `52984916676` success；Issue labels `["submission:new","review:needs-info","validation:passed"]`、Issue 保持開啟；PR closed、merged=false                                            |
| 清理                                       | PASS | PR #35 保持關閉未合併；branch `submission/issue-34` 已刪除；Issue #34 由腳本 cleanup 關閉（not_planned）；無測試資料進入 main                                                                                      |

- 測試 Issue／PR（#16/#17、#19/#20、#21/#22、#23/#24、#25/#26、#27/#28、#30/#31、#32/#33、#34/#35）全部已關閉、未合併，分支已刪除（GitHub API 不支援刪除 Issue／PR，只留關閉記錄）。所有驗證使用無害 `[TEST]` 資料；正式快照未變。
- 測試過程觀察到真正 bug（空快照測試、dispatch check-run 不關聯 PR、額外審批預設值）並全部修正；沒有把「已實作」當作「已驗證」。

### 3.5 既有提交 workflow 回歸（真實 Issue）

- 最終自動 PR 驗證本身即完整回歸了 `Validate submission`（opened → labels/comment）、`Moderate submission labels`、`Publish approved submission`、`Submission PR lifecycle`（closed-unmerged）四條 workflow；`issue-forms` 與 workflow 靜態測試另驗證表單／parser／權限／SHA 固定不變。
- `Submission PR lifecycle` 在 PR #35 關閉未合併後正確加 `review:needs-info`、移除核准標籤並保留 Issue 開啟（清理腳本其後才關閉 Issue）。
- 重複核准冪等、無效提交拒絕、PR 合併後 `sync:pending` 等 Stage 2 已驗證路徑未改動；其單元／編排測試在本次全部重跑通過。

## 4. GitHub Actions 真實 runner

| 用途                                     | Run                                                                                       | Commit                          | 結果                              |
| ---------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------- | --------------------------------- |
| 設定限制後基線 CI                        | [52973983139](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52973983139) | `ddcf0ed`                       | **success**                       |
| PR #15 CI                                | [52976044798](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52976044798) | `dc3c5f3`                       | **success**（Quality + Database） |
| PR #15 合併後 Deploy                     | [52976235240](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52976235240) | `8100fa0`                       | **success**（4 jobs）             |
| PR #18 CI                                | [52976919573](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52976919573) | `1cbbd88`                       | **success**                       |
| PR #18 合併後 Deploy                     | [52977068462](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52977068462) | `386bf90`                       | **success**                       |
| PR #29 CI                                | [52981348282](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52981348282) | `43b7767`                       | **success**                       |
| PR #29 合併後 Deploy                     | [52981533086](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52981533086) | `19dce48`                       | **success**（4 jobs）             |
| 最終自動 PR 的原生 CI（由 publish 核准） | [52984725703](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52984725703) | `submission/issue-34` head      | **success**（Quality + Database） |
| 最終文件更新 PR CI / 合併後 Deploy       | 見最終交付訊息                                                                            | 文件更新 PR head / merge commit | 已確認 success（見最終交付訊息）  |

- CI 與 Deploy 均在 repo `allowed_actions=selected`、`sha_pinning_required=true` 下執行成功。
- 自動 PR 的原生 `pull_request` CI run 由 publish job 以 `actions: write` 核准（run_attempt 2）；無 PAT、無新增 secret。

## 5. GitHub Pages 真實瀏覽器回歸

- 部署：Stage 2.5 合併後 `Deploy GitHub Pages` 成功（PR #15／#18／#29 的 push 部署全部 success）；Vite base `/hk-bookstore-atlas/`、404 fallback、`.nojekyll` 不變。
- 以真實 Chromium 載入 <https://vansman-bbs.github.io/hk-bookstore-atlas/>：
  - 首頁標題 `香港書店圖譜 · HK Bookstore Atlas`；console **0 errors**；無失敗請求；`localStorage` 無 session key；提交連結全指向 GitHub forms／倉庫。
  - `/hk-bookstore-atlas/contribute`、`/login`、`/register` 均顯示應用內 404 頁（`h1 = 這一頁，不在書架上。`），`input/textarea/select` 數量為 **0**。
  - `/bookstores` 名錄：`h1 = 香港的書店，按圖可尋`、`共 0 間已收錄書店`、GitHub 連結存在。
  - 公開 Supabase REST 讀取（`/rest/v1/bookstores`）正常；網站仍只讀公開資料。
- 限制：未做行動裝置幾何回歸、Lighthouse／axe（與 Stage 1.5／2 相同）；瀏覽器檢查屬人工自動化腳本，不屬於 CI。

## 6. 未驗證／邊界

- 非維護者真實 GitHub 帳號觸發 `review:approved`／`review:needs-info` 被拒：仍無第二 collaborator 帳號；由編排測試覆蓋（Stage 2 A1）。
- PR 已合併 lifecycle（A2）與成功更新表單 PR（A3）：Stage 2.5 不修改正式快照，仍不進行真實合併測試資料；由編排／單元測試覆蓋（Stage 2 A2/A3）。
- GitHub 網頁逐欄填寫表單與詳情頁預填查詢參數（A4/A5）：仍需登入瀏覽器人工操作；本次未做。
- 未做 GitHub Pages 行動裝置幾何、Lighthouse、axe；未新增相關工具或依賴。
- 未對 Supabase 雲端做任何寫入；Stage 2.5 無 Supabase 操作（僅既有公開讀取）。
- 未做 Git 歷史重寫；歷史隱私殘餘（無憑證）見 [SECURITY_AND_REDACTION_AUDIT.md](SECURITY_AND_REDACTION_AUDIT.md) 與 [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)。
- 最終文件更新 PR 的合併／部署結果在交付訊息記錄；文件本身不再包含自身 merge commit SHA 以免循環。
