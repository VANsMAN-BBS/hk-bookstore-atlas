import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { GITHUB_SUBMISSION_URLS } from '@hkb/shared';
import { AppShell } from './AppShell';

function renderShell(entry = '/') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<div>home page content</div>} />
          <Route path="bookstores" element={<div>directory page content</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('SiteHeader / AppShell navigation', () => {
  it('renders brand, public navigation and GitHub submission links without any login/account controls', () => {
    renderShell();
    expect(screen.getByRole('link', { name: '香港書店圖譜 首頁' })).toHaveAttribute('href', '/');
    expect(screen.getAllByRole('link', { name: '書店名錄' }).length).toBeGreaterThan(0);

    const submitLinks = screen.getAllByRole('link', { name: /提交書店資料/ });
    expect(submitLinks[0]).toHaveAttribute('href', GITHUB_SUBMISSION_URLS.chooser);
    expect(submitLinks[0]).toHaveAttribute('target', '_blank');
    expect(submitLinks[0]).toHaveAttribute('rel', 'noopener noreferrer');

    const submitCtas = screen.getAllByRole('link', { name: /透過 GitHub 提交書店資料/ });
    expect(submitCtas[0]).toHaveAttribute('href', GITHUB_SUBMISSION_URLS.newBookstore);
    expect(submitCtas[0]).toHaveAttribute('target', '_blank');

    // Account and on-site submission entries are gone (Stage 2 product change).
    expect(screen.queryByRole('link', { name: /登入|註冊|社區投稿/ })).not.toBeInTheDocument();
    const hrefs = screen.getAllByRole('link').map((link) => link.getAttribute('href') ?? '');
    expect(hrefs.some((href) => /\/(login|register|contribute)\b/.test(href))).toBe(false);

    expect(screen.getByText('home page content')).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content');
  });

  it('toggles the mobile menu, navigates through it and closes it on route change', async () => {
    const user = userEvent.setup();
    renderShell();

    const toggle = screen.getByRole('button', { name: '開啟選單' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('navigation', { name: '流動導覽' })).not.toBeInTheDocument();

    await user.click(toggle);
    expect(screen.getByRole('button', { name: '關閉選單' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    const mobileNav = screen.getByRole('navigation', { name: '流動導覽' });
    expect(within(mobileNav).getByRole('link', { name: /^提交書店資料/ })).toHaveAttribute(
      'href',
      GITHUB_SUBMISSION_URLS.chooser,
    );
    await user.click(within(mobileNav).getByRole('link', { name: '書店名錄' }));

    expect(await screen.findByText('directory page content')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: '流動導覽' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '開啟選單' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('renders footer data-policy statements, GitHub submission links and a skip link', () => {
    renderShell();
    expect(screen.getByRole('link', { name: '跳至主要內容' })).toHaveAttribute(
      'href',
      '#main-content',
    );
    expect(
      screen.getByText(/公眾透過 GitHub Issue Forms 提交新書店與更正，不需要網站帳號/),
    ).toBeInTheDocument();
    expect(screen.getByText(/未審核的圖片不會成為正式公開圖片/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /提交新書店（GitHub）/ })).toHaveAttribute(
      'href',
      GITHUB_SUBMISSION_URLS.newBookstore,
    );
    expect(screen.getByRole('link', { name: /更正書店資料（GitHub）/ })).toHaveAttribute(
      'href',
      GITHUB_SUBMISSION_URLS.updateBookstore,
    );
  });
});
