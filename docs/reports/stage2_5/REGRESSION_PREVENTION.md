# Regression Prevention & Repository Health Gate

## 1. 統一入口 `pnpm repo:check`

實作：`scripts/repo-check/index.ts`（TypeScript，`tsx` 執行）；核心規則在 `scripts/repo-check/{checks,patterns,policy,markdown,git,types}.ts`；**CI 與本地使用同一份實作**，沒有兩套標準。

```bash
pnpm repo:check             # 全部 5 個 section；FAIL 時 exit 1
pnpm repo:check:paths       # 本機路徑、個人電郵、非標準 localhost port（本機開發細節）
pnpm repo:check:secrets     # 憑證檔名、token/JWT/private key/通用密鑰、未追蹤敏感檔
pnpm repo:check:gitignore   # .gitignore 覆蓋、模板允許、受保護路徑、追蹤命中、本地流程檔
pnpm repo:check:markdown    # Markdown 位置／名稱政策、相對連結與 anchor 檢查
pnpm repo:check:health      # 核心檔案保護、migration/workflow 追蹤、大小寫/symlink、大型檔、依賴 allowlist
```

- 輸出狀態：每個 section 與整體 `PASS` / `WARN` / `FAIL`；有 `FAIL` 返回非零碼，`WARN` 僅提示（例如 >512 KiB 大檔）；錯誤訊息**不輸出**被命中的敏感值。
- 資料來源：`git ls-files -z`（真實追蹤清單）、`git ls-files --others --exclude-standard -z`（未追蹤未忽略）、`git check-ignore --no-index --stdin -z`（真實 Git 規則引擎）。不依賴目前目錄檔案樹猜測。
- 檢查在 `maintenance/local/`、`node_modules/`、`dist/` 等 ignored 目錄不會誤報；即使檔案被忽略，只要已被追蹤仍會被掃描。
- `scripts/repo-check/repo-check.test.ts` 以暫存 Git repo 測試全部偵測器與邊界（樣本為無害合成資料、執行後刪除）。

## 2. `repo:check` 五個 section

### `paths` — 路徑與隱私

- Windows drive 絕對路徑（磁碟機代號後接反斜線／斜線的絕對路徑）、Unix `/Users/<name>/`、`/home/<name>/`、`/root/<name>/`、`/mnt/data` 掛載路徑。
- 非佔位個人電郵（排除 `example.com/org/net`、`.test`、`.example`、`.invalid`、`.localhost`、GitHub noreply、示範 `email.com`）。
- 非標準 localhost port（白名單：3000、4173、5173、5432、54321、54322、54323、55432）。

### `secrets` — 憑證與密鑰

- 追蹤的 `.env`／`.env.*`（模板除外）、`*.pem/key/p12/p8/pfx/jks/kdbx`、`id_rsa*`、`id_ed25519*`、`.npmrc`、`.netrc`、`.htpasswd`、`secrets/`、`credentials/` → FAIL。
- 未追蹤且未忽略的敏感檔名 → FAIL；已由 `.gitignore` 排除的本地 `.env` 不列入。
- 內容偵測：GitHub tokens、JWT 形狀、private key block、AWS access key、`sb_secret_…`、通用 secret/token/password/api_key 賦值（過濾 placeholder、環境變數、`postgres` 本機測試預設、`VITE_*` 公開變數）。
- 同時掃描未追蹤但未忽略的文字檔（會被 `git add .` 加入的內容）。

### `gitignore` — 排除邊界

- `.gitignore` 必須存在並排除：`.env`、`.env.*`、`node_modules/`、`dist/`、`coverage/`、`.vite/`、`maintenance/local/`、`.audit/`、`.import-plans/`、`supabase/.temp/`、`supabase/.env`、`*.pem`、`*.key`、`id_rsa`、`id_ed25519`、`*.log`、`*.sqlite`、`uploads/`、`tmp/`、`credentials/`、`secrets/`、`*.local.json`、Python cache／venv（完整清單見 `scripts/repo-check/policy.ts`）。
- 必須**不**排除：`.env.example`、`.env.template`、`.env.sample`、快照、schema、dictionary、Issue Forms、workflow、migration、測試、正式文件、lockfile、`apps/web/src/App.tsx`、`validate.ts`、`maintenance/README.md`。
- 任何已追蹤檔案命中 `.gitignore`、或 `maintenance/local/` 等本地流程材被追蹤／未忽略 → FAIL。

