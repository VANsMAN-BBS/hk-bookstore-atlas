# GitHub Actions Security Audit（Stage 2-E）

- **範圍**：全部 `.github/workflows/*.yml`（3 個既有 + 4 個新增）、Issue Forms 輸入處理、`@hkb/submissions` 與 `scripts/submission/*`、GitHub 倉庫 Actions 設定。
- **威脅模型**：Issue 標題／正文／表單欄位／留言／圖片 URL 全部視為**不可信輸入**；提交者可能是任何 GitHub 使用者（含惡意構造 Markdown、HTML、超長文字、非 http scheme、偽造機器人 marker、嘗試觸發 label 事件）；倉庫為 public，所有 workflow 日誌公開。

## 1. Workflow 權限矩陣（實際 YAML）

| Workflow                                | 觸發                                 | 頂層 permissions                                         | Job 權限                                                                                                 | Secrets                                                                                     | 可寫入                                                    |
| --------------------------------------- | ------------------------------------ | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `ci.yml`                                | `pull_request`、`workflow_dispatch`  | `contents: read`                                         | 同頂層                                                                                                   | 無                                                                                          | 無（只讀 repo；測試用 localhost Postgres 16 service）     |
| `deploy-pages.yml`                      | push `main`、`workflow_dispatch`     | `contents: read`、`pages: write`、`id-token: write`      | 同頂層                                                                                                   | `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`、`VITE_GOOGLE_MAPS_API_KEY`（只進 build env） | Pages artifact / deployment                               |
| `data-import.yml`                       | 僅 `workflow_dispatch`               | `contents: read`                                         | 同頂層；environment `data-maintenance`                                                                   | `SUPABASE_DB_URL`（env secret）                                                             | 手動受控匯入 DB（既有 Stage 1 設計）                      |
| `validate-submission.yml`（新）         | `issues: [opened, edited, reopened]` | `contents: read`、`issues: write`                        | 同頂層                                                                                                   | `GITHUB_TOKEN`（只傳給 preflight 步驟）                                                     | Issue 留言、Issue 標籤                                    |
| `publish-approved-submission.yml`（新） | `issues: [labeled]`                  | `contents: read`                                         | job `publish`：`contents: write`、`issues: write`、`pull-requests: write`、`actions: write`（Stage 2.5） | `GITHUB_TOKEN`（只傳給 publish 步驟）                                                       | 子分支 push、PR、Issue 留言／標籤、核准 pending PR CI run |
| `submission-pr-lifecycle.yml`（新）     | `pull_request: [closed]`             | `contents: read`、`issues: write`、`pull-requests: read` | 同頂層                                                                                                   | `GITHUB_TOKEN`                                                                              | Issue 留言、標籤、關閉                                    |
| `moderate-submission.yml`（新）         | `issues: [labeled]`                  | `contents: read`、`issues: write`                        | 同頂層                                                                                                   | `GITHUB_TOKEN`                                                                              | Issue 標籤、留言、關閉（rejected）                        |

- 沒有任何新 workflow 取得 Supabase service role、DB 連線字串、Supabase access token 或個人 PAT。
- `validate`／`moderate`／`lifecycle` 的 checkout 使用 `persist-credentials: false`；只有 `publish` 需要 push 權限並保留 checkout 憑證（`GITHUB_TOKEN`，job 結束即失效）。
- 全部 workflow 顯式宣告 top-level permissions（由 `tests/validation/submission-workflows.test.ts` 強制檢查），符合 default-deny。

## 2. 第三方 Actions 版本鎖定

全部 workflow 的每個 `uses:` 都固定到 40 位 commit SHA，並以 `# vX.Y.Z` 註解版本；`tests/validation/workflows.test.ts` 會拒絕任何 floating tag、非 40 位 SHA 或低於相容主版本的 action。

| Action                          | 版本   | Commit SHA                                 |
| ------------------------------- | ------ | ------------------------------------------ |
| `actions/checkout`              | v7.0.1 | `3d3c42e5aac5ba805825da76410c181273ba90b1` |
| `pnpm/action-setup`             | v6.1.1 | `73e46992e05b19abd31f2f3c20e0e7370d762115` |
| `actions/setup-node`            | v7.2.0 | `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` |
| `actions/configure-pages`       | v6.0.0 | `45bfe0192ca1faeb007ade9deae92b16b8254a0d` |
| `actions/upload-pages-artifact` | v5.0.1 | `184611a949513b20f61dfa428290541c8711cfdf` |
| `actions/deploy-pages`          | v5.0.1 | `368f82528645a54fb793d4d04e342629a3f51346` |

- checkout ≥ v6.0.3 同時是 SHA-256 倉庫的必要條件（見 Stage 1.5 報告）。
- 升級 action 時必須同時更新所有 workflow 的 SHA 與版本註解；維護成本換取供應鏈安全（沒有使用 `@vN` 可變 tag）。

