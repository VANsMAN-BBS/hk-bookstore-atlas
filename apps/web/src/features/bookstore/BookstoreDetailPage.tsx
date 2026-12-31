import { Link, useParams } from 'react-router-dom';
import { DISTRICT_LABELS, IMAGE_LIMITS, type ImageType } from '@hkb/shared';
import { ConfigNotice, ErrorNotice, LoadingPanel } from '@/components/ui/Feedback';
import { StatusPill } from '@/components/ui/StatusPill';
import { env, isGoogleMapsConfigured } from '@/lib/env';
import { formatDate, googleMapsEmbedUrl, googleMapsSearchUrl, hostnameOf } from '@/lib/format';
import type { BookstoreView, ImageView, LocationView } from '@/types/views';
import { githubUpdateUrl } from './githubUpdate';
import { formatHoursRange, formatHoursSelector, formatHoursValidity } from './presentation';
import { useBookstore } from './useBookstores';

const IMAGE_TYPE_LABELS: Record<ImageType, string> = {
  EXTERIOR: '門面外觀',
  INTERIOR: '室內環境',
  SHELVES: '書架',
  SIGNAGE: '招牌',
  BOOK_COLLECTION: '藏書',
  OTHER: '其他',
};

function GoogleMapPanel({
  bookstore,
  location,
}: {
  bookstore: BookstoreView;
  location: LocationView | undefined;
}) {
  if (!location) {
    return null;
  }
  const mapsUrl = googleMapsSearchUrl(location);

  if (isGoogleMapsConfigured) {
    return (
      <div className="overflow-hidden border border-line bg-cream">
        <iframe
          title={`${bookstore.displayName} Google Maps 位置圖`}
          src={googleMapsEmbedUrl(env.googleMapsApiKey, location)}
          className="h-[360px] w-full border-0 sm:h-[400px]"
          loading="lazy"
          allowFullScreen
          referrerPolicy="no-referrer-when-downgrade"
        />
      </div>
    );
  }

  return (
    <div className="border border-line bg-cream p-6 sm:p-8">
      <p className="text-[11px] font-medium tracking-[0.22em] text-rust uppercase">
        Google Maps · 位置圖
      </p>
      <p className="mt-3 font-serif text-2xl font-semibold text-ink">按精確座標前往書店</p>
      <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-soft">
        {[location.addressZh, location.addressEn].filter(Boolean).join(' · ') ||
          location.branchName ||
          '此門店尚未提供街道地址'}
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <a
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 bg-ink px-5 py-2.5 text-sm font-medium text-paper transition-colors hover:bg-rust-dark"
        >
          在 Google 地圖開啟位置 <span aria-hidden="true">↗</span>
        </a>
        <p className="max-w-md text-xs leading-relaxed text-ink-soft">
          尚未設定 <code>VITE_GOOGLE_MAPS_API_KEY</code>
          ，因此未嵌入互動地圖；此處不會以靜態圖片冒充地圖。
        </p>
      </div>
    </div>
  );
}

