import './lib/polyfills';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import ErrorBoundary from './components/ErrorBoundary';
import { detectBrowserEnvironment, applyCompatibilityClasses } from './lib/browserCompat';
import './index.css';

const initialCompatReport = detectBrowserEnvironment();
applyCompatibilityClasses(initialCompatReport);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary variant="root">
      <App />
    </ErrorBoundary>
  </StrictMode>
);
