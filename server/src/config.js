import crypto from 'node:crypto';

function required(name, fallback) {
  const v = process.env[name] ?? fallback;
  if (v === undefined) throw new Error(`Missing environment variable ${name}`);
  return v;
}

export const config = {
  port: Number(process.env.PORT || 8787),
  databaseUrl: required('DATABASE_URL', 'postgres://codemind:codemind@localhost:5432/codemind'),
  jwtSecret: required('JWT_SECRET', process.env.NODE_ENV === 'production' ? undefined : 'dev-only-secret-change-me'),
  // 32-byte key (hex or base64) used to encrypt users' provider API keys at rest
  keyEncryptionKey: (() => {
    const raw = process.env.KEY_ENCRYPTION_KEY || (process.env.NODE_ENV === 'production' ? undefined : crypto.createHash('sha256').update('dev-only-kek').digest('hex'));
    if (!raw) throw new Error('Missing KEY_ENCRYPTION_KEY');
    const buf = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
    if (buf.length !== 32) throw new Error('KEY_ENCRYPTION_KEY must be 32 bytes (64 hex chars or base64)');
    return buf;
  })(),
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  staticDir: process.env.STATIC_DIR || '',
  maxProjectBytes: Number(process.env.MAX_PROJECT_BYTES || 20 * 1024 * 1024),
  ai: {
    anthropic: { key: process.env.ANTHROPIC_API_KEY || '', model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', baseUrl: process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com' },
    openai: { key: process.env.OPENAI_API_KEY || '', model: process.env.OPENAI_MODEL || 'gpt-4.1-mini', baseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com' },
    gemini: { key: process.env.GEMINI_API_KEY || '', model: process.env.GEMINI_MODEL || 'gemini-2.5-flash', baseUrl: process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com' },
    ollama: { key: '', model: process.env.OLLAMA_MODEL || 'qwen2.5-coder', baseUrl: process.env.OLLAMA_BASE_URL || '' },
  },
  aiRequiresLogin: process.env.AI_REQUIRES_LOGIN !== 'false',
};