## 3. 不可信輸入處理（逐項對照）

| 風險                                          | 控制                                                                                                                                                                                        | 驗證                                                                                             |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `${{ github.event.issue.body }}` 等注入 shell | 所有 workflow 的 `run:` **完全沒有** `${{ }}` 插值；腳本讀取 `GITHUB_EVENT_PATH` 檔案                                                                                                       | `submission-workflows.test.ts` 靜態掃描所有 workflow 的 `run` 與 raw 內容；真實 workflow 執行    |
| 直接執行使用者欄位                            | 無 `eval`、`new Function`、`exec` 使用者字串；Issue 文字只作資料解析（JSON、正則、比較）                                                                                                    | 靜態測試 `/\beval\b/` 0 命中；code review                                                        |
| 使用者輸入拼接命令參數                        | git 只以 `execFileSync('git', args, {cwd})`（無 shell）；branch 名只由 Issue **數字** 與修訂序號生成；commit/PR 標題去換行／反引號並限長；git add 路徑為硬編碼相對路徑                      | `orchestration.test.ts` 檢查 git 呼叫參數；`publishRun.ts`                                       |
| 路徑穿越／任意檔案                            | 只讀寫 `data/snapshots/bookstores.json`（由 repo root 固定解析）；branch 由 `submissionBranchName()` 驗證格式                                                                               | `build.test.ts` `parseSubmissionBranchName` 拒絕 `-evil`／`r0` 等                                |
| 偽造機器人留言 marker                         | upsert 只匹配 `user.login === 'github-actions[bot]'` 且 `user.type === 'Bot'` 且 body 含 marker；使用者留言永不被改寫                                                                       | `orchestration.test.ts`（使用者先貼 marker → bot 另建新留言；使用者留言不變）                    |
| 機器人自觸發迴圈                              | `preflight`／`moderate` 忽略 `sender.login === github-actions[bot]`；bot 的 label 變更不再觸發審核邏輯                                                                                      | `orchestration.test.ts`；真實遠端 label 流程                                                     |
| Markdown／HTML 注入留言與 PR                  | `escapeMarkdown()`：先 `&`→`&amp;`、`<`→`&lt;`、`>`→`&gt;`，再反斜線轉義 Markdown 標點；使用者 URL 只在 code span 顯示，**不**以 `![]()` 嵌入；所有表格 cell 截長                           | `parsing-validation.test.ts`、`orchestration.test.ts`（`<img onerror>` 被轉義、`<img` 不再出現） |
| 危險 URL scheme                               | `normalizeUrl()` 只接受 `http(s)`、拒帳密、拒無 host；`javascript:`／`ftp:`／`data:` 皆 `INVALID_*`                                                                                         | 單元測試                                                                                         |
| 超長輸入 / DoS                                | 每欄位長度上限；Issue body 由 GitHub 限制；API 分頁上限（listOpenIssues/listPulls 10×100）；workflow timeout 10–15 分鐘；concurrency 序列化                                                 | 單元測試 + YAML                                                                                  |
| SSRF                                          | workflow **不**抓取使用者提供的任何 URL（不驗證連結存活、不下載圖片）                                                                                                                       | code review                                                                                      |
| 未授權 label／核准                            | GitHub 只容許 triage+ 加 label；`publish` 以 collaborator permission API 再驗 `admin`/`maintain`；`moderate` 對 needs-info/rejected/pending 同樣驗權限，未授權即移除＋留言                  | 單元／編排測試；真實遠端（admin 操作）                                                           |
| 未授權者透過留言文字觸發                      | 只回應 `issues.labeled` 事件；不解析留言指令                                                                                                                                                | YAML 觸發器                                                                                      |
| fork PR 濫用                                  | 沒有 `pull_request_target`；`lifecycle` 只在 `pull_request: closed` 且 head repo 等於本倉庫、branch 前綴為 `submission/issue-` 才執行                                                       | 靜態測試 + 編排測試                                                                              |
| 仿冒分支／重複 PR                             | 分支名由 workflow 生成；`planPublish` 以 issue 編號前綴＋狀態判斷；已存在 open PR／merged PR 不再建立                                                                                       | `build.test.ts`、`orchestration.test.ts`、真實遠端重複核准                                       |
| 機密外洩                                      | 新 workflow 無 DB/Supabase/PAT secret；`GITHUB_TOKEN` 只以 env 傳入腳本，不打印；錯誤訊息只截 500 字並經 Markdown 轉義；`publish` 的 git 憑證由 checkout 以 local config 注入，不出現在 URL | 靜態測試 `secrets.*` 只允許 `secrets.GITHUB_TOKEN`；真實日誌抽查                                 |
| Actions 版本漂移                              | 全部 full SHA pin                                                                                                                                                                           | 靜態測試                                                                                         |

