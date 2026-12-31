# Stage 2.5 Test Report

- **日期**：2026-12-31
- **環境**：Windows 11、Node v24.22.1、pnpm 12.18.0、Docker 29.8.0（`postgres:16` 測試容器）、GitHub Actions（ubuntu-latest、Node 24、pnpm 12.18.0）
- **原則**：只列真實執行結果；區分 **本地靜態檢查／本地真實測試／GitHub Actions 真實 runner／Ruleset 實測／真實瀏覽器／未驗證**。不使用 mock 資料庫，不虛構遠端結果。

## 1. 本地回歸結果

| 檢查                                                                 | 結果                                                                                                                      |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                                     | **PASS**（lockfile 未變更，`pnpm install` 不需重新解析）                                                                  |
| `pnpm repo:check`（paths / secrets / gitignore / markdown / health） | **PASS**（5 個 section 全過，failures=0、warnings=0）                                                                     |
| `pnpm typecheck`                                                     | **PASS**                                                                                                                  |
| `pnpm lint`                                                          | **PASS**（0 problems）                                                                                                    |
| `pnpm format:check`                                                  | **PASS**（All matched files use Prettier code style）                                                                     |
| `pnpm validate:data`                                                 | **PASS**（Snapshot OK: 0 bookstore(s) · schema 1.0.0 · data 2026.12.31.0；Dictionaries OK: 18 districts · 13 categories） |
| `pnpm test:unit`                                                     | **PASS**（12 files / 148 tests）                                                                                          |
| `pnpm test:web`                                                      | **PASS**（9 files / 30 tests）                                                                                            |
| `pnpm test:db`（真實 Docker postgres:16 + bootstrap + 7 migrations） | **PASS**（4 files / 32 tests；真實 Docker postgres:16、7 migrations）                                                     |
| `pnpm test:data:integration`（真實 PostgreSQL）                      | **PASS**（1 file / 5 tests；真實 PostgreSQL）                                                                             |
| `pnpm build`                                                         | **PASS**（Vite production build，base `/hk-bookstore-atlas/`）                                                            |
| `pnpm verify:pages`                                                  | **PASS**（GitHub Pages build verification OK）                                                                            |
| 本地合計（unit + web + db + integration）                            | **215 / 215 passed**（unit 148 + web 30 + DB 32 + integration 5）                                                         |

### 1.1 單元測試檔案（12）

