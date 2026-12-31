# Stage 2 Test Report

- **日期**：2026-12-31
- **環境**：Windows 11、Node v24.22.1、pnpm 12.18.0、Docker 29.8.0（postgres:16 測試容器）、GitHub Actions（ubuntu-latest, Node 24, pnpm 12.18.0）
- **倉庫**：`VANsMAN-BBS/hk-bookstore-atlas`（public）
- **原則**：只列真實執行結果；區分 **本地單元／本地真 DB／GitHub 真實遠端／僅靜態檢查**；沒有 mock 資料庫、沒有虛構的遠端結果。

## 1. 結果總覽

| 類別                                                       | 位置                                                                                                                 | 結果                                                                                                                                        |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 本地單元／靜態（`pnpm test:unit`）                         | `packages/data-tools/tests`、`packages/submissions/tests`、`tests/validation`                                        | **11 files / 136 passed**                                                                                                                   |
| 本地前端（`pnpm test:web`，jsdom）                         | `apps/web/src`                                                                                                       | **9 files / 30 passed**                                                                                                                     |
| 本地真實 PostgreSQL（`pnpm test:db`）                      | `tests/database`（Docker postgres:16 + bootstrap + 7 migrations）                                                    | **4 files / 32 passed**                                                                                                                     |
| 本地真實 PostgreSQL 整合（`pnpm test:data:integration`）   | `tests/data-tools`                                                                                                   | **1 file / 5 passed**                                                                                                                       |
| **本地合計**                                               |                                                                                                                      | **203 / 203 passed**                                                                                                                        |
| GitHub Actions CI（真實 runner，commit `1376e70`）         | run `52962136417`                                                                                                    | **success**（unit 157*、web 30、DB 32、integration 5；* 當時 vitest 經 symlink 重複收集 21 個 data-tools 測試，已於最終 commit 修正為 136） |
| GitHub Actions CI（PR #14 補充驗證）                       | run `52964152803`（`pull_request`，PR #14 已關閉未合併）                                                             | **success**（維護者帳號建立的 PR 觸發 CI；Quality 17 steps + Database 14 steps 全部通過）                                                   |
| GitHub Actions CI（文件提交 `7e46cce`）                    | [run 52964512999](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52964512999)（`workflow_dispatch`） | **success**（Quality 17 steps + Database 14 steps；unit 136、web 30、DB 32、integration 5 = **203**）                                       |
| GitHub Actions Deploy（`1376e70`）                         | run `52960474750`                                                                                                    | **success**（verify / database / build / deploy 全綠）                                                                                      |
| GitHub Actions Deploy（文件提交 `7e46cce`）                | [run 52964488310](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52964488310)（`push`）              | **success**（Main branch checks、Main branch PostgreSQL + RLS checks、Build Pages artifact、Deploy to GitHub Pages 全部 success）           |
| 真實 GitHub 遠端 submission workflow 驗證（批次 `218869`） | 真實 Issue / PR / Actions runs                                                                                       | **49 / 49 檢查通過**                                                                                                                        |
| PR 提案快照驗證（`validateSnapshotData`）                  | 由 PR 分支取回之 `bookstores.json`                                                                                   | **17 / 17 通過**                                                                                                                            |
| GitHub Pages 回歸（真實 Chromium）                         | <https://vansman-bbs.github.io/hk-bookstore-atlas/>                                                                  | **通過**（見第 6 節）                                                                                                                       |

- 本地品質閘：`pnpm install --frozen-lockfile`、`pnpm typecheck`、`pnpm lint`（0 errors / 0 warnings）、`pnpm format:check`、`pnpm validate:data`（Snapshot OK: 0 bookstore(s)）、`pnpm build`、`pnpm verify:pages` — **全部通過**。
- 本地真 DB 測試備註：第一次嘗試時 Docker daemon 未啟動，`db:test:start` 失敗、vitest 以 skip 結束（未計入通過）；啟動 Docker Desktop 後重跑：容器建立 → 7 migrations → **32 passed / 5 passed** → 停止容器（`hkb-postgres-test` 已停止）。

## 2. 單元測試明細（136）

