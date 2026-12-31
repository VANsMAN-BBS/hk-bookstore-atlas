import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CONTRIBUTION_STATUSES,
  CONTRIBUTION_STATUS_LABELS,
  CONTRIBUTION_TYPES,
  CONTRIBUTION_TYPE_LABELS,
  type ContributionStatus,
  type ContributionType,
} from '@hkb/shared';
import { ConfigNotice, LoadingPanel, PageIntro } from '@/components/ui/Feedback';
import { useAuth } from '@/features/auth/AuthProvider';
import { formatDateTime } from '@/lib/format';
import { fetchMyContributions, submitContribution } from '@/services/contributions';
import type { ContributionView } from '@/types/views';
import { useBookstoreList } from '@/features/bookstore/useBookstores';

function isContributionType(value: string | null): value is ContributionType {
  return value !== null && (CONTRIBUTION_TYPES as readonly string[]).includes(value);
}

function payloadTemplate(type: ContributionType): string {
  switch (type) {
    case 'NEW_BOOKSTORE':
      return JSON.stringify(
        {
          slug: 'example-bookshop',
          name_zh: '範例書店（請替換）',
          name_en: 'Example Bookshop',
          description: '請簡介書店特色、選書方向或空間氣氛。',
          operator_name: '',
          official_website: '',
          contact_phone: '',
          status: 'OPEN',
          categories: ['INDEPENDENT'],
          locations: [
            {
              district: 'CENTRAL_AND_WESTERN',
              branch_name: '主要門店',
              address_zh: '香港中環示例街 1 號',
              address_en: '1 Example Street, Central, Hong Kong',
              latitude: 22.2867,
              longitude: 114.1501,
              google_maps_place_id: '',
              is_primary: true,
            },
          ],
          opening_hours: [
            { day_of_week: 1, is_closed: true },
            { day_of_week: 2, opens_at: '11:00', closes_at: '19:00' },
          ],
        },
        null,
        2,
      );
    case 'UPDATE_BOOKSTORE':
      return JSON.stringify(
        {
          description: '請填寫更新後的書店簡介。',
          status: 'OPEN',
        },
        null,
        2,
      );
    case 'ADD_LOCATION':
      return JSON.stringify(
        {
          district: 'CENTRAL_AND_WESTERN',
          branch_name: '新分店',
          address_zh: '香港中環示例街 2 號',
          address_en: '2 Example Street, Central, Hong Kong',
          latitude: 22.2869,
          longitude: 114.1505,
          is_primary: false,
        },
        null,
        2,
      );
    case 'UPDATE_LOCATION':
      return JSON.stringify(
        {
          address_zh: '更正後的地址…',
          location_note: '更正原因或補充說明…',
        },
        null,
        2,
      );
    case 'ADD_IMAGE':
      return JSON.stringify(
        {
          is_cover: false,
          note: '照片上載介面將於下一階段開放。',
        },
        null,
        2,
      );
    case 'REPORT_ERROR':
    default:
      return JSON.stringify(
        {
          message: '請描述你發現的錯誤，以及正確資料或參考來源。',
        },
        null,
        2,
      );
  }
}

const STATUS_PILL: Record<ContributionStatus, string> = {
  PENDING: 'border-[#a37b3e] bg-[#f1e5cf] text-[#6a4a1c]',
  IN_REVIEW: 'border-[#5d7186] bg-[#e2e8ed] text-[#33485b]',
  APPROVED: 'border-[#5f735f] bg-[#e5eadf] text-[#31452f]',
  REJECTED: 'border-[#a05a48] bg-[#f3e2dc] text-[#743b2e]',
  NEEDS_REVISION: 'border-[#8a6b90] bg-[#ece3ee] text-[#563b5c]',
};

