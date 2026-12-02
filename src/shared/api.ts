import { useApp } from '../state/store';
import { storage } from '../state/storage';

/** Client for the optional CodeMind backend (accounts, cloud projects, sharing, AI proxy, API-key vault). */
function base() { const b = useApp.getState().settings.apiBase.trim().replace(/\/$/, ''); return b || ''; }
function token() { return useApp.getState().user?.token; }

export class ApiError extends Error { constructor(public status: number, msg: string) { super(msg); } }

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(init.headers as Record<string, string> || {}) };
  const tk = token(); if (tk) headers.Authorization = `Bearer ${tk}`;
  let r: Response;
  try { r = await fetch(base() + '/api' + path, { ...init, headers }); }
  catch { throw new ApiError(0, 'offline'); }
  const ct = r.headers.get('content-type') || '';
  if (!ct.includes('application/json')) throw new ApiError(r.status || 0, 'no-backend');
  const body = await r.json();
  if (!r.ok) throw new ApiError(r.status, body.error || r.statusText);
  return body as T;
}

export const api = {
  async health(): Promise<{ ok: boolean; ai: string[]; version: string } | null> { try { return await req('/health'); } catch { return null; } },
  async register(email: string, password: string) { const r = await req<{ token: string; email: string }>('/auth/register', { method: 'POST', body: JSON.stringify({ email, password }) }); await setUser(r); return r; },
  async login(email: string, password: string) { const r = await req<{ token: string; email: string }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }); await setUser(r); return r; },
  async logout() { useApp.setState({ user: null }); await storage.set('user', null); },
  me: () => req<{ email: string; createdAt: string }>('/auth/me'),
  async deleteAccount() { await req('/auth/me', { method: 'DELETE' }); await api.logout(); },
  listProjects: () => req<{ id: string; name: string; updatedAt: string }[]>('/projects'),
  getProject: (id: string) => req<{ id: string; name: string; data: unknown }>(`/projects/${id}`),
  saveProject: (id: string | undefined, name: string, data: unknown, baseVersion?: number) => id ? req<{ id: string; version: number }>(`/projects/${id}`, { method: 'PUT', body: JSON.stringify({ name, data, baseVersion }) }) : req<{ id: string; version: number }>('/projects', { method: 'POST', body: JSON.stringify({ name, data }) }),
  deleteProject: (id: string) => req(`/projects/${id}`, { method: 'DELETE' }),
  share: (id: string, role: 'view' | 'edit', email?: string) => req<{ token: string; role: string }>(`/projects/${id}/share`, { method: 'POST', body: JSON.stringify({ role, email }) }),
  listShares: (id: string) => req<{ token: string; role: string; email?: string; createdAt: string }[]>(`/projects/${id}/shares`),
  revokeShare: (id: string, tk: string) => req(`/projects/${id}/share/${tk}`, { method: 'DELETE' }),
  getShared: (tk: string) => req<{ name: string; role: string; data: unknown; updatedAt: string }>(`/shared/${tk}`),
  saveShared: (tk: string, data: unknown) => req(`/shared/${tk}`, { method: 'PUT', body: JSON.stringify({ data }) }),
  providers: () => req<{ id: string; name: string; configured: boolean; models: string[] }[]>('/ai/providers'),
  ai: (body: { provider: string; model?: string; task: string; level: number; lang: string; messages: { role: string; content: string }[]; context?: unknown; schema?: string; image?: string }) => req<{ text: string; json?: unknown; provider: string; model: string }>('/ai/chat', { method: 'POST', body: JSON.stringify(body) }),
  listKeys: () => req<{ provider: string; last4: string; updatedAt: string }[]>('/keys'),
  setKey: (provider: string, key: string) => req('/keys', { method: 'POST', body: JSON.stringify({ provider, key }) }),
  deleteKey: (provider: string) => req(`/keys/${provider}`, { method: 'DELETE' }),
  wsUrl(projectId: string) { const b = base() || location.origin; return b.replace(/^http/, 'ws') + `/collab/${projectId}?token=${encodeURIComponent(token() || '')}`; },
};

async function setUser(r: { token: string; email: string }) { const u = { email: r.email, token: r.token }; useApp.setState({ user: u }); await storage.set('user', u); }
