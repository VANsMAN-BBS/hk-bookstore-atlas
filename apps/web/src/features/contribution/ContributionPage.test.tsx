import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAuthValue, makeTestUser } from '@/test/auth';
import { makeBookstoreView } from '@/test/fixtures';
import { ContributionPage } from './ContributionPage';
import { useAuth } from '@/features/auth/AuthProvider';
import { fetchBookstores } from '@/services/bookstores';
import { fetchMyContributions, submitContribution } from '@/services/contributions';

vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: vi.fn(),
}));
vi.mock('@/services/bookstores', () => ({
  fetchBookstores: vi.fn(),
  fetchBookstoreBySlug: vi.fn(),
}));
vi.mock('@/services/contributions', () => ({
  submitContribution: vi.fn(),
  fetchMyContributions: vi.fn(),
}));

const mockedUseAuth = vi.mocked(useAuth);
const mockedFetchBookstores = vi.mocked(fetchBookstores);
const mockedSubmit = vi.mocked(submitContribution);
const mockedFetchMine = vi.mocked(fetchMyContributions);

const sample = makeBookstoreView();
const testUser = makeTestUser({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' });

function renderContribution(entry = `/contribute?type=REPORT_ERROR&bookstore=${sample.id}`) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/contribute" element={<ContributionPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedUseAuth.mockReturnValue(makeAuthValue({ user: testUser, configured: true }));
  mockedFetchBookstores.mockResolvedValue({ ok: true, data: [sample] });
  mockedFetchMine.mockResolvedValue({ ok: true, data: [] });
  mockedSubmit.mockResolvedValue({ ok: true, id: 'contrib-123', status: 'PENDING' });
});

describe('ContributionPage', () => {
  it('gates submission behind login and explains why', () => {
    mockedUseAuth.mockReturnValue(makeAuthValue({ user: null, configured: true }));
    renderContribution();
    expect(screen.getByRole('heading', { name: '讓下一間書店被看見' })).toBeInTheDocument();
    expect(screen.getByText('先登入，再一起補齊書店資料')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '登入後投稿' })).toHaveAttribute(
      'href',
      '/login?next=%2Fcontribute',
    );
    expect(mockedFetchMine).not.toHaveBeenCalled();
  });

  it('renders the authenticated skeleton with configuration notice and disabled submit when unconfigured', async () => {
    mockedUseAuth.mockReturnValue(makeAuthValue({ user: testUser, configured: false }));
    mockedFetchBookstores.mockResolvedValue({ ok: false, reason: 'not_configured' });
    renderContribution();
    expect(await screen.findByText('投稿服務尚未連接')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '送出待審核投稿' })).toBeDisabled();
    expect(await screen.findByText(/你尚未有投稿記錄/)).toBeInTheDocument();
  });

  it('submits a REPORT_ERROR contribution as the signed-in member and shows the pending receipt', async () => {
    const user = userEvent.setup();
    renderContribution();

    expect(await screen.findByRole('option', { name: '示例書店' })).toBeInTheDocument();
    const typeSelect = screen.getByLabelText('投稿類型');
    const bookstoreSelect = screen.getByLabelText('目標書店');
    expect(typeSelect).toHaveValue('REPORT_ERROR');
    expect(bookstoreSelect).toHaveValue(sample.id);

    await user.click(screen.getByRole('button', { name: '送出待審核投稿' }));

    await waitFor(() => {
      expect(mockedSubmit).toHaveBeenCalledTimes(1);
    });
    expect(mockedSubmit).toHaveBeenCalledWith({
      submittedBy: testUser.id,
      type: 'REPORT_ERROR',
      targetBookstoreId: sample.id,
      targetLocationId: null,
      payload: { message: '請描述你發現的錯誤，以及正確資料或參考來源。' },
    });
    expect(await screen.findByText('投稿已送出，等候審核')).toBeInTheDocument();
    expect(screen.getByText('編號 contrib-123')).toBeInTheDocument();
    expect(screen.getByText(/狀態：待審核/)).toBeInTheDocument();
    await waitFor(() => {
      expect(mockedFetchMine).toHaveBeenCalledTimes(2);
    });
    expect(mockedFetchMine).toHaveBeenCalledWith(testUser.id);
  });

  it('validates target selection and JSON before calling the service, and blocks ADD_IMAGE in Stage 1', async () => {
    const user = userEvent.setup();
    renderContribution('/contribute?type=REPORT_ERROR');
    expect(await screen.findByRole('option', { name: '示例書店' })).toBeInTheDocument();

    // No bookstore selected.
    await user.click(screen.getByRole('button', { name: '送出待審核投稿' }));
    expect(await screen.findByText('請選擇要更新或回報的書店。')).toBeInTheDocument();
    expect(mockedSubmit).not.toHaveBeenCalled();

    // Select a bookstore, then enter invalid JSON.
    await user.selectOptions(screen.getByLabelText('目標書店'), sample.id);
    const payload = screen.getByLabelText('提交內容（JSON 物件）');
    await user.clear(payload);
    await user.type(payload, 'not json');
    await user.click(screen.getByRole('button', { name: '送出待審核投稿' }));
    expect(await screen.findByText(/補充資料不是有效的 JSON/)).toBeInTheDocument();
    expect(mockedSubmit).not.toHaveBeenCalled();

    // Photo upload UI is intentionally deferred to Stage 2.
    await user.selectOptions(screen.getByLabelText('投稿類型'), 'ADD_IMAGE');
    expect(screen.getByText(/照片上載介面及審核工作台將於下一階段開放/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '送出待審核投稿' })).toBeDisabled();
  });
});
