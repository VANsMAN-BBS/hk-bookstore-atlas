import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GITHUB_REPOSITORY_URL } from '@hkb/shared';
import { makeBookstoreView } from '@/test/fixtures';
import { BookstoreDetailPage } from './BookstoreDetailPage';
import { githubUpdateUrl } from './githubUpdate';
import { fetchBookstoreBySlug } from '@/services/bookstores';

vi.mock('@/services/bookstores', () => ({
  fetchBookstores: vi.fn(),
  fetchBookstoreBySlug: vi.fn(),
}));

const mockedFetch = vi.mocked(fetchBookstoreBySlug);

function renderDetail() {
  return render(
    <MemoryRouter initialEntries={['/bookstores/sample-bookshop']}>
      <Routes>
        <Route path="/bookstores/:slug" element={<BookstoreDetailPage />} />
        <Route path="/bookstores" element={<div>directory probe</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockedFetch.mockReset();
});

describe('BookstoreDetailPage', () => {
  it('loads a bookstore skeleton with locations, formatted hours, categories and a GitHub correction link', async () => {
    const bookstore = makeBookstoreView();
    mockedFetch.mockResolvedValue({ ok: true, data: bookstore });
    renderDetail();

    expect(await screen.findByRole('heading', { level: 1, name: '示例書店' })).toBeInTheDocument();
    expect(mockedFetch).toHaveBeenCalledWith('sample-bookshop');
    expect(screen.getByText('Sample Bookshop')).toBeInTheDocument();
    expect(screen.getByText('共 2 個位置')).toBeInTheDocument();
    expect(screen.getByText('中環店')).toBeInTheDocument();
    expect(screen.getByText('沙田店')).toBeInTheDocument();
    expect(screen.getByText('香港中環示例街 1 號')).toBeInTheDocument();
    expect(screen.getAllByText('獨立書店').length).toBeGreaterThan(0);

    // Opening-hour presentation, including closed, 24h, cross-midnight and special date.
    expect(screen.getByText('星期一')).toBeInTheDocument();
    expect(screen.getByText('10:00–19:00')).toBeInTheDocument();
    expect(screen.getByText('星期二')).toBeInTheDocument();
    // Closed every Tuesday and closed on the special date.
    expect(screen.getAllByText('休息')).toHaveLength(2);
    expect(screen.getByText('24 小時營業')).toBeInTheDocument();
    expect(screen.getByText('22:00–02:00（翌日）')).toBeInTheDocument();
    expect(screen.getByText('2027-01-01（特別安排）')).toBeInTheDocument();
    expect(screen.getByText('公眾假期休息')).toBeInTheDocument();

    // Google Maps is not faked when no API key is configured.
    expect(screen.queryByTitle(/Google Maps 位置圖/)).not.toBeInTheDocument();
    expect(screen.getByText('按精確座標前往書店')).toBeInTheDocument();
    const mapLink = screen.getByRole('link', { name: /在 Google 地圖開啟位置/ });
    expect(mapLink).toHaveAttribute(
      'href',
      'https://www.google.com/maps/search/?api=1&query=22.2819%2C114.1582&query_place_id=ChIJ-sample-place-1',
    );
    expect(mapLink).toHaveAttribute('target', '_blank');
    expect(mapLink).toHaveAttribute('rel', 'noopener noreferrer');

    // Corrections are submitted through the GitHub Issue Form, never an in-app account form.
    const correctionLink = screen.getByRole('link', { name: /透過 GitHub 提交更正/ });
    expect(correctionLink).toHaveAttribute('target', '_blank');
    expect(correctionLink).toHaveAttribute('rel', 'noopener noreferrer');
    const href = correctionLink.getAttribute('href') ?? '';
    expect(
      href.startsWith(`${GITHUB_REPOSITORY_URL}/issues/new?template=update-bookstore.yml`),
    ).toBe(true);
    expect(href).toContain('bookstore_ref=sample-bookshop');
    expect(href).toContain('bookstore_name=');
    expect(screen.queryByRole('link', { name: /回報資料錯誤/ })).not.toBeInTheDocument();
    const allHrefs = screen.getAllByRole('link').map((link) => link.getAttribute('href') ?? '');
    expect(allHrefs.some((item) => /\/(login|register|contribute)\b/.test(item))).toBe(false);

    expect(screen.getByRole('link', { name: /返回書店名錄/ })).toHaveAttribute(
      'href',
      '/bookstores',
    );
  });

  it('builds a prefilled GitHub update-form URL with encoded parameters', () => {
    const url = new URL(
      githubUpdateUrl({ displayName: '示例書店 & Cafe', slug: 'sample-bookshop' }),
    );
    expect(url.origin).toBe('https://github.com');
    expect(url.searchParams.get('template')).toBe('update-bookstore.yml');
    expect(url.searchParams.get('title')).toBe('[更新書店] 示例書店 & Cafe');
    expect(url.searchParams.get('bookstore_name')).toBe('示例書店 & Cafe');
    expect(url.searchParams.get('bookstore_ref')).toBe('sample-bookshop');
  });

  it('shows a clear not-found state for an unknown slug', async () => {
    mockedFetch.mockResolvedValue({ ok: true, data: null });
    renderDetail();
    expect(
      await screen.findByRole('heading', { name: '書架上找不到這間書店' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: '示例書店' })).not.toBeInTheDocument();
  });

  it('shows retry and configuration states without fabricating data', async () => {
    mockedFetch.mockResolvedValueOnce({ ok: false, reason: 'not_configured' });
    const view = renderDetail();
    expect(await screen.findByText('書店詳情頁尚未接上正式資料')).toBeInTheDocument();
    view.unmount();

    mockedFetch.mockResolvedValueOnce({ ok: false, reason: 'error', message: 'boom' });
    renderDetail();
    expect(await screen.findByText('未能讀取書店資料')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '再試一次' })).toBeInTheDocument();
  });
});
