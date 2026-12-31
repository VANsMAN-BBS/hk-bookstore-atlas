import { Link } from 'react-router-dom';
import { CATEGORIES, DISTRICT_LABELS, DISTRICTS, GITHUB_SUBMISSION_URLS } from '@hkb/shared';
import { ConfigNotice, EmptyState, ErrorNotice, LoadingPanel } from '@/components/ui/Feedback';
import { useBookstoreList } from '@/features/bookstore/useBookstores';
import { AtlasMap } from '@/features/map/AtlasMap';

const WORKFLOW_STEPS = [
  {
    number: '01',
    title: 'GitHub 提交',
    body: '公眾透過 GitHub Issue Forms 填寫新書店或更正資料，不需要網站帳號；原始提交完整保留在 Issue 中，並由 GitHub 保存紀錄。',
  },
  {
    number: '02',
    title: '自動預檢與人工審核',
    body: 'GitHub Actions 先檢查格式、必填欄位、受控字典及重複候選；維護者再人工核對來源，通過後加上 review:approved 才會產生 Pull Request。',
  },
  {
    number: '03',
    title: 'PR 合併與版本化',
    body: '只有經人工審核的 Pull Request 才會合併入 main 的正式 JSON 資料；未審核內容不會進入正式資料或網站，Supabase 同步屬後續階段。',
  },
];

