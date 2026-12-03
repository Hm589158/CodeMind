import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './app/App';
import { loadSettings, useApp } from './state/store';

(window as unknown as { __pwaPrompt?: Event }).__pwaPrompt = undefined;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); (window as unknown as { __pwaPrompt?: Event }).__pwaPrompt = e; });

loadSettings().catch(() => undefined).then(() => {
  createRoot(document.getElementById('root')!).render(<App />);
});

// Offline support (optional install): register the service worker in production builds only.
// A new version waits until every tab is closed, which on phones may never happen: it is offered as soon as it is ready.
if (import.meta.env.PROD && 'serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js', { scope: './' }).then((reg) => {
    const offer = (w: ServiceWorker | null) => { if (w && navigator.serviceWorker.controller) useApp.setState({ updateReady: () => w.postMessage({ type: 'SKIP_WAITING' }) }); };
    offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); });
    });
    const check = () => { reg.update().catch(() => undefined); };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    setInterval(check, 30 * 60 * 1000);
  }).catch(() => { /* not available on this host */ });
  // the new version has taken over: the page reloads when the user chooses (their work is saved first)
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) useApp.setState({ updateReady: () => location.reload() }); });
}
