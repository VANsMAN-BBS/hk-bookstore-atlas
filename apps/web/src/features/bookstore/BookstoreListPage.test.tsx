import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GITHUB_SUBMISSION_URLS } from '@hkb/shared';
import { makeBookstoreView, makeSecondBookstoreView } from '@/test/fixtures';
import { BookstoreListPage } from './BookstoreListPage';
import { fetchBookstores } from '@/services/bookstores';

vi.mock('@/services/bookstores', () => ({
  fetchBookstores: vi.fn(),
  fetchBookstoreBySlug: vi.fn(),
}));

const mockedFetchBookstores = vi.mocked(fetchBookstores);

function renderList(entry = '/bookstores') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/bookstores" element={<BookstoreListPage />} />
        <Route path="/bookstores/:slug" element={<div>detail probe</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockedFetchBookstores.mockReset();
});

describe('BookstoreListPage', () => {
  it('loads and renders public bookstore cards with count, working links and a GitHub correction link', async () => {
    mockedFetchBookstores.mockResolvedValue({
      ok: true,
      data: [makeBookstoreView(), makeSecondBookstoreView()],
    });
    renderList();

    expect(screen.getByRole('heading', { name: '香港的書店，按圖可尋' })).toBeInTheDocument();
    expect(await screen.findByText('共 2 間已收錄書店')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '示例書店' })).toHaveAttribute(
      'href',
      '/bookstores/sample-bookshop',
    );
    expect(screen.getByRole('link', { name: '第二書店' })).toHaveAttribute(
      'href',
      '/bookstores/second-bookshop',
    );
    expect(screen.getByText('香港中環示例街 1 號')).toBeInTheDocument();
    const submitLink = screen.getByRole('link', { name: /透過 GitHub 提交新書店或更正建議/ });
    expect(submitLink).toHaveAttribute('href', GITHUB_SUBMISSION_URLS.chooser);
    expect(submitLink).toHaveAttribute('target', '_blank');
  });

  it('applies URL category/search/district filters and clears them', async () => {
    const user = userEvent.setup();
    mockedFetchBookstores.mockResolvedValue({
      ok: true,
      data: [makeBookstoreView(), makeSecondBookstoreView()],
    });
    renderList('/bookstores?category=ART_DESIGN');

    expect(await screen.findByText('符合條件 1 間 · 共 2 間已收錄書店')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '第二書店' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '示例書店' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '清除條件' }));
    expect(await screen.findByText('共 2 間已收錄書店')).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('名稱、地區、地址、類別…'), '沙田');
    expect(await screen.findByText('符合條件 2 間 · 共 2 間已收錄書店')).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('名稱、地區、地址、類別…'), '不存在的關鍵字');
    expect(await screen.findByText('找不到符合條件的書店')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '清除所有條件' }));
    expect(await screen.findByText('共 2 間已收錄書店')).toBeInTheDocument();
  });

  it('shows honest empty and unconfigured states with GitHub submission entry points', async () => {
    mockedFetchBookstores.mockResolvedValue({ ok: true, data: [] });
    const first = renderList();
    expect(await screen.findByText('正式名錄仍然空白')).toBeInTheDocument();
    const submitLinks = screen.getAllByRole('link', { name: /透過 GitHub 提交新書店/ });
    const submit = submitLinks.find(
      (link) => link.getAttribute('href') === GITHUB_SUBMISSION_URLS.newBookstore,
    );
    expect(submit).toHaveAttribute('target', '_blank');
    first.unmount();

    mockedFetchBookstores.mockResolvedValue({ ok: false, reason: 'not_configured' });
    renderList();
    expect(await screen.findByText('名錄尚未接上正式資料')).toBeInTheDocument();
    expect(screen.queryByText('正式名錄仍然空白')).not.toBeInTheDocument();
  });
});
