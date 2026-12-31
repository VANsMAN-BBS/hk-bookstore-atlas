# Stage 2.5 Handover — Repository Governance & Security

## 1. 交付狀態

| 項目            | 狀態                                                                                                                                                                                                |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repo HEAD／遠端 | 見最終交付訊息；本地與 GitHub `main` 一致，工作樹乾淨                                                                                                                                               |
| 治理            | Ruleset `Protect main (Stage 2.5)`（id `30977410`）啟用中，針對 `main`，bypass 無；必要 checks 2 個（CI）                                                                                           |
| Actions         | `default_workflow_permissions=read`、`can_approve_pull_request_reviews=true`、`sha_pinning_required=true`、`allowed_actions=selected`（GitHub-owned + verified + `pnpm/action-setup@*`）            |
| 自動 PR CI      | `publish-approved-submission.yml` 建立 PR 後以 `actions: write` + 內建 token 核准該生成分支的 pending `pull_request` `ci.yml` run；已遠端實測 PR #35 `mergeable_state=clean`（見 TEST_REPORT §3.4） |
| 本地檢查        | `pnpm repo:check` PASS；另可 `repo:check:paths                                                                                                                                                      | secrets | gitignore | markdown | health` |
| 正式資料        | `data/snapshots/bookstores.json` 仍 0 書店、data_version `2026.12.31.0`、hash 未變；Supabase staging 未寫入                                                                                         |
| 文件            | `docs/reports/stage2_5/`（索引 + 10 份）；README／CONTRIBUTING／ARCHITECTURE／docs/README 更新；Stage 1/1.5/2 歷史報告加上註記與脫敏                                                                |
| 歷史殘餘        | 舊 commit 仍有本機路徑／個人資料（無憑證）；未重寫歷史，見 KNOWN_LIMITATIONS A1                                                                                                                     |
| 殘留測試記錄    | 已關閉 `[TEST]` Issue／PR（Stage 2 + Stage 2.5）、分支已刪除；正式 `main` 無測試資料                                                                                                                |

## 2. 接手後優先事項

1. **啟用維護者帳號 2FA／passkey**；Ruleset 無 bypass，但 repo admin 可修改或停用 Ruleset。建議未來新增第二位 maintainer，把 `required_approving_review_count` 提升至 1，並加 CODEOWNERS 保護 `.github/workflows/**`、`scripts/submission/**`、`scripts/repo-check/**`、`packages/submissions/**`、`data/snapshots/**`。
2. **決定是否清理 Git 歷史**（KNOWN_LIMITATIONS A1）：本階段未 force push；若需清除舊本機路徑／個人資料，先備份、協調所有 clone、評估 GitHub Support 快取與 fork 清除，再以 `git filter-repo` 重寫並 force push（需明確授權）。沒有憑證需要輪換。
3. **保留或升級自動 PR CI 方案**：目前用 `actions: write` 核准該生成分支的原生 `pull_request` `ci.yml` run，無新 secret；若未來管理多倉庫或要關閉 `can_approve_pull_request_reviews`，評估 GitHub App（只給 contents/pull-requests/issues/actions 必要權限、私鑰存 GitHub App secrets、短時 installation token、定期輪換）。不要改回只 dispatch `ci.yml`：實測 `workflow_dispatch` 的 check suite 不關聯 PR，會令 Ruleset 卡住。
4. **Stage 3 開始前**：先確認本階段交付與 CI 綠燈；Stage 3 同步用服務端憑證（只存受保護 environment），不進 Issue workflow／前端；同步流程需冪等、交易式、可審計，之後才清除 `sync:pending`。
5. **首次真實資料流程**：依 CONTRIBUTING 在 GitHub 網頁提交新書店（A4）→ 核准 → 確認自動 PR 的 CI 綠燈（publish workflow 應核准 pending `pull_request` run，PR 應顯示兩個 checks success 且 `mergeable_state=clean`）→ 合併 → 驗證 `submission-pr-lifecycle.yml` 的 merged 路徑（A2，含 `sync:pending` 與關閉 Issue）；首筆合併後再做一次更新表單驗證 A3。
6. **行動裝置／視覺無障礙**：仍不在本階段範圍；未來 PR 可補 Playwright/axe（目前無新增依賴）。

## 3. 維護者日常操作

```powershell
# 提交前（本機，與 CI 相同規則）
pnpm repo:check
pnpm typecheck; pnpm lint; pnpm format:check; pnpm validate:data
pnpm test:unit; pnpm test:web; pnpm build; pnpm verify:pages
# 真 DB 測試（Docker 啟動後）
pnpm db:test:start; pnpm db:test:reset; pnpm test:db; pnpm test:data:integration; pnpm db:test:stop
```