export function HomePage() {
  const { state, reload } = useBookstoreList();
  const bookstores = state.status === 'ready' ? state.data : [];

  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden border-b border-line">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-32 -right-24 h-[420px] w-[420px] rounded-full bg-[radial-gradient(circle,rgba(154,79,52,0.10)_0%,rgba(154,79,52,0)_68%)]"
        />
        <div className="mx-auto grid w-full max-w-7xl gap-12 px-5 pt-14 pb-16 sm:px-8 lg:grid-cols-[1.15fr_0.85fr] lg:gap-16 lg:px-10 lg:pt-20 lg:pb-24">
          <div className="relative">
            <p className="flex items-center gap-3 text-[11px] font-medium tracking-[0.26em] text-rust uppercase">
              <span aria-hidden="true" className="block h-px w-8 bg-rust" />
              社區協作 · 香港實體書店名錄
            </p>
            <h1 className="mt-6 font-serif text-[2.9rem] leading-[1.12] font-semibold tracking-tight text-ink sm:text-6xl lg:text-[4.5rem]">
              在城市裏，
              <br />
              尋找一間
              <br />
              <span className="text-rust">書店。</span>
            </h1>
            <p className="mt-7 max-w-xl text-base leading-[1.9] text-ink-soft sm:text-lg">
              由社區共同整理、逐筆審核的香港書店圖譜。從港島的舊街到新界的巷弄，記錄每一間書店的位置、營業時間與故事，讓下一次拜訪有跡可循。
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-4">
              <Link
                to="/bookstores"
                className="inline-flex items-center gap-2 bg-ink px-6 py-3 text-sm font-medium tracking-wide text-paper transition-colors hover:bg-rust-dark"
              >
                瀏覽書店名錄
                <span aria-hidden="true">→</span>
              </Link>
              <a
                href={GITHUB_SUBMISSION_URLS.chooser}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 border border-ink px-6 py-3 text-sm font-medium tracking-wide text-ink transition-colors hover:border-rust hover:text-rust"
              >
                透過 GitHub 提交書店 <span aria-hidden="true">↗</span>
              </a>
            </div>
            <p className="mt-7 text-xs tracking-[0.12em] text-ink-soft">
              香港十八區 · 社區協作 · 審核後發佈 · 資料可追溯
            </p>
          </div>

          <aside
            aria-label="編輯手記"
            className="relative self-start border border-line bg-cream p-6 shadow-[10px_10px_0_0_rgba(215,206,191,0.55)] sm:p-8 lg:mt-4"
          >
            <div className="flex items-center justify-between border-b border-line pb-4 text-[11px] tracking-[0.22em] text-ink-soft uppercase">
              <span>編輯手記 · Field Notes</span>
              <span>Vol. 01</span>
            </div>
            <blockquote className="mt-6 font-serif text-[1.65rem] leading-[1.55] font-medium text-ink sm:text-[1.8rem]">
              「一間書店，是城市的閱讀坐標，也是人與人偶然相遇的地方。」
            </blockquote>
            <p className="mt-5 text-sm leading-relaxed text-ink-soft">
              我們相信資料庫不只是清單。每一個地址、每一段營業時間、每一張經授權的照片，都是讓讀者安心推門而入的線索。
            </p>
            <div className="mt-7 border-t border-line pt-5">
              <p className="text-[11px] font-medium tracking-[0.2em] text-ink-soft uppercase">
                覆蓋全港十八區
              </p>
              <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1.5 text-[13px] text-ink-soft">
                {DISTRICTS.map((district) => (
                  <li key={district.code}>{district.name_zh.replace('區', '')}</li>
                ))}
              </ul>
            </div>
            <p className="mt-6 text-xs text-ink-soft/80">
              本頁只從正式資料庫讀取已審核書店，不以示範資料填充地圖。
            </p>
          </aside>
        </div>
      </section>

      {/* Map + live data */}
      <section className="mx-auto w-full max-w-7xl px-5 py-16 sm:px-8 lg:px-10 lg:py-20">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-[11px] font-medium tracking-[0.26em] text-rust uppercase">
              書店地圖 · Atlas Map
            </p>
            <h2 className="mt-3 font-serif text-3xl font-semibold text-ink sm:text-4xl">
              從地圖上，找到下一間書店
            </h2>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-ink-soft">
            以 Leaflet 及 OpenStreetMap 呈現。標記只來自 Supabase
            已審核的公開書店；點擊標記可預覽照片及前往詳情頁。
          </p>
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-[1.65fr_1fr]">
          <div className="overflow-hidden border border-line bg-[#dfe3d8]">
            <AtlasMap bookstores={bookstores} />
          </div>

          <div className="flex flex-col gap-4">
            {state.status === 'loading' ? <LoadingPanel label="正在讀取公開書店資料…" /> : null}
            {state.status === 'unconfigured' ? (
              <ConfigNotice title="地圖尚未接上正式資料">
                <p>
                  設定 <code className="text-xs">VITE_SUPABASE_URL</code> 與{' '}
                  <code className="text-xs">VITE_SUPABASE_ANON_KEY</code>{' '}
                  後，首頁會自動顯示已審核的公開書店標記。目前地圖只顯示香港範圍，不包含任何虛構標記。
                </p>
              </ConfigNotice>
            ) : null}
            {state.status === 'error' ? (
              <ErrorNotice title="未能讀取書店資料" message={state.message} onRetry={reload} />
            ) : null}
            {state.status === 'ready' && state.data.length === 0 ? (
              <div className="border border-line bg-cream p-5 text-sm leading-relaxed text-ink-soft">
                <p className="font-serif text-lg font-semibold text-ink">正式資料庫尚未收錄書店</p>
                <p className="mt-2">
                  這不是錯誤，而是真實的起始狀態。第一間書店可以透過 GitHub Issue Form
                  提交，經自動預檢與維護者審核，並在 Pull Request 合併、同步至 Supabase
                  後出現在這裏。
                </p>
                <a
                  href={GITHUB_SUBMISSION_URLS.newBookstore}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-4 inline-flex border-b border-rust pb-0.5 text-sm font-medium text-rust-dark hover:text-ink"
                >
                  透過 GitHub 提交第一間書店 →
                </a>
              </div>
            ) : null}
            {state.status === 'ready' && state.data.length > 0 ? (
              <div className="border border-line bg-cream p-5 sm:p-6">
                <p className="text-[11px] font-medium tracking-[0.22em] text-rust uppercase">
                  已收錄 {state.data.length} 間書店
                </p>
                <ul className="mt-4 divide-y divide-line">
                  {state.data.slice(0, 4).map((bookstore) => {
                    const primary =
                      bookstore.locations.find((location) => location.isPrimary) ??
                      bookstore.locations[0];
                    return (
                      <li key={bookstore.id} className="py-3 first:pt-0 last:pb-0">
                        <Link
                          to={`/bookstores/${bookstore.slug}`}
                          className="group flex items-baseline justify-between gap-3"
                        >
                          <span className="font-serif text-base font-semibold text-ink group-hover:text-rust">
                            {bookstore.displayName}
                          </span>
                          <span className="shrink-0 text-xs text-ink-soft">
                            {primary ? DISTRICT_LABELS[primary.district] : '香港'}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
                <Link
                  to="/bookstores"
                  className="mt-5 inline-flex border-b border-ink pb-0.5 text-sm font-medium text-ink hover:border-rust hover:text-rust"
                >
                  查看完整名錄 →
                </Link>
              </div>
            ) : null}
            {state.status !== 'ready' || state.data.length === 0 ? (
              <div className="border border-line bg-cream p-5 text-sm leading-relaxed text-ink-soft">
                <p className="font-serif text-base font-semibold text-ink">關於這張地圖</p>
                <p className="mt-2">
                  底圖由 OpenStreetMap
                  提供，版權歸其貢獻者所有。書店資料與底圖分開管理：只有通過審核的正式資料才會成為標記。
                </p>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* Workflow */}
      <section className="border-y border-line bg-cream/70">
        <div className="mx-auto w-full max-w-7xl px-5 py-16 sm:px-8 lg:px-10 lg:py-20">
          <div className="max-w-2xl">
            <p className="text-[11px] font-medium tracking-[0.26em] text-rust uppercase">
              如何運作 · How it works
            </p>
            <h2 className="mt-3 font-serif text-3xl font-semibold text-ink sm:text-4xl">
              每一筆資料，都經過審核才落地
            </h2>
          </div>
          <ol className="mt-10 grid gap-px overflow-hidden border border-line bg-line md:grid-cols-3">
            {WORKFLOW_STEPS.map((step) => (
              <li key={step.number} className="bg-paper p-6 sm:p-8">
                <span className="font-serif text-3xl text-rust/70">{step.number}</span>
                <h3 className="mt-4 font-serif text-xl font-semibold text-ink">{step.title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-ink-soft">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Categories */}
      <section className="mx-auto w-full max-w-7xl px-5 py-16 sm:px-8 lg:px-10 lg:py-20">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-[11px] font-medium tracking-[0.26em] text-rust uppercase">
              按圖索驥 · Browse by category
            </p>
            <h2 className="mt-3 font-serif text-3xl font-semibold text-ink sm:text-4xl">
              從一本書的類型，走進一間店
            </h2>
          </div>
          <Link
            to="/bookstores"
            className="inline-flex shrink-0 items-center gap-2 text-sm font-medium text-ink hover:text-rust"
          >
            全部書店 <span aria-hidden="true">→</span>
          </Link>
        </div>
        <div className="mt-8 flex flex-wrap gap-2.5">
          {CATEGORIES.map((category) => (
            <Link
              key={category.code}
              to={`/bookstores?category=${category.code}`}
              className="group border border-line bg-cream px-4 py-2 text-sm text-ink transition-colors hover:border-ink hover:bg-paper-deep"
            >
              {category.name_zh}
              <span className="ml-2 text-xs text-ink-soft group-hover:text-ink">
                {category.name_en}
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* Empty-state CTA for directory */}
      <section className="mx-auto w-full max-w-7xl px-5 pb-4 sm:px-8 lg:px-10">
        <EmptyState
          eyebrow="一起補上一格"
          title="名錄仍在長大，下一間書店由你引路"
          description="如果你熟悉的書店尚未出現，或資料已經改變，歡迎透過 GitHub Issue Form 提交新書店或更正建議。每個提交都會經自動預檢、維護者人工審核，並以 Pull Request 保存版本記錄；不需要網站帳號。"
          actionLabel="透過 GitHub 提交書店資料"
        />
      </section>
    </>
  );
}
