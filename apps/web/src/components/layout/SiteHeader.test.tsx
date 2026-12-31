import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAuthValue, makeTestUser } from '@/test/auth';
import { AppShell } from './AppShell';
import { useAuth } from '@/features/auth/AuthProvider';

vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: vi.fn(),
}));

const mockedUseAuth = vi.mocked(useAuth);

function renderShell(entry = '/') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<div>home page content</div>} />
          <Route path="bookstores" element={<div>directory page content</div>} />
          <Route path="contribute" element={<div>contribute page content</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockedUseAuth.mockReturnValue(makeAuthValue());
});

describe('SiteHeader / AppShell navigation', () => {
  it('renders brand, primary links and guest auth actions', () => {
    renderShell();
    expect(screen.getByRole('link', { name: '香港書店圖譜 首頁' })).toHaveAttribute('href', '/');
    expect(screen.getAllByRole('link', { name: '書店名錄' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: '社區投稿' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: '登入' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: '註冊' }).length).toBeGreaterThan(0);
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
    await user.click(within(mobileNav).getByRole('link', { name: '書店名錄' }));

    expect(await screen.findByText('directory page content')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: '流動導覽' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '開啟選單' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('shows the signed-in member and signs out back to home', async () => {
    const user = userEvent.setup();
    const signOut = vi.fn(async () => undefined);
    mockedUseAuth.mockReturnValue(
      makeAuthValue({ user: makeTestUser({ displayName: '陳同學' }), signOut }),
    );
    renderShell('/bookstores');

    expect(screen.getByText('directory page content')).toBeInTheDocument();
    expect(screen.getByText('陳同學')).toBeInTheDocument();
    const logoutButtons = screen.getAllByRole('button', { name: '登出' });
    expect(logoutButtons.length).toBeGreaterThan(0);

    await user.click(logoutButtons[0]!);
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('home page content')).toBeInTheDocument();
  });

  it('renders footer data-policy statements and a skip link', () => {
    renderShell();
    expect(screen.getByRole('link', { name: '跳至主要內容' })).toHaveAttribute(
      'href',
      '#main-content',
    );
    expect(screen.getByText(/社區提交一律審核，不直接改寫正式資料/)).toBeInTheDocument();
    expect(screen.getByText(/圖片須經審核及版權確認方可公開/)).toBeInTheDocument();
  });
});
