# Duplicate Detection（重複書店候選檢測）

- **程式**：`packages/submissions/src/duplicates.ts`
- **定位**：**只提供候選，不自動拒絕**。預檢通過與否只看格式；重複結果只影響 `duplicate:suspected` 標籤與留言內容，最終判斷由維護者做。

## 1. 比較範圍

| 提交類型             | 比較對象                                                                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 新書店（有效提交）   | ① 正式快照 `bookstores[]`（含所有 locations、sources 中的 SOCIAL_MEDIA 連結）；② 其他**開放中** Issue 中可解析且通過預檢的新書店提交（排除自己） |
| 更新書店（有效提交） | 其他開放中 Issue 中針對**同一目標書店**的更新提交（只提示「另一個待審 Issue 也在修改同一書店」）                                                 |

- 無效提交（格式未通過）不做重複檢測（留言只列格式錯誤）；修正後自動重跑。
- 其他 Issue 只是 `listOpenIssues()` 的前 100×10 頁上限；已關閉 Issue 不參與（已合併資料已在快照中）；不會查詢 PR。

## 2. 正規化與信號

| 信號                                | 正規化                                                                            | 分類                        |
| ----------------------------------- | --------------------------------------------------------------------------------- | --------------------------- |
| 中文名稱完全相同                    | NFKC、小寫、移除空白與標點符號（`normalizeZhName`）                               | **DEFINITE**                |
| 英文名稱／別名正規化相同            | NFKC、小寫、去開頭 `the`、標點→空格                                               | **DEFINITE**                |
| 別名（`name_original` 以 `、,，;；/ | ` 分割）對上他方名稱／別名                                                        | 中文式去空白標點 or 英文式  | **DEFINITE** |
| 官方網站相同                        | `normalizeUrl()` → 小寫 host（去 `www.`）＋ path（去尾斜線），忽略 query/fragment | **DEFINITE**                |
| 社交帳號相同                        | Instagram／Facebook／Threads URL 的第一段 path（小寫）                            | **DEFINITE**                |
| 同一地區＋地址正規化完全相同        | 地址去空白標點；district 必須相同                                                 | **DEFINITE**                |
| 電話相同                            | 只比較數字（≥ 6 位）                                                              | **SUSPECTED**               |
| 中文名稱核心相似                    | 先去括號分店後綴，再算 bigram Dice；≥ **0.65**                                    | **SUSPECTED**               |
| 英文名稱相似                        | 去空白後 char bigram Dice 或 token Dice 取大者；≥ **0.56**                        | **SUSPECTED**               |
| 同區地址相似                        | 同 district 的地址 bigram Dice；≥ **0.80**                                        | **SUSPECTED**               |
| 同一品牌不同分店                    | 去括號後中文核心完全相同／英文品牌核心相同（本身不是完全相同名稱時）              | **SUSPECTED**（多門店提示） |

- 分數：DEFINITE = 1；SUSPECTED = 最高相似度（或電話 0.9、更新衝突 0.5）。
- 原因文字（zh-HK）例：`中文名稱正規化後完全相同`、`官方網站相同`、`社交媒體帳號相同`、`同一地區內地址正規化後完全相同`、`聯絡電話相同`、`中文名稱高度相似（67%）`、`同一品牌／核心名稱相同但分店或名稱後綴不同（可能為多門店）`、`英文名稱高度相似（77%）`、`同一地區內地址高度相似（85%）`。
- 同地址但**不同 district** 不會觸發地址比對（避免全港同建築物名稱造成誤報）；電話相同只列 SUSPECTED（連鎖店可共用電話）；網站只比 host+path（`?ref=…` 不影響）。
- 名稱相似只在兩者核心名稱未完全相同時才輸出（核心完全相同走「多門店」提示）。

## 3. 輸出與呈現

```ts
interface DuplicateResult {
  highest: 'DEFINITE' | 'SUSPECTED' | 'NONE';
  candidates: Array<{
    level: 'DEFINITE' | 'SUSPECTED';
    source: 'snapshot' | 'open-issue';
    reference: string; // 快照 slug 或 "issue #N"
    label: string;
    score: number; // 0..1
    reasons: string[];
    issueNumber?: number;
    slug?: string;
  }>;
}
```

- `highest !== 'NONE'` → 加 `duplicate:suspected` 標籤；留言「疑似重複書店（只供人工判斷，不會自動拒絕）」逐項列出來源、名稱、分數、原因。
- 候選清空（例如其他 Issue 已關閉／編輯成不同書店）→ 自動移除 `duplicate:suspected`。
- **不阻擋**：有 DEFINITE 候選的提交仍可得 `validation:passed`，仍可由維護者核准；PR 產生流程不會因 duplicate 標籤自動拒絕（人工審核決定）。

## 4. 已知限制

- 名稱相似度只處理字面，不懂同音字、錯別字、英文別名（除非填在 `name_original`）、日文／韓文原名（會被當一般 Unicode 字串）。
- 地址相似度只在同 district 內比較；跨區搬遷不會被當重複。
- 不會爬取外部資料（OpenStreetMap、Google Places 等）作比對。
- 多門店：同品牌新分店會被提示 SUSPECTED（非 DEFINITE），由維護者判斷是「新書店」還是「應改用更新表單新增門店」。
- 其他開放 Issue 只掃描當時開放且格式有效者；超過 1000 個開放 Issue 會有截斷（`listOpenIssues` 分頁上限 10 頁）。
- 兩個新書店提交同時爭用同一 slug 時，PR 仍會按合併先後以 `<base>-<N>` 後綴避免重複；slug 不會自動改既有書店。

## 5. 測試覆蓋

`packages/submissions/tests/duplicates.test.ts`（10 個測試）：完全相同中文名 → DEFINITE；分店變體 → SUSPECTED（非拒絕）；別名 → DEFINITE；相同官網（大小寫／query／`www` 差異）→ DEFINITE；相同 Instagram handle → DEFINITE；同區同地址 → DEFINITE、不同區不比對；電話／中文相似／英文相似 → SUSPECTED；明顯不同 → NONE；跨開放 Issue 比對且排除自己；更新衝突候選；profile 對自身比較 → DEFINITE。真實遠端重複候選驗證見 [TEST_REPORT.md](TEST_REPORT.md)。
