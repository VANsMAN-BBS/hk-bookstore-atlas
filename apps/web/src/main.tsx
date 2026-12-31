import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AppRoutes } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider } from './features/auth/AuthProvider';
import { ROUTER_BASENAME } from './lib/basePath';
import { DEFAULT_LOCALE, I18nContext, dictionaries } from './lib/i18n';
import './index.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root was not found');
}

createRoot(rootElement).render(
  <StrictMode>
    <ErrorBoundary>
      <I18nContext.Provider
        value={{ locale: DEFAULT_LOCALE, t: (key) => dictionaries[DEFAULT_LOCALE][key] }}
      >
        <AuthProvider>
          <BrowserRouter basename={ROUTER_BASENAME}>
            <AppRoutes />
          </BrowserRouter>
        </AuthProvider>
      </I18nContext.Provider>
    </ErrorBoundary>
  </StrictMode>,
);
