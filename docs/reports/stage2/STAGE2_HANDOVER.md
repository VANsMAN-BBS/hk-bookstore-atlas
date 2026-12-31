# Stage 2 Handover

- **交付狀態**：`PASS_WITH_REVIEW`（功能與本地／遠端主要鏈路已驗證；A1–A5 未完整遠端覆蓋，見 [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)）
- **接手對象**：Stage 3 開發者 / 倉庫維護者
- **先讀**：[STAGE2_EXECUTIVE_SUMMARY.md](STAGE2_EXECUTIVE_SUMMARY.md)、[KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)、[TEST_REPORT.md](TEST_REPORT.md)、[GITHUB_ACTIONS_SECURITY.md](GITHUB_ACTIONS_SECURITY.md)

## 1. 接手時的真實狀態

| 項目               | 狀態                                                                                                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 網站（Pages）      | 只讀公開書店；**已無** `/login`、`/register`、`/contribute`（訪問顯示 404 頁）；頁首／頁尾／詳情頁連到 GitHub Issue Forms                                                 |
| GitHub Issue Forms | `.github/ISSUE_TEMPLATE/` 3 個檔案（new-bookstore、update-bookstore、config）；10 個自訂標籤已建立                                                                        |
| 自動預檢           | `Validate submission` workflow 對 opened/edited/reopened 生效；upsert 單一機器人留言；格式／重複候選／標籤                                                                |
| 審核               | `Moderate submission labels` + `Publish approved submission` + `Submission PR lifecycle`；權限檢查 admin/maintain；核准後產生只改 `data/snapshots/bookstores.json` 的 PR  |
| 正式資料           | `data/snapshots/bookstores.json` 仍為空（0 書店）；Supabase staging 仍為基線；**沒有任何測試資料合併入 main**                                                             |
| 遠端測試殘留       | 已關閉的 `[TEST]` Issue #9–#12、PR #13（自動建立）與 PR #14（CI 檢查用），皆未合併；`submission/issue-*` 與 `test/pr-ci-check-*` 分支已刪除；正式 workflow 與 labels 保留 |
| Repo 設定          | `can_approve_pull_request_reviews=true`、`default_workflow_permissions=read`；`main` 仍未受保護                                                                           |
| Stage 2 新增程式   | `packages/submissions`（`@hkb/submissions`）、`scripts/submission/*`、4 個 workflow、Issue Forms、`CONTRIBUTING.md`、`docs/ARCHITECTURE.md`、`docs/reports/stage2/*`      |
| 移除的程式         | 前端 auth/contribution 頁面、AuthProvider、services/contributions、相關測試（見 PRODUCT_DIRECTION_CHANGE.md）                                                             |

## 2. 接手後優先做的事（建議順序）

1. **開啟 `main` 分支保護 / ruleset**（強烈建議）：
   - Require pull request before merging（至少 1 個 approval；如只有一人維護可只要求 PR + status checks）。
   - Require status checks：`Quality, data validation, tests and build`、`Real PostgreSQL migrations, RLS and data-tool integration`（CI）；部署 workflow 內的 checks 視需要。
   - Block force pushes、restrict deletions；限制 bypass。
   - 考慮 CODEOWNERS 保護 `.github/workflows/**`、`scripts/submission/**`、`packages/submissions/**`、`data/snapshots/**`。
2. **手動在 GitHub 網頁各提交一次表單**（A4/A5）：確認表單渲染、必填提示、拖放圖片產生的連結格式、詳情頁預填連結是否帶入 `bookstore_name`/`bookstore_ref`（若預填不生效，表單仍可用；可移除 prefill 參數）。
3. **首個真實書店提交**：以真實可查證資料（非測試）走完整流程：Issue → 預檢 → `review:approved` → PR → 檢視 diff → 合併。合併後確認 Issue 得到 `sync:pending` 並自動關閉（自然驗證 A2 合併 lifecycle）。**這一步不會令網站顯示資料**，因為 Supabase 同步是 Stage 3。
4. **首個真實更新提交**（A3）：首個書店合併後，用更新表單提交一次更正（例如官網或營業時間），驗證更新 PR 的成功路徑。
5. **Stage 3 — 可靠的 GitHub → Supabase 同步**：
   - 設計：以受保護 workflow（或 Edge Function／獨立 worker）在 `main` 更新後讀取 `data/snapshots/bookstores.json`，驗證 schema/content hash，與 Supabase 現況比對，transaction 套用差異（bookstores/locations/categories/opening_hours/data_sources；圖片暫不處理），寫入同步記錄，成功後清除 Issue 的 `sync:pending`（或加上 `sync:done` 新標籤）。
   - 需要新增 service-side 憑證（Supabase service role 或專用 DB 角色）→ 只存 GitHub Environment secret（建議新環境 `data-sync`），不可進前端／Issue workflow。
   - 同步流程必須冪等、可重跑、有審計；處理由 GitHub 為權威版本的資料。