| 檔案                                                    | 數量 | 覆蓋                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/data-tools/tests/validation.test.ts`          | 8    | 既有 snapshot/import schema 與語意驗證（未改）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `packages/data-tools/tests/csv.test.ts`                 | 5    | 既有 CSV 映射（未改）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `packages/data-tools/tests/import-plan.test.ts`         | 8    | 既有匯入規劃（未改）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `packages/submissions/tests/parsing-validation.test.ts` | 37   | Issue Forms 解析、每個必填欄位、URL、地區、類別、座標、電話、營業時間（有效／未知／衝突／重疊／跨午夜／公眾假期）、來源、圖片連結、Unicode NFKC／零寬字元、長度、惡意輸入（script 標籤／markdown／進制）、更新 key 白名單／重複／未宣告、空值清除、無變更、搬遷、新增門店、單一門店營業時間限制、關閉、圖片-only、模板選項規格                                                                                                                                                                                                                                                                                                        |
| `packages/submissions/tests/duplicates.test.ts`         | 10   | 完全相同→DEFINITE、分店變體→SUSPECTED、別名、官網、社交帳號、同區同地址／跨區不比對、電話／中文相似／英文相似→SUSPECTED、明顯不同→NONE、跨開放 Issue 比較與排除自己、更新衝突、profile 比較                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `packages/submissions/tests/build.test.ts`              | 15   | 新書店快照建構、uuid v5 穩定性、fingerprint 決定性、slug 衝突與非 ASCII fallback、未知營業時間、更新保留圖片／歷史／slug、版本 +1、關閉不刪除、搬遷、新增非主要門店、營業時間／類別替換、圖片-only、缺目標／無效輸入拒絕、`planPublish` 各種狀態、分支名稱解析                                                                                                                                                                                                                                                                                                                                                                        |
| `packages/submissions/tests/orchestration.test.ts`      | 28   | **preflight**：通過／編輯失敗再修正（同一留言更新）／reopen 冪等／重複候選與解除／非表單跳過／HTML 轉義與使用者偽造 marker；**publish**：非維護者被拒（不改資料、git 不執行）、成功建立 PR、maintain 角色、重複觸發不重複 PR（留言指向既有 PR）、已合併 no-op、缺 label、已關閉 Issue、無效／非表單、git push 失敗、PR 建立失敗、殘留分支升版、更新 PR 保留圖片；**lifecycle**：merged、closed-unmerged、非提交分支／fork、關閉後重新核准建 `-r2`；**moderation**：needs-info、未授權還原、rejected 關閉、approved 清除衝突、未授權 approved 交給 publish、bot/非 review 事件忽略；**GitHub REST client**：路徑／認證／404 處理／錯誤 |
| `tests/validation/workflows.test.ts`                    | 7    | CI / Deploy / Data-import 既有行為、secret hygiene、snapshot 無虛構資料、**全部 workflow 的 action 以 full SHA + 版本註解固定**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `tests/validation/submission-workflows.test.ts`         | 6    | 4 個新 workflow 的觸發、權限（top/job）、concurrency、job 條件、無 DB secret、只引用 `secrets.GITHUB_TOKEN`、`run:` 無事件插值／無 `eval`、raw 無 `github.event.issue.body/title`、無 `pull_request_target`、每 workflow 顯式 permissions                                                                                                                                                                                                                                                                                                                                                                                             |
| `tests/validation/issue-forms.test.ts`                  | 6    | YAML 解析比對 `forms.ts`（id、label、類型、必填、順序）、18 區 / 13 類別 / 核實方式 / 修改類型 / 欄位組選項逐項相等、10 個標籤體系、config `blank_issues_enabled: true`、未知營業時間與圖片待審文案                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `tests/validation/stage2-product.test.ts`               | 6    | 已刪除檔案不存在、路由表無 login/register/contribute、源碼無 Auth 呼叫／已移除路由連結、Supabase client 只讀且停用 session、GitHub 連結取代所有提交入口、無新依賴、snapshot 仍為空                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

## 3. 前端測試明細（30，jsdom）

| 檔案                                                                                  | 重點                                                                                                                                              |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/App.test.tsx`（4）                                                               | `/login`、`/register`、`/contribute`、`/contribute?type=…` 全部顯示 404 頁，無任何輸入或帳號／投稿表單                                            |
| `src/components/layout/SiteHeader.test.tsx`（3）                                      | 品牌、公開導覽、GitHub 提交連結（`issues/new/choose`、`new-bookstore.yml`）、無登入／註冊／社區投稿連結、流動選單開合、頁尾資料原則與 GitHub 連結 |
| `src/features/home/HomePage.test.tsx`（4）                                            | Hero、GitHub 提交按鈕、Supabase 未設定說明、已載入書店、空狀態導向 GitHub 新書店表單、錯誤重試                                                    |
| `src/features/bookstore/BookstoreListPage.test.tsx`（3）                              | 卡片、篩選、空狀態 GitHub 連結、GitHub 更正連結、未設定狀態                                                                                       |
| `src/features/bookstore/BookstoreDetailPage.test.tsx`（4）                            | 書店詳情、營業時間格式、Google Maps fallback、GitHub 更新表單連結（含 `githubUpdateUrl()` 編碼與預填參數）、404／錯誤狀態                         |
| 其餘 4 檔（`ErrorBoundary`、`searchBookstores`、`bookstoreMapper`、`basePath`）（12） | 既有功能＋i18n 字典 key 完整、不再有 `nav.login/register/contribute/logout`                                                                       |

