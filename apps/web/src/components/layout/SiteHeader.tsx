import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { GITHUB_SUBMISSION_URLS } from '@hkb/shared';
import { useI18n } from '@/lib/i18n';

function navClass({ isActive }: { isActive: boolean }): string {
  return [
    'relative py-1 text-sm tracking-wide transition-colors',
    isActive
      ? 'font-medium text-ink after:absolute after:inset-x-0 after:-bottom-1 after:h-px after:bg-rust'
      : 'text-ink-soft hover:text-ink',
  ].join(' ');
}

export function SiteHeader() {
  const { t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-paper/92 backdrop-blur-md">
      <div className="mx-auto flex h-[72px] w-full max-w-7xl items-center justify-between gap-4 px-5 sm:px-8 lg:px-10">
        <Link
          to="/"
          className="group flex items-center gap-3"
          aria-label={`${t('brand.name')} 首頁`}
        >
          <span
            aria-hidden="true"
            className="flex h-10 w-10 items-center justify-center border border-ink bg-ink font-serif text-lg text-paper transition-colors group-hover:bg-rust-dark"
          >
            書
          </span>
          <span className="leading-none">
            <span className="block font-serif text-[19px] font-semibold tracking-[0.08em] text-ink">
              {t('brand.name')}
            </span>
            <span className="mt-1 block text-[9px] font-medium tracking-[0.28em] text-ink-soft uppercase">
              {t('brand.latin')}
            </span>
          </span>
        </Link>

        <nav aria-label="主要導覽" className="hidden items-center gap-8 md:flex">
          <NavLink to="/" end className={navClass}>
            {t('nav.home')}
          </NavLink>
          <NavLink to="/bookstores" className={navClass}>
            {t('nav.directory')}
          </NavLink>
          <a
            href={GITHUB_SUBMISSION_URLS.chooser}
            target="_blank"
            rel="noopener noreferrer"
            className="relative py-1 text-sm tracking-wide text-ink-soft transition-colors hover:text-ink"
          >
            {t('nav.submit')} <span aria-hidden="true">↗</span>
          </a>
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          <a
            href={GITHUB_SUBMISSION_URLS.newBookstore}
            target="_blank"
            rel="noopener noreferrer"
            className="border border-ink bg-ink px-4 py-1.5 text-sm font-medium text-paper transition-colors hover:border-rust-dark hover:bg-rust-dark"
          >
            {t('common.submitOnGithub')}
          </a>
        </div>

        <button
          type="button"
          className="flex h-10 w-10 flex-col items-center justify-center gap-[5px] border border-line text-ink md:hidden"
          aria-expanded={menuOpen}
          aria-controls="mobile-navigation"
          aria-label={menuOpen ? t('nav.menuClose') : t('nav.menuOpen')}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span
            aria-hidden="true"
            className={`block h-px w-5 bg-current transition-transform ${menuOpen ? 'translate-y-[6px] rotate-45' : ''}`}
          />
          <span
            aria-hidden="true"
            className={`block h-px w-5 bg-current transition-opacity ${menuOpen ? 'opacity-0' : ''}`}
          />
          <span
            aria-hidden="true"
            className={`block h-px w-5 bg-current transition-transform ${menuOpen ? '-translate-y-[6px] -rotate-45' : ''}`}
          />
        </button>
      </div>

      {menuOpen ? (
        <nav
          id="mobile-navigation"
          aria-label="流動導覽"
          className="border-t border-line bg-paper px-5 py-5 md:hidden"
        >
          <div className="flex flex-col gap-1">
            <NavLink to="/" end className="py-2.5 font-serif text-lg text-ink">
              {t('nav.home')}
            </NavLink>
            <NavLink to="/bookstores" className="py-2.5 font-serif text-lg text-ink">
              {t('nav.directory')}
            </NavLink>
            <a
              href={GITHUB_SUBMISSION_URLS.chooser}
              target="_blank"
              rel="noopener noreferrer"
              className="py-2.5 font-serif text-lg text-ink"
            >
              {t('nav.submit')} <span aria-hidden="true">↗</span>
            </a>
          </div>
          <div className="mt-4 flex flex-col gap-3 border-t border-line pt-4">
            <a
              href={GITHUB_SUBMISSION_URLS.newBookstore}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full border border-ink bg-ink px-4 py-2.5 text-center text-sm font-medium text-paper"
            >
              {t('common.submitOnGithub')}
            </a>
            <p className="text-xs leading-relaxed text-ink-soft">
              不需要網站帳號；提交經 GitHub Issue Forms、自動預檢、人工審核及 Pull Request
              合併後，才會進入正式資料。
            </p>
          </div>
        </nav>
      ) : null}
    </header>
  );
}
