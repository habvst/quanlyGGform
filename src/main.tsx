import './lib/polyfills';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import ErrorBoundary from './components/ErrorBoundary';
import { detectBrowserEnvironment, applyCompatibilityClasses } from './lib/browserCompat';
import './index.css';

const initialCompatReport = detectBrowserEnvironment();
applyCompatibilityClasses(initialCompatReport);

if (import.meta.env.PROD && typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  try {
    registerSW({
      immediate: true,
      onRegisteredSW() {
        // Service worker registered successfully for mobile installation and caching
      },
      onRegisterError(err) {
        console.warn('[PWA] Không thể đăng ký Service Worker:', err);
      },
    });
  } catch (err) {
    console.warn('[PWA] Bỏ qua đăng ký Service Worker:', err);
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary variant="root">
      <App />
    </ErrorBoundary>
  </StrictMode>
);