- **修改任何檔案**：先同步 `git fetch` / `git pull --ff-only`，建立 feature branch → push → PR（直接 push `main` 會被 Ruleset 拒絕）。CI 兩個 check 綠燈後合併。
- **修改 workflow／action**：先檢查 `tests/validation/workflows.test.ts` 的 action 白名單與最低版本；新 action 需先更新 repo `allowed_actions`（selected-actions）並固定 full SHA；不可加 `pull_request_target`、不可把事件文字放入 `run:`、不可加 `eval`；不要新增 Supabase secret 到 Issue workflow。
- **新增依賴**：更新 `package.json` + `pnpm install` 更新 lockfile，並把名稱加入 `scripts/repo-check/policy.ts` 的 `ALLOWED_DEPENDENCIES`（經 review）。
- **新增文件**：正式文件放允許位置（`docs/**`、套件 README 等），階段報告放 `docs/reports/stageX/`；過程／草稿／原始輸出放 `maintenance/local/`（ignored）。提交前 `pnpm repo:check:markdown` 檢查連結與 anchor。
- **新增 migration**：保留現有 7 個不改；新檔依序命名，`repo:check:health` 要求它受追蹤；`repo:check` 只在檔案存在且未追蹤時報錯（請確認 `git add`）。
- **自動 PR 被 Ruleset 卡住**：確認 publish log 有 `Approved pending CI run <id>` 與 PR 上的 native `pull_request` CI run（run_attempt 2）；若顯示 `action_required`／`ci-approval-failed`，用 `gh api repos/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/<run-id>/approve -X POST` 核准，或手動 `gh run rerun`／重新核准 Issue 標籤；等待兩個 checks 綠燈，必要時把 `main` 最新變更併入／rebase 後重跑 CI（`strict_required_status_checks_policy=true`）。不要只手動 `gh workflow run ci.yml --ref <branch>`：該 dispatch run 的 check suite 不屬於 PR，Ruleset 仍會 blocked。
- **緊急變更**：`publish` 不會自動合併 PR；維護者仍須在 GitHub 檢視 diff 後合併。不要繞過 Ruleset 直接改 `main`（會被拒）；若需停用／修改 Ruleset，先記錄原因與還原計劃。

## 4. 故障排除

| 症狀                                                                                                                     | 原因／處理                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `git push origin main` 被拒 `Changes must be made through a pull request` / `2 of 2 required status checks are expected` | Ruleset 生效；改推 feature branch 並開 PR                                                                                                                                                                                                   |
| PR 無法 merge：`Required status checks must pass` 或 PR 顯示 `action_required`／`blocked`                                | 等 CI 完成；若自動 PR 的 CI 待核准，查看 publish log 是否 `ci-approval-failed`，以 `gh api repos/.../actions/runs/<id>/approve -X POST` 核准 native `pull_request` run；若 main 有更新，更新 PR 分支後重跑 CI（不要只用 workflow_dispatch） |
| PR 無法 merge：`branch is not up to date`                                                                                | strict 必要檢查要求與最新 main 同步；merge/rebase main 到 PR 分支並等 CI                                                                                                                                                                    |
| CI startup 失敗（0 jobs）關於 action 不被允許                                                                            | repo `allowed_actions=selected` 未包含該 action；先把 action 加入 selected-actions 白名單（GitHub-owned/verified/pattern）並確認已固定 full SHA                                                                                             |
| `pnpm repo:check` FAIL `sensitive file is tracked`                                                                       | 檔案曾被 `git add -f`；`git rm --cached <file>`（僅移出 index，必要時 rotate 真正憑證），把本機檔移到 ignored 目錄；不要 force push 重寫未經授權的公開歷史                                                                                  |
| `repo:check:paths` 發現電郵／路徑                                                                                        | 換成 `example.test`／`<PROJECT_ROOT>`／`%LOCALAPPDATA%` 等佔位符；不要把真實個人資料放入公開報告                                                                                                                                            |
| `repo:check:gitignore` 發現受保護路徑被忽略                                                                              | 修正 `.gitignore` 規則，確認 `git check-ignore --no-index -- <path>` 不再命中；把規則改精準（不要加回 `*.json`／`*.md`）                                                                                                                    |
| Markdown 連結 FAIL                                                                                                       | 依 `file:line` 修正目標相對路徑或 heading；anchor 由 heading slug 產生，勿手動改 anchor 除非同步改 heading                                                                                                                                  |
| `pnpm repo:check:health` 發現未審核依賴                                                                                  | 先 review 用途與替代方案；加入 `ALLOWED_DEPENDENCIES` 後再提交                                                                                                                                                                              |
| DB 測試 Docker 失敗                                                                                                      | 啟動 Docker Desktop/engine 後重跑；`pnpm db:test:start` 需可拉取 `postgres:16`                                                                                                                                                              |
| Pages 部署失敗                                                                                                           | 查看 `Deploy GitHub Pages` run 的 `Main branch checks`／`Build Pages artifact`／`Deploy to GitHub Pages`；確認 `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY` secrets 存在                                                                   |

## 5. 關鍵檔案索引

- 治理／排除：`.gitignore`、`maintenance/README.md`、`scripts/repo-check/*`、`.github/workflows/ci.yml`、`deploy-pages.yml`、`publish-approved-submission.yml`。
- 提交流程：`.github/ISSUE_TEMPLATE/*`、`packages/submissions/src/{publishRun,github,preflightRun,lifecycleRun,moderateRun,...}.ts`、`scripts/submission/*`、`docs/reports/stage2/*`。
- 文件：`README.md`、`CONTRIBUTING.md`、`docs/ARCHITECTURE.md`、`docs/README.md`、`docs/reports/stage2_5/*`、`docs/reports/stage1*/`（歷史）。
- 本地 ignored 資料：`maintenance/local/stage2_5/AUDIT_DRAFT.md` 與原始掃描輸出（不要提交）。