### `markdown` — 文件位置與連結

- 只允許正式位置：根目錄 `README.md`／`CONTRIBUTING.md`／`SECURITY.md`、`docs/**/*.md`、`apps/*/README.md`、`packages/*/README.md`、`supabase/README.md`、`data/imports/README.md`、`maintenance/README.md`。
- 名稱含 `tmp/temp/scratch/draft/wip/todo/notes/checklist/debug/investigation/raw-audit/outdated`（以分隔符界定）→ FAIL；未追蹤但未忽略的這類 md 也會被抓到。
- 相對連結（含圖片）目標必須存在且不可逃出 repo；`.md#anchor` 會驗證 GitHub 風格 heading slug（含重複 heading 的 `-1` 後綴；忽略 fenced code 與 inline code 內的假連結）。外部 URL 只檢查格式、不發網絡請求。

### `health` — 核心保護與健康

- 必備追蹤檔案清單（`REQUIRED_TRACKED_FILES`）：README、CONTRIBUTING、LICENSE、`.env.example`、lockfile、文件索引／架構／Stage 2.5 10 份報告、`maintenance/README.md`、`scripts/repo-check/index.ts`、快照、schemas、dictionaries、3 個 Issue Forms、7 個 workflows、驗證器／建構／publish／GitHub client、核心測試、7 個 migrations。
- 目錄守衛：`.github/workflows` 與 `supabase/migrations` 內所有對應檔案必須受追蹤；3 個測試前綴（`packages/data-tools/tests/`、`packages/submissions/tests/`、`apps/web/src/`）必須有追蹤測試。
- 不可有大小寫碰撞、symlink、build/cache artifact（追蹤或未追蹤未忽略）；大型檔 FAIL/WARN 門檻 1 MiB / 512 KiB。
- 依賴 allowlist：未知 dependency（含 workspace 套件）→ FAIL，附訊息要求先 review 再更新 `policy.ts` 的 `ALLOWED_DEPENDENCIES`。

## 3. CI 防回歸接線

| 位置                                                | 加入的步驟                                                   | 效果                                                                      |
| --------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `.github/workflows/ci.yml` → `quality` job          | 在 `pnpm install --frozen-lockfile` 後執行 `pnpm repo:check` | 每個 PR 的 Ruleset 必要檢查包含 repo hygiene；FAIL 會令 CI 紅燈、無法合併 |
| `.github/workflows/deploy-pages.yml` → `verify` job | 同上                                                         | push main 後部署前再驗一次                                                |
| 本地                                                | `pnpm repo:check`；`pnpm check` 已包含                       | 與 CI 相同規則，提交前可先跑                                              |

- Ruleset 必要檢查：`Quality, data validation, tests and build`、`Real PostgreSQL migrations, RLS and data-tool integration`；因此 `repo:check` 失敗即無法合併 PR（經 PR 的正常流程）。
- 另由 `tests/validation/*` 做 workflow 靜態檢查：SHA 固定、permissions、禁止事件插值／eval／`pull_request_target`、secret hygiene、Issue Forms ↔ parser 同步、產品移除回歸、repo-check 測試。
- GitHub 原生 Secret scanning + Push protection 維持開啟，作為第二層。

## 4. 文件維護規範（F2）