function MyContributions({
  items,
  loading,
  error,
}: {
  items: ContributionView[];
  loading: boolean;
  error: string | null;
}) {
  return (
    <section aria-labelledby="my-contributions-heading" className="mt-10">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-[11px] font-medium tracking-[0.24em] text-rust uppercase">
            Your submissions
          </p>
          <h2
            id="my-contributions-heading"
            className="mt-2 font-serif text-2xl font-semibold text-ink"
          >
            我的投稿記錄
          </h2>
        </div>
        <p className="text-xs text-ink-soft">只顯示你本人的提交；其他成員的記錄不會公開。</p>
      </div>

      {loading ? <p className="mt-4 text-sm text-ink-soft">正在讀取投稿記錄…</p> : null}
      {error ? (
        <p
          role="alert"
          className="mt-4 border-l-2 border-rust bg-[#f6e8e1] px-4 py-3 text-sm text-ink"
        >
          {error}
        </p>
      ) : null}
      {!loading && !error && items.length === 0 ? (
        <p className="mt-4 border border-dashed border-line bg-cream px-5 py-8 text-sm text-ink-soft">
          你尚未有投稿記錄。提交後，審核狀態會顯示在這裏。
        </p>
      ) : null}

      {items.length > 0 ? (
        <ul className="mt-4 space-y-3">
          {items.map((item) => (
            <li key={item.id} className="border border-line bg-cream p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-serif text-lg font-semibold text-ink">
                    {CONTRIBUTION_TYPE_LABELS[item.type]}
                  </span>
                  <span
                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-[0.08em] ${STATUS_PILL[item.status]}`}
                  >
                    {CONTRIBUTION_STATUS_LABELS[item.status]}
                  </span>
                </div>
                <time className="text-xs text-ink-soft" dateTime={item.createdAt}>
                  {formatDateTime(item.createdAt)}
                </time>
              </div>
              <p className="mt-2 font-mono text-[11px] break-all text-ink-soft/80">
                編號 {item.id}
              </p>
              <p className="mt-2 line-clamp-2 font-mono text-xs break-all text-ink-soft">
                {JSON.stringify(item.payload)}
              </p>
              {item.reviewNote ? (
                <p className="mt-3 border-l-2 border-line pl-3 text-sm text-ink-soft">
                  審核備註：{item.reviewNote}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export function ContributionPage() {
  const { user, loading: authLoading, configured } = useAuth();
  const [searchParams] = useSearchParams();
  const { state: bookstoreState } = useBookstoreList();
  const bookstores = bookstoreState.status === 'ready' ? bookstoreState.data : [];

  const initialTypeParam = searchParams.get('type');
  const initialType: ContributionType = isContributionType(initialTypeParam)
    ? initialTypeParam
    : 'NEW_BOOKSTORE';

  const [type, setType] = useState<ContributionType>(initialType);
  const [targetBookstoreId, setTargetBookstoreId] = useState(
    initialType === 'NEW_BOOKSTORE' ? '' : (searchParams.get('bookstore') ?? ''),
  );
  const [targetLocationId, setTargetLocationId] = useState('');
  const [payloadText, setPayloadText] = useState(() => payloadTemplate(initialType));
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<{ id: string; status: ContributionStatus } | null>(null);

  const [items, setItems] = useState<ContributionView[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const userId = user?.id ?? null;
  const loadMine = useCallback(async () => {
    if (!userId) return;
    setHistoryLoading(true);
    setHistoryError(null);
    const result = await fetchMyContributions(userId);
    setHistoryLoading(false);
    if (result.ok) {
      setItems(result.data);
    } else {
      setHistoryError(result.message);
    }
  }, [userId]);

  useEffect(() => {
    if (userId) {
      void loadMine();
    } else {
      setItems([]);
      setHistoryError(null);
    }
  }, [userId, loadMine]);

  const selectedBookstore = bookstores.find((item) => item.id === targetBookstoreId) ?? null;
  const needsBookstore = type !== 'NEW_BOOKSTORE';
  const needsLocation = type === 'UPDATE_LOCATION';
  const imageUploadUnavailable = type === 'ADD_IMAGE';

  const handleTypeChange = (nextType: ContributionType) => {
    setType(nextType);
    setPayloadText(payloadTemplate(nextType));
    setFormError(null);
    setReceipt(null);
    if (nextType === 'NEW_BOOKSTORE') {
      setTargetBookstoreId('');
      setTargetLocationId('');
    }
    if (nextType !== 'UPDATE_LOCATION') {
      setTargetLocationId('');
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    setReceipt(null);

    if (!user) {
      setFormError('請先登入後再提交。');
      return;
    }
    if (imageUploadUnavailable) {
      setFormError('照片上載介面將於下一階段開放，現階段未能提交照片投稿。');
      return;
    }
    if (needsBookstore && !targetBookstoreId) {
      setFormError('請選擇要更新或回報的書店。');
      return;
    }
    if (needsLocation && !targetLocationId) {
      setFormError('請選擇要更正的門店位置。');
      return;
    }

    let payload: unknown;
    try {
      payload = JSON.parse(payloadText);
    } catch (error) {
      setFormError(
        `補充資料不是有效的 JSON：${error instanceof Error ? error.message : '請檢查格式'}`,
      );
      return;
    }
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
      setFormError('補充資料必須是一個 JSON 物件（以大括號 { } 包圍）。');
      return;
    }
    if (payloadText.length > 20000) {
      setFormError('補充資料過長，請精簡至 20,000 字元以內。');
      return;
    }

    setSubmitting(true);
    const result = await submitContribution({
      submittedBy: user.id,
      type,
      targetBookstoreId: type === 'NEW_BOOKSTORE' ? null : targetBookstoreId,
      targetLocationId: type === 'UPDATE_LOCATION' ? targetLocationId : null,
      payload: payload as Record<string, unknown>,
    });
    setSubmitting(false);

    if (!result.ok) {
      setFormError(result.message);
      return;
    }
    setReceipt({ id: result.id, status: result.status });
    setPayloadText(payloadTemplate(type));
    void loadMine();
  };

  if (authLoading) {
    return (
      <div className="mx-auto w-full max-w-4xl px-5 py-16 sm:px-8">
        <LoadingPanel label="正在確認登入狀態…" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto w-full max-w-4xl px-5 py-14 sm:px-8">
        <PageIntro eyebrow="社區投稿 · Contribute" title="讓下一間書店被看見">
          <p>社區投稿需要先登入，以便保存提交者、審核記錄及通知修訂。請登入或註冊一個帳戶。</p>
        </PageIntro>
        <div className="mt-8 border border-line bg-cream p-8 text-center sm:p-12">
          <p className="font-serif text-2xl font-semibold text-ink">先登入，再一起補齊書店資料</p>
          <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-ink-soft">
            匿名訪客可以瀏覽已公開的書店，但不能提交新書店、修改建議或照片。你的投稿會顯示為待審核，直到社區審核人員處理。
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              to="/login?next=%2Fcontribute"
              className="bg-ink px-6 py-2.5 text-sm font-medium text-paper hover:bg-rust-dark"
            >
              登入後投稿
            </Link>
            <Link
              to="/register?next=%2Fcontribute"
              className="border border-ink px-6 py-2.5 text-sm font-medium text-ink hover:border-rust hover:text-rust"
            >
              註冊新帳戶
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-5 py-10 sm:px-8 lg:px-10 lg:py-14">
      <PageIntro eyebrow="社區投稿 · Contribute" title="由你引路，補上一間書店">
        <p>
          所有提交只會進入待審核佇列，不會直接改寫正式資料。請盡量提供可查證的資料；審核人員會核對內容，並把你的原始提交完整保存。
        </p>
      </PageIntro>

      <div className="mt-8 grid gap-8 lg:grid-cols-[1.5fr_0.8fr] lg:gap-10">
        <section className="border border-line bg-cream p-5 sm:p-7">
          {!configured ? (
            <div className="mb-6">
              <ConfigNotice title="投稿服務尚未連接">
                <p>請設定 Supabase 環境變數後重新載入，表單才會連接到真實資料庫。</p>
              </ConfigNotice>
            </div>
          ) : null}

          {receipt ? (
            <div
              role="status"
              className="mb-6 border border-[#5f735f] bg-[#e9eee4] px-5 py-4 text-sm text-ink"
            >
              <p className="font-serif text-lg font-semibold">投稿已送出，等候審核</p>
              <p className="mt-1 text-ink-soft">
                狀態：{CONTRIBUTION_STATUS_LABELS[receipt.status]}
                。審核人員將核對資料，期間你不會直接改動正式書店記錄。
              </p>
              <p className="mt-2 font-mono text-xs break-all text-ink-soft">編號 {receipt.id}</p>
            </div>
          ) : null}

          <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-6">
            {formError ? (
              <div
                role="alert"
                className="border-l-2 border-rust bg-[#f6e8e1] px-4 py-3 text-sm text-ink"
              >
                {formError}
              </div>
            ) : null}

            <div>
              <label
                htmlFor="contribution-type"
                className="mb-1.5 block text-sm font-medium text-ink"
              >
                投稿類型
              </label>
              <select
                id="contribution-type"
                value={type}
                onChange={(event) => handleTypeChange(event.target.value as ContributionType)}
                className="w-full border border-line bg-paper px-3.5 py-2.5 text-sm text-ink focus:border-ink focus:ring-1 focus:ring-ink focus:outline-none"
              >
                {CONTRIBUTION_TYPES.map((item) => (
                  <option key={item} value={item}>
                    {CONTRIBUTION_TYPE_LABELS[item]}
                    {item === 'ADD_IMAGE' ? '（照片上載介面籌備中）' : ''}
                  </option>
                ))}
              </select>
            </div>

            {imageUploadUnavailable ? (
              <div className="border-l-2 border-[#a37b3e] bg-[#f6eedf] px-4 py-3 text-sm leading-relaxed text-ink">
                照片上載介面及審核工作台將於下一階段開放。資料庫的私有
                Bucket、路徑隔離與版權審核規則已在本階段建立，但此表單暫不會提交照片投稿。
              </div>
            ) : null}

            {needsBookstore ? (
              <div>
                <label
                  htmlFor="contribution-bookstore"
                  className="mb-1.5 block text-sm font-medium text-ink"
                >
                  目標書店
                </label>
                <select
                  id="contribution-bookstore"
                  value={targetBookstoreId}
                  onChange={(event) => {
                    setTargetBookstoreId(event.target.value);
                    setTargetLocationId('');
                  }}
                  className="w-full border border-line bg-paper px-3.5 py-2.5 text-sm text-ink focus:border-ink focus:ring-1 focus:ring-ink focus:outline-none"
                >
                  <option value="">請選擇書店…</option>
                  {bookstores.map((bookstore) => (
                    <option key={bookstore.id} value={bookstore.id}>
                      {bookstore.displayName}
                    </option>
                  ))}
                </select>
                {bookstoreState.status === 'loading' ? (
                  <p className="mt-1.5 text-xs text-ink-soft">正在載入書店清單…</p>
                ) : null}
                {bookstoreState.status === 'unconfigured' ? (
                  <p className="mt-1.5 text-xs text-ink-soft">
                    未能載入書店清單：Supabase 尚未設定。
                  </p>
                ) : null}
                {bookstoreState.status === 'ready' && bookstores.length === 0 ? (
                  <p className="mt-1.5 text-xs text-ink-soft">
                    正式資料庫尚未有書店。現階段可先選擇「新增書店」提交第一筆資料。
                  </p>
                ) : null}
                {bookstoreState.status === 'error' ? (
                  <p className="mt-1.5 text-xs text-rust-dark">
                    未能載入書店清單：{bookstoreState.message}
                  </p>
                ) : null}
              </div>
            ) : null}

            {needsLocation ? (
              <div>
                <label
                  htmlFor="contribution-location"
                  className="mb-1.5 block text-sm font-medium text-ink"
                >
                  目標門店
                </label>
                <select
                  id="contribution-location"
                  value={targetLocationId}
                  onChange={(event) => setTargetLocationId(event.target.value)}
                  disabled={!selectedBookstore}
                  className="w-full border border-line bg-paper px-3.5 py-2.5 text-sm text-ink focus:border-ink focus:ring-1 focus:ring-ink focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <option value="">請先選擇書店，再選擇門店…</option>
                  {(selectedBookstore?.locations ?? []).map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.branchName || location.addressZh || location.id.slice(0, 8)}
                      {location.isPrimary ? '（主要位置）' : ''}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div>
              <label
                htmlFor="contribution-payload"
                className="mb-1.5 block text-sm font-medium text-ink"
              >
                提交內容（JSON 物件）
              </label>
              <textarea
                id="contribution-payload"
                value={payloadText}
                onChange={(event) => setPayloadText(event.target.value)}
                rows={16}
                spellCheck={false}
                className="w-full resize-y border border-line bg-paper px-3.5 py-3 font-mono text-xs leading-relaxed text-ink focus:border-ink focus:ring-1 focus:ring-ink focus:outline-none"
              />
              <p className="mt-1.5 text-xs leading-relaxed text-ink-soft">
                請把範例內容替換成真實資料。行政區代碼、類別代碼及狀態值必須使用受控字典；提交後內容不可再由你修改，審核人員可要求修訂或退回。
                {needsBookstore && selectedBookstore
                  ? ` 目前書店版本為 v${selectedBookstore.version}；更新書店時可加入 "expected_version": ${selectedBookstore.version} 以防止覆蓋較新版本。`
                  : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4 border-t border-line pt-5">
              <button
                type="submit"
                disabled={submitting || imageUploadUnavailable || !configured}
                className="bg-ink px-6 py-2.5 text-sm font-medium tracking-wide text-paper transition-colors hover:bg-rust-dark disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? '正在送出…' : '送出待審核投稿'}
              </button>
              <p className="text-xs text-ink-soft">
                送出後狀態為「待審核」，審核結果會顯示在下方記錄。
              </p>
            </div>
          </form>
        </section>

        <aside className="space-y-6">
          <section className="border border-line bg-cream p-5 sm:p-6">
            <p className="text-[11px] font-medium tracking-[0.24em] text-rust uppercase">
              Review flow
            </p>
            <h2 className="mt-2 font-serif text-2xl font-semibold text-ink">
              投稿之後會發生甚麼？
            </h2>
            <ol className="mt-4 space-y-3 text-sm leading-relaxed text-ink-soft">
              <li>
                <span className="font-medium text-ink">待審核</span>
                ：投稿已保存，只有你及審核人員可見。
              </li>
              <li>
                <span className="font-medium text-ink">審核中</span>：審核人員認領並核對資料來源。
              </li>
              <li>
                <span className="font-medium text-ink">通過 / 退回 / 需要修訂</span>
                ：通過時才在資料庫事務中寫入正式資料；退回或需要修訂會附上原因。
              </li>
            </ol>
            <p className="mt-4 border-t border-line pt-4 text-xs leading-relaxed text-ink-soft">
              審核人員不可審核自己的投稿。會員亦不可直接新增、修改或刪除正式書店記錄。
            </p>
          </section>

          <section className="border border-line bg-paper-deep/70 p-5 text-sm sm:p-6">
            <p className="text-[11px] font-medium tracking-[0.24em] text-ink-soft uppercase">
              Status dictionary
            </p>
            <ul className="mt-3 space-y-2 text-ink-soft">
              {CONTRIBUTION_STATUSES.map((status) => (
                <li key={status} className="flex items-center justify-between gap-3">
                  <span>{CONTRIBUTION_STATUS_LABELS[status]}</span>
                  <span className="font-mono text-[10px] tracking-wide text-ink-soft/70">
                    {status}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>

      <MyContributions items={items} loading={historyLoading} error={historyError} />
    </div>
  );
}