6. **決定舊 Supabase 結構的清理**（E1）：同步管線穩定後，另開 migration 移除／封存 `contributions`、`profiles`、`review_contribution` 等未用結構與相關 Auth 設定；同步調整 `tests/database` 及 Stage 1 文件。
7. **Stage 5 圖片管線**：以 Issue 待審核圖片線索為輸入，建圖片審核隊列 / Storage API 編排器（pending → public）與 `images[]` 更新流程；未審核不得公開。
8. 其他：Stage 1.5 遺留（SMTP、Google Maps key、production 專案）依需要處理；自動 PR 的 `pull_request` CI 可能因 `GITHUB_TOKEN` 限制而不執行（實測 PR #13 的 CI run 在 startup 失敗），維護者合併前請手動 `gh workflow run ci.yml --ref <submission-branch>` 並確認 green。

## 3. 維護者日常操作

```powershell
# 查看提交 Issue
gh issue list --repo VANsMAN-BBS/hk-bookstore-atlas --label "submission:new" --state open
gh issue list --repo VANsMAN-BBS/hk-bookstore-atlas --label "review:pending" --state open

# 需要補充 / 退回 / 核准（或在 GitHub UI Labels 選單操作）
gh issue edit <N> --repo VANsMAN-BBS/hk-bookstore-atlas --add-label review:needs-info
gh issue edit <N> --repo VANsMAN-BBS/hk-bookstore-atlas --add-label review:rejected
gh issue edit <N> --repo VANsMAN-BBS/hk-bookstore-atlas --add-label review:approved

# 查看 / 重跑 workflows
gh run list --repo VANsMAN-BBS/hk-bookstore-atlas --limit 10
gh run view <run-id> --repo VANsMAN-BBS/hk-bookstore-atlas --log-failed
gh workflow run validate-submission.yml --repo VANsMAN-BBS/hk-bookstore-atlas --ref main   # 不會自動重跑舊 Issue；用 edit/reopen 觸發

# 查看自動 PR 及 Issue 狀態
gh pr list --repo VANsMAN-BBS/hk-bookstore-atlas --state all --search "submission/issue-"
gh issue view <N> --repo VANsMAN-BBS/hk-bookstore-atlas --comments
```

- 重新觸發某 Issue 的預檢：編輯 Issue 內容（加減一個空格）儲存，或 close→reopen。
- 重新觸發核准流程：移除 `review:approved` 再加回（若已有開放 PR 會只更新留言；若想重建 PR，先由 PR 頁面關閉舊 PR，再重新核准會建立 `-r2` 修訂分支）。
- 自動 PR 生成失敗（workflow error）：看 run log；修正基礎設施問題後移除並重加 `review:approved`。殘留的 `submission/issue-N` 分支若沒有 open PR，會自動跳到 `-r2`。

## 4. 關鍵程式位置

