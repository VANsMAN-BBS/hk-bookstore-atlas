import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { appPath } from '@/lib/basePath';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/**
 * Top-level safety net for render errors. It intentionally shows a calm,
 * editorial fallback rather than a blank screen and offers a real way back.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // Keep diagnostics in the console for local debugging; no secrets are logged.
    console.error('HK Bookstore Atlas render error', error, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-paper px-6 py-16 text-center text-ink">
        <p className="text-[11px] font-medium tracking-[0.26em] text-rust uppercase">
          Unexpected page error
        </p>
        <h1 className="mt-4 font-serif text-3xl font-semibold sm:text-4xl">這一頁暫時翻不開。</h1>
        <p className="mt-3 max-w-md text-sm leading-relaxed text-ink-soft">
          頁面發生了未預期的錯誤。你的資料沒有被修改，可以先重新載入，或返回首頁繼續瀏覽。
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="bg-ink px-5 py-2.5 text-sm font-medium text-paper transition-colors hover:bg-rust-dark"
          >
            重新載入
          </button>
          <a
            href={appPath('')}
            className="border border-ink px-5 py-2.5 text-sm font-medium text-ink transition-colors hover:border-rust hover:text-rust"
          >
            返回首頁
          </a>
        </div>
      </div>
    );
  }
}
