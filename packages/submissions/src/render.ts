import { SUBMISSION_LABELS } from '@hkb/shared';
import type { DuplicateResult } from './duplicates';
import type { SubmissionChangeSummary } from './build';
import type { SubmissionIssue, SubmissionValidationResult } from './validation';
import { codeSpan, escapeMarkdown, toTitleText } from './normalize';

/**
 * Fixed markers identify bot-authored comments. The upsert logic only updates
 * comments authored by the GitHub Actions bot that contain the marker, so a
 * submitter pasting the marker into their own text cannot hijack bot comments.
 */
export const PREFLIGHT_MARKER = '<!-- hkb-preflight:v1 -->';
export const PUBLISH_MARKER = '<!-- hkb-publish:v1 -->';
export const LIFECYCLE_MARKER = '<!-- hkb-lifecycle:v1 -->';
export const MODERATION_MARKER = '<!-- hkb-moderation:v1 -->';
export const PR_BODY_MARKER = '<!-- hkb-submission-pr:v1 -->';

export const AUTOMATION_DISCLAIMER =
  '本留言由 GitHub Actions 自動產生；自動預檢只檢查資料格式，不代表書店真實存在、資料已核實或圖片已獲授權。';

function tableCell(value: string, max = 240): string {
  return escapeMarkdown(value, max);
}

function renderIssueTable(issues: SubmissionIssue[]): string {
  const rows = issues.map(
    (issue) =>
      `| ${escapeMarkdown(issue.field, 60)} | ${codeSpan(issue.code, 60)} | ${tableCell(issue.message, 320)} |`,
  );
  return ['| 欄位 | 代碼 | 說明 |', '| --- | --- | --- |', ...rows].join('\n');
}

function renderDuplicates(duplicates: DuplicateResult | null): string {
  if (!duplicates || duplicates.candidates.length === 0) {
    return '未發現明顯的重複候選（只表示在正式快照及目前開放的提交中找不到相似項目，不代表一定沒有重複）。';
  }
  return duplicates.candidates
    .map((candidate) => {
      const level =
        candidate.level === 'DEFINITE' ? '高度可能重複（DEFINITE）' : '疑似重複（SUSPECTED）';
      const source =
        candidate.source === 'snapshot'
          ? `正式快照 \`${candidate.reference}\``
          : `其他開放中的 Issue #${candidate.issueNumber ?? '?'}`;
      const reasons = candidate.reasons.map((reason) => escapeMarkdown(reason, 140)).join('；');
      return `- **${level}** · ${source} — ${escapeMarkdown(candidate.label, 80)}（分數 ${candidate.score}）：${reasons}`;
    })
    .join('\n');
}

export interface PreflightCommentInput {
  result: SubmissionValidationResult;
  duplicates: DuplicateResult | null;
  issueNumber: number;
  authorLogin: string;
  runAt: Date;
}

