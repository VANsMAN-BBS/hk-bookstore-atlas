import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col items-start px-5 py-16 sm:px-8 lg:py-24">
      <p className="text-[11px] font-medium tracking-[0.26em] text-rust uppercase">
        404 · Page not found
      </p>
      <div className="mt-6 grid w-full gap-8 border-y border-line py-10 sm:grid-cols-[auto_1fr] sm:items-center sm:gap-12">
        <p
          aria-hidden="true"
          className="font-serif text-[7rem] leading-none font-semibold text-ink/15 sm:text-[10rem]"
        >
          404
        </p>
        <div>
          <h1 className="font-serif text-3xl leading-tight font-semibold text-ink sm:text-5xl">
            這一頁，不在書架上。
          </h1>
          <p className="mt-4 max-w-lg text-sm leading-relaxed text-ink-soft sm:text-base">
            網址可能輸入有誤，或頁面已經搬遷。你可以返回首頁，或到書店名錄重新尋找那間想去的書店。
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link
              to="/"
              className="bg-ink px-5 py-2.5 text-sm font-medium text-paper transition-colors hover:bg-rust-dark"
            >
              返回首頁
            </Link>
            <Link
              to="/bookstores"
              className="border border-ink px-5 py-2.5 text-sm font-medium text-ink transition-colors hover:border-rust hover:text-rust"
            >
              瀏覽書店名錄
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
