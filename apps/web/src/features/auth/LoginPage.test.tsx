import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAuthValue, makeTestUser } from '@/test/auth';
import { LoginPage } from './LoginPage';
import { useAuth } from './AuthProvider';

vi.mock('./AuthProvider', () => ({
  useAuth: vi.fn(),
}));

const mockedUseAuth = vi.mocked(useAuth);

function renderLogin(entry = '/login') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/contribute" element={<div>contribute probe</div>} />
        <Route path="/" element={<div>home probe</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockedUseAuth.mockReturnValue(makeAuthValue());
});

describe('LoginPage', () => {
  it('renders the login form and validates empty/invalid fields before calling signIn', async () => {
    const user = userEvent.setup();
    const signIn = vi.fn(async () => ({ error: null }));
    mockedUseAuth.mockReturnValue(makeAuthValue({ signIn }));
    renderLogin();

    expect(screen.getByRole('heading', { name: '歡迎回來' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '登入' }));

    expect(await screen.findByText('請輸入電郵地址。')).toBeInTheDocument();
    expect(screen.getByText('請輸入密碼。')).toBeInTheDocument();
    expect(screen.getByLabelText('電郵地址')).toHaveAttribute('aria-invalid', 'true');
    expect(signIn).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('電郵地址'), 'not-an-email');
    await user.type(screen.getByLabelText('密碼'), 'secret-1');
    await user.click(screen.getByRole('button', { name: '登入' }));

    expect(await screen.findByText(/電郵地址格式不正確/)).toBeInTheDocument();
    expect(screen.queryByText('請輸入密碼。')).not.toBeInTheDocument();
    expect(signIn).not.toHaveBeenCalled();
  });

  it('signs in with valid credentials and follows a safe next path', async () => {
    const user = userEvent.setup();
    const signIn = vi.fn(async () => ({ error: null }));
    mockedUseAuth.mockReturnValue(makeAuthValue({ signIn }));
    renderLogin('/login?next=%2Fcontribute');

    await user.type(screen.getByLabelText('電郵地址'), 'reader@example.test');
    await user.type(screen.getByLabelText('密碼'), 'reader2026');
    await user.click(screen.getByRole('button', { name: '登入' }));

    expect(await screen.findByText('contribute probe')).toBeInTheDocument();
    expect(signIn).toHaveBeenCalledWith('reader@example.test', 'reader2026');
  });

  it('shows an honest authentication error and stays on the page', async () => {
    const user = userEvent.setup();
    const signIn = vi.fn(async () => ({ error: '電郵或密碼不正確。' }));
    mockedUseAuth.mockReturnValue(makeAuthValue({ signIn }));
    renderLogin('/login?next=https%3A%2F%2Fevil.example');

    await user.type(screen.getByLabelText('電郵地址'), 'reader@example.test');
    await user.type(screen.getByLabelText('密碼'), 'wrong-password');
    await user.click(screen.getByRole('button', { name: '登入' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('電郵或密碼不正確。');
    expect(screen.queryByText('contribute probe')).not.toBeInTheDocument();
    expect(screen.queryByText('home probe')).not.toBeInTheDocument();
  });

  it('shows the configuration notice when Supabase env vars are absent', () => {
    mockedUseAuth.mockReturnValue(makeAuthValue({ configured: false }));
    renderLogin();
    expect(screen.getByText('認證服務尚未設定')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '登入' })).toBeInTheDocument();
  });

  it('shows an already-signed-in panel instead of the form for authenticated users', () => {
    mockedUseAuth.mockReturnValue(makeAuthValue({ user: makeTestUser() }));
    renderLogin();
    expect(screen.getByRole('heading', { name: '你已經登入' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '登入' })).not.toBeInTheDocument();
  });
});
