import { MemoryRouter } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GITHUB_SUBMISSION_URLS } from '@hkb/shared';
import { makeBookstoreView, makeSecondBookstoreView } from '@/test/fixtures';
import { HomePage } from './HomePage';
import { fetchBookstores } from '@/services/bookstores';

vi.mock('@/features/map/AtlasMap', () => ({
  AtlasMap: ({ bookstores }: { bookstores: Array<{ slug: string }> }) => (
    <div data-testid="atlas-map">markers:{bookstores.length}</div>
  ),
}));

vi.mock('@/services/bookstores', () => ({
  fetchBookstores: vi.fn(),
  fetchBookstoreBySlug: vi.fn(),
}));

const mockedFetchBookstores = vi.mocked(fetchBookstores);

function renderHome() {
  return render(
    <MemoryRouter>
      <HomePage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockedFetchBookstores.mockReset();
});

describe('HomePage', () => {
  it('renders the editorial hero and explains when Supabase is not configured, without fake markers', async () => {
    mockedFetchBookstores.mockResolvedValue({ ok: false, reason: 'not_configured' });
    renderHome();

    expect(
      screen.getByRole('heading', { level: 1, name: /在城市裏，\s*尋找一間\s*書店。/ }),
    ).toBeInTheDocument();
    expect(screen.getByText(/社區協作 · 香港實體書店名錄/)).toBeInTheDocument();
    expect(await screen.findByText('地圖尚未接上正式資料')).toBeInTheDocument();
    expect(screen.getByTestId('atlas-map')).toHaveTextContent('markers:0');
    expect(screen.queryByText(/已收錄 \d+ 間書店/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /瀏覽書店名錄/ })).toHaveAttribute(
      'href',
      '/bookstores',
    );

    // Community submission happens on GitHub, not through an in-app account.
    const githubLinks = screen.getAllByRole('link', { name: /透過 GitHub 提交書店/ });
    expect(
      githubLinks.some((link) => link.getAttribute('href') === GITHUB_SUBMISSION_URLS.chooser),
    ).toBe(true);
    expect(
      githubLinks.some((link) => link.getAttribute('href') === GITHUB_SUBMISSION_URLS.newBookstore),
    ).toBe(true);
    const hrefs = screen.getAllByRole('link').map((link) => link.getAttribute('href') ?? '');
    expect(hrefs.some((href) => /\/(login|register|contribute)\b/.test(href))).toBe(false);
  });

  it('shows real public bookstores in the map/list panel and category links once loaded', async () => {
    mockedFetchBookstores.mockResolvedValue({
      ok: true,
      data: [makeBookstoreView(), makeSecondBookstoreView()],
    });
    renderHome();

    expect(await screen.findByText('已收錄 2 間書店')).toBeInTheDocument();
    expect(screen.getByTestId('atlas-map')).toHaveTextContent('markers:2');
    expect(screen.getAllByRole('link', { name: /示例書店/ })[0]).toHaveAttribute(
      'href',
      '/bookstores/sample-bookshop',
    );
    expect(screen.getByRole('link', { name: /第二書店/ })).toHaveAttribute(
      'href',
      '/bookstores/second-bookshop',
    );
    expect(screen.getByRole('link', { name: /^獨立書店/ })).toHaveAttribute(
      'href',
      '/bookstores?category=INDEPENDENT',
    );
    expect(screen.getByText('如何運作 · How it works')).toBeInTheDocument();
    expect(screen.getByText('GitHub 提交')).toBeInTheDocument();
    expect(screen.getByText('自動預檢與人工審核')).toBeInTheDocument();
    expect(screen.getByText('PR 合併與版本化')).toBeInTheDocument();
  });

  it('points the empty live catalogue at the GitHub new-bookstore Issue Form', async () => {
    mockedFetchBookstores.mockResolvedValue({ ok: true, data: [] });
    renderHome();

    expect(await screen.findByText('正式資料庫尚未收錄書店')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /透過 GitHub 提交第一間書店/ });
    expect(link).toHaveAttribute('href', GITHUB_SUBMISSION_URLS.newBookstore);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    const ctaLinks = screen.getAllByRole('link', { name: /透過 GitHub 提交書店資料/ });
    expect(
      ctaLinks.some((item) => item.getAttribute('href') === GITHUB_SUBMISSION_URLS.newBookstore),
    ).toBe(true);
  });

  it('shows an error with retry when the data request fails', async () => {
    mockedFetchBookstores.mockResolvedValue({
      ok: false,
      reason: 'error',
      message: 'network unavailable',
    });
    renderHome();
    expect(await screen.findByText('未能讀取書店資料')).toBeInTheDocument();
    expect(screen.getByText('network unavailable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '再試一次' })).toBeInTheDocument();
    expect(screen.getByTestId('atlas-map')).toHaveTextContent('markers:0');
  });
});