> 相較 Stage 1.5（12 檔 41 測試），移除了 `LoginPage`、`RegisterPage`、`ContributionPage` 與 auth validation 的 15 個測試，新增 `App.test.tsx` 4 個測試，並改寫 header/home/list/detail 測試。

## 4. 本地真實 PostgreSQL 回歸（未改 DB schema）

```text
pnpm db:test:start  -> PostgreSQL test container ready: postgresql://postgres:postgres@127.0.0.1:55432/atlas_test
pnpm db:test:reset  -> Test database reset complete (7 migrations)
pnpm test:db        -> Test Files 4 passed (4) / Tests 32 passed (32)
pnpm test:data:integration -> Test Files 1 passed (1) / Tests 5 passed (5)
pnpm db:test:stop   -> hkb-postgres-test (stopped)
```

- 這些測試驗證 Stage 1 的 schema/RLS/moderation/storage 與 data-tools 整合仍然通過（Stage 2 未修改任何 migration、DB 測試或 data-tools 行為）。
- 未對 Supabase 雲端執行任何 Stage 2 寫入或 migration；staging 保持 Stage 1.5 結束時的基線。

## 5. 真實 GitHub 遠端驗證

### 5.1 方法

- 以 GitHub REST API 在 `VANsMAN-BBS/hk-bookstore-atlas` 建立 **真實 Issue**（標題含 `[TEST]` 與批次後綴；正文為與 GitHub Issue Forms 相同渲染格式的 `### 欄位標籤` 區塊；帶 `submission:*`＋`review:pending` 標籤）；所有操作以倉庫 admin 帳號執行。
- 每個動作後等待對應 **真實 GitHub Actions run** 完成（比對 run 名稱、`display_title` 與建立時間，忽略 job 條件不符的 skipped runs），再以 API 讀取 Issue 標籤／留言／狀態、PR 清單、PR 檔案、分支 snapshot。
- 全程**不**把測試 PR 合併到 `main`；完成後在 `finally` 清理：關閉 PR（未合併）、刪除 `submission/issue-*` 分支、關閉所有測試 Issue、確認無開啟中的 Issue/PR。
- 由於 GitHub API 不支援刪除 Issue/PR，關閉的 `[TEST]` Issue 與 PR 記錄仍留在倉庫歷史；正式 `main` 快照未被更動。

### 5.2 結果（批次 `218869`）

- 批次後綴 `218869`；Issue A=#9、B=#10、C=#11、D=#12；PR #13（https://github.com/VANsMAN-BBS/hk-bookstore-atlas/pull/13）
- **49 / 49 通過**（失敗 0，fatal=false）；全部為真實 GitHub API 與真實 Actions run 結果

