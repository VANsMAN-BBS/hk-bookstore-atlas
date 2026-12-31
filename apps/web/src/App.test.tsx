import { MemoryRouter } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AppRoutes } from './App';

describe('Stage 2 removal of account and on-site submission routes', () => {
  it.each(['/login', '/register', '/contribute', '/contribute?type=REPORT_ERROR'])(
    'renders the public 404 page for %s without any auth or submission form',
    async (path) => {
      render(
        <MemoryRouter initialEntries={[path]}>
          <AppRoutes />
        </MemoryRouter>,
      );
      expect(
        await screen.findByRole('heading', { level: 1, name: '這一頁，不在書架上。' }),
      ).toBeInTheDocument();
      // No login/registration/submission inputs or buttons exist on the page.
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /登入|註冊|送出|建立帳戶/ }),
      ).not.toBeInTheDocument();
      expect(screen.getAllByRole('link', { name: /提交書店資料/ }).length).toBeGreaterThan(0);
    },
  );
});
