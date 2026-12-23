import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/global.css';
import App from './App.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// Intro splash: let the logo animation finish (once per tab), then fade it out.
const splash = document.getElementById('splash');
if (splash) {
  if (document.documentElement.classList.contains('no-splash')) {
    splash.remove();
  } else {
    try {
      sessionStorage.setItem('sarathi.splash', '1');
    } catch {
      // storage unavailable: the intro may replay, which is harmless
    }
    setTimeout(() => {
      splash.classList.add('hide');
      setTimeout(() => splash.remove(), 500);
    }, 1500);
  }
}

// Offline shell (production only, so dev hot-reload is never served from a stale cache).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
