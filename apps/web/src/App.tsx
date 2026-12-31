import { Suspense, lazy } from 'react';
import { Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { LoadingPanel } from '@/components/ui/Feedback';

// Route-level code splitting keeps the initial shell light; Leaflet only loads
// with the home page and Supabase-heavy pages load on demand.
const HomePage = lazy(() =>
  import('@/features/home/HomePage').then((module) => ({ default: module.HomePage })),
);
const BookstoreListPage = lazy(() =>
  import('@/features/bookstore/BookstoreListPage').then((module) => ({
    default: module.BookstoreListPage,
  })),
);
const BookstoreDetailPage = lazy(() =>
  import('@/features/bookstore/BookstoreDetailPage').then((module) => ({
    default: module.BookstoreDetailPage,
  })),
);
const LoginPage = lazy(() =>
  import('@/features/auth/LoginPage').then((module) => ({ default: module.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('@/features/auth/RegisterPage').then((module) => ({ default: module.RegisterPage })),
);
const ContributionPage = lazy(() =>
  import('@/features/contribution/ContributionPage').then((module) => ({
    default: module.ContributionPage,
  })),
);
const NotFoundPage = lazy(() =>
  import('@/pages/NotFoundPage').then((module) => ({ default: module.NotFoundPage })),
);

function RouteFallback() {
  return (
    <div className="mx-auto w-full max-w-4xl px-5 py-16 sm:px-8">
      <LoadingPanel label="正在翻開頁面…" />
    </div>
  );
}

export function AppRoutes() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<HomePage />} />
          <Route path="bookstores" element={<BookstoreListPage />} />
          <Route path="bookstores/:slug" element={<BookstoreDetailPage />} />
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />
          <Route path="contribute" element={<ContributionPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
