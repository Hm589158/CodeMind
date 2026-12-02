import { useRef, useState } from 'react';
import { Upload, FolderOpen, GitBranch as Github, FileCode2, Image as ImageIcon, ListTree, Loader2 } from 'lucide-react';
import { useApp } from '../../state/store';
import { useT } from '../../shared/i18n';
import { Modal } from '../../shared/ui/Modal';
import { readUploads, importGitHub, createProject } from '../../state/actions';
import { engine } from '../../engine/client';
import { LANGUAGES, LANG_BY_ID } from '../../core/languages';
import { fromIndentedText, toMarkdown, fromMarkdown, fixBranches } from '../../core/formats';
import type { CNode } from '../../core/types';
import { api } from '../../shared/api';

type Tab = 'paste' | 'files' | 'github' | 'map' | 'image' | 'text';

export function ImportModal({ onClose, intoProject = true, initial = 'paste' }: { onClose: () => void; intoProject?: boolean; initial?: Tab }) {
  const t = useT();
  const s = useApp();
  const [tab, setTab] = useState<Tab>(initial);
  const [code, setCode] = useState('');
  const [lang, setLang] = useState('auto');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<string[]>([]);
  const [outline, setOutline] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);
  const mapRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLInputElement>(null);
  const hasProject = intoProject && !!s.project;

  const finishFiles = async (files: { path: string; content: string; lang: string }[], label: string) => {
    if (!files.length) return;
    if (hasProject) { for (const f of files) s.addFile(f); onClose(); }
    else await createProject({ name: label, mode: 'code', files });
    onClose();
  };
  const finishMap = async (root: CNode) => {
    fixBranches(root);
    if (hasProject && s.project!.mode === 'design') { s.setMap(root); onClose(); return; }
    await createProject({ name: root.name || t('خريطة مستوردة', 'Imported map'), mode: 'design', map: root });
    onClose();
  };

  const paste = async () => {
    if (!code.trim()) return;
    setBusy('…');
    const l = lang === 'auto' ? await engine.detect(code) : lang;
    const ext = LANG_BY_ID[l].exts[0];
    await finishFiles([{ path: name.trim() ? (name.includes('.') ? name.trim() : `${name.trim()}.${ext}`) : `main.${ext}`, content: code, lang: l }], name || t('كود ملصوق', 'Pasted code'));
    setBusy('');
  };
  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(t('جارٍ القراءة…', 'Reading…'));
    const r = await readUploads(list);
    setMsg(r.skipped.map((x) => t('تم التخطي: ', 'Skipped: ') + x));
    if (r.maps.length) await finishMap(r.maps[0]);
    else await finishFiles(r.files, list[0].name.replace(/\.zip$/, '') || 'project');
    setBusy('');
  };
  const github = async () => {
    setBusy(t('جارٍ الاتصال بـ GitHub…', 'Contacting GitHub…'));
    try { const files = await importGitHub(url, (m) => setBusy(m)); await finishFiles(files, url.split('/').slice(-1)[0]); }
    catch (e) { setMsg([String((e as Error).message)]); }
    setBusy('');
  };
  const image = async (f: File | undefined) => {
    if (!f) return;
    if (!s.settings.aiConsent) { setMsg([t('فعّل الموافقة على إرسال البيانات للذكاء الاصطناعي من الإعدادات أولًا.', 'Enable AI data consent in Settings first.')]); return; }
    if (f.size > 5 * 1024 * 1024) { setMsg([t('الصورة أكبر من 5MB', 'Image larger than 5MB')]); return; }
    setBusy(t('جارٍ التعرف على الخريطة من الصورة…', 'Reading the map from the image…'));
    try {
      const b64 = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(f); });
      const r = await api.ai({ provider: s.settings.aiProvider, model: s.settings.aiModel || undefined, task: 'image-to-map', level: 2, lang: s.settings.lang, messages: [{ role: 'user', content: 'Extract every node and its hierarchy from this mind map image.' }], image: b64, schema: 'outline' });
      setOutline(String((r.json as { outline?: string })?.outline || r.text));
    } catch (e) { setMsg([t('يتطلب الخادم الخلفي ومزود ذكاء اصطناعي يدعم الصور: ', 'Requires the backend and a vision-capable AI provider: ') + String((e as Error).message)]); }
    setBusy('');
  };

  const tabs: [Tab, string, typeof Upload][] = [['paste', t('لصق كود', 'Paste code'), FileCode2], ['files', t('ملفات / مجلد / ZIP', 'Files / folder / ZIP'), Upload], ['github', 'GitHub', Github], ['map', t('ملف خريطة', 'Map file'), ListTree], ['text', t('نص مهيكل', 'Outline text'), ListTree], ['image', t('صورة خريطة', 'Map image'), ImageIcon]];
  return (
    <Modal wide title={t('استيراد', 'Import')} onClose={onClose}>
      <div className="mb-3 flex flex-wrap gap-1 border-b border-line" role="tablist">
        {tabs.map(([k, l, I]) => <button key={k} role="tab" aria-selected={tab === k} className="tab flex items-center gap-1.5" onClick={() => setTab(k)}><I size={13} />{l}</button>)}
      </div>
      {tab === 'paste' && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <select className="field" value={lang} onChange={(e) => setLang(e.target.value)} aria-label={t('اللغة', 'Language')}>
              <option value="auto">{t('اكتشاف تلقائي للغة', 'Detect language automatically')}</option>
              {LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <input className="field" placeholder={t('اسم الملف (اختياري)', 'File name (optional)')} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <textarea className="field mono ltr" rows={14} value={code} onChange={(e) => setCode(e.target.value)} placeholder="def hello():&#10;    print('Hello')" aria-label="code" />
          <button className="btn btn-primary" onClick={paste} disabled={!code.trim() || !!busy}>{t('حلّل الكود', 'Analyze code')}</button>
        </div>
      )}
      {tab === 'files' && (
        <div className="space-y-3">
          <p className="text-muted">{t('يُقبل حتى 2000 ملف، و2MB للملف، و40MB للمشروع. تُتخطى مجلدات node_modules و.git و build تلقائيًا. تُقرأ الملفات كنص فقط ولا يُنفَّذ أي شيء منها.', 'Up to 2000 files, 2MB per file, 40MB per project. node_modules, .git and build folders are skipped. Files are only read as text, nothing is executed.')}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn" onClick={() => fileRef.current?.click()}><Upload size={14} />{t('ملفات أو ZIP', 'Files or ZIP')}</button>
            <button className="btn" onClick={() => dirRef.current?.click()}><FolderOpen size={14} />{t('مجلد مشروع', 'Project folder')}</button>
          </div>
          <input ref={fileRef} type="file" multiple hidden onChange={(e) => upload(e.target.files)} accept={LANGUAGES.flatMap((l) => l.exts.map((x) => '.' + x)).concat(['.zip']).join(',')} />
          <input ref={dirRef} type="file" hidden onChange={(e) => upload(e.target.files)} {...({ webkitdirectory: '', directory: '' } as Record<string, string>)} />
        </div>
      )}
      {tab === 'github' && (
        <div className="space-y-2">
          <input className="field ltr" placeholder="https://github.com/owner/repo" value={url} onChange={(e) => setUrl(e.target.value)} />
          <p className="text-[12px] text-muted">{t('مستودعات عامة فقط، حتى 300 ملف برمجي. يتطلب اتصالًا بالإنترنت؛ GitHub يحدد 60 طلبًا في الساعة بدون حساب.', 'Public repositories only, up to 300 code files. Needs internet; GitHub allows 60 unauthenticated requests/hour.')}</p>
          <button className="btn btn-primary" onClick={github} disabled={!url || !!busy}><Github size={14} />{t('استيراد المستودع', 'Import repository')}</button>
        </div>
      )}
      {tab === 'map' && (
        <div className="space-y-2">
          <p className="text-muted">XMind (.xmind 2020+), FreeMind (.mm), OPML, Markdown, Mermaid mindmap, JSON.</p>
          <button className="btn" onClick={() => mapRef.current?.click()}><Upload size={14} />{t('اختر ملف خريطة', 'Choose a map file')}</button>
          <input ref={mapRef} type="file" hidden accept=".xmind,.mm,.opml,.md,.markdown,.mmd,.mermaid,.json,.xml" onChange={(e) => upload(e.target.files)} />
          <p className="text-[12px] text-muted">{t('العناوين مثل «if x > 3» و«for i in 1..10» و«def add(a, b)» و«print total» تتحول إلى عقد برمجية قابلة للتحويل إلى كود؛ غيرها يبقى ملاحظات.', 'Labels like "if x > 3", "for i in 1..10", "def add(a, b)", "print total" become code nodes; anything else stays a note.')}</p>
        </div>
      )}
      {tab === 'text' && (
        <div className="space-y-2">
          <p className="text-muted">{t('اكتب الخريطة كقائمة مسافات بادئة (مسافتان لكل مستوى) أو Markdown:', 'Write the map as an indented list (2 spaces per level) or Markdown:')}</p>
          <textarea className="field mono ltr" rows={12} value={outline} onChange={(e) => setOutline(e.target.value)} placeholder={'Grades\n  def classify(score: int) -> str\n    if score >= 90\n      return "A"\n    else\n      return "F"\n  for s in [95, 40]\n    print s, classify(s)'} />
          <button className="btn btn-primary" disabled={!outline.trim()} onClick={() => finishMap(/^#|^\s*[-*]/m.test(outline) ? fromMarkdown(outline) : fromIndentedText(outline.split('\n').slice(1).join('\n'), outline.split('\n')[0].trim() || 'Map'))}>{t('إنشاء الخريطة', 'Create map')}</button>
        </div>
      )}
      {tab === 'image' && (
        <div className="space-y-2">
          <p className="text-muted">{t('ارفع صورة لخريطة مرسومة يدويًا أو إلكترونيًا. يستخرج الذكاء الاصطناعي العقد والعلاقات، ثم تراجعها وتصححها هنا قبل إنشاء الخريطة.', 'Upload a photo or screenshot of a mind map. AI extracts nodes and links; you review and fix them here before creating the map.')}</p>
          <button className="btn" onClick={() => imgRef.current?.click()}><ImageIcon size={14} />{t('اختر صورة', 'Choose image')}</button>
          <input ref={imgRef} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={(e) => image(e.target.files?.[0])} />
          {outline && <>
            <label className="label">{t('راجع العناصر المستخرجة وصححها:', 'Review and correct the extracted items:')}</label>
            <textarea className="field mono ltr" rows={12} value={outline} onChange={(e) => setOutline(e.target.value)} />
            <button className="btn btn-primary" onClick={() => finishMap(fromMarkdown(outline.startsWith('#') ? outline : toMarkdown(fromIndentedText(outline))))}>{t('إنشاء الخريطة', 'Create map')}</button>
          </>}
        </div>
      )}
      {busy && <p className="mt-3 flex items-center gap-2 text-synapse"><Loader2 size={14} className="animate-spin" />{busy}</p>}
      {msg.length > 0 && <ul className="mt-3 max-h-32 space-y-0.5 overflow-auto text-[12px] text-saffron">{msg.map((m, i) => <li key={i}>{m}</li>)}</ul>}
    </Modal>
  );
}