export function renderPreflightComment(input: PreflightCommentInput): string {
  const { result, duplicates, issueNumber, authorLogin, runAt } = input;
  const kindLabel = result.template === 'new-bookstore' ? '新增書店' : '更新書店資料';
  const passed = result.valid;
  const lines: string[] = [
    PREFLIGHT_MARKER,
    `## 自動預檢結果：${passed ? '✅ 格式檢查通過' : '❌ 格式檢查未通過'}`,
    '',
    `> **這是自動格式檢查，不是事實核實。** 預檢通過只代表欄位格式基本合格，不代表書店真實存在、資料正確、圖片已授權，或已通過人工審核。`,
    '',
    `- 表單類型：${kindLabel}`,
    `- Issue：#${issueNumber} · 提交者：${codeSpan(authorLogin || 'unknown', 60)}`,
    `- 預檢時間：${runAt.toISOString()}`,
    `- 自動標籤：${passed ? codeSpan(SUBMISSION_LABELS.validationPassed) : codeSpan(SUBMISSION_LABELS.validationFailed)}${duplicates && duplicates.candidates.length > 0 ? ` · ${codeSpan(SUBMISSION_LABELS.duplicateSuspected)}` : ''}`,
    '',
  ];

  if (result.errors.length > 0) {
    lines.push('### 阻擋項目（必須修正）', '', renderIssueTable(result.errors), '');
  } else {
    lines.push(
      '### 阻擋項目',
      '',
      '無 — 必填欄位、URL、地區、類別、座標、營業時間、來源及圖片連結格式均通過自動檢查。',
      '',
    );
  }

  if (result.warnings.length > 0) {
    lines.push('### 提醒（不阻擋，但需要人工核實）', '', renderIssueTable(result.warnings), '');
  }

  lines.push(
    '### 疑似重複書店（只供人工判斷，不會自動拒絕）',
    '',
    '自動檢測只提供候選結果，不能代替人工判斷；請勿僅因名稱相似而認定為同一間書店。',
    '',
    renderDuplicates(duplicates),
    '',
    '### 下一步',
    '',
    passed
      ? `- 預檢已通過，請等待維護者人工審核。維護者可能會加上 ${codeSpan(SUBMISSION_LABELS.reviewNeedsInfo)} 要求補充資料。`
      : '- 請直接**編輯本 Issue 的內容**（標題下方的表單欄位）修正上述問題並儲存，系統會自動重新預檢。',
    `- 只有授權維護者可以加上 ${codeSpan(SUBMISSION_LABELS.reviewApproved)}；審核通過後，系統才會建立正式資料 Pull Request。`,
    `- 請勿自行修改正式 JSON 或加上審核標籤。未經人工審核的內容不會進入正式資料或網站；審核狀態由 ${codeSpan(SUBMISSION_LABELS.reviewPending)} → ${codeSpan(SUBMISSION_LABELS.reviewNeedsInfo)} → ${codeSpan(SUBMISSION_LABELS.reviewApproved)} / ${codeSpan(SUBMISSION_LABELS.reviewRejected)}。`,
    '- 系統會更新本留言，不會在每次編輯後重複張貼。',
    '',
    '---',
    '',
    AUTOMATION_DISCLAIMER,
    '',
  );
  return lines.join('\n');
}

export type PublishCommentState =
  | { kind: 'unauthorized'; actor: string; detail?: string }
  | { kind: 'invalid'; errors: SubmissionIssue[] }
  | { kind: 'existing-open'; prNumber: number; prUrl: string }
  | { kind: 'already-merged'; prNumber: number; prUrl: string }
  | {
      kind: 'created';
      prNumber: number;
      prUrl: string;
      branch: string;
      summary: SubmissionChangeSummary;
      fingerprint: string;
    }
  | { kind: 'error'; message: string }
  | { kind: 'no-data-change'; message: string };

function renderSummaryList(state: {
  prNumber: number;
  prUrl: string;
  branch: string;
  summary: SubmissionChangeSummary;
  fingerprint: string;
}): string[] {
  const { summary } = state;
  const lines = [
    `- Pull Request：#${state.prNumber}（${state.prUrl}）`,
    `- 分支：${codeSpan(state.branch)}`,
    `- 動作：${summary.action === 'new-bookstore' ? '新增書店' : '更新書店'}`,
    `- 目標書店：${escapeMarkdown(summary.name, 100)}（slug ${codeSpan(summary.slug)}）`,
    `- 版本：v${summary.version} · 書店 ID：${codeSpan(summary.bookstoreId, 60)}`,
    `- 變更欄位：${summary.changedFields.length > 0 ? summary.changedFields.map((field) => codeSpan(field, 60)).join('、') : '（無結構化欄位變更，只新增來源記錄）'}`,
    `- 新增來源記錄：${summary.addedSourcesCount} · 待審核圖片：${summary.pendingImages.length}（**未**寫入正式 images）`,
    `- Submission-Fingerprint：${codeSpan(state.fingerprint, 80)}`,
  ];
  return lines;
}

