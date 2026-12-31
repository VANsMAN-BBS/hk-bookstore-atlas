# Documentation

## Stage 2 — GitHub 原生提交與審核（最新，現況）

- **系統架構（現況）**：[`ARCHITECTURE.md`](ARCHITECTURE.md)
- **貢獻指南**：[`../CONTRIBUTING.md`](../CONTRIBUTING.md)
- **Stage 2 交付文件**：[`reports/stage2/`](reports/stage2/README.md)（12 份必要文件 + 索引）

重點文件：

- [`reports/stage2/STAGE2_EXECUTIVE_SUMMARY.md`](reports/stage2/STAGE2_EXECUTIVE_SUMMARY.md) — 最終狀態、驗收、偏離
- [`reports/stage2/PRODUCT_DIRECTION_CHANGE.md`](reports/stage2/PRODUCT_DIRECTION_CHANGE.md) — 產品路線調整、網站移除清單、保留的 Supabase 結構
- [`reports/stage2/GITHUB_ISSUE_FORMS.md`](reports/stage2/GITHUB_ISSUE_FORMS.md) — Issue Forms 欄位與選項（含偏離說明）
- [`reports/stage2/VALIDATION_WORKFLOW.md`](reports/stage2/VALIDATION_WORKFLOW.md) — 自動預檢
- [`reports/stage2/MODERATION_WORKFLOW.md`](reports/stage2/MODERATION_WORKFLOW.md) — 人工審核狀態機
- [`reports/stage2/PULL_REQUEST_GENERATION.md`](reports/stage2/PULL_REQUEST_GENERATION.md) — 正式資料 PR 與冪等
- [`reports/stage2/GITHUB_ACTIONS_SECURITY.md`](reports/stage2/GITHUB_ACTIONS_SECURITY.md) — 安全審計
- [`reports/stage2/TEST_REPORT.md`](reports/stage2/TEST_REPORT.md) — 本地 + 真實 GitHub 遠端測試結果
- [`reports/stage2/KNOWN_LIMITATIONS.md`](reports/stage2/KNOWN_LIMITATIONS.md) — 已知限制與未完成事項
- [`reports/stage2/STAGE2_HANDOVER.md`](reports/stage2/STAGE2_HANDOVER.md) — 接手步驟與注意事項

目前狀態摘要：

- 網站：<https://vansman-bbs.github.io/hk-bookstore-atlas/>（只讀公開資料；無登入／註冊／站內投稿）
- GitHub：<https://github.com/VANsMAN-BBS/hk-bookstore-atlas>（Issue Forms → 自動預檢 → 人工審核 → Pull Request）
- 正式資料權威版本：`data/snapshots/bookstores.json`（仍為空基線，0 書店）
- Supabase staging：`hk-bookstore-atlas-staging`（ref `yexmvjeowzawkrtzlbfs`，`ap-southeast-1`，Free plan；**Stage 2 不寫入**；同步屬 Stage 3）

## Stage 1.5 — Remote Integration（歷史）

遠端接入與驗證文件位於 [`reports/stage1_5/`](reports/stage1_5/README.md)：

- [`reports/stage1_5/STAGE1_5_EXECUTIVE_SUMMARY.md`](reports/stage1_5/STAGE1_5_EXECUTIVE_SUMMARY.md) — 當時最終狀態 `PASS_WITH_REVIEW`
- [`reports/stage1_5/REMOTE_VERIFICATION_REPORT.md`](reports/stage1_5/REMOTE_VERIFICATION_REPORT.md) — 端到端驗證結果（CI、雲端、瀏覽器）
- [`reports/stage1_5/STAGE1_5_HANDOVER.md`](reports/stage1_5/STAGE1_5_HANDOVER.md) — 當時的接手指引

> Stage 1.5 文件中關於「網站登入／投稿／註冊」與「首個 ADMIN 建立」的步驟已被 Stage 2 產品方向調整取代：網站不再提供帳號功能，公眾改以 GitHub 提交資料。

## Stage 1 — 本地交付（歷史記錄）

Stage 1 的完整交付文件集中在 [`reports/stage1/`](reports/stage1/README.md)，包括驗收報告、架構、資料庫 Schema / 關聯、RLS 安全、圖片 Storage、資料匯入匯出、GitHub 部署、本地開發、測試報告、已知限制與交接文件。

- [`reports/stage1/FINAL_REPORT.md`](reports/stage1/FINAL_REPORT.md) — 當時的最終狀態與十項驗收交付
- [`reports/stage1/TEST_REPORT.md`](reports/stage1/TEST_REPORT.md) — 當時真實執行的本地測試結果
- [`reports/stage1/STAGE1_HANDOVER.md`](reports/stage1/STAGE1_HANDOVER.md) — 當時的下一階段指引

> 所有文件只描述實際存在的程式碼與已實際執行的測試；Stage 1／1.5 文件屬歷史記錄，現況以 Stage 2 目錄與 `ARCHITECTURE.md` 為準。
