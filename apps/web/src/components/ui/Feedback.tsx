import type { ReactNode } from 'react';
import { GITHUB_SUBMISSION_URLS } from '@hkb/shared';

export function LoadingPanel({ label = '正在整理書架…' }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center gap-4 border border-dashed border-line bg-cream/60 px-6 py-16 text-center"
    >
      <span
        aria-hidden="true"
        className="block h-8 w-8 animate-spin rounded-full border-2 border-line border-t-rust motion-reduce:animate-none"
      />
      <p className="text-sm tracking-wide text-ink-soft">{label}</p>
    </div>
  );
}

export function ErrorNotice({
  title = '暫時未能載入資料',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div role="alert" className="border-l-2 border-rust bg-[#f6e8e1] px-5 py-4 text-sm text-ink">
      <p className="font-semibold">{title}</p>
      <p className="mt-1 break-words text-ink-soft">{message}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 inline-flex items-center border-b border-rust pb-0.5 font-medium text-rust-dark hover:text-ink"
        >
          再試一次
        </button>
      ) : null}
    </div>
  );
}

export function ConfigNotice({
  title = '尚未連接 Supabase',
  children,
}: {
  title?: string;
  children?: ReactNode;
}) {
  return (
    <div className="border border-line bg-cream px-5 py-5 text-sm leading-relaxed text-ink-soft sm:px-6">
      <p className="font-serif text-lg font-semibold text-ink">{title}</p>
      <div className="mt-2 space-y-2">
        {children ?? (
          <p>
            請在 <code className="rounded bg-paper-deep px-1.5 py-0.5 text-xs">.env.local</code>{' '}
            設定 <code className="text-xs">VITE_SUPABASE_URL</code> 與{' '}
            <code className="text-xs">VITE_SUPABASE_ANON_KEY</code>
            ，然後重新啟動開發伺服器。此頁不會以假資料代替正式資料庫。
          </p>
        )}
      </div>
    </div>
  );
}

export function EmptyState({
  eyebrow = '暫時空白',
  title,
  description,
  actionLabel = '透過 GitHub 提交新書店',
  actionTo = GITHUB_SUBMISSION_URLS.newBookstore,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  actionLabel?: string;
  actionTo?: string;
}) {
  const external = /^https?:\/\//i.test(actionTo);
  return (
    <div className="border border-dashed border-line bg-cream/70 px-6 py-12 text-center sm:px-10">
      <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-rust">{eyebrow}</p>
      <h2 className="mt-3 font-serif text-2xl font-semibold text-ink sm:text-3xl">{title}</h2>
      <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-ink-soft">{description}</p>
      <a
        href={actionTo}
        {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
        className="mt-6 inline-flex items-center border-b border-ink pb-0.5 text-sm font-medium text-ink transition-colors hover:border-rust hover:text-rust"
      >
        {actionLabel} →
      </a>
    </div>
  );
}

export function PageIntro({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="border-b border-line pb-8 sm:pb-10">
      <p className="text-[11px] font-medium uppercase tracking-[0.26em] text-rust">{eyebrow}</p>
      <h1 className="mt-3 max-w-4xl font-serif text-3xl leading-tight font-semibold tracking-tight text-ink sm:text-5xl">
        {title}
      </h1>
      {children ? (
        <div className="mt-4 max-w-2xl text-sm leading-relaxed text-ink-soft sm:text-base">
          {children}
        </div>
      ) : null}
    </header>
  );
}
