import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
// Self-hosted fonts (Fontsource, bundled woff2 — no Google CDN):
// Inter Variable for UI, Roboto Slab for display/headings,
// JetBrains Mono for code. Weights actually used only.
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/inter/wght-italic.css';
import '@fontsource/roboto-slab/400.css';
import '@fontsource/roboto-slab/500.css';
import '@fontsource/roboto-slab/600.css';
import '@fontsource/roboto-slab/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import './index.css';
import { initSentry } from './lib/sentry.ts';

// Error monitoring (B-2): no-op when VITE_SENTRY_DSN is unset.
initSentry();

// Automatically handle stale dynamic import chunk errors on redeployment or Vite rebuilds
window.addEventListener('vite:preloadError', () => {
  window.location.reload();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
