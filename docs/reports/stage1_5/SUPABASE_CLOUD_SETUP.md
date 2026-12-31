# Supabase Cloud Setup

- **日期**：2026-12-31（UTC）
- **CLI**：Supabase CLI 3.8.0（未全域安裝，經 `pnpm dlx supabase@3.8.0` 與 pnpm dlx 快取二進位執行）
- **狀態**：已建立並連結 staging 專案；**尚未建立 production 專案**

## 1. 登入與帳號

- 初次檢查：`supabase projects list` → `Access token not provided`；環境無 `SUPABASE_ACCESS_TOKEN`、`~/.supabase` 無 access-token、Windows Credential Manager 無 Supabase 項目。
- CLI 3.8.0 在非 TTY／agent 環境拒絕自動登入（`LoginMissingTokenError`），故以暫時 Python `pywinpty` PTY 包裝執行官方 `supabase login --no-browser --agent no`，由**用戶在瀏覽器完成授權**（期間第一次連結回報 `User not found`，用戶先登入 <https://supabase.com/dashboard> 後重開新連結成功，輸入驗證碼後 CLI 回報 `Token ... created successfully`、`You are now logged in`）。
- 登入身份：`VANsMAN-BBS` / `3173752445@qq.com`（user id `d060ebba-283f-4dc9-86da-3b87ec3183d9`）。
- token 存於 Windows Credential Manager（`Supabase CLI:supabase`）；本文件不包含任何 token 值。登出可用 `supabase logout`。

## 2. 專案建立（已確認費用與區域）

| 步驟           | 結果                                                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 初始專案／組織 | `orgs list` → `[]`；`projects list` → `[]`（帳號無任何組織或專案）                                                                                                  |
| 用戶確認       | 以問題確認：建立免費組織 + `hk-bookstore-atlas-staging`、預設實例、Free plan、不開 HA／付費附加項；DB 密碼由系統隨機產生                                            |
| 建立組織       | `supabase orgs create hk-bookstore-atlas --yes` → id `pbgtsonlnqdjquypkopx`                                                                                         |
| 首次區域嘗試   | `--region ap-east-1`（香港）→ 失敗：`ap-east-1 is a private region at the moment; please contact support with your use-case.`（未建立任何資源）                     |
| 最終區域       | `ap-southeast-1`（新加坡，CLI `projects create --help` 列出的公開選項中最接近香港；為用戶事先提供的備選）                                                           |
| 建立專案       | `supabase projects create hk-bookstore-atlas-staging --org-id pbgtsonlnqdjquypkopx --region ap-southeast-1 --size 預設 --yes` → 成功                                |
| DB 密碼        | 34 字元隨機（base64url 字元集 + 後綴），不寫入倉庫、不輸出至日誌；只存於 GitHub `data-maintenance` environment secret `SUPABASE_DB_URL`（本機暫存檔已於交接前刪除） |

## 3. 專案識別與連線資訊（非敏感）

| 欄位           | 值                                                                                                   |
| -------------- | ---------------------------------------------------------------------------------------------------- |
| 專案名稱       | `hk-bookstore-atlas-staging`                                                                         |
| Project ref    | `yexmvjeowzawkrtzlbfs`                                                                               |
| 組織           | `hk-bookstore-atlas`（`pbgtsonlnqdjquypkopx`）                                                       |
| 區域           | `ap-southeast-1`（Singapore）                                                                        |
| 建立時間       | 2026-12-31T08:01:11Z                                                                                 |
| 狀態           | `ACTIVE_HEALTHY`（API `GET /v1/projects/{ref}`）                                                     |
| PostgreSQL     | `17.12.0.012`（實際連線版本字串 `17.12`，引擎 `postgres`，release channel `ga`）                     |
| API URL        | `https://yexmvjeowzawkrtzlbfs.supabase.co`                                                           |
| Direct DB host | `db.yexmvjeowzawkrtzlbfs.supabase.co`                                                                |
| Session pooler | `aws-1-ap-southeast-1.pooler.supabase.com:5432`，user `postgres.yexmvjeowzawkrtzlbfs`，db `postgres` |
| Dashboard      | `https://supabase.com/dashboard/project/yexmvjeowzawkrtzlbfs`                                        |
| 環境用途       | **Staging / 測試**（目前是唯一專案；不得視為正式 production）                                        |

