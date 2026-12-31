import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ConfigNotice } from '@/components/ui/Feedback';
import { safeNextPath } from '@/lib/basePath';
import { useAuth } from './AuthProvider';
import {
  hasErrors,
  validateRegisterForm,
  type FieldErrors,
  type RegisterFormValues,
} from './validation';

const EMPTY_VALUES: RegisterFormValues = {
  displayName: '',
  email: '',
  password: '',
  confirmPassword: '',
};

export function RegisterPage() {
  const { user, loading, configured, signUp } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const next = safeNextPath(searchParams.get('next'), '/');
  const [values, setValues] = useState<RegisterFormValues>(EMPTY_VALUES);
  const [errors, setErrors] = useState<FieldErrors<RegisterFormValues>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);

  const updateField = (field: keyof RegisterFormValues, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const nextErrors = validateRegisterForm(values);
    setErrors(nextErrors);
    if (hasErrors(nextErrors)) {
      return;
    }
    setSubmitting(true);
    const result = await signUp(values.email, values.password, values.displayName);
    setSubmitting(false);
    if (result.error) {
      setFormError(result.error);
      return;
    }
    if (result.needsEmailConfirmation) {
      setPendingEmail(values.email.trim());
      return;
    }
    navigate(next, { replace: true });
  };

  if (pendingEmail) {
    return (
      <div className="mx-auto w-full max-w-lg px-5 py-16 sm:px-8">
        <div className="border border-line bg-cream p-8 text-center sm:p-10">
          <p className="text-[11px] font-medium tracking-[0.24em] text-rust uppercase">註冊成功</p>
          <h1 className="mt-3 font-serif text-3xl font-semibold text-ink">請檢查你的電郵</h1>
          <p className="mt-4 text-sm leading-relaxed text-ink-soft">
            我們已向 <span className="font-medium text-ink">{pendingEmail}</span>{' '}
            發出驗證連結。完成驗證後便可登入，提交書店資料及查看審核進度。
          </p>
          <Link
            to="/login"
            className="mt-6 inline-flex bg-ink px-5 py-2.5 text-sm font-medium text-paper hover:bg-rust-dark"
          >
            前往登入
          </Link>
        </div>
      </div>
    );
  }

  if (!loading && user) {
    return (
      <div className="mx-auto w-full max-w-lg px-5 py-16 sm:px-8">
        <div className="border border-line bg-cream p-8 text-center">
          <p className="text-[11px] font-medium tracking-[0.24em] text-rust uppercase">已登入</p>
          <h1 className="mt-3 font-serif text-3xl font-semibold text-ink">你已經有登入中的帳戶</h1>
          <p className="mt-3 text-sm text-ink-soft">
            無需重複註冊，可以直接前往社區投稿或登出後再建立新帳戶。
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              to="/contribute"
              className="bg-ink px-5 py-2.5 text-sm font-medium text-paper hover:bg-rust-dark"
            >
              前往社區投稿
            </Link>
            <Link
              to="/"
              className="border border-ink px-5 py-2.5 text-sm font-medium text-ink hover:border-rust hover:text-rust"
            >
              返回首頁
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const loginHref = next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`;

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 py-12 sm:px-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16 lg:py-20">
      <div className="hidden lg:block">
        <p className="text-[11px] font-medium tracking-[0.26em] text-rust uppercase">
          Join the atlas
        </p>
        <h1 className="mt-4 font-serif text-4xl leading-tight font-semibold text-ink">
          一本書的座標，
          <br />
          由社區一起畫成。
        </h1>
        <p className="mt-5 max-w-md text-sm leading-relaxed text-ink-soft">
          註冊不需要任何社群帳號。我們只使用你的電郵作登入與審核通知；顯示名稱會出現在你的投稿記錄旁，不會公開你的電郵地址。
        </p>
        <div className="mt-10 border-t border-line pt-6 text-sm leading-relaxed text-ink-soft">
          <p className="font-medium text-ink">社區守則</p>
          <ul className="mt-3 space-y-2">
            <li>· 只提交真實存在或你親身查證的書店資料</li>
            <li>· 上載照片前請確認你擁有版權或授權</li>
            <li>· 尊重書店營運者及不同觀點，避免廣告內容</li>
            <li>· 審核人員保留退回或要求修訂的權利</li>
          </ul>
        </div>
      </div>

      <section className="border border-line bg-cream p-6 sm:p-8 lg:p-10">
        <p className="text-[11px] font-medium tracking-[0.24em] text-rust uppercase">建立帳戶</p>
        <h2 className="mt-2 font-serif text-3xl font-semibold text-ink">註冊社區成員</h2>
        <p className="mt-2 text-sm text-ink-soft">填寫以下資料，即可開始提交及追蹤書店資料。</p>

        {!configured ? (
          <div className="mt-5">
            <ConfigNotice title="認證服務尚未設定">
              <p>
                請設定 <code className="text-xs">VITE_SUPABASE_URL</code> 及{' '}
                <code className="text-xs">VITE_SUPABASE_ANON_KEY</code> 後再註冊。
              </p>
            </ConfigNotice>
          </div>
        ) : null}

        <form noValidate onSubmit={(event) => void handleSubmit(event)} className="mt-7 space-y-5">
          {formError ? (
            <div
              role="alert"
              className="border-l-2 border-rust bg-[#f6e8e1] px-4 py-3 text-sm text-ink"
            >
              {formError}
            </div>
          ) : null}

          <div>
            <label htmlFor="register-name" className="mb-1.5 block text-sm font-medium text-ink">
              顯示名稱
            </label>
            <input
              id="register-name"
              name="displayName"
              type="text"
              autoComplete="nickname"
              value={values.displayName}
              onChange={(event) => updateField('displayName', event.target.value)}
              aria-invalid={Boolean(errors.displayName)}
              aria-describedby={errors.displayName ? 'register-name-error' : 'register-name-hint'}
              className="w-full border border-line bg-paper px-3.5 py-2.5 text-sm text-ink focus:border-ink focus:ring-1 focus:ring-ink focus:outline-none"
              placeholder="例如：陳同學 / Book Lover"
            />
            {errors.displayName ? (
              <p id="register-name-error" role="alert" className="mt-1.5 text-xs text-rust-dark">
                {errors.displayName}
              </p>
            ) : (
              <p id="register-name-hint" className="mt-1.5 text-xs text-ink-soft">
                2 至 40 個字元，將顯示於你的投稿記錄。
              </p>
            )}
          </div>

          <div>
            <label htmlFor="register-email" className="mb-1.5 block text-sm font-medium text-ink">
              電郵地址
            </label>
            <input
              id="register-email"
              name="email"
              type="email"
              autoComplete="email"
              value={values.email}
              onChange={(event) => updateField('email', event.target.value)}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? 'register-email-error' : undefined}
              className="w-full border border-line bg-paper px-3.5 py-2.5 text-sm text-ink focus:border-ink focus:ring-1 focus:ring-ink focus:outline-none"
              placeholder="name@example.com"
            />
            {errors.email ? (
              <p id="register-email-error" role="alert" className="mt-1.5 text-xs text-rust-dark">
                {errors.email}
              </p>
            ) : null}
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="register-password"
                className="mb-1.5 block text-sm font-medium text-ink"
              >
                密碼
              </label>
              <input
                id="register-password"
                name="password"
                type="password"
                autoComplete="new-password"
                value={values.password}
                onChange={(event) => updateField('password', event.target.value)}
                aria-invalid={Boolean(errors.password)}
                aria-describedby={
                  errors.password ? 'register-password-error' : 'register-password-hint'
                }
                className="w-full border border-line bg-paper px-3.5 py-2.5 text-sm text-ink focus:border-ink focus:ring-1 focus:ring-ink focus:outline-none"
              />
              {errors.password ? (
                <p
                  id="register-password-error"
                  role="alert"
                  className="mt-1.5 text-xs text-rust-dark"
                >
                  {errors.password}
                </p>
              ) : (
                <p id="register-password-hint" className="mt-1.5 text-xs text-ink-soft">
                  至少 8 個字元，包含字母及數字。
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="register-confirm"
                className="mb-1.5 block text-sm font-medium text-ink"
              >
                確認密碼
              </label>
              <input
                id="register-confirm"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                value={values.confirmPassword}
                onChange={(event) => updateField('confirmPassword', event.target.value)}
                aria-invalid={Boolean(errors.confirmPassword)}
                aria-describedby={errors.confirmPassword ? 'register-confirm-error' : undefined}
                className="w-full border border-line bg-paper px-3.5 py-2.5 text-sm text-ink focus:border-ink focus:ring-1 focus:ring-ink focus:outline-none"
              />
              {errors.confirmPassword ? (
                <p
                  id="register-confirm-error"
                  role="alert"
                  className="mt-1.5 text-xs text-rust-dark"
                >
                  {errors.confirmPassword}
                </p>
              ) : null}
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full bg-ink px-5 py-3 text-sm font-medium tracking-wide text-paper transition-colors hover:bg-rust-dark disabled:cursor-wait disabled:opacity-60"
          >
            {submitting ? '正在建立帳戶…' : '建立帳戶'}
          </button>
          <p className="text-xs leading-relaxed text-ink-soft">
            提交即表示你同意本項目以開源方式保存資料，並理解所有投稿須經審核方可發佈。
          </p>
        </form>

        <p className="mt-6 border-t border-line pt-5 text-sm text-ink-soft">
          已有帳戶？{' '}
          <Link
            to={loginHref}
            className="border-b border-rust font-medium text-rust-dark hover:text-ink"
          >
            返回登入
          </Link>
        </p>
      </section>
    </div>
  );
}
