# GitHub Actions Report

- **倉庫**：`VANsMAN-BBS/hk-bookstore-atlas`
- **Workflow 一覽**（`gh workflow list`）：`CI`（id 475492312）、`Controlled Data Import`（id 475492313）、`Deploy GitHub Pages`（id 475492314），全部 `active`。

## 1. Workflow 設定檢查

| 檢查                | 結果                                                                                                                                                                                         |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| YAML 語法           | 由 `tests/validation/workflows.test.ts` 以 `yaml` 套件解析，本地及 CI 均通過                                                                                                                 |
| 最小權限            | `ci.yml`：`contents: read`；`deploy-pages.yml`：`contents: read, pages: write, id-token: write`（環境 `github-pages`）；`data-import.yml`：`contents: read` + environment `data-maintenance` |
| Secret 進入日誌風險 | workflow 只以 `env` 傳遞 secrets；無 `echo`/debug 輸出；data-import 僅把 `SUPABASE_DB_URL` 放入 job env；deploy build 只接受 `VITE_*` 公開變數                                               |
| 觸發條件            | `ci.yml`：`pull_request`、`workflow_dispatch`；`deploy-pages.yml`：push `main`、`workflow_dispatch`；`data-import.yml`：僅 `workflow_dispatch`（預設 preview，execute 需 `confirm_plan`）    |
| 數據庫測試          | `database` job 使用 `postgres:16` service container（port 55432）+ 平台 bootstrap + 7 個 migration；`ci.yml` 與 `deploy-pages.yml` 皆含                                                      |
| Pages 依賴          | `deploy` needs `build`；`build` needs `verify` + `database`；Pages artifact 上傳 `apps/web/dist`；`verify:pages` 把關                                                                        |
| 秘密掃描            | `tests/validation/workflows.test.ts` 禁止 `pull_request_target`、`SUPABASE_SERVICE_ROLE`、`VITE_*DATABASE_URL` 等                                                                            |

## 2. Action 版本升級（修復 SHA-256 checkout 失敗）

### 2.1 初次失敗分析

- Run：`52945000963`（push `6c86d30` 觸發 `Deploy GitHub Pages`，2026-12-31T10:06:07Z，failure，1m5s）。
- 失敗位置：`Main branch checks` 與 `Main branch PostgreSQL + RLS checks` 的 **Checkout** 步驟：
  `git -c protocol.version=2 fetch ... origin +6c86d30…:refs/remotes/origin/main` → `fatal: couldn't find remote ref 6c86d30…`（runner git 2.56.1）。
- 根因：`actions/checkout@v4` 不支援 SHA-256 物件格式倉庫；`actions/checkout` v6.0.3 才加入 `Fix checkout init for SHA-256 repositories`，v7 為現行主版本。
- 修復：升級 `.github/workflows/*.yml` 內所有 Action 至現行主版本，並在 `workflows.test.ts` 新增測試要求 checkout ≥ v6、其餘 Action 不低於相容主版本。

| Action                          | 舊版 | 新版   | 相容性檢查（`action.yml`）           |
| ------------------------------- | ---- | ------ | ------------------------------------ |
| `actions/checkout`              | v4   | **v7** | inputs/outputs 相容；含 SHA-256 修復 |
| `pnpm/action-setup`             | v4   | **v6** | 仍支援 `version`、`run_install`      |
| `actions/setup-node`            | v4   | **v7** | 仍支援 `node-version`、`cache`       |
| `actions/configure-pages`       | v5   | **v6** | 無必要輸入變更                       |
| `actions/upload-pages-artifact` | v3   | **v5** | 仍支援 `path`                        |
| `actions/deploy-pages`          | v4   | **v5** | 仍輸出 `page_url`                    |

- 修復提交：`66c0a0a`（4 檔：3 個 workflow + `tests/validation/workflows.test.ts`），普通 push（`6c86d30..66c0a0a`）。

## 3. 真實運行結果

### 3.1 CI — run `52947928877`（手動 `workflow_dispatch`，ref `main`，commit `66c0a0a`）

- URL：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52947928877>
- 結論：**success**（排隊後總時長 48s；事件 `workflow_dispatch`）

| Job                                                       | 開始（UTC） | 完成（UTC） | 結論        | 測試 / 關鍵輸出                                                                                                                                                                                                    |
| --------------------------------------------------------- | ----------- | ----------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Quality, data validation, tests and build                 | 10:27:05    | 10:27:44    | **success** | checkout v7 成功；`validate:data`：Snapshot OK 0 bookstores、18 districts、13 categories；unit **4 files / 28 passed**；web **12 files / 41 passed**；build 成功；`verify:pages` OK（base=`/hk-bookstore-atlas/`） |
| Real PostgreSQL migrations, RLS and data-tool integration | 10:27:05    | 10:27:42    | **success** | postgres:16 service 啟動；`db:test:reset`（bootstrap + 7 migrations）；database **4 files / 32 passed**；data integration **1 file / 5 passed**                                                                    |

- **CI 測試合計 106 通過、0 失敗**（28 + 41 + 32 + 5）。
- 所有步骤（Set up job / Checkout / pnpm / Node / Install / 各檢查 / Post steps）均 success。

### 3.2 Deploy GitHub Pages — run `52947919926`（push `66c0a0a`）

- URL：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas/actions/runs/52947919926>
- 結論：**success**（1m27s）

| Job                                 | 開始（UTC） | 完成（UTC） | 結論                                                                                              |
| ----------------------------------- | ----------- | ----------- | ------------------------------------------------------------------------------------------------- |
| Main branch checks                  | 10:26:55    | 10:27:31    | **success**                                                                                       |
| Main branch PostgreSQL + RLS checks | 10:27:00    | 10:27:32    | **success**                                                                                       |
| Build Pages artifact                | 10:27:40    | 10:28:02    | **success**（Secrets 檢查、`pnpm build`、`verify:pages`、configure-pages、upload-pages-artifact） |
| Deploy to GitHub Pages              | 10:28:09    | 10:28:18    | **success**（`github-pages` environment，`actions/deploy-pages@v5`）                              |

### 3.3 備註

- `ci.yml` 只在 `pull_request`（及手動）觸發，push 到 `main` 不會自動跑 CI；本階段以 `gh workflow run ci.yml --ref main` 主動觸發，已真實執行。
- 首次失敗 run `52945000963` 保留在 GitHub 歷史中，未刪除。
- 文件／README 提交推送後會再觸發一次 `Deploy GitHub Pages`；其結果以 GitHub 上最新 run 為準（見 [STAGE1_5_HANDOVER.md](STAGE1_5_HANDOVER.md) 的查詢指令）。
- 手動 `Controlled Data Import` workflow 未在本階段 dispatch；其 YAML 結構與秘密使用由自動測試覆蓋，`data-maintenance` environment 已建立且限制只允許 `main` 分支部署。
