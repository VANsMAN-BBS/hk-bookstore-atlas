# Stage 1.5 Delivery Documents — Remote Integration

> **歷史記錄 / 已被 Stage 2 取代的產品方向**：本目錄記錄 Stage 1.5 當時的遠端接入與驗證。Stage 2 已經**移除網站帳號註冊／登入／站內投稿**，改由 GitHub Issue Forms → 自動預檢 → 人工審核 → Pull Request 管理正式資料；因此本目錄中「建立首位 ADMIN／在 `/register` 測試／`/contribute` 表單」等網站帳號相關步驟只屬歷史記錄。遠端環境、Supabase 專案、Pages、Secrets 等設定仍然有效；現況請以 [`../stage2/README.md`](../stage2/README.md) 與 [`../../ARCHITECTURE.md`](../../ARCHITECTURE.md) 為準。

- **最終狀態（當時）**：`PASS_WITH_REVIEW`（GitHub / Actions / Pages / Supabase 雲端已真實驗證；公開註冊受 SMTP 配額阻塞）
- **Stage 2.5 脫敏備註**：本目錄文件的技術內容保留作歷史記錄；本機絕對路徑、個人帳號資料、組織 ID 與本機代理設定已改為通用佔位符（`<PROJECT_ROOT>`、`%LOCALAPPDATA%`、`127.0.0.1:<LOCAL_PROXY_PORT>` 等）。歷史 commit 仍含舊值，詳見 [`../stage2_5/SECURITY_AND_REDACTION_AUDIT.md`](../stage2_5/SECURITY_AND_REDACTION_AUDIT.md)。
- **日期**：2026-12-31（UTC）
- **先讀**：[STAGE1_5_EXECUTIVE_SUMMARY.md](STAGE1_5_EXECUTIVE_SUMMARY.md)、[REMOTE_VERIFICATION_REPORT.md](REMOTE_VERIFICATION_REPORT.md)、[KNOWN_BLOCKERS.md](KNOWN_BLOCKERS.md)

| #   | 文件                                                           | 內容                                                                 |
| --- | -------------------------------------------------------------- | -------------------------------------------------------------------- |
| 1   | [STAGE1_5_EXECUTIVE_SUMMARY.md](STAGE1_5_EXECUTIVE_SUMMARY.md) | 最終狀態、工作包、偏離決策、驗證分類                                 |
| 2   | [GITHUB_REMOTE_SETUP.md](GITHUB_REMOTE_SETUP.md)               | Git 認證、SHA-256 遠端整合、commit 對應、分支狀態                    |
| 3   | [GITHUB_ACTIONS_REPORT.md](GITHUB_ACTIONS_REPORT.md)           | Workflow 設定、Action 版本升級、真實 run 與測試數                    |
| 4   | [GITHUB_PAGES_DEPLOYMENT.md](GITHUB_PAGES_DEPLOYMENT.md)       | Pages 設定、HTTP / 瀏覽器 / bundle 驗證                              |
| 5   | [SUPABASE_CLOUD_SETUP.md](SUPABASE_CLOUD_SETUP.md)             | CLI 登入、組織/專案、區域、keys 分類、staging/production 規範        |
| 6   | [CLOUD_MIGRATION_REPORT.md](CLOUD_MIGRATION_REPORT.md)         | 遷移前檢查、7 個 migration、雲端 catalog 驗證                        |
| 7   | [AUTH_CONFIGURATION.md](AUTH_CONFIGURATION.md)                 | Site URL / Redirect URLs、確認與登入實測、首位 ADMIN 程序、SMTP 阻塞 |
| 8   | [STORAGE_CONFIGURATION.md](STORAGE_CONFIGURATION.md)           | Buckets、policies、真實 Storage API 權限矩陣、兩階段合約             |
| 9   | [ENVIRONMENT_SECRETS.md](ENVIRONMENT_SECRETS.md)               | Repository/Environment Secrets、分類、密鑰衛生、缺失清單             |
| 10  | [REMOTE_VERIFICATION_REPORT.md](REMOTE_VERIFICATION_REPORT.md) | 端到端鏈路、70 項雲端檢查、瀏覽器與 CI 證據、未驗證範圍              |
| 11  | [KNOWN_BLOCKERS.md](KNOWN_BLOCKERS.md)                         | 阻塞、環境限制、Stage 2 未實作、運維待辦                             |
| 12  | [STAGE1_5_HANDOVER.md](STAGE1_5_HANDOVER.md)                   | 接手 5 件事、Stage 2 優先級、指令、踩坑、驗收對照                    |
