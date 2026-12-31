# Stage 2 Delivery Documents — GitHub-Native Submission & Moderation

> **Stage 2.5 後續更新（2026-12-31）**：本目錄記錄 Stage 2 當時的設計與驗證。Stage 2.5 已處理本文的 D1（自動 PR 由 `publish` workflow 以內建 `GITHUB_TOKEN` 核准其原生 `pull_request` `ci.yml` run，`actions: write`、無 PAT；實測 PR 必要檢查 success 且 `mergeable_state=clean`）、D2（`main` 已由 Ruleset `Protect main (Stage 2.5)` 保護），並收緊 Actions 權限與加入 `pnpm repo:check`；D3 `can_approve_pull_request_reviews=true` 經評估保留（PR 建立必要）。現況見 [`../stage2_5/README.md`](../stage2_5/README.md) 與 [`../stage2_5/GITHUB_GOVERNANCE.md`](../stage2_5/GITHUB_GOVERNANCE.md)。

- **最終狀態**：`PASS_WITH_REVIEW`（核心流程本機 + 真實 GitHub 遠端驗證通過；少數邊界情境未在遠端完整覆蓋，見 KNOWN_LIMITATIONS.md）
- **日期**：2026-12-31
- **先讀**：[STAGE2_EXECUTIVE_SUMMARY.md](STAGE2_EXECUTIVE_SUMMARY.md)、[TEST_REPORT.md](TEST_REPORT.md)、[KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)、[STAGE2_HANDOVER.md](STAGE2_HANDOVER.md)
- **相關**：[docs/ARCHITECTURE.md](../../ARCHITECTURE.md)、[CONTRIBUTING.md](../../../CONTRIBUTING.md)

| #   | 文件                                                       | 內容                                                                       |
| --- | ---------------------------------------------------------- | -------------------------------------------------------------------------- |
| 1   | [STAGE2_EXECUTIVE_SUMMARY.md](STAGE2_EXECUTIVE_SUMMARY.md) | 最終狀態、驗收清單、關鍵事實、偏離與阻塞                                   |
| 2   | [PRODUCT_DIRECTION_CHANGE.md](PRODUCT_DIRECTION_CHANGE.md) | 產品路線調整、網站移除清單、保留的 Supabase 結構與清理建議                 |
| 3   | [GITHUB_ISSUE_FORMS.md](GITHUB_ISSUE_FORMS.md)             | 兩個 Issue Forms、config.yml、10 個標籤、欄位與偏離說明                    |
| 4   | [SUBMISSION_DATA_SCHEMA.md](SUBMISSION_DATA_SCHEMA.md)     | 提交 → 快照欄位映射、穩定 ID、指紋、圖片邊界與 Stage 5 介面                |
| 5   | [VALIDATION_WORKFLOW.md](VALIDATION_WORKFLOW.md)           | 自動預檢 workflow、規則、留言格式與冪等                                    |
| 6   | [DUPLICATE_DETECTION.md](DUPLICATE_DETECTION.md)           | 重複候選信號、門檻、分類與限制                                             |
| 7   | [MODERATION_WORKFLOW.md](MODERATION_WORKFLOW.md)           | 審核狀態機、角色權限、標籤同步與拒絕情境                                   |
| 8   | [PULL_REQUEST_GENERATION.md](PULL_REQUEST_GENERATION.md)   | 正式資料 PR 流程、分支/修訂、冪等、PR 內容、lifecycle                      |
| 9   | [GITHUB_ACTIONS_SECURITY.md](GITHUB_ACTIONS_SECURITY.md)   | 權限矩陣、SHA 鎖定、輸入處理、設定變更與殘餘風險                           |
| 10  | [TEST_REPORT.md](TEST_REPORT.md)                           | 本地測試、真 DB 回歸、真實 GitHub 遠端驗證（含 run / PR URL）與 Pages 回歸 |
| 11  | [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)               | 未遠端驗證項目、Stage 3+ 未實作、設計限制與清理備註                        |
| 12  | [STAGE2_HANDOVER.md](STAGE2_HANDOVER.md)                   | 接手狀態、優先事項、維護者操作、指令與踩坑                                 |
