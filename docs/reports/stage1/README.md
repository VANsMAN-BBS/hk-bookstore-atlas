# Stage 1 Delivery Documents

> **歷史記錄 / 遠端現況更新**：本目錄是 Stage 1 本地交付時的報告；其中「遠端 Pages／Supabase 專案／Secrets 尚未配置、工作流未在遠端執行」等阻塞**已由 Stage 1.5 處理**。遠端現況、CI/Pages run、Supabase 雲端 migration 與驗證結果請以 [`../stage1_5/README.md`](../stage1_5/README.md) 為準；本目錄保留作歷史與本地實作細節參考。

- **最終狀態**：`PASS_WITH_REVIEW`（本地真實驗證通過；遠端部署與外部憑證待配置）
- **最終報告（十項交付格式）**：[FINAL_REPORT.md](FINAL_REPORT.md)

| #   | 文件                                                       | 內容                                                     |
| --- | ---------------------------------------------------------- | -------------------------------------------------------- |
| 1   | [STAGE1_EXECUTIVE_SUMMARY.md](STAGE1_EXECUTIVE_SUMMARY.md) | 高層摘要、驗收總表、偏離與阻塞                           |
| 2   | [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md)           | 系統/前端/後端/CI 架構與資料流                           |
| 3   | [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)                   | 表、欄位、約束、enum、函式、trigger、RPC 行為            |
| 4   | [DATABASE_RELATIONSHIPS.md](DATABASE_RELATIONSHIPS.md)     | ER 圖、FK/刪除行為、索引、審核資料流                     |
| 5   | [SECURITY_AND_RLS.md](SECURITY_AND_RLS.md)                 | 角色矩陣、RLS policies、GRANT、攻擊面與測試              |
| 6   | [IMAGE_STORAGE_POLICY.md](IMAGE_STORAGE_POLICY.md)         | Buckets、路徑、狀態機、兩階段核准、遷移與備份            |
| 7   | [DATA_IMPORT_EXPORT.md](DATA_IMPORT_EXPORT.md)             | Schema/CSV 映射、preview→confirm→execute、衝突規則       |
| 8   | [GITHUB_DEPLOYMENT.md](GITHUB_DEPLOYMENT.md)               | CI/Pages/data-import workflows、Secrets、Pages 設定      |
| 9   | [LOCAL_DEVELOPMENT.md](LOCAL_DEVELOPMENT.md)               | 安裝、環境變數、DB 選項、指令、 troubleshooting          |
| 10  | [TEST_REPORT.md](TEST_REPORT.md)                           | 實際測試命令、105 測試結果、環境邊界                     |
| 11  | [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)               | 所有限制、未完成事項與待補驗證                           |
| 12  | [STAGE1_HANDOVER.md](STAGE1_HANDOVER.md)                   | 接手步驟、Stage 2 優先級、實作注意事項                   |
| —   | [FINAL_REPORT.md](FINAL_REPORT.md)                         | 最終狀態、目錄、表/RLS/工具/Actions/測試/外部配置/下一步 |
