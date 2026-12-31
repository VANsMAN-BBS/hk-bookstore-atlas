# Stage 3 交付文件 — 資料採集工作簿、本地圖片庫與 GitHub JSON → Supabase 同步

- **最終狀態**：`PASS_WITH_REVIEW`（本機測試與程式交付完成；staging 空快照同步驗證見 [STAGING_SYNC_VERIFICATION.md](STAGING_SYNC_VERIFICATION.md)；非空書店資料的 staging 寫入因沒有已核實的真實資料而未執行，見 [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)）
- **基線**：`1facebdf918d7450eeabfd1b0bfc20af7cae3412a601a422d56df0254bf42e3a`（Stage 2.5 完成）
- **先讀**：[STAGE3_EXECUTIVE_SUMMARY.md](STAGE3_EXECUTIVE_SUMMARY.md)、[DATA_INTAKE.md](../../DATA_INTAKE.md)、[STAGING_SYNC_VERIFICATION.md](STAGING_SYNC_VERIFICATION.md)、[TEST_REPORT.md](TEST_REPORT.md)、[KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)
- **相關**：[`README.md`](../../../README.md)、[`docs/ARCHITECTURE.md`](../../ARCHITECTURE.md)、[`CONTRIBUTING.md`](../../../CONTRIBUTING.md)、[`maintenance/README.md`](../../../maintenance/README.md)

| #   | 文件                                                                               | 內容                                                                |
| --- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 1   | [README.md](README.md)                                                             | 文件索引與狀態                                                      |
| 2   | [STAGE3_EXECUTIVE_SUMMARY.md](STAGE3_EXECUTIVE_SUMMARY.md)                         | 最終狀態、工作包、關鍵事實、偏離                                    |
| 3   | [STAGE3_DATA_INTAKE_REPORT.md](STAGE3_DATA_INTAKE_REPORT.md)                       | 唯讀掃描、抽取、去重、衝突與統計                                    |
| 4   | [WORKBOOK_AND_IMAGE_ARCHIVE.md](WORKBOOK_AND_IMAGE_ARCHIVE.md)                     | 六工作表工作簿、欄位驗證、圖片資料夾與 manifest                     |
| 5   | [SYNC_ENGINE_DESIGN.md](SYNC_ENGINE_DESIGN.md)                                     | 快照驗證、plan、execute、verify、status、遷移與安全邊界             |
| 6   | [STAGING_SYNC_VERIFICATION.md](STAGING_SYNC_VERIFICATION.md)                       | Staging 空快照真實同步、idempotency、資料庫讀回與 workflow run 證據 |
| 7   | [SECURITY_AND_REDACTION_AUDIT.md](SECURITY_AND_REDACTION_AUDIT.md)                 | 憑證、RLS/GRANT、workflow 權限、個資與脫敏審計                      |
| 8   | [GITHUB_GOVERNANCE_AND_WORKFLOW_AUDIT.md](GITHUB_GOVERNANCE_AND_WORKFLOW_AUDIT.md) | Ruleset、protected environment、同步 workflow 與 Actions 供應鏈     |
| 9   | [TEST_REPORT.md](TEST_REPORT.md)                                                   | 本機單元／整合／資料庫測試、建置、CI 與 staging 驗證結果            |
| 10  | [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)                                       | 未驗證項目、剩餘風險與後續階段邊界                                  |
| 11  | [STAGE3_HANDOVER.md](STAGE3_HANDOVER.md)                                           | 接手操作、維護者流程、故障排除與下一步                              |

> 此外見 [`docs/DATA_INTAKE.md`](../../DATA_INTAKE.md)（資料採集與工作簿使用指南）。