| #   | 檢查                                              | 結果 | 摘要                                                                                                           |
| --- | ------------------------------------------------- | ---- | -------------------------------------------------------------------------------------------------------------- |
| 1   | `pre.no-open-issues-or-prs`                       | PASS | open=0                                                                                                         |
| 2   | `A.opened.run-success`                            | PASS | run=52962589148 https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52962589148 conclusion=success  |
| 3   | `A.opened.labels`                                 | PASS | ["submission:new","review:pending","validation:passed"]                                                        |
| 4   | `A.opened.bot-comment`                            | PASS | bot_comments=1 chars=961                                                                                       |
| 5   | `A.edited-invalid.run-success`                    | PASS | run=52962676468 https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52962676468                     |
| 6   | `A.edited-invalid.labels-swapped`                 | PASS | ["submission:new","review:pending","validation:failed"]                                                        |
| 7   | `A.edited-invalid.comment-updated-not-duplicated` | PASS | bot_comments=1                                                                                                 |
| 8   | `A.edited-valid.run-success`                      | PASS | run=52962756850 https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52962756850                     |
| 9   | `A.edited-valid.passes-again`                     | PASS | ["submission:new","review:pending","validation:passed"]                                                        |
| 10  | `A.edited-valid.single-comment`                   | PASS | bot_comments=1                                                                                                 |
| 11  | `A.reopened.run-success`                          | PASS | run=52962853511 https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52962853511                     |
| 12  | `A.reopened.processed-idempotently`               | PASS | state=open bot_comments=1                                                                                      |
| 13  | `B.duplicate.run-success`                         | PASS | run=52962947047 https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52962947047                     |
| 14  | `B.duplicate.detected-not-rejected`               | PASS | ["submission:new","review:pending","validation:passed","duplicate:suspected"]                                  |
| 15  | `B.duplicate.comment-lists-issue-A`               | PASS | bot_comments=1                                                                                                 |
| 16  | `C.invalid.run-success`                           | PASS | run=52963017647 https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52963017647                     |
| 17  | `C.invalid.labels-failed-and-comment`             | PASS | ["submission:new","review:pending","validation:failed"]                                                        |
| 18  | `D.update-missing.run-success`                    | PASS | run=52963074590 https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52963074590                     |
| 19  | `D.update-missing.target-not-found`               | PASS | ["submission:update","review:pending","validation:failed"]                                                     |
| 20  | `B.moderation.needs-info-run-success`             | PASS | run=52963162856 https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52963162856                     |
| 21  | `B.moderation.needs-info-applied`                 | PASS | ["submission:new","review:needs-info","validation:passed","duplicate:suspected"]                               |
| 22  | `B.moderation.rejected-run-success`               | PASS | run=52963235129 https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52963235129                     |
| 23  | `B.moderation.rejected-closes-issue-no-pr`        | PASS | labels=["submission:new","review:rejected","validation:passed","duplicate:suspected"] state=closed/not_planned |
| 24  | `B.moderation.single-updated-comment`             | PASS | mod_comments=1                                                                                                 |
| 25  | `C.invalid-approve.publish-run-success`           | PASS | run=52963339920 https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52963339920                     |
| 26  | `C.invalid-approve.moderate-run-success`          | PASS | run=52963340004                                                                                                |
| 27  | `C.invalid-approve.label-removed-and-flagged`     | PASS | ["submission:new","validation:failed"]                                                                         |
| 28  | `C.invalid-approve.comment-explains-refusal`      | PASS | publish_comments=1                                                                                             |
| 29  | `C.invalid-approve.no-pr-created`                 | PASS | elapsed=39896ms                                                                                                |
| 30  | `A.approve.publish-run-success`                   | PASS | run=52963428635 https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52963428635                     |
| 31  | `A.approve.moderate-run-success`                  | PASS | run=52963428590                                                                                                |
| 32  | `A.approve.pr-created-on-deterministic-branch`    | PASS | pr=#13 head=submission/issue-9                                                                                 |
| 33  | `A.approve.pr-title`                              | PASS | data: add bookstore "【Stage2遠端測試】田園書屋" (issue #9)                                                    |
| 34  | `A.approve.pr-body`                               | PASS | chars=1791                                                                                                     |
| 35  | `A.approve.pr-labels`                             | PASS | ["submission:new"]                                                                                             |
| 36  | `A.approve.pr-only-touches-snapshot`              | PASS | ["data/snapshots/bookstores.json:modified"]                                                                    |
| 37  | `A.approve.issue-labels-and-comment`              | PASS | ["submission:new","review:approved","validation:passed"]                                                       |
| 38  | `A.approve.main-snapshot-still-empty`             | PASS | main bookstores=0                                                                                              |
| 39  | `A.approve.branch-snapshot-captured`              | PASS | bytes=6348                                                                                                     |
| 40  | `A.reapprove.publish-run-success`                 | PASS | run=52963540106 https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52963540106                     |
| 41  | `A.reapprove.no-duplicate-pr`                     | PASS | before=1 after=1                                                                                               |
| 42  | `A.reapprove.comment-points-to-existing-pr`       | PASS | publish_comments=1                                                                                             |
| 43  | `A.lifecycle.run-success`                         | PASS | run=52963621539 https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52963621539                     |
| 44  | `A.lifecycle.unmerged-close-marks-needs-info`     | PASS | ["submission:new","review:needs-info","validation:passed"]                                                     |
| 45  | `A.lifecycle.issue-open-and-comment`              | PASS | state=open comments=1                                                                                          |
| 46  | `A.lifecycle.pr-closed-unmerged`                  | PASS | state=closed merged=false                                                                                      |
| 47  | `run.all-checks-count`                            | PASS | suffix=218869                                                                                                  |
| 48  | `cleanup.branches-deleted`                        | PASS | {"deletedBranches":["refs/heads/submission/issue-9"]}                                                          |
| 49  | `cleanup.test-issues-closed`                      | PASS | [9,10,11,12]                                                                                                   |

**本次批次觸發並等待完成的真實 Workflow Runs：**

| 用途                                                                   | Workflow Run | 連結                                                                       |
| ---------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------- |
| Issue A opened（Validate submission）                                  | 52962589148  | https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52962589148 |
| Issue A edited → 無效（Validate submission）                           | 52962676468  | https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52962676468 |
| Issue A edited → 有效（Validate submission）                           | 52962756850  | https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52962756850 |
| Issue A closed→reopened（Validate submission）                         | 52962853511  | https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52962853511 |
| Issue B opened（Validate submission；重複候選）                        | 52962947047  | https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52962947047 |
| Issue C opened（Validate submission；無效）                            | 52963017647  | https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52963017647 |
| Issue D opened（Validate submission；更新表單、目標不存在）            | 52963074590  | https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52963074590 |
| Issue B + review:needs-info（Moderate submission labels）              | 52963162856  | https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52963162856 |
| Issue B + review:rejected（Moderate submission labels）                | 52963235129  | https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52963235129 |
| Issue C + review:approved（Publish approved submission → 拒絕）        | 52963339920  | https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52963339920 |
| Issue C + review:approved（Moderate submission labels）                | 52963340004  | https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52963340004 |
| Issue A + review:approved（Publish approved submission → 建立 PR #13） | 52963428635  | https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52963428635 |
| Issue A + review:approved（Moderate submission labels）                | 52963428590  | https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52963428590 |
| Issue A 重新核准（Publish approved submission → 冪等 existing-open）   | 52963540106  | https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52963540106 |
| PR #13 關閉未合併（Submission PR lifecycle）                           | 52963621539  | https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52963621539 |

### 5.3 捕獲的 PR 提案快照驗證（本地以 `validateSnapshotData` + 欄位斷言）

取得 PR head 分支的 `data/snapshots/bookstores.json` 與 `main` 的版本（皆存於系統暫存，不寫入倉庫），以 `@hkb/data-tools` 驗證：

捕獲快照驗證：**17 / 17 通過**

| #   | 檢查                                       | 結果 | 摘要                                                                                                           |
| --- | ------------------------------------------ | ---- | -------------------------------------------------------------------------------------------------------------- |
| 1   | `pr.snapshot-schema-valid`                 | PASS | []                                                                                                             |
| 2   | `pr.snapshot-has-one-bookstore`            | PASS | count=1                                                                                                        |
| 3   | `pr.bookstore-slug`                        | PASS | stage-2-remote-test-bookshop                                                                                   |
| 4   | `pr.bookstore-id-uuid`                     | PASS | 55987eeb-b45f-58d3-9603-8ba79899aa03                                                                           |
| 5   | `pr.bookstore-version-1`                   | PASS | 1                                                                                                              |
| 6   | `pr.bookstore-status-open`                 | PASS | OPEN                                                                                                           |
| 7   | `pr.bookstore-names`                       | PASS | 【Stage2遠端測試】田園書屋 / Stage 2 Remote Test Bookshop / Stage2 測試別名                                    |
| 8   | `pr.bookstore-categories`                  | PASS | ["INDEPENDENT","SECOND_HAND"]                                                                                  |
| 9   | `pr.bookstore-opening-hours-7`             | PASS | count=7                                                                                                        |
| 10  | `pr.bookstore-location`                    | PASS | {"id":"adcd07cd-6797-56f4-b106-0a933b8d38c9","branch_name":null,"district":"CENTRAL_AND_WESTERN","address_zh": |
| 11  | `pr.bookstore-images-empty`                | PASS | images=0                                                                                                       |
| 12  | `pr.bookstore-source-provenance`           | PASS | {"sourceType":"COMMUNITY_SUBMISSION","verifiedAt":null,"trust":2}                                              |
| 13  | `pr.bookstore-pending-image-in-notes-only` | PASS | pending image URL recorded in source notes                                                                     |
| 14  | `pr.bookstore-social-source`               | PASS | ["COMMUNITY_SUBMISSION","SOCIAL_MEDIA"]                                                                        |
| 15  | `pr.snapshot-generator`                    | PASS | hk-bookstore-atlas submission-tools/0.1.0 (GitHub issue #9)                                                    |
| 16  | `main.snapshot-still-empty-and-valid`      | PASS | valid=true count=0                                                                                             |
| 17  | `main.snapshot-equals-repo-baseline`       | PASS | main hash=sha256:4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945 repo hash=sha256:4f53cda18c2 |

### 5.4 遠端行為結論

- **Issue opened / edited / reopened**：`Validate submission` 均真實觸發並成功；無效編輯會移除 `validation:passed`、加 `validation:failed` 並**更新同一則**機器人留言（bot 留言數維持 1）；修正後再通過；reopen 亦更新同一留言。
- **重複候選**：Issue B 與 A 同名同地址／同官網 → `duplicate:suspected`＋留言列出 `DEFINITE` 候選指向 Issue A；Issue B 仍保留 `validation:passed`（不被自動拒絕）。
- **無效提交不能進入 PR**：Issue C 無效；admin 加 `review:approved` 後，`Moderate` 與 `Publish` run 均完成，`Publish` 拒絕（success 退出但 comment 說明 `未通過預檢`）、移除 `review:approved`、無 PR。
- **更新表單遠端驗證**：Issue D（更新表單、目標不存在）→ `validation:failed`，留言含 `TARGET_NOT_FOUND`（因正式快照 0 書店，屬正確行為）。
- **審核狀態機**：Issue B 加 `review:needs-info` → 移除 `review:pending`、留言「需要補充資料」；再加 `review:rejected` → 移除 needs-info、Issue 自動關閉（`not_planned`）、留言「已退回」、無 PR。
- **核准 → PR**：Issue A 加 `review:approved` → `Moderate` 移除 `review:pending`；`Publish` 成功建立 PR #13（https://github.com/VANsMAN-BBS/hk-bookstore-atlas/pull/13），分支 `submission/issue-9`，標題 `data: add bookstore "【Stage2遠端測試】田園書屋" (issue #9)`，只修改 `data/snapshots/bookstores.json`，PR label `submission:new`；Issue 留言含 PR 連結；`main` 快照仍 0 書店。
- **冪等**：移除再重新加 `review:approved` → **沒有**新 PR、沒有新 git push（既有 PR 仍為 1 個）；Issue 留言更新為「已有進行中的正式資料 PR」指向同一 PR。
- **PR 關閉未合併 lifecycle**：關閉 PR #13（未合併）→ `Submission PR lifecycle` success；Issue A 加 `review:needs-info`、移除 `review:approved` 與 `review:pending`、留言「已關閉（未合併）」；Issue 保持開啟；PR 保持 closed/unmerged。
- **清理**：PR 保持關閉未合併，分支已刪除；Issue A–D 全部關閉；測試後 `open issues/PRs = 0`、`submission/issue-*` 分支 = 0；`main` 的 `data/snapshots/bookstores.json` 與倉庫基線完全相同（0 書店；hash 未變）。
- **PR 上的 CI（補充驗證）**：自動 PR #13 的 `pull_request` CI run `52963489285` 為 startup failure（0 jobs、check suite 無任何 job）；另以維護者帳號建立 PR #14（只加一個臨時 docs 檔，未修改正式資料）→ `pull_request` CI run `52964152803` **success**（Quality、Database 兩個 job 全部 step 通過）；關閉 PR #14 後 `Submission PR lifecycle` run `52964284332` **skipped**（分支 `test/pr-ci-check-883202` 不符合 `submission/issue-*`，符合設計）；PR #14 保持關閉未合併、分支已刪除。

### 5.5 未在真實遠端完成的部分

| 項目                                            | 原因                                                                                                                    | 已做的替代驗證                                                                                                                                                                                                                                |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 非維護者（write/triage/read）在真實 GitHub 被拒 | 只有一個帳號，無第二 collaborator                                                                                       | 編排測試（`orchestration.test.ts`：`member`(write)、`triager`、`visitor`(read)、`unknown`(none)）；`getCollaboratorPermission` 404/403 → `none`                                                                                               |
| PR **已合併** 的 lifecycle 路徑                 | 合併測試 PR 會把 `[TEST]` 資料寫入正式快照（禁止）                                                                      | 編排測試 `runLifecycle({merged:true})` 驗證 `sync:pending`、留言、關閉 completed；workflow 靜態條件                                                                                                                                           |
| 更新表單成功 PR                                 | 正式快照 0 書店 → 正確 `TARGET_NOT_FOUND`                                                                               | 單元測試以 fixture 快照覆蓋有效更新的完整建構與 PR 路徑；遠端驗證 update 表單解析與拒絕                                                                                                                                                       |
| 在 GitHub 網頁逐欄填寫表單                      | 需以登入瀏覽器操作；自動化環境的內建瀏覽器未登入 GitHub                                                                 | YAML ↔ parser 規格比對（6 測試）；API 建立同格式真實 Issue 驅動 workflow；表單檔案已存在於 `main`                                                                                                                                             |
| 自動 PR 上的 `pull_request` CI                  | `GITHUB_TOKEN` 建立的 PR #13 有出現 `pull_request` CI run `52963489285`，但為 startup failure（0 jobs；未執行任何步驟） | `publish` 流程本身重驗 Issue 內容、建構並以 `validateSnapshotData` 驗證快照（PR #13 的提案快照本地驗證 17/17 通過）；維護者建立的 PR #14 之 CI run `52964152803` 正常成功；建議合併前手動 `gh workflow run ci.yml --ref submission/issue-<N>` |

## 6. GitHub Pages 回歸（真實 Chromium / 部署產物）

- 部署：run `52960474750`（commit `1376e70`）— verify、database、Build Pages artifact、Deploy to GitHub Pages 全部 success；Pages 仍由 Actions 部署，Vite base `/hk-bookstore-atlas/`。
- **首頁**（<https://vansman-bbs.github.io/hk-bookstore-atlas/>）：
  - **console errors：0**；network 全部 200（document、JS/CSS chunks、OSM 瓦片、Supabase REST）。
  - `GET https://yexmvjeowzawkrtzlbfs.supabase.co/rest/v1/bookstores` → **200**（公開讀取仍運作，無需登入）。
  - `localStorage` **沒有**任何 session key（`[]`）；不再啟動 Auth session。
  - 頁面上的提交連結全部指向 GitHub：`issues/new/choose`、`issues/new?template=new-bookstore.yml`、`issues/new?template=update-bookstore.yml`、倉庫首頁；**沒有** `/login`、`/register`、`/contribute` 連結。
- **已移除路由**：直接開啟 `/hk-bookstore-atlas/contribute`、`/login`、`/register`（深層連結 ×3）→ 全部渲染應用內 404 頁（`h1 = 這一頁，不在書架上。`），頁面 `input/textarea/select` 數量 **0**；無登入或投稿表單。
- **名錄頁** `/bookstores`：`h1 = 香港的書店，按圖可尋`、`共 0 間已收錄書店`；空狀態與頁尾連到 GitHub forms。
- 截圖（本地暫存）：`%USERPROFILE%\.cache\opencode\browser-exports\...\screenshot.jpg`。
- 限制：未做 mobile viewport 幾何回歸、Lighthouse／axe（Stage 1.5 已列，Stage 2 未新增此類工具）。

## 7. CI 真實 runner 結果（GitHub Actions）

| Run                                                                                       | Commit                                            | 結果        | 備註                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [52962136417](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52962136417) | `1376e70`                                         | **success** | quality（typecheck、lint、format、validate:data、unit、web、build、verify:pages）+ database（postgres:16 service、7 migrations、DB、integration）；unit 157（含 symlink 重複 21）、web 30、DB 32、integration 5 |
| [52964512999](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52964512999) | `7e46cce`（文件提交）                             | **success** | `workflow_dispatch` CI：Quality（17 steps）+ Database（14 steps）；unit **136**、web **30**、DB **32**、integration **5**（203）                                                                                |
| [52964152803](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52964152803) | `test/pr-ci-check-883202`（PR #14，已關閉未合併） | **success** | 維護者帳號建立的 PR 觸發 `pull_request` CI：Quality（17 steps）與 Database（14 steps）全部通過；PR 關閉後 lifecycle run `52964284332` skipped（非提交分支）                                                     |
| [52960474750](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52960474750) | `1376e70`                                         | **success** | Deploy GitHub Pages：verify、database、build、deploy（SHA 固定的 actions 全部正常）                                                                                                                             |
| [52964488310](https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52964488310) | `7e46cce`（文件提交）                             | **success** | push `main` 觸發 Deploy GitHub Pages：Main branch checks、Main branch PostgreSQL + RLS checks、Build Pages artifact、Deploy to GitHub Pages 全部 success                                                        |

- 全部新 workflow 的 run 記錄與 URL 見上方遠端驗證表；因 preflight 加標籤與表單建立的 `labeled` 事件，曾出現數個 job 條件不符而 `skipped` 的 `Moderate`／`Publish` runs（不執行任何步驟，屬正常防護）。
- **自動 PR 的 CI 例外**：PR #13 係由 `publish` workflow 以內建 `GITHUB_TOKEN` 建立，其 `pull_request` CI run `52963489285` 在 startup 階段即失敗（0 jobs；`check_suite` conclusion=failure、無 annotation），未執行任何品質檢查；`publish` 流程本身已成功完成 Issue 重驗與快照驗證。相對地，維護者本人建立的 PR #14 之 CI run `52964152803` 兩個 job 均成功，證明 `ci.yml` 的 `pull_request` 路徑本身正常。
- 遠端測試腳本（系統暫存，不屬倉庫）本身曾因「等待新 run 時誤配舊的 skipped run」與「cleanup 誤把 run URL 當 Issue 編號」而中止兩次；屬**測試腳本問題**，已修正（忽略 skipped run、以 issue title + 觸發時間配對 run、cleanup 只處理數字 Issue 編號），非產品缺陷；修正後完整批次結果見第 5 節。

## 8. 未執行 / 邊界

- 本地 `pnpm test` 不含 DB；DB 測試需 Docker（本報告已實際跑 32+5）。
- 未對真實 Supabase 執行任何 Stage 2 操作（無 service role／DB 憑證存在於新流程）；Supabase 驗證邊界沿用 Stage 1.5 報告（70/70 檢查）。
- 無 Playwright E2E；前端以 jsdom 測試 + 部署網站真實 Chromium 手動驗證。
- 完整英語介面、視覺重構等仍不在本階段範圍。