export function renderPublishComment(state: PublishCommentState): string {
  const lines: string[] = [PUBLISH_MARKER];
  switch (state.kind) {
    case 'unauthorized':
      lines.push(
        '## ⛔ 無法建立正式資料 PR：操作者權限不足',
        '',
        `- 操作者：${codeSpan(state.actor, 60)}`,
        '- 必要權限：倉庫 `admin` 或 `maintain`（由 GitHub API 查詢 collaborator permission 判定）',
        '- 結果：已移除 `review:approved` 標籤；**沒有**建立任何分支、提交或 Pull Request，正式資料未變更。',
        state.detail ? `- 備註：${escapeMarkdown(state.detail, 200)}` : '',
        '',
        '只有授權維護者可以核准及觸發資料 PR。',
      );
      break;
    case 'invalid':
      lines.push(
        '## ⛔ 無法建立正式資料 PR：Issue 未通過預檢',
        '',
        '審核通過操作已被拒絕；`review:approved` 已移除，正式資料未變更。請先修正以下問題，待自動預檢重新通過後再由維護者重新核准。',
        '',
        renderIssueTable(state.errors),
      );
      break;
    case 'existing-open':
      lines.push(
        '## ℹ️ 此 Issue 已有進行中的正式資料 PR',
        '',
        `- Pull Request：#${state.prNumber}（${state.prUrl}）`,
        '- 為避免重複，系統**沒有**建立新分支或新 PR，正式資料未再變更。',
        '- 請在現有 PR 上審閱、修改或關閉；若 PR 被關閉而未合併，重新加上 `review:approved` 會建立下一個修訂版本。',
      );
      break;
    case 'already-merged':
      lines.push(
        '## ✅ 此 Issue 的正式資料 PR 已合併',
        '',
        `- Pull Request：#${state.prNumber}（${state.prUrl}）`,
        '- 資料已進入 `main`；系統不會再為此 Issue 建立新 PR。',
      );
      break;
    case 'created':
      lines.push(
        '## ✅ 已建立正式資料 Pull Request（待人工合併）',
        '',
        ...renderSummaryList(state),
        '',
        '### 下一步',
        '',
        '- 請在 Pull Request 檢視 `data/snapshots/bookstores.json` 的 diff、來源與待審核圖片清單，確認無誤後由維護者合併。',
        '- PR 合併後，本 Issue 會加上 `sync:pending` 並自動關閉；Supabase 同步屬後續階段，未合併前正式資料與網站都不會改變。',
        '- 待審核圖片只保留在 Issue 及來源備註中，**不會**成為正式公開圖片。',
      );
      break;
    case 'no-data-change':
      lines.push(
        '## ⚠️ 沒有可產生的資料變更',
        '',
        escapeMarkdown(state.message, 500),
        '',
        '`review:approved` 已移除；正式資料未變更。',
      );
      break;
    case 'error':
      lines.push(
        '## ⚠️ 自動建立 PR 時發生錯誤',
        '',
        escapeMarkdown(state.message, 600),
        '',
        '正式資料未被修改。請維護者檢查 Actions 日誌後重試（重試前請先移除再重新加上 `review:approved`）。',
      );
      break;
  }
  lines.push('', '---', '', AUTOMATION_DISCLAIMER, '');
  return lines.join('\n');
}

export interface PrBodyInput {
  issueNumber: number;
  issueUrl: string;
  issueTitle: string;
  actor: string;
  summary: SubmissionChangeSummary;
  fingerprint: string;
  verificationLabels: string[];
  sourcesText: string;
  reason: string | null;
  warnings: SubmissionIssue[];
  baseContentHash: string;
}

export function renderPrTitle(summary: SubmissionChangeSummary): string {
  const verb = summary.action === 'new-bookstore' ? 'add bookstore' : 'update bookstore';
  return toTitleText(`data: ${verb} "${summary.name}" (issue #${summary.issueNumber})`, 120);
}