> CLI 在 `link`／`db push` 輸出中把連結專案顯示為 `· production`，那是 CLI 對“已連結的主專案”的預設標籤，不代表本專案是 production；實際用途以專案名稱與本文件為準。

## 4. API Keys（不在此文件顯示值）

| Key                                    | 類型                | 長度 | 用途 / 存放                                                               |
| -------------------------------------- | ------------------- | ---- | ------------------------------------------------------------------------- |
| `sb_publishable_...`（name `default`） | publishable         | 46   | 瀏覽器 `VITE_SUPABASE_ANON_KEY`（GitHub Repository Secret）               |
| legacy `anon` JWT                      | legacy anon         | 208  | 僅測試時驗證仍可用；未放入 GitHub secrets                                 |
| legacy `service_role` JWT              | legacy service_role | 219  | **只在伺服器端驗證腳本暫時使用**；未放 GitHub／前端／倉庫；本機暫存已刪除 |
| `sb_secret_...`                        | secret（新格式）    | 41   | 未使用；本機暫存已刪除                                                    |

- 瀏覽器只會收到 publishable key；RLS 已在真實雲端以 anon/publishable 與 authenticated 驗證。
- 前端 `@supabase/supabase-js@2.121.0` 以 publishable key 正常運作（首頁 REST 200、登入 POST `/auth/v1/token` 200）。

## 5. 專案連結與狀態

- `supabase link --project-ref yexmvjeowzawkrtzlbfs --yes`（以 `SUPABASE_DB_PASSWORD` 環境變數提供密碼）→ 成功；寫入 `supabase/.temp/`（gitignored：`project-ref`、`pooler-url`、`linked-project.json` 等）。
- `.temp/pooler-url` 不含密碼。
- 連結後即進行雲端 schema 檢查與 migration（見 [CLOUD_MIGRATION_REPORT.md](CLOUD_MIGRATION_REPORT.md)）。

## 6. Staging vs Production 管理規範

| 環境                     | 專案                                                   | 狀態                                     | 用途                                                                                                             |
| ------------------------ | ------------------------------------------------------ | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Staging（臨時/目前唯一） | `hk-bookstore-atlas-staging`（`yexmvjeowzawkrtzlbfs`） | 已建立、已套 migration、資料已清空至基線 | 開發、測試、驗證；可清除測試資料                                                                                 |
| Production               | 尚未建立                                               | **未建立**                               | 待 staging 驗證完成（含自訂 SMTP）後再建立；建議同組織、同區域 `ap-southeast-1`，另設 secrets 與 Pages/Auth 設定 |

- 兩個環境必須使用不同的 Supabase 專案、不同的 anon/publishable key、不同的 DB 密碼；`VITE_*` secrets 在 production 部署時切換，不得共用 DB secret。
- 正式資料（`data/snapshots/bookstores.json`）未因本階段改動；staging 不作為正式資料來源。

## 7. 未完成 / 備註

- 未建立 production 專案、未設定 Supabase 自訂 SMTP、未設定自訂 domain。
- 免費方案專案可能因不活動被暫停（Supabase Free plan 政策）；正式上線前應評估升級或保持活躍。
- 密碼輪換：於 Dashboard → Project Settings → Database 重設 DB 密碼後，同步更新 GitHub `data-maintenance` → `SUPABASE_DB_URL`（及任何使用該密碼的本機環境）。
- 本機 Supabase CLI 完整 Docker stack 仍受 Docker registry TLS 問題影響（Stage 1 已列）；本階段未再嘗試 local stack。
