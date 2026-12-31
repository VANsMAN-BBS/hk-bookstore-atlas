import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAuthValue } from '@/test/auth';
import { RegisterPage } from './RegisterPage';
import { useAuth } from './AuthProvider';

vi.mock('./AuthProvider', () => ({
  useAuth: vi.fn(),
}));

const mockedUseAuth = vi.mocked(useAuth);

function renderRegister(entry = '/register') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/contribute" element={<div>contribute probe</div>} />
        <Route path="/" element={<div>home probe</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockedUseAuth.mockReturnValue(makeAuthValue());
});

describe('RegisterPage', () => {
  it('validates required fields, email format, password strength and confirmation before signUp', async () => {
    const user = userEvent.setup();
    const signUp = vi.fn(async () => ({ error: null, needsEmailConfirmation: false }));
    mockedUseAuth.mockReturnValue(makeAuthValue({ signUp }));
    renderRegister();

    await user.click(screen.getByRole('button', { name: '建立帳戶' }));
    expect(await screen.findByText('請輸入顯示名稱。')).toBeInTheDocument();
    expect(screen.getByText('請輸入電郵地址。')).toBeInTheDocument();
    expect(screen.getByText('請輸入密碼。')).toBeInTheDocument();
    expect(screen.getByText('請再次輸入密碼。')).toBeInTheDocument();
    expect(signUp).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('顯示名稱'), '香港讀者');
    await user.type(screen.getByLabelText('電郵地址'), 'bad-email');
    await user.type(screen.getByLabelText('密碼'), 'short');
    await user.type(screen.getByLabelText('確認密碼'), 'different');
    await user.click(screen.getByRole('button', { name: '建立帳戶' }));

    expect(await screen.findByText(/電郵地址格式不正確/)).toBeInTheDocument();
    expect(screen.getByText('密碼至少需要 8 個字元。')).toBeInTheDocument();
    expect(screen.getByText('兩次輸入的密碼不一致。')).toBeInTheDocument();
    expect(signUp).not.toHaveBeenCalled();
  });

  it('creates an account with valid values and follows a safe next path', async () => {
    const user = userEvent.setup();
    const signUp = vi.fn(async () => ({ error: null, needsEmailConfirmation: false }));
    mockedUseAuth.mockReturnValue(makeAuthValue({ signUp }));
    renderRegister('/register?next=%2Fcontribute');

    await user.type(screen.getByLabelText('顯示名稱'), '香港讀者');
    await user.type(screen.getByLabelText('電郵地址'), 'reader@example.test');
    await user.type(screen.getByLabelText('密碼'), 'reader2026');
    await user.type(screen.getByLabelText('確認密碼'), 'reader2026');
    await user.click(screen.getByRole('button', { name: '建立帳戶' }));

    expect(await screen.findByText('contribute probe')).toBeInTheDocument();
    expect(signUp).toHaveBeenCalledWith('reader@example.test', 'reader2026', '香港讀者');
  });

  it('shows an email-confirmation panel when Supabase requires confirmation', async () => {
    const user = userEvent.setup();
    const signUp = vi.fn(async () => ({ error: null, needsEmailConfirmation: true }));
    mockedUseAuth.mockReturnValue(makeAuthValue({ signUp }));
    renderRegister('/register?next=%2Fcontribute');

    await user.type(screen.getByLabelText('顯示名稱'), '香港讀者');
    await user.type(screen.getByLabelText('電郵地址'), 'reader@example.test');
    await user.type(screen.getByLabelText('密碼'), 'reader2026');
    await user.type(screen.getByLabelText('確認密碼'), 'reader2026');
    await user.click(screen.getByRole('button', { name: '建立帳戶' }));

    expect(await screen.findByRole('heading', { name: '請檢查你的電郵' })).toBeInTheDocument();
    expect(screen.getByText('reader@example.test')).toBeInTheDocument();
    expect(screen.queryByText('contribute probe')).not.toBeInTheDocument();
  });

  it('surfaces server-side registration errors without navigating', async () => {
    const user = userEvent.setup();
    const signUp = vi.fn(async () => ({ error: '此電郵已經註冊，請直接登入。' }));
    mockedUseAuth.mockReturnValue(makeAuthValue({ signUp }));
    renderRegister();

    await user.type(screen.getByLabelText('顯示名稱'), '香港讀者');
    await user.type(screen.getByLabelText('電郵地址'), 'reader@example.test');
    await user.type(screen.getByLabelText('密碼'), 'reader2026');
    await user.type(screen.getByLabelText('確認密碼'), 'reader2026');
    await user.click(screen.getByRole('button', { name: '建立帳戶' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('此電郵已經註冊，請直接登入。');
    expect(screen.queryByText('home probe')).not.toBeInTheDocument();
  });
});
