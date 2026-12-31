# Stage 2.5 Delivery Documents — Repository Governance, Security Hardening & Hygiene

- **最終狀態**：`PASS_WITH_REVIEW`（核心治理已實作並遠端驗證；Git 歷史中的舊個人資料與單人維護限制見 `KNOWN_LIMITATIONS.md`）
- **日期**：2026-12-31
- **基線**：`ddcf0ed464b3dc0801796a4ac2f69b02bd3e808548a90ff949f1def14f091be0`（Stage 2）
- **先讀**：[STAGE2_5_EXECUTIVE_SUMMARY.md](STAGE2_5_EXECUTIVE_SUMMARY.md)、[SECURITY_AND_REDACTION_AUDIT.md](SECURITY_AND_REDACTION_AUDIT.md)、[GITHUB_GOVERNANCE.md](GITHUB_GOVERNANCE.md)、[TEST_REPORT.md](TEST_REPORT.md)、[KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)
- **相關**：[README.md](../../../README.md)、[`docs/ARCHITECTURE.md`](../../ARCHITECTURE.md)、[`CONTRIBUTING.md`](../../../CONTRIBUTING.md)、[`maintenance/README.md`](../../../maintenance/README.md)

| #   | 文件                                                               | 內容                                                           |
| --- | ------------------------------------------------------------------ | -------------------------------------------------------------- |
| 1   | [STAGE2_5_EXECUTIVE_SUMMARY.md](STAGE2_5_EXECUTIVE_SUMMARY.md)     | 最終狀態、工作包、驗收、關鍵事實、偏離                         |
| 2   | [REPOSITORY_HYGIENE_AUDIT.md](REPOSITORY_HYGIENE_AUDIT.md)         | Git、追蹤檔案分類、程式與文件冗餘審計、刪除／保留決定          |
| 3   | [SECURITY_AND_REDACTION_AUDIT.md](SECURITY_AND_REDACTION_AUDIT.md) | 敏感資訊掃描、脫敏清單、公開識別 vs 憑證、Git 歷史風險         |
| 4   | [GITHUB_GOVERNANCE.md](GITHUB_GOVERNANCE.md)                       | Ruleset、必要檢查、Actions 權限、自動 PR CI 修復、規則驗證     |
| 5   | [WORKFLOW_SECURITY_AUDIT.md](WORKFLOW_SECURITY_AUDIT.md)           | 全部 workflow 權限／輸入／secret／SHA 固定與 Stage 2.5 改動    |
| 6   | [GIT_EXCLUSION_POLICY.md](GIT_EXCLUSION_POLICY.md)                 | `.gitignore` 邊界、允許模板、正式資料保護、本地保留機制        |
| 7   | [REGRESSION_PREVENTION.md](REGRESSION_PREVENTION.md)               | `pnpm repo:check`、CI 防回歸、文件維護與提交前流程             |
| 8   | [TEST_REPORT.md](TEST_REPORT.md)                                   | 本地測試、安全偵測器測試、遠端治理／CI／Pages 驗證、未驗證項目 |
| 9   | [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)                       | 殘餘風險、歷史資料、單人維護邊界、後續建議                     |
| 10  | [STAGE2_5_HANDOVER.md](STAGE2_5_HANDOVER.md)                       | 接手步驟、維護者操作、故障排除、下一步                         |
