import { Link } from 'react-router-dom';
import { GITHUB_REPOSITORY_URL, GITHUB_SUBMISSION_URLS } from '@hkb/shared';
import { useI18n } from '@/lib/i18n';

export function SiteFooter() {
  const { t } = useI18n();
  return (
    <footer className="mt-20 border-t border-line bg-paper-deep/60">
      <div className="mx-auto grid w-full max-w-7xl gap-10 px-5 py-12 sm:px-8 md:grid-cols-[1.4fr_1fr_1fr] lg:px-10">
        <div>
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center border border-ink bg-ink font-serif text-base text-paper"
            >
              書
            </span>
            <div>
              <p className="font-serif text-lg font-semibold tracking-[0.08em] text-ink">
                {t('brand.name')}
              </p>
              <p className="mt-0.5 text-[9px] tracking-[0.28em] text-ink-soft uppercase">
                {t('brand.latin')}
              </p>
            </div>
          </div>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-ink-soft">
            {t('footer.statement')}
          </p>
        </div>

        <div>
          <p className="text-[11px] font-medium tracking-[0.2em] text-ink-soft uppercase">
            Explore
          </p>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li>
              <Link to="/bookstores" className="text-ink transition-colors hover:text-rust">
                {t('footer.directory')}
              </Link>
            </li>
            <li>
              <a
                href={GITHUB_SUBMISSION_URLS.newBookstore}
                target="_blank"
                rel="noopener noreferrer"
                className="text-ink transition-colors hover:text-rust"
              >
                {t('footer.submitNew')} ↗
              </a>
            </li>
            <li>
              <a
                href={GITHUB_SUBMISSION_URLS.updateBookstore}
                target="_blank"
                rel="noopener noreferrer"
                className="text-ink transition-colors hover:text-rust"
              >
                {t('footer.submitUpdate')} ↗
              </a>
            </li>
            <li>
              <a
                href={GITHUB_REPOSITORY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-ink transition-colors hover:text-rust"
              >
                {t('footer.repository')} ↗
              </a>
            </li>
          </ul>
        </div>

        <div>
          <p className="text-[11px] font-medium tracking-[0.2em] text-ink-soft uppercase">
            Data principles
          </p>
          <ul className="mt-4 space-y-2.5 text-sm leading-relaxed text-ink-soft">
            <li>公眾透過 GitHub Issue Forms 提交新書店與更正，不需要網站帳號</li>
            <li>自動預檢只檢查格式；人工審核通過後才由 Pull Request 合併入正式 JSON</li>
            <li>正式資料版本存於 GitHub；網站從 Supabase 讀取已公開的資料</li>
            <li>未審核的圖片不會成為正式公開圖片，亦不代表已獲授權</li>
          </ul>
        </div>
      </div>
      <div className="border-t border-line/80">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-2 px-5 py-5 text-xs text-ink-soft sm:flex-row sm:items-center sm:justify-between sm:px-8 lg:px-10">
          <p>
            © {new Date().getFullYear()} HK Bookstore Atlas · {t('footer.rights')}
          </p>
          <p>以香港為起點，記錄每一間仍在亮燈的書店。</p>
        </div>
      </div>
    </footer>
  );
}
