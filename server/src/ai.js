// Unified AI provider layer. Each adapter takes {system, messages, image, model, key} and returns text.
import { config } from './config.js';
import { buildSystem, validateOutline, extractJson } from '../../shared/prompts.js';

const TIMEOUT_MS = 90_000;

async function post(url, headers, body) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctl.signal });
    const text = await r.text();
    let json; try { json = JSON.parse(text); } catch { json = null; }
    if (!r.ok) throw Object.assign(new Error(json?.error?.message || json?.error || `Provider error ${r.status}`), { status: 502 });
    return json;
  } finally { clearTimeout(t); }
}

function splitDataUrl(dataUrl) {
  const m = /^data:(image\/(png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!m) throw Object.assign(new Error('Invalid image (png/jpeg/webp/gif data URL expected)'), { status: 400 });
  return { mime: m[1], b64: m[3] };
}

export const providers = {
  anthropic: {
    name: 'Claude (Anthropic)',
    async chat({ system, messages, image, model, key }) {
      const msgs = messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));
      if (image) { const { mime, b64 } = splitDataUrl(image); const last = msgs[msgs.length - 1]; last.content = [{ type: 'image', source: { type: 'base64', media_type: mime, data: b64 } }, { type: 'text', text: last.content }]; }
      const j = await post(`${config.ai.anthropic.baseUrl}/v1/messages`, { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, { model, max_tokens: 4096, system, messages: msgs });
      return (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
    },
  },
  openai: {
    name: 'OpenAI',
    async chat({ system, messages, image, model, key }) {
      const msgs = [{ role: 'system', content: system }, ...messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }))];
      if (image) { splitDataUrl(image); const last = msgs[msgs.length - 1]; last.content = [{ type: 'text', text: last.content }, { type: 'image_url', image_url: { url: image } }]; }
      const j = await post(`${config.ai.openai.baseUrl}/v1/chat/completions`, { Authorization: `Bearer ${key}` }, { model, messages: msgs });
      return j.choices?.[0]?.message?.content || '';
    },
  },
  gemini: {
    name: 'Google Gemini',
    async chat({ system, messages, image, model, key }) {
      const contents = messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
      if (image) { const { mime, b64 } = splitDataUrl(image); contents[contents.length - 1].parts.unshift({ inline_data: { mime_type: mime, data: b64 } }); }
      const j = await post(`${config.ai.gemini.baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`, { 'x-goog-api-key': key }, { systemInstruction: { parts: [{ text: system }] }, contents });
      return (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    },
  },
  ollama: {
    name: 'Ollama (server)',
    async chat({ system, messages, image, model }) {
      if (!config.ai.ollama.baseUrl) throw Object.assign(new Error('OLLAMA_BASE_URL is not configured on the server'), { status: 400 });
      const msgs = [{ role: 'system', content: system }, ...messages];
      if (image) msgs[msgs.length - 1] = { ...msgs[msgs.length - 1], images: [splitDataUrl(image).b64] };
      const j = await post(`${config.ai.ollama.baseUrl}/api/chat`, {}, { model, stream: false, messages: msgs });
      return j.message?.content || '';
    },
  },
};

export function listProviders(userKeys = new Set()) {
  return Object.entries(providers).map(([id, p]) => ({
    id, name: p.name, models: [config.ai[id].model],
    configured: id === 'ollama' ? !!config.ai.ollama.baseUrl : !!config.ai[id].key || userKeys.has(id),
  }));
}

/**
 * Runs a task: builds the trusted system prompt, calls the provider, and for structured tasks
 * validates the JSON output against the schema (one automatic retry with the validation error).
 */
export async function runTask({ provider, model, key, task, level, lang, messages, image, schema }) {
  const p = providers[provider];
  if (!p) throw Object.assign(new Error('Unknown provider'), { status: 400 });
  const system = buildSystem(image ? 'image-to-map' : task, level, lang);
  const useModel = model || config.ai[provider].model;
  let text = await p.chat({ system, messages, image, model: useModel, key });
  let json;
  if (schema === 'outline') {
    let err;
    try { json = extractJson(text); err = validateOutline(json); } catch (e) { err = String(e.message || e); }
    if (err) {
      text = await p.chat({ system, messages: [...messages, { role: 'assistant', content: text }, { role: 'user', content: `Your previous answer was invalid (${err}). Reply again with ONLY the JSON object {"title": string, "outline": string}.` }], image, model: useModel, key });
      json = extractJson(text);
      const err2 = validateOutline(json);
      if (err2) throw Object.assign(new Error('AI returned invalid structured output: ' + err2), { status: 502 });
    }
  }
  return { text, json, provider, model: useModel };
}