## 4. 倉庫設定變更（實際）

| 設定                                       | 變更前                | 變更後                                                                                     | 理由                                                                                                                                                                                                                                                                 |
| ------------------------------------------ | --------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Actions `default_workflow_permissions`     | `read`                | `read`（不變）                                                                             | 維持最小預設                                                                                                                                                                                                                                                         |
| Actions `can_approve_pull_request_reviews` | `false`               | **`true`**                                                                                 | 讓 workflow 以內建 `GITHUB_TOKEN` 建立 PR；仍受各 workflow 明確 `pull-requests: write` 限制。若不開啟，publish workflow 會以 `GitHub is not permitted to create or approve pull requests` 失敗（`orchestration.test.ts` 有錯誤處理覆蓋）。屬免費倉庫設定，非付費升級 |
| Labels                                     | 只有 GitHub 預設 9 個 | + 10 個 `submission/review/validation/duplicate/sync` 自訂標籤                             | Stage 2 標籤體系                                                                                                                                                                                                                                                     |
| 分支保護                                   | 無                    | Stage 2 時未變更；**Stage 2.5 已啟用 Ruleset** `Protect main (Stage 2.5)`（id `30977410`） | 禁止直接推送／force push／刪除；必須 PR + 兩個 CI checks；無 bypass；見 `docs/reports/stage2_5/GITHUB_GOVERNANCE.md`                                                                                                                                                 |
| Actions SHA pinning／allowed actions       | 未強制                | **Stage 2.5：`sha_pinning_required=true`、`allowed_actions=selected`**                     | GitHub-owned／verified／`pnpm/action-setup@*`；Stage 2.5 前所有 actions 已固定 full SHA                                                                                                                                                                              |

- 未變更：倉庫可見性（public）、collaborators、Pages 設定、Secrets、Environments。

## 5. 殘餘風險與建議

1. **【Stage 2.5 已緩解】`main` 未設分支保護 / CODEOWNERS**：Stage 2 當時任何有 push 權限者可直推 `main`；Stage 2.5 已啟用 Ruleset（PR + 兩個 CI checks + 禁止 force push／刪除 + 無 bypass），直接推送實測被拒。仍建議未來加第二位 maintainer 後設 required approvals 與 CODEOWNERS（覆蓋 `.github/workflows/**`、`scripts/submission/**`、`scripts/repo-check/**`、`packages/submissions/**`）。
2. **`can_approve_pull_request_reviews=true`**：任何日後被加入且具 `pull-requests: write` 的 workflow 都能建立 PR；新增 workflow 時必須經 code review（同上建議 ruleset 保護）。
3. **維護者帳號安全**：核准權限建基於 GitHub 帳號；建議維護者啟用 2FA／passkeys，限制 admin/maintain 人數。GitHub 不允許為 label 套用 required reviewer；`publish` 只驗操作者權限。
4. **Actions 供應鏈**：full SHA pin 降低 tag 被改指風險，但需人工更新；Dependabot 未啟用。
5. **公開日誌**：public repo 的 Actions 日誌公開；腳本只輸出 Issue 編號、outcome、score、錯誤摘要，不含 token；Issue 內容本身公開。
6. **`data-import.yml` 仍持有 DB secret**：只可手動 `workflow_dispatch` 且有 `data-maintenance` 環境（限 `main`）；不屬 Stage 2 新流程，但屬整體攻擊面（見 Stage 1.5 報告）。
7. **無 rate limiting / 濫用偵測**：惡意使用者可重複開 Issue 消耗 Actions 分鐘（public repo 免費但可能被 GitHub abuse 限制）；可考慮 actionlint／`harden-runner`、label 白名單或 GitHub 原生 abuse 控制；Stage 2 未加額外反濫用基礎設施。
8. **舊 Supabase Auth／`contributions` 結構仍在**：網站已不呼叫，但資料庫層仍存在可被 anon/authenticated key 觸及的 RPC/RLS；待 Stage 3 清理（見 PRODUCT_DIRECTION_CHANGE.md）。

## 6. 自動化安全測試位置

- `tests/validation/submission-workflows.test.ts`：觸發、權限、併發、job 條件、無 untrusted interpolation／eval、每 workflow 顯式 permissions。
- `tests/validation/workflows.test.ts`：既有 CI/Deploy/Data-import 行為、全部 action 以 SHA 固定＋版本註解、secret hygiene（`sb_secret_`、JWT、`VITE_*SERVICE_ROLE` 等 0 命中）、snapshot 無虛構資料。
- `packages/submissions/tests/orchestration.test.ts`：權限矩陣（admin/maintain 通過、write/triage/read 拒絕）、偽造 marker、Markdown 轉義、git 參數、重複 PR、錯誤處理。