function LocationCard({ location, branchIndex }: { location: LocationView; branchIndex: number }) {
  return (
    <article className="border border-line bg-cream p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium tracking-[0.2em] text-rust uppercase">
            {DISTRICT_LABELS[location.district]}
          </p>
          <h3 className="mt-1.5 font-serif text-xl font-semibold text-ink">
            {location.branchName || (location.isPrimary ? '主要門店' : `門店 ${branchIndex + 1}`)}
          </h3>
        </div>
        {location.isPrimary ? (
          <span className="border border-ink/20 px-2 py-0.5 text-[11px] tracking-wide text-ink-soft">
            主要位置
          </span>
        ) : null}
      </div>

      <div className="mt-4 space-y-1.5 text-sm leading-relaxed text-ink-soft">
        {location.addressZh ? <p className="text-ink">{location.addressZh}</p> : null}
        {location.addressEn ? <p className="text-ink-soft">{location.addressEn}</p> : null}
        {!location.addressZh && !location.addressEn ? <p>尚未提供街道地址</p> : null}
        {location.locationNote ? (
          <p className="pt-1 text-xs">備註：{location.locationNote}</p>
        ) : null}
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line/80 pt-4">
        <span className="font-mono text-xs text-ink-soft/80">
          {location.latitude.toFixed(5)}, {location.longitude.toFixed(5)}
        </span>
        <a
          href={googleMapsSearchUrl(location)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-sm font-medium text-rust-dark hover:text-ink"
        >
          Google 地圖 <span aria-hidden="true">↗</span>
        </a>
      </div>
    </article>
  );
}

function GalleryImage({ image }: { image: ImageView }) {
  return (
    <figure className="overflow-hidden border border-line bg-cream">
      <img
        src={image.url}
        alt={image.alt}
        loading="lazy"
        className="aspect-[4/3] w-full object-cover"
      />
      <figcaption className="flex items-start justify-between gap-3 px-3.5 py-3 text-xs text-ink-soft">
        <span>{image.caption || image.alt}</span>
        <span className="shrink-0 tracking-wide">{IMAGE_TYPE_LABELS[image.imageType]}</span>
      </figcaption>
    </figure>
  );
}

function DetailContent({ bookstore }: { bookstore: BookstoreView }) {
  const primaryLocation =
    bookstore.locations.find((location) => location.isPrimary) ?? bookstore.locations[0];
  const galleryImages = bookstore.images.filter((image) => !image.isCover);
  const locationName = (locationId: string | null): string | null => {
    if (!locationId) return null;
    const location = bookstore.locations.find((item) => item.id === locationId);
    if (!location) return null;
    return location.branchName || DISTRICT_LABELS[location.district];
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-5 py-8 sm:px-8 lg:px-10 lg:py-12">
      <nav aria-label="麵包屑" className="flex flex-wrap items-center gap-2 text-xs text-ink-soft">
        <Link to="/" className="hover:text-rust">
          首頁
        </Link>
        <span aria-hidden="true">/</span>
        <Link to="/bookstores" className="hover:text-rust">
          書店名錄
        </Link>
        <span aria-hidden="true">/</span>
        <span className="text-ink" aria-current="page">
          {bookstore.displayName}
        </span>
      </nav>

      <header className="mt-6 grid gap-8 border-b border-line pb-10 lg:grid-cols-[1.15fr_0.85fr] lg:gap-12 lg:pb-14">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <StatusPill status={bookstore.status} />
            {primaryLocation ? (
              <span className="text-[11px] tracking-[0.2em] text-ink-soft uppercase">
                {DISTRICT_LABELS[primaryLocation.district]}
              </span>
            ) : null}
          </div>
          <h1 className="mt-4 font-serif text-4xl leading-[1.15] font-semibold tracking-tight text-ink sm:text-5xl">
            {bookstore.displayName}
          </h1>
          {bookstore.nameEn && bookstore.nameEn !== bookstore.displayName ? (
            <p className="mt-2 text-lg tracking-wide text-ink-soft">{bookstore.nameEn}</p>
          ) : null}
          {bookstore.nameOriginal ? (
            <p className="mt-1 text-sm text-ink-soft/85">{bookstore.nameOriginal}</p>
          ) : null}

          {bookstore.categories.length > 0 ? (
            <ul className="mt-5 flex flex-wrap gap-2" aria-label="書店類別">
              {bookstore.categories.map((category) => (
                <li
                  key={category.code}
                  className="border border-line bg-cream px-3 py-1 text-xs text-ink-soft"
                >
                  {category.nameZh}
                </li>
              ))}
            </ul>
          ) : null}

          <p className="mt-6 max-w-2xl text-base leading-[1.9] text-ink-soft">
            {bookstore.description ||
              '這間書店尚未提供簡介。若你熟悉它的故事，歡迎透過 GitHub 提交更正或補充，經審核後會在這裏出現。'}
          </p>

          <dl className="mt-8 grid gap-x-8 gap-y-4 border-t border-line pt-6 text-sm sm:grid-cols-2">
            {bookstore.operatorName ? (
              <div>
                <dt className="text-[11px] tracking-[0.16em] text-ink-soft uppercase">營運者</dt>
                <dd className="mt-1 text-ink">{bookstore.operatorName}</dd>
              </div>
            ) : null}
            {bookstore.establishedAt ? (
              <div>
                <dt className="text-[11px] tracking-[0.16em] text-ink-soft uppercase">創立年份</dt>
                <dd className="mt-1 text-ink">{bookstore.establishedAt.slice(0, 4)}</dd>
              </div>
            ) : null}
            {bookstore.officialWebsite ? (
              <div>
                <dt className="text-[11px] tracking-[0.16em] text-ink-soft uppercase">官方網站</dt>
                <dd className="mt-1">
                  <a
                    href={bookstore.officialWebsite}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="break-all text-rust-dark underline decoration-line underline-offset-4 hover:text-ink"
                  >
                    {hostnameOf(bookstore.officialWebsite)} ↗
                  </a>
                </dd>
              </div>
            ) : null}
            {bookstore.contactPhone ? (
              <div>
                <dt className="text-[11px] tracking-[0.16em] text-ink-soft uppercase">聯絡電話</dt>
                <dd className="mt-1 text-ink">{bookstore.contactPhone}</dd>
              </div>
            ) : null}
            <div>
              <dt className="text-[11px] tracking-[0.16em] text-ink-soft uppercase">資料更新</dt>
              <dd className="mt-1 text-ink">
                {formatDate(bookstore.verifiedAt ?? bookstore.updatedAt)}
              </dd>
            </div>
          </dl>
        </div>

        <div className="relative">
          {bookstore.coverImageUrl ? (
            <figure className="overflow-hidden border border-line bg-cream">
              <img
                src={bookstore.coverImageUrl}
                alt={`${bookstore.displayName} 門店照片`}
                className="aspect-[4/3] w-full object-cover"
              />
              <figcaption className="border-t border-line px-4 py-2.5 text-xs text-ink-soft">
                經審核及版權確認的公開照片
              </figcaption>
            </figure>
          ) : (
            <div className="flex aspect-[4/3] flex-col justify-between border border-line bg-[linear-gradient(135deg,#e8e0d2_0%,#d8cfbd_100%)] p-7 sm:p-9">
              <p className="text-[11px] font-medium tracking-[0.24em] text-ink-soft uppercase">
                Bookstore portrait
              </p>
              <p
                aria-hidden="true"
                className="self-end font-serif text-[7rem] leading-none text-ink/15 select-none sm:text-[9rem]"
              >
                書
              </p>
              <p className="max-w-xs text-sm leading-relaxed text-ink-soft">
                此書店尚未有經審核的公開照片。透過 Issue
                提交的照片只屬待審核線索，須先通過內容及版權審核，才會在公開頁面顯示。
              </p>
            </div>
          )}
        </div>
      </header>

      <div className="mt-10 grid gap-10 lg:grid-cols-[1.45fr_0.85fr] lg:gap-12">
        <div className="space-y-12">
          <section aria-labelledby="locations-heading">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-[11px] font-medium tracking-[0.24em] text-rust uppercase">
                  Locations
                </p>
                <h2
                  id="locations-heading"
                  className="mt-2 font-serif text-2xl font-semibold text-ink sm:text-3xl"
                >
                  門店位置
                </h2>
              </div>
              <span className="text-xs text-ink-soft">共 {bookstore.locations.length} 個位置</span>
            </div>

            {bookstore.locations.length > 0 ? (
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                {bookstore.locations.map((location, index) => (
                  <LocationCard key={location.id} location={location} branchIndex={index} />
                ))}
              </div>
            ) : (
              <p className="mt-5 border border-dashed border-line bg-cream px-5 py-8 text-sm text-ink-soft">
                尚未登記門店位置。管理員可透過審核流程補充。
              </p>
            )}

            <div className="mt-5">
              <GoogleMapPanel bookstore={bookstore} location={primaryLocation} />
            </div>
          </section>

          {galleryImages.length > 0 ? (
            <section aria-labelledby="gallery-heading">
              <p className="text-[11px] font-medium tracking-[0.24em] text-rust uppercase">
                Photographs
              </p>
              <h2
                id="gallery-heading"
                className="mt-2 font-serif text-2xl font-semibold text-ink sm:text-3xl"
              >
                門店照片
              </h2>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                {galleryImages.map((image) => (
                  <GalleryImage key={image.id} image={image} />
                ))}
              </div>
            </section>
          ) : null}
        </div>

        <aside className="space-y-8">
          <section
            aria-labelledby="hours-heading"
            className="border border-line bg-cream p-5 sm:p-6"
          >
            <p className="text-[11px] font-medium tracking-[0.24em] text-rust uppercase">
              Opening hours
            </p>
            <h2 id="hours-heading" className="mt-2 font-serif text-2xl font-semibold text-ink">
              營業時間
            </h2>

            {bookstore.openingHours.length > 0 ? (
              <ul className="mt-5 divide-y divide-line text-sm">
                {bookstore.openingHours.map((rule) => {
                  const scope = locationName(rule.locationId);
                  const validity = formatHoursValidity(rule);
                  return (
                    <li key={rule.id} className="py-3 first:pt-0 last:pb-0">
                      <div className="flex items-baseline justify-between gap-4">
                        <span className="font-medium text-ink">{formatHoursSelector(rule)}</span>
                        <span
                          className={
                            rule.isClosed
                              ? 'text-ink-soft'
                              : rule.is24Hours
                                ? 'text-rust-dark'
                                : 'text-ink'
                          }
                        >
                          {formatHoursRange(rule)}
                        </span>
                      </div>
                      {scope || validity || rule.note ? (
                        <p className="mt-1 text-xs leading-relaxed text-ink-soft">
                          {[scope ? `門店：${scope}` : null, validity || null, rule.note || null]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-4 text-sm leading-relaxed text-ink-soft">
                尚未提供營業時間。前往前建議先向書店查詢，或透過 GitHub 提交更正。
              </p>
            )}
            <p className="mt-5 border-t border-line pt-4 text-xs leading-relaxed text-ink-soft">
              特別日期安排以當日公告為準；如資料有誤，歡迎透過 GitHub 提交更正。
            </p>
          </section>

          <section className="border border-line bg-ink p-6 text-paper">
            <p className="text-[11px] font-medium tracking-[0.24em] text-paper/60 uppercase">
              Community
            </p>
            <h2 className="mt-2 font-serif text-2xl font-semibold">發現資料有誤？</h2>
            <p className="mt-3 text-sm leading-relaxed text-paper/75">
              營業時間變了、地址搬了，或資料需要更正？請透過 GitHub Issue Form
              提交更新；維護者會人工核對來源，通過後才以 Pull Request 更新正式資料，不會直接改寫。
            </p>
            <a
              href={githubUpdateUrl(bookstore)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-5 inline-flex items-center gap-2 border border-paper/35 px-4 py-2.5 text-sm font-medium text-paper transition-colors hover:border-paper hover:bg-paper hover:text-ink"
            >
              透過 GitHub 提交更正 <span aria-hidden="true">↗</span>
            </a>
            <p className="mt-3 text-xs leading-relaxed text-paper/55">
              不需要網站帳號；提交前請準備可查證的來源。
            </p>
          </section>

          <section className="border border-line bg-cream p-5 text-xs leading-relaxed text-ink-soft sm:p-6">
            <p className="font-serif text-base font-semibold text-ink">關於公開照片</p>
            <p className="mt-2">
              只有同時通過內容審核與版權確認的照片，才會出現在此頁。透過 Issue
              提交的圖片只屬待審核線索，不會自動公開，也不代表已獲授權。公開圖片檔案上限為{' '}
              {Math.round(IMAGE_LIMITS.maxBytes / (1024 * 1024))} MB，格式為 JPEG、PNG、WebP 或
              AVIF；圖片審核及上載流程將於後續階段提供。
            </p>
          </section>
        </aside>
      </div>

      <div className="mt-12 border-t border-line pt-6">
        <Link
          to="/bookstores"
          className="inline-flex items-center gap-2 text-sm font-medium text-ink hover:text-rust"
        >
          <span aria-hidden="true">←</span> 返回書店名錄
        </Link>
      </div>
    </div>
  );
}

export function BookstoreDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const { state, reload } = useBookstore(slug);

  if (state.status === 'loading') {
    return (
      <div className="mx-auto w-full max-w-4xl px-5 py-16 sm:px-8">
        <LoadingPanel label="正在查找書店資料…" />
      </div>
    );
  }

  if (state.status === 'unconfigured') {
    return (
      <div className="mx-auto w-full max-w-4xl px-5 py-16 sm:px-8">
        <ConfigNotice title="書店詳情頁尚未接上正式資料">
          <p>
            此頁需要 <code className="text-xs">VITE_SUPABASE_URL</code> 及{' '}
            <code className="text-xs">VITE_SUPABASE_ANON_KEY</code> 才能讀取已審核的書店記錄。
          </p>
        </ConfigNotice>
        <Link
          to="/bookstores"
          className="mt-6 inline-flex text-sm font-medium text-rust-dark hover:text-ink"
        >
          ← 返回書店名錄
        </Link>
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="mx-auto w-full max-w-4xl px-5 py-16 sm:px-8">
        <ErrorNotice title="未能讀取書店資料" message={state.message} onRetry={reload} />
        <Link
          to="/bookstores"
          className="mt-6 inline-flex text-sm font-medium text-rust-dark hover:text-ink"
        >
          ← 返回書店名錄
        </Link>
      </div>
    );
  }

  if (!state.data) {
    return (
      <div className="mx-auto w-full max-w-5xl px-5 py-20 text-center sm:px-8">
        <p className="text-[11px] font-medium tracking-[0.26em] text-rust uppercase">
          404 · Not found
        </p>
        <h1 className="mt-4 font-serif text-4xl font-semibold text-ink sm:text-5xl">
          書架上找不到這間書店
        </h1>
        <p className="mx-auto mt-4 max-w-lg text-sm leading-relaxed text-ink-soft">
          這個網址可能已經更改，或書店記錄從未存在。已結業的書店仍會保留於名錄中，不會被刪除。
        </p>
        <Link
          to="/bookstores"
          className="mt-7 inline-flex bg-ink px-5 py-2.5 text-sm font-medium text-paper hover:bg-rust-dark"
        >
          返回書店名錄
        </Link>
      </div>
    );
  }

  return <DetailContent bookstore={state.data} />;
}
