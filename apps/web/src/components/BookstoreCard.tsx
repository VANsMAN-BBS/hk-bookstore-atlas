import { Link } from 'react-router-dom';
import { DISTRICT_LABELS } from '@hkb/shared';
import { excerpt } from '@/lib/format';
import type { BookstoreView } from '@/types/views';
import { StatusPill } from './ui/StatusPill';

export function BookstoreCard({ bookstore }: { bookstore: BookstoreView }) {
  const districts = Array.from(
    new Set(bookstore.locations.map((loc) => DISTRICT_LABELS[loc.district])),
  );
  const primary = bookstore.locations[0];

  return (
    <article className="group relative flex h-full flex-col overflow-hidden border border-line bg-cream transition-[transform,box-shadow,border-color] duration-300 hover:-translate-y-0.5 hover:border-ink/30 hover:shadow-[0_18px_40px_-30px_rgba(30,42,37,0.55)]">
      <div className="relative aspect-[16/10] overflow-hidden bg-paper-deep">
        {bookstore.coverImageUrl ? (
          <img
            src={bookstore.coverImageUrl}
            alt={`${bookstore.displayName} 門店照片`}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full items-end justify-between bg-[linear-gradient(135deg,#e7dfd0_0%,#d9d0be_100%)] p-5">
            <span
              aria-hidden="true"
              className="font-serif text-[88px] leading-none text-ink/15 select-none sm:text-[104px]"
            >
              書
            </span>
            <span className="mb-1 text-right font-serif text-sm tracking-[0.18em] text-ink/45">
              {primary ? DISTRICT_LABELS[primary.district] : '香港'}
            </span>
          </div>
        )}
        <div className="absolute top-3 left-3">
          <StatusPill status={bookstore.status} />
        </div>
      </div>

      <div className="flex flex-1 flex-col p-5 sm:p-6">
        <p className="text-[11px] tracking-[0.16em] text-ink-soft uppercase">
          {districts.join(' · ') || '香港'}
        </p>
        <h2 className="mt-2 font-serif text-2xl leading-snug font-semibold text-ink">
          <Link
            to={`/bookstores/${bookstore.slug}`}
            className="after:absolute after:inset-0 focus-visible:outline-none"
          >
            {bookstore.displayName}
          </Link>
        </h2>
        {bookstore.nameEn && bookstore.nameEn !== bookstore.displayName ? (
          <p className="mt-1 text-sm tracking-wide text-ink-soft">{bookstore.nameEn}</p>
        ) : null}

        <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-ink-soft">
          {excerpt(bookstore.description, 120) || '這間書店尚未提供簡介，歡迎社區成員補充資料。'}
        </p>

        <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
          {bookstore.categories.slice(0, 3).map((category) => (
            <span
              key={category.code}
              className="border border-line px-2 py-0.5 text-[11px] tracking-wide text-ink-soft"
            >
              {category.nameZh}
            </span>
          ))}
          {primary?.addressZh ? (
            <span className="ml-auto text-xs text-ink-soft/80">
              {excerpt(primary.addressZh, 22)}
            </span>
          ) : null}
        </div>
      </div>
    </article>
  );
}
