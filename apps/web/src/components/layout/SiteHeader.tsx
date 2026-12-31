import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthProvider';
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
  const { user, loading, configured, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  const displayName =
    (user?.user_metadata as { display_name?: string } | undefined)?.display_name ||
    user?.email?.split('@')[0] ||
    t('nav.account');

  const handleSignOut = async () => {
    await signOut();
    setMenuOpen(false);
    navigate('/');
  };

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
          <NavLink to="/contribute" className={navClass}>
            {t('nav.contribute')}
          </NavLink>
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          {loading ? (
            <span className="text-xs text-ink-soft" aria-live="polite">
              …
            </span>
          ) : user ? (
            <>
              <span
                className="max-w-[150px] truncate text-sm text-ink-soft"
                title={user.email ?? ''}
              >
                {displayName}
              </span>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="border border-line px-3.5 py-1.5 text-sm text-ink transition-colors hover:border-ink"
              >
                {t('nav.logout')}
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="px-2 py-1.5 text-sm text-ink-soft transition-colors hover:text-ink"
              >
                {t('nav.login')}
              </Link>
              <Link
                to="/register"
                className="border border-ink bg-ink px-4 py-1.5 text-sm font-medium text-paper transition-colors hover:border-rust-dark hover:bg-rust-dark"
              >
                {t('nav.register')}
              </Link>
            </>
          )}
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
            <NavLink to="/contribute" className="py-2.5 font-serif text-lg text-ink">
              {t('nav.contribute')}
            </NavLink>
          </div>
          <div className="mt-4 flex flex-col gap-3 border-t border-line pt-4">
            {loading ? null : user ? (
              <>
                <p className="text-sm text-ink-soft" aria-live="polite">
                  {t('nav.account')}：{displayName}
                </p>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="w-full border border-ink px-4 py-2.5 text-sm font-medium text-ink"
                >
                  {t('nav.logout')}
                </button>
              </>
            ) : (
              <>
                {!configured ? (
                  <p className="text-xs leading-relaxed text-ink-soft">
                    帳戶功能需要設定 Supabase 環境變數。
                  </p>
                ) : null}
                <div className="grid grid-cols-2 gap-3">
                  <Link
                    to="/login"
                    className="border border-line px-4 py-2.5 text-center text-sm text-ink"
                  >
                    {t('nav.login')}
                  </Link>
                  <Link
                    to="/register"
                    className="border border-ink bg-ink px-4 py-2.5 text-center text-sm font-medium text-paper"
                  >
                    {t('nav.register')}
                  </Link>
                </div>
              </>
            )}
          </div>
        </nav>
      ) : null}
    </header>
  );
}
