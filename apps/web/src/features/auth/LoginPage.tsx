import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ConfigNotice } from '@/components/ui/Feedback';
import { safeNextPath } from '@/lib/basePath';
import { useAuth } from './AuthProvider';
import { hasErrors, validateLoginForm, type FieldErrors, type LoginFormValues } from './validation';

export function LoginPage() {
  const { user, loading, configured, signIn } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const next = safeNextPath(searchParams.get('next'), '/');
  const [values, setValues] = useState<LoginFormValues>({ email: '', password: '' });
  const [errors, setErrors] = useState<FieldErrors<LoginFormValues>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const nextErrors = validateLoginForm(values);
    setErrors(nextErrors);
    if (hasErrors(nextErrors)) {
      return;
    }
    setSubmitting(true);
    const result = await signIn(values.email, values.password);
    setSubmitting(false);
    if (result.error) {
      setFormError(result.error);
      return;
    }
    navigate(next, { replace: true });
  };

  if (!loading && user) {
    return (
      <div className="mx-auto w-full max-w-lg px-5 py-16 sm:px-8">
        <div className="border border-line bg-cream p-8 text-center">
          <p className="text-[11px] font-medium tracking-[0.24em] text-rust uppercase">已登入</p>
          <h1 className="mt-3 font-serif text-3xl font-semibold text-ink">你已經登入</h1>
          <p className="mt-3 text-sm text-ink-soft">可以直接前往社區投稿頁，或返回書店名錄。</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              to="/contribute"
              className="bg-ink px-5 py-2.5 text-sm font-medium text-paper hover:bg-rust-dark"
            >
              前往社區投稿
            </Link>
            <Link
              to="/bookstores"
              className="border border-ink px-5 py-2.5 text-sm font-medium text-ink hover:border-rust hover:text-rust"
            >
              書店名錄
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const registerHref = next === '/' ? '/register' : `/register?next=${encodeURIComponent(next)}`;

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 py-12 sm:px-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16 lg:py-20">
      <div className="hidden lg:block">
        <p className="text-[11px] font-medium tracking-[0.26em] text-rust uppercase">
          Member access
        </p>
        <h1 className="mt-4 font-serif text-4xl leading-tight font-semibold text-ink">
          登入，讓一本書
          <br />
          被更多人找到。
        </h1>
        <p className="mt-5 max-w-md text-sm leading-relaxed text-ink-soft">
          登記帳戶後，你可以提交新書店、更正地址與營業時間、補充照片。所有投稿經審核後才會寫入正式資料，而你可以隨時查看自己的提交狀態。
        </p>
        <div className="mt-10 space-y-4 border-t border-line pt-6 text-sm text-ink-soft">
          <p className="flex gap-3">
            <span className="font-serif text-rust">01</span> 提交內容只會進入待審核佇列
          </p>
          <p className="flex gap-3">
            <span className="font-serif text-rust">02</span> 審核人員不能批准自己的投稿
          </p>
          <p className="flex gap-3">
            <span className="font-serif text-rust">03</span> 每次正式資料變更均留有審計記錄
          </p>
        </div>
      </div>

      <section className="border border-line bg-cream p-6 sm:p-8 lg:p-10">
        <p className="text-[11px] font-medium tracking-[0.24em] text-rust uppercase">會員登入</p>
        <h2 className="mt-2 font-serif text-3xl font-semibold text-ink">歡迎回來</h2>
        <p className="mt-2 text-sm text-ink-soft">使用註冊時的電郵及密碼登入。</p>

        {!configured ? (
          <div className="mt-5">
            <ConfigNotice title="認證服務尚未設定">
              <p>
                請設定 <code className="text-xs">VITE_SUPABASE_URL</code> 及{' '}
                <code className="text-xs">VITE_SUPABASE_ANON_KEY</code> 後再登入。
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
            <label htmlFor="login-email" className="mb-1.5 block text-sm font-medium text-ink">
              電郵地址
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              value={values.email}
              onChange={(event) =>
                setValues((current) => ({ ...current, email: event.target.value }))
              }
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? 'login-email-error' : undefined}
              className="w-full border border-line bg-paper px-3.5 py-2.5 text-sm text-ink focus:border-ink focus:ring-1 focus:ring-ink focus:outline-none"
              placeholder="name@example.com"
            />
            {errors.email ? (
              <p id="login-email-error" role="alert" className="mt-1.5 text-xs text-rust-dark">
                {errors.email}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="login-password" className="mb-1.5 block text-sm font-medium text-ink">
              密碼
            </label>
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={values.password}
              onChange={(event) =>
                setValues((current) => ({ ...current, password: event.target.value }))
              }
              aria-invalid={Boolean(errors.password)}
              aria-describedby={errors.password ? 'login-password-error' : undefined}
              className="w-full border border-line bg-paper px-3.5 py-2.5 text-sm text-ink focus:border-ink focus:ring-1 focus:ring-ink focus:outline-none"
            />
            {errors.password ? (
              <p id="login-password-error" role="alert" className="mt-1.5 text-xs text-rust-dark">
                {errors.password}
              </p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full bg-ink px-5 py-3 text-sm font-medium tracking-wide text-paper transition-colors hover:bg-rust-dark disabled:cursor-wait disabled:opacity-60"
          >
            {submitting ? '正在登入…' : '登入'}
          </button>
        </form>

        <p className="mt-6 border-t border-line pt-5 text-sm text-ink-soft">
          還沒有帳戶？{' '}
          <Link
            to={registerHref}
            className="border-b border-rust font-medium text-rust-dark hover:text-ink"
          >
            立即註冊
          </Link>
        </p>
      </section>
    </div>
  );
}