export function renderPrBody(input: PrBodyInput): string {
  const { summary } = input;
  const lines: string[] = [
    PR_BODY_MARKER,
    `## ${summary.action === 'new-bookstore' ? '新增書店' : '更新書店資料'}：${escapeMarkdown(summary.name, 100)}`,
    '',
    '> ⚠️ 本 PR 由 GitHub Actions 根據已核准的 Issue **自動產生**。Issue 內容屬不可信輸入，只以資料方式解析，沒有被當作指令或程式碼執行。合併前請由維護者檢視 diff、來源與待審核圖片。',
    '',
    '### 來源與審核',
    '',
    `- 來源 Issue：#${input.issueNumber}（${input.issueUrl}）`,
    `- Issue 標題：${escapeMarkdown(input.issueTitle, 140)}`,
    `- 核准操作者：${codeSpan('@' + input.actor, 60)}（已由 workflow 確認具備倉庫 maintain／admin 權限）`,
    `- 審核標籤：${codeSpan(SUBMISSION_LABELS.reviewApproved)}`,
    '- 預檢狀態：格式預檢通過（**自動預檢不等於事實核實**）；人工審核由上述維護者執行',
    `- Submission-Fingerprint：${codeSpan(input.fingerprint, 90)}`,
    `- Base snapshot content hash：${codeSpan(input.baseContentHash, 90)}`,
    '',
    '### 變更摘要',
    '',
    '| 項目 | 內容 |',
    '| --- | --- |',
    `| 動作 | ${summary.action === 'new-bookstore' ? '新增書店' : '更新書店資料'} |`,
    `| Bookstore ID | ${codeSpan(summary.bookstoreId, 60)} |`,
    `| Slug | ${codeSpan(summary.slug, 80)} |`,
    `| 名稱 | ${tableCell(summary.name, 100)} |`,
    `| 版本 | v${summary.version} |`,
    `| 變更欄位 | ${summary.changedFields.length > 0 ? summary.changedFields.map((field) => codeSpan(field, 60)).join('、') : '（無結構化欄位變更，只新增來源記錄）'} |`,
    `| 新增位置 ID | ${summary.addedLocationId ? codeSpan(summary.addedLocationId, 60) : '—'} |`,
    `| 新增來源記錄數 | ${summary.addedSourcesCount} |`,
    `| 待審核圖片數 | ${summary.pendingImages.length}（**未**寫入 images，不會公開） |`,
    `| 門店關閉 | ${summary.closing ? '是（保留歷史，只改狀態及備註）' : '否'} |`,
    `| 門店搬遷 | ${summary.relocation ? '是（更新主要門店並加上備註）' : '否'} |`,
    '',
    '### 人工審核資訊',
    '',
    `- 信息核實方式：${escapeMarkdown(input.verificationLabels.join('、') || '（未提供）', 200)}`,
    `- 信息來源（Issue 原文摘要）：${escapeMarkdown(input.sourcesText, 600)}`,
    input.reason ? `- 修改原因：${escapeMarkdown(input.reason, 400)}` : '',
    input.warnings.length > 0
      ? `- 預檢提醒：${input.warnings.map((warning) => escapeMarkdown(`${warning.code}（${warning.field}）`, 80)).join('、')}`
      : '',
    '',
    '### 待審核圖片（未授權、未發佈、可能為臨時連結）',
    '',
  ];
  if (summary.pendingImages.length === 0) {
    lines.push('無。');
  } else {
    lines.push('以下連結只作待審核線索，**不是**已授權或已發佈的圖片，也不會被寫入 `images`：', '');
    for (const image of summary.pendingImages) {
      lines.push(
        `- ${codeSpan(image.url, 300)} — ${escapeMarkdown(image.kind, 40)}（${escapeMarkdown(image.host, 80)}）`,
      );
    }
  }
  lines.push(
    '',
    '### 合併後',
    '',
    '- 本 PR 只修改 `data/snapshots/bookstores.json`（正式資料的權威版本）。合併後 Issue 會加上 `sync:pending` 並自動關閉。',
    '- Supabase PostgreSQL 為網站執行時查詢副本；將正式 JSON 同步到 Supabase 屬後續階段，**本 PR 不會自動修改 Supabase 或 Storage**。',
    '- 未經審核的圖片不會進入 `bookstore-public`；圖片審核與上載編排器屬後續階段。',
    '',
    '---',
    '',
    '本 PR 由 GitHub Actions 自動產生；Issue 內容屬不可信輸入，未執行任何 Issue 文字。',
    '',
  );
  return lines.filter((line) => line !== undefined).join('\n');
}