1. **正式維護文件**：`README.md`、`CONTRIBUTING.md`、`SECURITY.md`（如新增）、`docs/ARCHITECTURE.md`、`docs/README.md`、資料模型／規範、部署與安全說明、Issue Forms／審核指南、開發測試指南；只能放在允許位置（見上）。
2. **階段最終報告**：只把整理後、可公開的單一最終版放入 `docs/reports/stageX/`（含索引）；不要同時保留多份重複報告或未整理日誌。歷史階段目錄保留作審計，必要時加上「歷史／已被取代」註記，不刪除技術決策記錄。
3. **過程性材料**：原始調查、命令輸出、重複測試紀錄、草稿、checklist、臨時修復筆記一律放 `maintenance/local/`（ignored）；不要提交。`maintenance/README.md` 為公開的本地保留約定。
4. **脫敏後才提交**：所有公開文件用 `<PROJECT_ROOT>`、`%LOCALAPPDATA%`、`%USERPROFILE%`、`<LOCAL_TEMP>`、`127.0.0.1:<LOCAL_PROXY_PORT>` 等佔位符；不寫入真實憑證、個人電郵或帳號 ID；`SECURITY` 報告不得包含可還原的祕密值。
5. **相對連結**：使用 repo 相對路徑（如 `../stage2/README.md`）；移動／改名檔案時同步更新所有引用，`pnpm repo:check:markdown` 會驗證目標與 anchor。
6. **避免重複建立 README／報告／交接**：每次階段只維護一個索引與一組最終報告；新說明優先更新既有權威文件（README／ARCHITECTURE／CONTRIBUTING），不要另開 `README-new.md`、`NOTES.md` 等。

## 5. 變更流程（新增檔案／依賴／workflow）

- **新增代碼／文件**：先 `git status` 確認沒有把本地 ignored 目錄加入；跑 `pnpm repo:check`、typecheck、lint、format:check、validate:data、tests、build。
- **新增依賴**：在 PR 說明理由與替代方案，更新 `package.json`／lockfile，並在 `scripts/repo-check/policy.ts` 的 `ALLOWED_DEPENDENCIES` 明確加入；`repo:check` 會阻止未審核依賴。
- **新增 workflow／action**：只可使用 repo `allowed_actions` 白名單內的 action、固定 full SHA + `# vX` 註解、明確 top-level `permissions`、禁止 `pull_request_target`／事件文字插值／`eval`；更新 `tests/validation/workflows.test.ts` 的 action 清單／最低版本；不要在 workflow 中新增 Supabase secret（除非是受保護 environment 的 maintenance workflow 並經 review）。
- **新增 migration**：保留既有 7 個不改；新檔需按序命名並被測試；`repo:check` 會要求新 migration 受追蹤，且不得改動正式快照內容（除非經 Issue → PR 流程）。
- **新增文件**：只放允許位置；若是程序草稿請放 `maintenance/local/`；若是正式報告則更新該階段索引；步驟完成後跑 `pnpm repo:check`。

## 6. 防止誤刪正式資料

- `pnpm repo:check:health` 與 `gitignore` section 會在本地與 CI 檢查：快照、schema、dictionary、migrations、Issue Forms、workflows、核心測試、README／ARCHITECTURE／CONTRIBUTING、Stage 2.5 報告、`validate.ts`／`submissions` 核心檔是否仍存在、受追蹤且不被 `.gitignore` 排除。
- 任何刪除核心檔的 PR 無法通過 CI 與 Ruleset；即使繞過（admin 改規則）仍會留下 Git 審計記錄。
- 快照內容本身由 `pnpm validate:data` 與 `packages/data-tools` schema／hash／業務規則驗證保護；Stage 2.5 未修改快照。Stage 2.5 後續把兩個硬編碼「快照必須為空」的舊測試改為只驗證格式與秘密衛生，讓合法核准 PR 分支（含書店資料）也能通過 CI，不再誤擋正式資料 PR。
- 測試當中的合成樣本只用於 `scripts/repo-check/repo-check.test.ts` 的暫存目錄，完成後刪除；不會寫入 repo 或正式資料。

## 7. 本階段驗證摘要

| 檢查                                                      | 結果                                                                 |
| --------------------------------------------------------- | -------------------------------------------------------------------- |
| `pnpm repo:check`（全套）                                 | **PASS**（0 FAIL、0 WARN；221 追蹤檔／58 Markdown，見 TEST_REPORT）  |
| `pnpm repo:check:paths/secrets/gitignore/markdown/health` | 全部 PASS                                                            |
| `scripts/repo-check/repo-check.test.ts`                   | **11 / 11 passed**（另納入 `pnpm test:unit`）                        |
| CI 品質 job 的 `pnpm repo:check` 步驟                     | 在受限制 Actions 設定下，CI run 成功（實際 run 見 TEST_REPORT）      |
| 無害樣本清理                                              | 測試在 OS 暫存目錄建立 Git fixture 並 `rmSync`；未產生 repo 內測試檔 |
