import { lazy, Suspense, useEffect, useState } from 'react';
import { Landing } from './pages/Landing';
import { createProject } from './actions';
import { DialogHost } from './ui/dialogs';

// heavier screens are split into their own chunks and loaded on demand
const Workspace = lazy(() => import('./pages/Workspace').then((m) => ({ default: m.Workspace })));
const Learn = lazy(() => import('./pages/Learn').then((m) => ({ default: m.Learn })));
const Dashboard = lazy(() => import('./pages/Pages').then((m) => ({ default: m.Dashboard })));
const Templates = lazy(() => import('./pages/Pages').then((m) => ({ default: m.Templates })));
const SettingsPage = lazy(() => import('./pages/Pages').then((m) => ({ default: m.SettingsPage })));
const AuthPage = lazy(() => import('./pages/Pages').then((m) => ({ default: m.AuthPage })));
const ApiKeysPage = lazy(() => import('./pages/Pages').then((m) => ({ default: m.ApiKeysPage })));
const AssistantPage = lazy(() => import('./pages/Pages').then((m) => ({ default: m.AssistantPage })));
const Guide = lazy(() => import('./pages/Docs').then((m) => ({ default: m.Guide })));
const Help = lazy(() => import('./pages/Docs').then((m) => ({ default: m.Help })));
const SharedView = lazy(() => import('./pages/Docs').then((m) => ({ default: m.SharedView })));

function useHash() {
  const [h, setH] = useState(location.hash || '#/');
  useEffect(() => { const f = () => setH(location.hash || '#/'); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  return h;
}

export function App() {
  return <><Suspense fallback={<div className="flex h-full items-center justify-center text-muted">…</div>}><Routes /></Suspense><DialogHost /></>;
}

function Routes() {
  const h = useHash();
  const [path] = h.slice(1).split('?');
  const parts = path.split('/').filter(Boolean);
  useEffect(() => {
    // shortcut routes that create a project and jump into the workspace
    if (parts[0] === 'code-to-map') createProject({ mode: 'code' });
    if (parts[0] === 'map-to-code' || parts[0] === 'new-map') createProject({ mode: 'design' });
  }, [parts[0]]); // eslint-disable-line react-hooks/exhaustive-deps
  switch (parts[0]) {
    case undefined: return <Landing />;
    case 'workspace': return <Workspace key={parts[1]} id={parts[1]} />;
    case 'dashboard': case 'projects': return <Dashboard />;
    case 'templates': return <Templates />;
    case 'learn': return <Learn />;
    case 'settings': return <SettingsPage />;
    case 'login': return <AuthPage mode="login" />;
    case 'signup': return <AuthPage mode="signup" />;
    case 'api-keys': return <ApiKeysPage />;
    case 'assistant': return <AssistantPage />;
    case 'guide': return <Guide />;
    case 'help': return <Help />;
    case 'history': return <Dashboard />;
    case 'shared': return <SharedView token={parts[1]} />;
    default: return <Landing />;
  }
}
