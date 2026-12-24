import { createRoot } from 'react-dom/client';
import { PublicAppRouter } from './PublicAppRouter.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { LanguageProvider } from './i18n/LanguageContext.tsx';
import { installGlobalApiLanguageFetchInterceptor } from './i18n/activeUiLanguageStore.ts';
import { attemptGuardedChunkReload } from './utils/chunkLoadRecovery.ts';
import './index.css';

if (typeof window !== 'undefined') {
  installGlobalApiLanguageFetchInterceptor();
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    attemptGuardedChunkReload('vite:preloadError');
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <LanguageProvider>
      <PublicAppRouter />
    </LanguageProvider>
  </ErrorBoundary>
);