| 功能                                         | 檔案                                                                                                                                            |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 表單規格（單一真實來源）                     | `packages/submissions/src/forms.ts`；YAML 在 `.github/ISSUE_TEMPLATE/`                                                                          |
| Issue body 解析                              | `packages/submissions/src/issueBody.ts`                                                                                                         |
| 正規化／URL／座標／圖片連結／Markdown escape | `packages/submissions/src/normalize.ts`                                                                                                         |
| 營業時間 parser                              | `packages/submissions/src/hours.ts`                                                                                                             |
| 驗證規則                                     | `packages/submissions/src/validation.ts`                                                                                                        |
| 重複候選                                     | `packages/submissions/src/duplicates.ts`                                                                                                        |
| 快照建構／fingerprint／planPublish           | `packages/submissions/src/build.ts`                                                                                                             |
| 留言／PR body 文字（全部轉義）               | `packages/submissions/src/render.ts`                                                                                                            |
| GitHub REST client                           | `packages/submissions/src/github.ts`                                                                                                            |
| 編排（可注入 fake 測試）                     | `preflightRun.ts`、`publishRun.ts`、`lifecycleRun.ts`、`moderateRun.ts`                                                                         |
| Workflow 入口腳本                            | `scripts/submission/{preflight,publish,lifecycle,moderate,runtime}.ts`                                                                          |
| Workflows                                    | `.github/workflows/{validate-submission,publish-approved-submission,submission-pr-lifecycle,moderate-submission}.yml`                           |
| 前端公開導覽／GitHub 連結                    | `apps/web/src/components/layout/SiteHeader.tsx`、`SiteFooter.tsx`、`features/bookstore/githubUpdate.ts`、`@hkb/shared` `GITHUB_SUBMISSION_URLS` |

## 5. 測試與驗證指令

```bash
pnpm install --frozen-lockfile
pnpm typecheck && pnpm lint && pnpm format:check && pnpm validate:data
pnpm test:unit          # 136 tests（含 90 個 @hkb/submissions 測試、workflow/issue-form/產品變更靜態測試）
pnpm test:web           # 30 tests
pnpm build && pnpm verify:pages

# 真 DB 回歸（資料庫結構未改，仍應全數通過）
pnpm db:test:start && pnpm db:test:reset && pnpm test:db && pnpm test:data:integration && pnpm db:test:stop
```

- 遠端驗證結果、run URL、PR 編號與截圖／快照證據見 [TEST_REPORT.md](TEST_REPORT.md)。
- 若修改 `forms.ts` 標籤或選項，必須同步更新 YAML 模板（測試會抓不一致）；若改 schema 或 snapshot 格式，同步更新 `build.ts` 測試與 `validateSnapshotData`。

## 6. 注意事項（踩坑紀錄）

1. Issue Forms 的 checkbox 在正文是 `- [X] 選項文字`；dropdown 則是純文字（不是 checkbox）。`district` 必須當 text 解析。
2. Unicode NFKC 會把全形括號／斜線轉成 ASCII；`mapOptionLabels` 兩邊都先 `cleanSingleLine` 再比對，避免 `地址／門店資料` 這類標籤對不上。
3. `${{ github.event.issue.* }}`／`pull_request.head.ref` 只可出現在非執行的 `if`/`with`；`run:` 內完全不可以有 `${{ }}`，腳本一律讀 `GITHUB_EVENT_PATH`。
4. `github-actions[bot]` 留言是唯一可被 upsert 的留言（需 login + type=Bot + marker 三者）；使用者留言可能含相同 marker。
5. 重複檢測比較開放 Issue 時，務必排除目前 Issue 自己；必要時把其他 Issue 的 `state` 關閉再重跑（只掃 open）。
6. `moderate-submission` 忽略 bot 的 label 事件，否則會與 `publish`／自己的 label 操作無限循環；未授權的 `review:approved` 只由 publish 處理，moderate 不重複移除／留言。
7. 在 `orchestration.test.ts` 中 publish 會寫入臨時 repo 的 `bookstores.json`；模擬「PR 關閉未合併後重新核准」前要把臨時快照還原成 base（真實 main 未變），否則第二個 PR 會撞 uuid。
8. vitest include `packages/**/tests/**` 會經 `packages/*/node_modules` symlink 重複收集 shared package 測試；`vitest.config.ts` 已加 `exclude: ['**/node_modules/**']`。
9. 不要對 `main` 推送未經 review 的 workflow／資料變更；`can_approve_pull_request_reviews=true` 已開啟，任何含 `pull-requests: write` 的新 workflow 都可建立 PR。
10. 測試 PR 不可合併到 `main`（會把 `[TEST]` 書店寫入正式快照）。遠端演練一律用 fork 或只關閉未合併。