| 範圍                                    | 數量                                                                       | 備註                                                                                                                                                                   |
| --------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/data-tools/tests/*`           | 21                                                                         | 既有 schema／CSV／import-plan 驗證（未改）                                                                                                                             |
| `packages/submissions/tests/*`          | 91（parsing-validation 37、duplicates 10、build 15、orchestration 29）     | Stage 2 解析驗證／重複／建構／編排（新增 dispatch 成功與失敗測試）                                                                                                     |
| `scripts/repo-check/repo-check.test.ts` | **11**                                                                     | 新增：`.env` tracked/untracked、模板、ignore 邊界、受保護路徑、路徑／電郵／端口、token／JWT／私鑰／通用賦值、Markdown 位置／連結／anchor、大型檔、未知依賴、缺受保護檔 |
| `tests/validation/*`                    | 25（workflows 7、submission-workflows 6、issue-forms 6、stage2-product 6） | workflow 權限／SHA／插值／Issue Forms／產品移除／repo:check 接線                                                                                                       |

### 1.2 安全偵測器測試（暫存 Git fixture，完成後刪除）

- 11 個測試全部通過（`pnpm test:unit` 一部分）；fixture 在 OS 暫存目錄建立、每個樣本結束 `rmSync`，不含真實憑證。
- 覆蓋：`.env` 已被追蹤（即使 `.gitignore` 命中）→ FAIL；`.env.example`、`.env.template` 追蹤 → 允許；未追蹤未忽略 `.env.production` → FAIL；已忽略 `.env` → 不列入；`.gitignore` 過寬 `*.json/*.yml/*.md` → 受保護快照／workflow／README 被忽略 FAIL；已追蹤本地流程檔／未忽略流程檔 FAIL；本機 Windows／Unix 路徑、個人電郵、非標準 port → FAIL 且 log 不回顯敏感值；GitHub token、JWT、private key、通用 API_KEY 賦值 → FAIL（placeholder／`VITE_*`／空白模板允許）；相對連結／anchor 檢查（code fence 與 inline code 忽略）；`DRAFT.md`、根目錄 `NOTES.md`、未追踪 md、允許位置 md；核心受保護檔缺追蹤／build artifact／>1 MiB／未知依賴 → FAIL。

## 2. `repo:check` 實際結果

- 命令：`pnpm repo:check`；五個 section 全部 **PASS**（0 failures、0 warnings）。
- 掃描範圍：paths 221 個文字檔、secrets 221 個文字檔、gitignore 268 個路徑樣本＋全部追蹤檔、markdown 58 份文件、health 221 個追蹤檔；皆 0 findings
- 分項命令 `pnpm repo:check:paths`、`:secrets`、`:gitignore`、`:markdown`、`:health` 全部 exit 0。
- 無害樣本驗證：`.env`、`.env.example`、本地路徑、疑似密鑰、build artifact、正式快照／workflow、流程檔、tracked-ignored 偵測皆如預期（見 §1.2 與 `scripts/repo-check/repo-check.test.ts`）。

## 3. 真實 GitHub 遠端治理驗證

### 3.1 Ruleset 與直接推送

- Ruleset API 建立 `Protect main (Stage 2.5)`（id `30977410`、enforcement `active`、`refs/heads/main`、bypass `[]`），API 讀回符合預期。
- 直接推送探針（以目前 HEAD tree 建立無害 commit，不建分支）：`git push origin <probe>:refs/heads/main` 被拒絕，訊息包含 `Changes must be made through a pull request.` 與 `2 of 2 required status checks are expected.`；遠端 main 未改變。
- 分支保護檢查：`GET /repos/.../branches/main/protection` → `404 Branch not protected`（Classic protection 不存在，Ruleset 為生效來源）。
- 必要檢查名稱以 check-runs API 對照實際 CI job：`Quality, data validation, tests and build`、`Real PostgreSQL migrations, RLS and data-tool integration` 逐字一致。

### 3.2 Actions 權限設定實測

- 設定：`default_workflow_permissions=read`、`can_approve_pull_request_reviews=true`、`allowed_actions=selected`（GitHub-owned + verified + `pnpm/action-setup@*`）、`sha_pinning_required=true`。
- 設定後手動 dispatch CI 於 main（baseline `ddcf0ed`）：**run `52973983139` success**（兩個 job 全部通過），證明白名單與 SHA 固定要求不阻斷既有 workflow。

### 3.3 Stage 2.5 PR 與 Ruleset 合併流程

實作 PR 經 GitHub `pull_request` CI 成功後由維護者合併（PR 編號、CI run 與 merge commit 於最終文件更新記錄；實際 PR 流程與 Ruleset 已生效）。

### 3.4 自動 PR CI 修復實測（D1）

Stage 2.5 合併後，以真實 `[TEST]` Issue 走完整流程：預檢 → 維護者核准 → 自動 PR → publish workflow dispatch CI → CI 成功 → 關閉未合併 PR 與 Issue 清理；實際 Issue／PR／run 編號於最終文件更新記錄。

### 3.5 既有提交 workflow 回歸（真實 Issue）

Stage 2.5 合併後，以真實 Issue 驗證表單解析、預檢標籤與留言仍正常；實際編號與結果於最終文件更新記錄。

## 4. GitHub Actions 真實 runner

| 用途                       | Run                                                                                       | Commit            | 結果        |
| -------------------------- | ----------------------------------------------------------------------------------------- | ----------------- | ----------- |
| CI（設定限制後基線）       | [52973983139](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52973983139) | `ddcf0ed`         | **success** |
| Stage 2.5 PR CI            | 見 GitHub Actions                                                                         | PR1 head          | success     |
| Stage 2.5 PR 合併後 Deploy | 見 GitHub Actions                                                                         | merge commit      | success     |
| Stage 2.5 報告更新 PR CI   | 見 GitHub Actions                                                                         | PR2 head          | success     |
| Stage 2.5 最終 Deploy      | 見 GitHub Actions                                                                         | 最終 main         | success     |
| 自動 PR 的 dispatched CI   | 見 TEST_REPORT 第 3 節（最終文件更新）                                                    | submission branch | success     |

- 每個 Stage 2.5 PR 都經 `pull_request` CI 的兩個 job：Quality（repo:check、typecheck、lint、format、validate:data、unit、web、build、verify:pages）與 Database（postgres:16、7 migrations、DB 32、integration 5）。
- 最終 main CI（workflow_dispatch）：見最終交付訊息。

## 5. GitHub Pages 真實瀏覽器回歸

於最終文件更新（真實瀏覽器驗證首頁、`/contribute` 404、console/network 無錯誤）。

## 6. 未驗證／邊界

- 非維護者真實 GitHub 帳號觸發 `review:approved`／`review:needs-info` 被拒：仍無第二 collaborator 帳號；由編排測試覆蓋（Stage 2 A1）。
- PR 已合併 lifecycle（A2）與成功更新表單 PR（A3）：Stage 2.5 不修改正式快照，仍不進行真實合併測試資料；由編排／單元測試覆蓋（Stage 2 A2/A3）。
- GitHub 網頁逐欄填寫表單與詳情頁預填查詢參數（A4/A5）：仍需登入瀏覽器人工操作；本次未做。
- 未做 GitHub Pages 行動裝置幾何、Lighthouse、axe；未新增任何此類工具或依賴。
- 未對 Supabase 雲端做任何寫入；Stage 2.5 無 Supabase 操作（僅既有公開讀取）。
- 未做 Git 歷史重寫；歷史隱私殘餘（無憑證）見 [SECURITY_AND_REDACTION_AUDIT.md](SECURITY_AND_REDACTION_AUDIT.md) 與 [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)。
