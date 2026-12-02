import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './app/App';
import { loadSettings } from './state/store';

(window as unknown as { __pwaPrompt?: Event }).__pwaPrompt = undefined;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); (window as unknown as { __pwaPrompt?: Event }).__pwaPrompt = e; });

loadSettings().catch(() => undefined).then(() => {
  createRoot(document.getElementById('root')!).render(<App />);
});

// Offline support (optional install): register the service worker in production builds only.
if (import.meta.env.PROD && 'serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => { /* not available on this host */ });
}
