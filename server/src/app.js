import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import { config } from './config.js';
import { q } from './db.js';
import { encrypt, decrypt, randomToken } from './crypto.js';
import { listProviders, runTask } from './ai.js';

const VERSION = '1.0.0';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'script-src': ["'self'", "'wasm-unsafe-eval'", 'https://cdn.jsdelivr.net'],
        'worker-src': ["'self'", 'blob:'],
        'connect-src': ["'self'", 'https://cdn.jsdelivr.net', 'https://api.github.com', 'https://raw.githubusercontent.com', 'http://localhost:11434'],
        'img-src': ["'self'", 'data:', 'blob:'],
        'style-src': ["'self'", "'unsafe-inline'"],
        'font-src': ["'self'", 'data:'],
        'upgrade-insecure-requests': null,
      },
    },
    crossOriginEmbedderPolicy: false,
  }));
  app.use(cors({ origin: config.corsOrigins.length ? config.corsOrigins : false }));
  app.use(express.json({ limit: config.maxProjectBytes }));
  const limiter = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false });
  const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false });
  const aiLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false });
  app.use('/api', limiter);

  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const sign = (u) => jwt.sign({ sub: u.id, email: u.email }, config.jwtSecret, { expiresIn: '30d' });
  // Bearer tokens (not cookies) are used for auth, so cross-site requests cannot ride on ambient credentials (CSRF-safe).
  const auth = (required = true) => (req, res, next) => {
    const h = req.get('authorization') || '';
    const tk = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (tk) { try { const p = jwt.verify(tk, config.jwtSecret); req.user = { id: p.sub, email: p.email }; } catch { if (required) return res.status(401).json({ error: 'Invalid or expired session' }); } }
    if (required && !req.user) return res.status(401).json({ error: 'Authentication required' });
    next();
  };
  const body = (schema) => (req, res, next) => { const r = schema.safeParse(req.body); if (!r.success) return res.status(400).json({ error: r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }); req.valid = r.data; next(); };

  app.get('/api/health', wrap(async (_req, res) => {
    await q('SELECT 1');
    res.json({ ok: true, version: VERSION, ai: listProviders().filter((p) => p.configured).map((p) => p.id) });
  }));

  // ---------------------------------------------------------------- auth
  const Cred = z.object({ email: z.string().email().max(254).transform((s) => s.toLowerCase()), password: z.string().min(8).max(200) });
  app.post('/api/auth/register', authLimiter, body(Cred), wrap(async (req, res) => {
    const { email, password } = req.valid;
    const hash = await bcrypt.hash(password, 12);
    const r = await q('INSERT INTO users(email, password_hash) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING RETURNING id, email', [email, hash]);
    if (!r.rowCount) return res.status(409).json({ error: 'An account with this email already exists' });
    res.status(201).json({ token: sign(r.rows[0]), email });
  }));
  app.post('/api/auth/login', authLimiter, body(Cred), wrap(async (req, res) => {
    const { email, password } = req.valid;
    const r = await q('SELECT id, email, password_hash FROM users WHERE email = $1', [email]);
    const ok = r.rowCount && await bcrypt.compare(password, r.rows[0].password_hash);
    if (!ok) return res.status(401).json({ error: 'Wrong email or password' });
    res.json({ token: sign(r.rows[0]), email });
  }));
  app.get('/api/auth/me', auth(), wrap(async (req, res) => {
    const r = await q('SELECT email, created_at FROM users WHERE id = $1', [req.user.id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Account not found' });
    res.json({ email: r.rows[0].email, createdAt: r.rows[0].created_at });
  }));
  app.delete('/api/auth/me', auth(), wrap(async (req, res) => {
    await q('DELETE FROM users WHERE id = $1', [req.user.id]); // cascades to projects, versions, shares, keys
    res.json({ ok: true });
  }));

  // ---------------------------------------------------------------- projects
  const ProjectBody = z.object({ name: z.string().min(1).max(200), data: z.record(z.any()), baseVersion: z.number().int().optional() });
  app.get('/api/projects', auth(), wrap(async (req, res) => {
    const r = await q('SELECT id, name, version, updated_at FROM projects WHERE owner_id = $1 ORDER BY updated_at DESC', [req.user.id]);
    res.json(r.rows.map((x) => ({ id: x.id, name: x.name, version: x.version, updatedAt: x.updated_at })));
  }));
  app.post('/api/projects', auth(), body(ProjectBody), wrap(async (req, res) => {
    const r = await q('INSERT INTO projects(owner_id, name, data) VALUES ($1, $2, $3) RETURNING id, version', [req.user.id, req.valid.name, req.valid.data]);
    res.status(201).json({ id: r.rows[0].id, version: r.rows[0].version });
  }));
  const canEdit = async (projectId, user) => {
    const r = await q(`SELECT p.owner_id FROM projects p WHERE p.id = $1 AND (p.owner_id = $2 OR EXISTS (SELECT 1 FROM shares s WHERE s.project_id = p.id AND s.role = 'edit' AND lower(s.email) = lower($3)))`, [projectId, user.id, user.email]);
    return r.rowCount > 0;
  };
  const uuid = z.string().uuid();
  app.get('/api/projects/:id', auth(), wrap(async (req, res) => {
    if (!uuid.safeParse(req.params.id).success) return res.status(404).json({ error: 'Not found' });
    const r = await q('SELECT id, name, data, version, updated_at FROM projects WHERE id = $1 AND owner_id = $2', [req.params.id, req.user.id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Not found' });
    const x = r.rows[0];
    res.json({ id: x.id, name: x.name, data: x.data, version: x.version, updatedAt: x.updated_at });
  }));
  app.put('/api/projects/:id', auth(), body(ProjectBody), wrap(async (req, res) => {
    if (!uuid.safeParse(req.params.id).success || !(await canEdit(req.params.id, req.user))) return res.status(404).json({ error: 'Not found' });
    // optimistic concurrency: reject stale writes instead of silently overwriting a collaborator's work
    const r = await q(`UPDATE projects SET name = $2, data = $3, version = version + 1, updated_at = now()
                       WHERE id = $1 AND ($4::int IS NULL OR version = $4) RETURNING version`, [req.params.id, req.valid.name, req.valid.data, req.valid.baseVersion ?? null]);
    if (!r.rowCount) {
      const cur = await q('SELECT data, version, updated_at FROM projects WHERE id = $1', [req.params.id]);
      return res.status(409).json({ error: 'Conflict: the project changed since you loaded it', current: cur.rows[0] });
    }
    await q('INSERT INTO project_versions(project_id, version, data, author_id) VALUES ($1, $2, $3, $4)', [req.params.id, r.rows[0].version, req.valid.data, req.user.id]);
    await q('DELETE FROM project_versions WHERE project_id = $1 AND version < $2', [req.params.id, r.rows[0].version - 50]);
    res.json({ id: req.params.id, version: r.rows[0].version });
  }));
  app.get('/api/projects/:id/versions', auth(), wrap(async (req, res) => {
    if (!uuid.safeParse(req.params.id).success || !(await canEdit(req.params.id, req.user))) return res.status(404).json({ error: 'Not found' });
    const r = await q('SELECT version, created_at FROM project_versions WHERE project_id = $1 ORDER BY version DESC LIMIT 50', [req.params.id]);
    res.json(r.rows);
  }));
  app.delete('/api/projects/:id', auth(), wrap(async (req, res) => {
    if (!uuid.safeParse(req.params.id).success) return res.status(404).json({ error: 'Not found' });
    const r = await q('DELETE FROM projects WHERE id = $1 AND owner_id = $2', [req.params.id, req.user.id]);
    res.status(r.rowCount ? 200 : 404).json(r.rowCount ? { ok: true } : { error: 'Not found' });
  }));

  // ---------------------------------------------------------------- sharing
  const ShareBody = z.object({ role: z.enum(['view', 'edit']), email: z.string().email().optional() });
  app.post('/api/projects/:id/share', auth(), body(ShareBody), wrap(async (req, res) => {
    if (!uuid.safeParse(req.params.id).success) return res.status(404).json({ error: 'Not found' });
    const own = await q('SELECT 1 FROM projects WHERE id = $1 AND owner_id = $2', [req.params.id, req.user.id]);
    if (!own.rowCount) return res.status(404).json({ error: 'Not found' });
    if (req.valid.role === 'edit' && !req.valid.email) return res.status(400).json({ error: 'Edit links require the email of the authorised user' });
    const token = randomToken();
    await q('INSERT INTO shares(token, project_id, role, email) VALUES ($1, $2, $3, $4)', [token, req.params.id, req.valid.role, req.valid.email?.toLowerCase() || null]);
    res.status(201).json({ token, role: req.valid.role });
  }));
  app.get('/api/projects/:id/shares', auth(), wrap(async (req, res) => {
    const r = await q('SELECT s.token, s.role, s.email, s.created_at FROM shares s JOIN projects p ON p.id = s.project_id WHERE p.id = $1 AND p.owner_id = $2', [req.params.id, req.user.id]);
    res.json(r.rows.map((x) => ({ token: x.token, role: x.role, email: x.email, createdAt: x.created_at })));
  }));
  app.delete('/api/projects/:id/share/:token', auth(), wrap(async (req, res) => {
    await q('DELETE FROM shares s USING projects p WHERE s.token = $1 AND p.id = s.project_id AND p.owner_id = $2', [req.params.token, req.user.id]);
    res.json({ ok: true });
  }));
  app.get('/api/shared/:token', auth(false), wrap(async (req, res) => {
    const r = await q('SELECT s.role, s.email, p.name, p.data, p.version, p.updated_at FROM shares s JOIN projects p ON p.id = s.project_id WHERE s.token = $1', [req.params.token]);
    if (!r.rowCount) return res.status(404).json({ error: 'This link does not exist or was revoked' });
    const x = r.rows[0];
    if (x.role === 'edit' && (!req.user || req.user.email.toLowerCase() !== x.email)) return res.status(403).json({ error: 'Sign in with the invited email to open this edit link' });
    res.json({ name: x.name, role: x.role, data: x.data, version: x.version, updatedAt: x.updated_at });
  }));
  app.put('/api/shared/:token', auth(), body(z.object({ data: z.record(z.any()), baseVersion: z.number().int().optional() })), wrap(async (req, res) => {
    const r = await q("SELECT project_id, email FROM shares WHERE token = $1 AND role = 'edit'", [req.params.token]);
    if (!r.rowCount || r.rows[0].email !== req.user.email.toLowerCase()) return res.status(403).json({ error: 'Not allowed' });
    const u = await q('UPDATE projects SET data = $2, version = version + 1, updated_at = now() WHERE id = $1 AND ($3::int IS NULL OR version = $3) RETURNING version', [r.rows[0].project_id, req.valid.data, req.valid.baseVersion ?? null]);
    if (!u.rowCount) return res.status(409).json({ error: 'Conflict: the project changed since you loaded it' });
    res.json({ version: u.rows[0].version });
  }));

  // ---------------------------------------------------------------- API keys (encrypted at rest, never returned)
  const KeyBody = z.object({ provider: z.enum(['anthropic', 'openai', 'gemini']), key: z.string().min(8).max(500) });
  app.get('/api/keys', auth(), wrap(async (req, res) => {
    const r = await q('SELECT provider, last4, updated_at FROM api_keys WHERE user_id = $1', [req.user.id]);
    res.json(r.rows.map((x) => ({ provider: x.provider, last4: x.last4, updatedAt: x.updated_at })));
  }));
  app.post('/api/keys', auth(), body(KeyBody), wrap(async (req, res) => {
    await q(`INSERT INTO api_keys(user_id, provider, ciphertext, last4) VALUES ($1, $2, $3, $4)
             ON CONFLICT (user_id, provider) DO UPDATE SET ciphertext = EXCLUDED.ciphertext, last4 = EXCLUDED.last4, updated_at = now()`, [req.user.id, req.valid.provider, encrypt(req.valid.key), req.valid.key.slice(-4)]);
    res.status(201).json({ ok: true });
  }));
  app.delete('/api/keys/:provider', auth(), wrap(async (req, res) => {
    await q('DELETE FROM api_keys WHERE user_id = $1 AND provider = $2', [req.user.id, req.params.provider]);
    res.json({ ok: true });
  }));

  // ---------------------------------------------------------------- AI proxy
  app.get('/api/ai/providers', auth(false), wrap(async (req, res) => {
    let mine = new Set();
    if (req.user) mine = new Set((await q('SELECT provider FROM api_keys WHERE user_id = $1', [req.user.id])).rows.map((r) => r.provider));
    res.json(listProviders(mine));
  }));
  const AIBody = z.object({
    provider: z.enum(['anthropic', 'openai', 'gemini', 'ollama']), model: z.string().max(100).optional(), task: z.string().max(40),
    level: z.number().int().min(0).max(4).default(2), lang: z.enum(['ar', 'en']).default('ar'),
    messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(80_000) })).min(1).max(20),
    context: z.any().optional(), schema: z.enum(['outline']).optional(), image: z.string().max(7_000_000).optional(),
  });
  app.post('/api/ai/chat', aiLimiter, auth(config.aiRequiresLogin), body(AIBody), wrap(async (req, res) => {
    const v = req.valid;
    let key = config.ai[v.provider]?.key || '';
    if (req.user && v.provider !== 'ollama') {
      const r = await q('SELECT ciphertext FROM api_keys WHERE user_id = $1 AND provider = $2', [req.user.id, v.provider]);
      if (r.rowCount) key = decrypt(r.rows[0].ciphertext); // the user's own key takes precedence
    }
    if (!key && v.provider !== 'ollama') return res.status(400).json({ error: `No API key configured for ${v.provider}. Add one in API key management.` });
    const out = await runTask({ provider: v.provider, model: v.model, key, task: v.task, level: v.level, lang: v.lang, messages: v.messages, image: v.image, schema: v.schema });
    res.json(out);
  }));

  // ---------------------------------------------------------------- static frontend (single-server deployment)
  if (config.staticDir && fs.existsSync(config.staticDir)) {
    app.use(express.static(config.staticDir, { maxAge: '1h', setHeaders: (res, p) => {
      if (p.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm');
      // the isolated code-runner worker evaluates user programs; only it may use eval
      if (/runner\.worker-[\w-]+\.js$/.test(p)) res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval' https://cdn.jsdelivr.net; connect-src https://cdn.jsdelivr.net"); if (/index\.html$|sw\.js$/.test(p)) res.setHeader('Cache-Control', 'no-cache'); } }));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(config.staticDir, 'index.html')));
  }

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    const status = err.status || (err.type === 'entity.too.large' ? 413 : 500);
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 && !err.status ? 'Internal server error' : err.message });
  });
  return app;
}
