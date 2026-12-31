# Documentation

## Stage 1.5 — Remote Integration（最新，遠端現況）

遠端接入與驗證文件位於 [`reports/stage1_5/`](reports/stage1_5/README.md)：

- [`reports/stage1_5/STAGE1_5_EXECUTIVE_SUMMARY.md`](reports/stage1_5/STAGE1_5_EXECUTIVE_SUMMARY.md) — 最終狀態 `PASS_WITH_REVIEW`、工作包與偏離
- [`reports/stage1_5/REMOTE_VERIFICATION_REPORT.md`](reports/stage1_5/REMOTE_VERIFICATION_REPORT.md) — 端到端驗證結果（CI 106 tests、雲端 70 checks、瀏覽器）
- [`reports/stage1_5/KNOWN_BLOCKERS.md`](reports/stage1_5/KNOWN_BLOCKERS.md) — SMTP 阻塞與未完成事項
- [`reports/stage1_5/STAGE1_5_HANDOVER.md`](reports/stage1_5/STAGE1_5_HANDOVER.md) — 接手步驟、指令與注意事項

遠端狀態摘要：

- 網站：<https://vansman-bbs.github.io/hk-bookstore-atlas/>
- GitHub：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas>
- Supabase staging：`hk-bookstore-atlas-staging`（ref `yexmvjeowzawkrtzlbfs`，`ap-southeast-1`，Free plan；**非正式 production**）

## Stage 1 — 本地交付（歷史記錄）

Stage 1 的完整交付文件集中在 [`reports/stage1/`](reports/stage1/README.md)，包括驗收報告、架構、資料庫 Schema / 關聯、RLS 安全、圖片 Storage、資料匯入匯出、GitHub 部署、本地開發、測試報告、已知限制與交接文件。

- [`reports/stage1/FINAL_REPORT.md`](reports/stage1/FINAL_REPORT.md) — 當時的最終狀態與十項驗收交付
- [`reports/stage1/TEST_REPORT.md`](reports/stage1/TEST_REPORT.md) — 當時真實執行的本地測試結果
- [`reports/stage1/STAGE1_HANDOVER.md`](reports/stage1/STAGE1_HANDOVER.md) — 當時的下一階段指引

> Stage 1 文件描述的遠端阻塞（GitHub Pages、Supabase 專案、secrets 尚未配置）已由 Stage 1.5 處理；遠端現況請以 `reports/stage1_5/` 為準。所有文件只描述實際存在的程式碼與已實際執行的測試。
