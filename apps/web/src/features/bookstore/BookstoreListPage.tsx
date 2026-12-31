import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CATEGORIES, DISTRICTS, GITHUB_SUBMISSION_URLS } from '@hkb/shared';
import { BookstoreCard } from '@/components/BookstoreCard';
import {
  ConfigNotice,
  EmptyState,
  ErrorNotice,
  LoadingPanel,
  PageIntro,
} from '@/components/ui/Feedback';
import { filterBookstores } from '@/features/search/searchBookstores';
import { useBookstoreList } from './useBookstores';

export function BookstoreListPage() {
  const { state, reload } = useBookstoreList();
  const [searchParams, setSearchParams] = useSearchParams();

  const query = searchParams.get('q') ?? '';
  const category = searchParams.get('category') ?? '';
  const district = searchParams.get('district') ?? '';

  const updateFilter = (key: 'q' | 'category' | 'district', value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
    setSearchParams(next, { replace: true });
  };

  const hasFilters = query.length > 0 || category.length > 0 || district.length > 0;
  const bookstores = useMemo(() => (state.status === 'ready' ? state.data : []), [state]);
  const filtered = useMemo(
    () => filterBookstores(bookstores, { query, category, district }),
    [bookstores, query, category, district],
  );

  const resetFilters = () => setSearchParams(new URLSearchParams(), { replace: true });

  return (
    <div className="mx-auto w-full max-w-7xl px-5 py-10 sm:px-8 lg:px-10 lg:py-14">
      <PageIntro eyebrow="書店名錄 · Directory" title="香港的書店，按圖可尋">
        <p>
          這裏只列出經審核並存於正式資料庫的書店。可按名稱、地區、地址或類別搜尋；已結業的書店會以狀態標示並保留於名錄之中。
        </p>
      </PageIntro>

      <section aria-label="搜尋與篩選" className="mt-8 border border-line bg-cream p-4 sm:p-5">
        <div className="grid gap-3 lg:grid-cols-[1.6fr_1fr_1fr_auto]">
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-medium tracking-[0.16em] text-ink-soft uppercase">
              搜尋書店
            </span>
            <input
              type="search"
              value={query}
              onChange={(event) => updateFilter('q', event.target.value)}
              placeholder="名稱、地區、地址、類別…"
              className="w-full border border-line bg-paper px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-soft/60 focus:border-ink focus:ring-1 focus:ring-ink focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-[11px] font-medium tracking-[0.16em] text-ink-soft uppercase">
              類別
            </span>
            <select
              value={category}
              onChange={(event) => updateFilter('category', event.target.value)}
              className="w-full border border-line bg-paper px-3 py-2.5 text-sm text-ink focus:border-ink focus:ring-1 focus:ring-ink focus:outline-none"
            >
              <option value="">全部類別</option>
              {CATEGORIES.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.name_zh}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-[11px] font-medium tracking-[0.16em] text-ink-soft uppercase">
              地區
            </span>
            <select
              value={district}
              onChange={(event) => updateFilter('district', event.target.value)}
              className="w-full border border-line bg-paper px-3 py-2.5 text-sm text-ink focus:border-ink focus:ring-1 focus:ring-ink focus:outline-none"
            >
              <option value="">全港十八區</option>
              {DISTRICTS.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.name_zh}
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-end">
            <button
              type="button"
              onClick={resetFilters}
              disabled={!hasFilters}
              className="w-full border border-ink px-4 py-2.5 text-sm font-medium text-ink transition-colors hover:border-rust hover:text-rust disabled:cursor-not-allowed disabled:border-line disabled:text-ink-soft/50 lg:w-auto"
            >
              清除條件
            </button>
          </div>
        </div>
      </section>

      <div className="mt-8">
        {state.status === 'loading' ? <LoadingPanel label="正在翻閱書店名錄…" /> : null}
        {state.status === 'unconfigured' ? (
          <ConfigNotice title="名錄尚未接上正式資料">
            <p>
              請在 <code className="text-xs">.env.local</code> 設定{' '}
              <code className="text-xs">VITE_SUPABASE_URL</code> 及{' '}
              <code className="text-xs">VITE_SUPABASE_ANON_KEY</code>
              。此頁不會改以快照或虛構資料代替資料庫。
            </p>
          </ConfigNotice>
        ) : null}
        {state.status === 'error' ? (
          <ErrorNotice title="未能讀取書店名錄" message={state.message} onRetry={reload} />
        ) : null}
        {state.status === 'ready' ? (
          <>
            <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm text-ink-soft" aria-live="polite">
                {hasFilters
                  ? `符合條件 ${filtered.length} 間 · 共 ${state.data.length} 間已收錄書店`
                  : `共 ${state.data.length} 間已收錄書店`}
              </p>
              {hasFilters ? (
                <p className="text-xs text-ink-soft">搜尋條件已反映於網址，可直接分享</p>
              ) : null}
            </div>

            {state.data.length === 0 ? (
              <EmptyState
                eyebrow="名錄起點"
                title="正式名錄仍然空白"
                description="目前正式資料庫尚未有已審核的書店。若你認識值得記錄的香港實體書店，歡迎透過 GitHub Issue Form 提交第一筆資料；經自動預檢、人工審核及 Pull Request 合併並同步後，便會出現在這裡。"
                actionLabel="透過 GitHub 提交新書店"
              />
            ) : filtered.length === 0 ? (
              <div className="border border-dashed border-line bg-cream px-6 py-12 text-center">
                <p className="font-serif text-2xl font-semibold text-ink">找不到符合條件的書店</p>
                <p className="mt-2 text-sm text-ink-soft">
                  試試更寬鬆的關鍵字，或清除部分篩選條件。
                </p>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="mt-5 inline-flex border-b border-ink pb-0.5 text-sm font-medium text-ink hover:border-rust hover:text-rust"
                >
                  清除所有條件
                </button>
              </div>
            ) : (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {filtered.map((bookstore) => (
                  <BookstoreCard key={bookstore.id} bookstore={bookstore} />
                ))}
              </div>
            )}
          </>
        ) : null}
      </div>

      <div className="mt-12 border-t border-line pt-6 text-sm text-ink-soft">
        找不到你要的書店？{' '}
        <a
          href={GITHUB_SUBMISSION_URLS.chooser}
          target="_blank"
          rel="noopener noreferrer"
          className="border-b border-rust font-medium text-rust-dark hover:text-ink"
        >
          透過 GitHub 提交新書店或更正建議 <span aria-hidden="true">↗</span>
        </a>
      </div>
    </div>
  );
}
