import { useEffect, useRef, useState } from 'react';
import { Send, Loader2, ShieldCheck, Wand2, Map as MapIcon, Square } from 'lucide-react';
import { useApp, currentRoot } from '../../state/store';
import { useT } from '../../shared/i18n';
import { TASKS, buildSystem, buildUser, extractJson, validateOutline } from '../../../shared/prompts.js';
import { api, ApiError } from '../../shared/api';
import { findNode } from '../../core/types';
import { CODEGEN_TARGETS } from '../../core/codegen';
import { LANGUAGES } from '../../core/languages';
import { fromIndentedText } from '../../core/formats';
import { engine } from '../../engine/client';
import { createProject } from '../../state/actions';

interface Msg { role: 'user' | 'assistant'; content: string; task?: string; meta?: string }

const PROVIDERS = [
  { id: 'anthropic', name: 'Claude (Anthropic)' }, { id: 'openai', name: 'OpenAI' }, { id: 'gemini', name: 'Google Gemini' },
  { id: 'ollama', name: 'Ollama (server)' }, { id: 'ollama-local', name: 'Ollama — local, direct from browser' },
];

/** Minimal, safe Markdown renderer (no HTML injection): paragraphs, lists, headings, inline code, fenced code. */
function Markdown({ text, onCode }: { text: string; onCode?: (code: string, lang: string) => void }) {
  const blocks = text.split(/(```[\w+-]*\n[\s\S]*?```)/g);
  return (
    <div className="prose-cm leading-7">
      {blocks.map((b, i) => {
        const m = b.match(/^```([\w+-]*)\n([\s\S]*?)```$/);
        if (m) return (
          <div key={i} className="relative">
            <pre><code>{m[2]}</code></pre>
            {onCode && <div className="mt-1 flex gap-1"><button className="btn h-7" onClick={() => onCode(m[2], m[1])}>{'⤷'} {/* apply */}<span>Apply</span></button><button className="btn h-7" onClick={() => navigator.clipboard.writeText(m[2])}>Copy</button></div>}
          </div>
        );
        return b.split(/\n{2,}/).map((para, j) => {
          const lines = para.split('\n');
          if (lines.every((l) => /^\s*([-*]|\d+\.)\s/.test(l) || !l.trim())) return <ul key={`${i}-${j}`}>{lines.filter((l) => l.trim()).map((l, k) => <li key={k}>{inline(l.replace(/^\s*([-*]|\d+\.)\s/, ''))}</li>)}</ul>;
          const h = para.match(/^#{1,4}\s+(.*)/);
          if (h) return <p key={`${i}-${j}`} className="font-semibold">{inline(h[1])}</p>;
          return <p key={`${i}-${j}`}>{lines.map((l, k) => <span key={k}>{inline(l)}{k < lines.length - 1 && <br />}</span>)}</p>;
        });
      })}
    </div>
  );
}
function inline(s: string) {
  return s.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((x, i) => x.startsWith('`') ? <code key={i} className="mono rounded bg-panel2 px-1 ltr">{x.slice(1, -1)}</code> : x.startsWith('**') ? <strong key={i}>{x.slice(2, -2)}</strong> : x);
}

export function Assistant({ seed }: { seed?: { task: string; text?: string; nonce: number } }) {
  const t = useT();
  const s = useApp();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [task, setTask] = useState('explain');
  const [target, setTarget] = useState('javascript');
  const [busy, setBusy] = useState(false);
  const [backend, setBackend] = useState<'unknown' | 'up' | 'down'>('unknown');
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const p = s.project;
  const file = p?.files.find((f) => f.path === p.activeFile);
  const root = currentRoot(s);
  const sel = s.selected && root ? findNode(root, s.selected) : null;

  useEffect(() => { api.health().then((h) => setBackend(h ? 'up' : 'down')); }, [s.settings.apiBase]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs]);
  useEffect(() => { if (seed?.nonce) { setTask(seed.task); send(seed.text || t(TASKS.find((x) => x.id === seed.task)!.ar, TASKS.find((x) => x.id === seed.task)!.en), seed.task); } }, [seed?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const context = () => {
    if (!s.settings.aiConsent) return undefined;
    const selText = sel?.ranges?.node && file ? file.content.slice(sel.ranges.node.start.index, sel.ranges.node.end.index) : sel?.label;
    return { code: file?.content || '', file: file?.path, language: file?.lang, selected: selText, target: ['translate', 'idea-to-code'].includes(task) ? target : undefined };
  };

  async function send(text: string, tk = task) {
    if (!text.trim() || busy) return;
    const local = s.settings.aiProvider === 'ollama-local';
    const next: Msg[] = [...msgs, { role: 'user', content: text, task: tk }];
    setMsgs(next); setInput(''); setBusy(true);
    const ctx = context();
    const history = next.slice(-8).map((m) => ({ role: m.role, content: m.content }));
    history[history.length - 1] = { role: 'user', content: buildUser(text, ctx) };
    try {
      let reply = '', meta = '';
      if (local) {
        abort.current = new AbortController();
        const r = await fetch(s.settings.ollamaUrl.replace(/\/$/, '') + '/api/chat', {
          method: 'POST', signal: abort.current.signal, headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: s.settings.aiModel || 'qwen2.5-coder', stream: false, messages: [{ role: 'system', content: buildSystem(tk, s.settings.explainDepth, s.settings.lang) }, ...history] }),
        });
        if (!r.ok) throw new Error(`Ollama ${r.status}`);
        reply = (await r.json()).message?.content || '';
        meta = `ollama · ${s.settings.aiModel || 'qwen2.5-coder'} · local`;
      } else {
        const r = await api.ai({ provider: s.settings.aiProvider, model: s.settings.aiModel || undefined, task: tk, level: s.settings.explainDepth, lang: s.settings.lang, messages: history, context: ctx, schema: tk === 'text-to-map' ? 'outline' : undefined });
        reply = r.text; meta = `${r.provider} · ${r.model}`;
      }
      setMsgs([...next, { role: 'assistant', content: reply, task: tk, meta }]);
    } catch (e) {
      const m = e instanceof ApiError ? (e.status === 0 || e.message === 'no-backend' ? t('الخادم الخلفي غير متاح. المساعد الذكي يحتاج إلى تشغيل خادم CodeMind (لحماية مفاتيح API) أو Ollama محلي.', 'Backend unavailable. The assistant needs the CodeMind server (which protects API keys) or a local Ollama.') : e.status === 401 ? t('سجّل الدخول لاستخدام المساعد.', 'Sign in to use the assistant.') : e.message) : (e as Error).name === 'AbortError' ? t('أُوقف.', 'Stopped.') : String((e as Error).message || e);
      setMsgs([...next, { role: 'assistant', content: '⚠ ' + m }]);
    }
    setBusy(false);
  }

  const applyCode = async (code: string, lang: string) => {
    if (!p || !file) { await createProject({ name: 'AI', mode: 'code', files: [{ path: `main.${lang === 'python' ? 'py' : 'js'}`, content: code, lang: lang || 'python' }] }); return; }
    const sameLang = !lang || LANGUAGES.find((l) => l.id === lang || l.exts.includes(lang))?.id === file.lang;
    if (!sameLang) {
      const L = LANGUAGES.find((l) => l.id === lang || l.exts.includes(lang));
      s.addFile({ path: `ai/${Date.now()}.${L?.exts[0] || 'txt'}`, content: code, lang: L?.id || file.lang });
      return;
    }
    const a = await engine.analyze(code, file.lang, 'ai-check');
    const errs = a.diagnostics.filter((d) => d.severity === 'error').length;
    const before = s.analyses[file.path]?.diagnostics.filter((d) => d.severity === 'error').length || 0;
    s.setPending({ path: file.path, op: { type: 'set', id: 'ai', field: 'text', value: '' }, result: { code, changes: [{ start: 0, end: file.content.length, text: code }], warnings: [t('اقتراح من الذكاء الاصطناعي — راجعه قبل الاعتماد.', 'AI suggestion — review before applying.')], valid: errs <= before, errorsBefore: before, errorsAfter: errs } });
  };
  const toMap = async (text: string) => {
    try {
      const j = extractJson(text) as { title?: string; outline: string };
      const err = validateOutline(j); if (err) throw new Error(err);
      await createProject({ name: j.title || 'AI map', mode: 'design', map: fromIndentedText(j.outline, j.title || 'AI map') });
    } catch (e) { s.log_('error', t('تعذر قراءة الخريطة من الرد: ', 'Could not read a map from the reply: ') + String((e as Error).message)); }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-2 border-b border-line p-2.5">
        <div className="grid grid-cols-2 gap-1.5">
          <select className="field" value={s.settings.aiProvider} onChange={(e) => s.setSettings({ aiProvider: e.target.value })} aria-label={t('المزوّد', 'Provider')}>
            {PROVIDERS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
          <input className="field ltr" placeholder={t('النموذج (اختياري)', 'Model (optional)')} value={s.settings.aiModel} onChange={(e) => s.setSettings({ aiModel: e.target.value })} />
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <select className="field" value={task} onChange={(e) => setTask(e.target.value)} aria-label={t('المهمة', 'Task')}>
            {TASKS.map((x) => <option key={x.id} value={x.id}>{t(x.ar, x.en)}</option>)}
          </select>
          {['translate', 'idea-to-code'].includes(task)
            ? <select className="field" value={target} onChange={(e) => setTarget(e.target.value)}>{LANGUAGES.filter((l) => l.codegen).map((l) => <option key={l.id} value={l.id}>{l.name}{(CODEGEN_TARGETS as readonly string[]).includes(l.id) ? '' : ''}</option>)}</select>
            : <select className="field" value={s.settings.explainDepth} onChange={(e) => s.setSettings({ explainDepth: Number(e.target.value) as 0 })} aria-label={t('المستوى', 'Level')}>
              {[t('مبتدئ جدًا', 'Absolute beginner'), t('مبتدئ', 'Beginner'), t('متوسط', 'Intermediate'), t('متقدم', 'Advanced'), t('خبير', 'Expert')].map((l, i) => <option key={i} value={i}>{l}</option>)}
            </select>}
        </div>
        <label className={`flex items-start gap-2 rounded-md border px-2 py-1.5 text-[12px] ${s.settings.aiConsent ? 'border-line text-muted' : 'border-saffron'}`}>
          <input type="checkbox" className="mt-1" checked={s.settings.aiConsent} onChange={(e) => s.setSettings({ aiConsent: e.target.checked })} />
          <span><ShieldCheck size={12} className="me-1 inline" />{s.settings.aiProvider === 'ollama-local' ? t('أوافق على إرسال الكود الحالي إلى Ollama على جهازي.', 'Send the current code to Ollama on my machine.') : t('أوافق على إرسال الكود الحالي إلى مزود الذكاء الاصطناعي المختار عبر الخادم. بدون موافقة تُرسل رسالتك فقط.', 'I agree to send the current code to the chosen AI provider via the server. Without consent only your message is sent.')}</span>
        </label>
        {backend === 'down' && s.settings.aiProvider !== 'ollama-local' && <p className="text-[12px] text-saffron">{t('الخادم الخلفي غير متصل: المساعد السحابي غير متاح في هذه النسخة. اختر «Ollama محلي» أو شغّل الخادم.', 'Backend offline: cloud assistant unavailable here. Choose local Ollama or run the server.')}</p>}
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3" aria-live="polite">
        {!msgs.length && <p className="text-muted">{t('اسأل عن الكود أو اختر مهمة ثم اضغط إرسال. تتضمن الإجابات زر «Apply» لتطبيق الكود المقترح مع معاينة الفرق.', 'Ask about the code or pick a task. Answers with code get an Apply button that opens a diff preview.')}</p>}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'ms-6 rounded-lg bg-panel2 px-3 py-2' : ''}>
            {m.role === 'assistant' ? <Markdown text={m.content} onCode={applyCode} /> : <p className="whitespace-pre-wrap">{m.content}</p>}
            {m.role === 'assistant' && m.task === 'text-to-map' && !m.content.startsWith('⚠') && <button className="btn mt-1" onClick={() => toMap(m.content)}><MapIcon size={13} />{t('إنشاء الخريطة', 'Create the map')}</button>}
            {m.meta && <div className="mt-1 text-[11px] text-muted">{m.meta}</div>}
          </div>
        ))}
        {busy && <p className="flex items-center gap-2 text-synapse"><Loader2 size={14} className="animate-spin" />{t('يفكر…', 'Thinking…')}</p>}
        <div ref={end} />
      </div>
      <form className="flex gap-1.5 border-t border-line p-2" onSubmit={(e) => { e.preventDefault(); send(input || t(TASKS.find((x) => x.id === task)!.ar, TASKS.find((x) => x.id === task)!.en)); }}>
        <textarea className="field min-h-[38px] flex-1 resize-none" rows={2} value={input} onChange={(e) => setInput(e.target.value)} placeholder={sel ? t(`عن: ${sel.label}`, `About: ${sel.label}`) : t('اكتب سؤالك…', 'Ask a question…')} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement).requestSubmit(); } }} />
        {busy && s.settings.aiProvider === 'ollama-local' ? <button type="button" className="btn btn-icon" onClick={() => abort.current?.abort()} aria-label="stop"><Square size={14} /></button>
          : <button className="btn btn-primary btn-icon" disabled={busy} aria-label={t('إرسال', 'Send')}>{task === 'idea-to-code' ? <Wand2 size={14} /> : <Send size={14} />}</button>}
      </form>
    </div>
  );
}