export function renderLifecycleComment(input: {
  kind: 'merged' | 'closed-unmerged';
  prNumber: number;
  prUrl: string;
  actor: string;
}): string {
  const lines = [LIFECYCLE_MARKER];
  if (input.kind === 'merged') {
    lines.push(
      '## ✅ 正式資料 PR 已合併',
      '',
      `- Pull Request：#${input.prNumber}（${input.prUrl}）已由 ${codeSpan('@' + input.actor, 60)} 合併至預設分支。`,
      '- `data/snapshots/bookstores.json` 已更新為正式資料權威版本；本 Issue 已加上 `sync:pending` 並關閉。',
      '- Supabase 執行時副本尚未同步（屬後續階段）；在同步完成前，網站不會顯示這次變更。',
      '',
      '---',
      '',
      '本留言由 GitHub Actions 自動產生。',
    );
  } else {
    lines.push(
      '## ↩️ 正式資料 PR 已關閉（未合併）',
      '',
      `- Pull Request：#${input.prNumber}（${input.prUrl}）已關閉但**未合併**；正式資料沒有變更。`,
      '- 本 Issue 已移除 `review:approved` 並標記為 `review:needs-info`。請先補充或修正 Issue 內容，待預檢重新通過後，由授權維護者重新加上 `review:approved`。',
      '- 重新核准時系統會建立新的修訂分支（例如 `submission/issue-N-r2`），不會重複使用已關閉的 PR。',
      '',
      '---',
      '',
      '本留言由 GitHub Actions 自動產生。',
    );
  }
  lines.push('');
  return lines.join('\n');
}

export function renderModerationComment(input: {
  kind: 'unauthorized' | 'needs-info' | 'rejected' | 'approved' | 'pending';
  actor: string;
  label: string;
  detail?: string;
}): string {
  const lines = [MODERATION_MARKER];
  if (input.kind === 'unauthorized') {
    lines.push(
      '## ⛔ 審核標籤操作被拒絕',
      '',
      `- 操作者：${codeSpan('@' + input.actor, 60)} 不具備倉庫 maintain／admin 權限。`,
      `- 已移除標籤：${codeSpan(input.label, 60)}；審核狀態沒有改變。`,
      '- 只有授權維護者可以操作 `review:*` 審核標籤。',
    );
  } else if (input.kind === 'needs-info') {
    lines.push(
      '## 🟡 審核狀態：需要補充資料（review:needs-info）',
      '',
      `- 維護者 ${codeSpan('@' + input.actor, 60)} 將此提交標記為需要補充資料。`,
      '- 請直接編輯本 Issue 的內容補充或修正資料並儲存；系統會自動重新預檢。',
      `- 補充完成後，由授權維護者在確認無誤後加上 ${codeSpan(SUBMISSION_LABELS.reviewApproved)}，系統才會建立正式資料 PR。`,
      input.detail ? `- 備註：${escapeMarkdown(input.detail, 300)}` : '',
    );
  } else if (input.kind === 'rejected') {
    lines.push(
      '## ⛔ 審核結果：已退回（review:rejected）',
      '',
      `- 維護者 ${codeSpan('@' + input.actor, 60)} 已退回此提交；Issue 已關閉，**沒有**建立正式資料 PR，正式資料未變更。`,
      input.detail ? `- 備註：${escapeMarkdown(input.detail, 300)}` : '',
      '- 如仍有需要，請重新提交一個新的 Issue。',
    );
  } else if (input.kind === 'approved') {
    lines.push(
      '## 🟢 審核狀態：已核准（review:approved）',
      '',
      `- 維護者 ${codeSpan('@' + input.actor, 60)} 已核准此提交；系統正在（或已完成）檢查權限、重新預檢並嘗試建立正式資料 PR。`,
      '- 只有當預檢通過且操作者具備 maintain／admin 權限時，PR 才會被建立；詳情見下方自動 PR 結果留言。',
    );
  } else {
    lines.push(
      '## 🟡 審核狀態：待審核（review:pending）',
      '',
      `- 維護者 ${codeSpan('@' + input.actor, 60)} 將此提交恢復為待審核狀態。`,
    );
  }
  lines.push('', '---', '', AUTOMATION_DISCLAIMER, '');
  return lines.join('\n');
}
