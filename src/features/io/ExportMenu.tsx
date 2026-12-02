import { useEffect, useState } from 'react';
import { toPng, toJpeg, toSvg } from 'html-to-image';
import JSZip from 'jszip';
import { Share2, Download, Link2, Loader2, Trash2 } from 'lucide-react';
import { useApp, currentRoot } from '../../state/store';
import { useT } from '../../shared/i18n';
import { exportTarget, lastGraph } from '../canvas/registry';
import { download, projectZip } from '../../state/actions';
import { toMarkdown, toOPML, toFreeMind, toXMindContent } from '../../core/formats';
import { toMermaidMindmap, toMermaidFlow } from '../../core/diagrams';
import { Modal } from '../../shared/ui/Modal';
import { api, ApiError } from '../../shared/api';

const bg = () => getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim();
const filter = (n: HTMLElement) => !(n.classList?.contains('react-flow__minimap') || n.classList?.contains('react-flow__controls') || n.classList?.contains('no-print') || n.classList?.contains('mm-ui'));

export async function exportImage(kind: 'png' | 'jpg' | 'svg' | 'pdf', name: string) {
  const target = exportTarget.current?.(); if (!target) return;
  const { el, width, height, style } = target;
  const big = (width || 0) * (height || 0) > 16e6;
  const opts = { backgroundColor: bg(), pixelRatio: big ? 1 : 2.5, filter, width, height, style };
  if (kind === 'png') download(`${name}.png`, await (await fetch(await toPng(el, opts))).blob());
  if (kind === 'jpg') download(`${name}.jpg`, await (await fetch(await toJpeg(el, { ...opts, quality: 0.95 }))).blob());
  if (kind === 'svg') download(`${name}.svg`, await (await fetch(await toSvg(el, { backgroundColor: bg(), filter, width, height, style }))).blob());
  if (kind === 'pdf') {
    const { jsPDF } = await import('jspdf');
    const data = await toPng(el, opts);
    const img = new Image(); img.src = data; await img.decode();
    const landscape = img.width >= img.height;
    const pdf = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
    const pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight();
    const r = Math.min((pw - 40) / img.width, (ph - 40) / img.height);
    pdf.addImage(data, 'PNG', (pw - img.width * r) / 2, (ph - img.height * r) / 2, img.width * r, img.height * r);
    pdf.save(`${name}.pdf`);
  }
}

function standaloneHTML(title: string, root: ReturnType<typeof currentRoot>, svg: string): string {
  const esc = (x: string) => x.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
  const rec = (n: NonNullable<typeof root>): string => `<li><span>${esc(n.label || n.name || n.kind)}</span>${n.children.filter((c) => !c.props.inline && c.kind !== 'comment').length ? `<ul>${n.children.filter((c) => !c.props.inline && c.kind !== 'comment').map(rec).join('')}</ul>` : ''}</li>`;
  return `<!doctype html><html lang="en" dir="auto"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font-family:system-ui,sans-serif;margin:2rem;background:#F5F7FB;color:#1A2240}ul{list-style:none;padding-inline-start:1.2rem;border-inline-start:1px solid #D6DCEB}li{margin:.25rem 0}span{cursor:pointer;font-family:ui-monospace,monospace;font-size:13px}li.c>ul{display:none}li.c>span::after{content:" …"}figure{margin:0 0 2rem;overflow:auto;border:1px solid #D6DCEB;border-radius:8px;background:#fff}</style>
<h1>${esc(title)}</h1>${svg ? `<figure>${svg}</figure>` : ''}<ul>${root ? rec(root) : ''}</ul>
<script>document.querySelectorAll('li>span').forEach(s=>s.onclick=()=>s.parentElement.classList.toggle('c'))</script></html>`;
}

export function ExportMenu({ onClose, anchor }: { onClose: () => void; anchor?: 'map' | 'all' }) {
  const t = useT();
  const s = useApp();
  const p = s.project!;
  const root = currentRoot(s);
  const [busy, setBusy] = useState('');
  const name = p.name.replace(/[^\w؀-ۿ-]+/g, '_');
  const run = async (label: string, fn: () => Promise<void> | void) => { setBusy(label); try { await fn(); } catch (e) { s.log_('error', String(e)); } setBusy(''); };
  const file = p.files.find((f) => f.path === p.activeFile);
  const items: [string, string, () => Promise<void> | void][] = [
    ['PNG', t('صورة عالية الدقة', 'High-resolution image'), () => exportImage('png', name)],
    ['JPG', t('صورة مضغوطة', 'Compressed image'), () => exportImage('jpg', name)],
    ['SVG', t('رسم متجهي', 'Vector graphic'), () => exportImage('svg', name)],
    ['PDF', t('مستند للطباعة', 'Printable document'), () => exportImage('pdf', name)],
    [t('طباعة', 'Print'), t('اطبع الخريطة الحالية', 'Print the current map'), () => window.print()],
    ['JSON', t('المشروع كاملًا', 'Full project'), () => download(`${name}.codemind.json`, JSON.stringify({ format: 'codemind', version: 1, project: p }, null, 2), 'application/json')],
    ['Mermaid', t('المخطط الحالي بصيغة Mermaid', 'Current diagram as Mermaid'), () => download(`${name}.mmd`, lastGraph.current?.mermaid || (s.diagram === 'mindmap' && root ? toMermaidMindmap(root) : lastGraph.current ? toMermaidFlow(lastGraph.current) : ''))],
    ['Markdown', t('مخطط نصي', 'Outline'), () => root && download(`${name}.md`, toMarkdown(root))],
    ['HTML', t('صفحة تفاعلية مستقلة', 'Standalone interactive page'), async () => { const tg = exportTarget.current?.(); const svg = tg ? await toSvg(tg.el, { backgroundColor: bg(), filter, width: tg.width, height: tg.height, style: tg.style }).then((u) => decodeURIComponent(u.split(',')[1])) : ''; download(`${name}.html`, standaloneHTML(p.name, root, svg), 'text/html'); }],
    ['OPML', t('لبرامج المخططات', 'For outliners'), () => root && download(`${name}.opml`, toOPML(root), 'text/xml')],
    ['FreeMind', '.mm', () => root && download(`${name}.mm`, toFreeMind(root), 'text/xml')],
    ['XMind', t('XMind 2020+ (العقد والملاحظات فقط)', 'XMind 2020+ (nodes and notes only)'), async () => { if (!root) return; const z = new JSZip(); z.file('content.json', JSON.stringify(toXMindContent(root))); z.file('metadata.json', JSON.stringify({ creator: { name: 'CodeMind AI' } })); z.file('manifest.json', JSON.stringify({ 'file-entries': { 'content.json': {}, 'metadata.json': {} } })); download(`${name}.xmind`, await z.generateAsync({ type: 'blob' })); }],
    ['ZIP', t('المشروع مع ملفات الكود', 'Project with code files'), async () => download(`${name}.zip`, await projectZip(p))],
    ...(file ? [[t('الكود', 'Code'), file.path, () => download(file.path.split('/').pop()!, file.content)] as [string, string, () => void]] : []),
  ];
  return (
    <Modal title={t('تصدير', 'Export')} onClose={onClose}>
      <div className="grid gap-1 sm:grid-cols-2">
        {items.filter((_, i) => anchor !== 'map' || i < 12).map(([k, d, fn]) => (
          <button key={k} className="flex items-start gap-2 rounded-lg border border-line px-3 py-2 text-start hover:border-synapse disabled:opacity-50" disabled={!!busy || (!root && i0(k))} onClick={() => run(k, fn)}>
            <Download size={14} className="mt-1 shrink-0 text-synapse" /><span><span className="block font-semibold">{k}</span><span className="text-[12px] text-muted">{d}</span></span>
          </button>
        ))}
      </div>
      {busy && <p className="mt-3 flex items-center gap-2 text-synapse"><Loader2 size={14} className="animate-spin" />{busy}</p>}
      <p className="mt-3 text-[12px] text-muted">{t('تُصدَّر الصور للمخطط المعروض حاليًا بنفس مستوى التفصيل والطي.', 'Images capture the diagram currently shown, with the same detail level and folding.')}</p>
      {window.self !== window.top && <p className="mt-2 text-[12px] text-saffron">{t('أنت تستخدم نسخة معاينة مضمّنة قد تمنع التنزيلات. شغّل CodeMind من نسختك المستضافة لتنزيل الملفات، أو انسخ الكود من نافذة «إلى كود».', 'You are in an embedded preview that may block downloads. Run your own hosted copy to download files, or copy code from the To code dialog.')}</p>}
    </Modal>
  );
}
const i0 = (k: string) => ['Markdown', 'OPML', 'FreeMind', 'XMind'].includes(k);

export function ShareModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  const s = useApp();
  const p = s.project!;
  const [state, setState] = useState<'idle' | 'busy' | 'nobackend' | 'login'>('idle');
  const [links, setLinks] = useState<{ token: string; role: string; email?: string }[]>([]);
  const [email, setEmail] = useState('');
  const [err, setErr] = useState('');
  const url = (tk: string) => `${location.origin}${location.pathname}#/shared/${tk}`;
  useEffect(() => {
    (async () => {
      if (!(await api.health())) { setState('nobackend'); return; }
      if (!s.user) { setState('login'); return; }
      if (p.cloudId) setLinks(await api.listShares(p.cloudId).catch(() => []));
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const ensureCloud = async () => {
    const r = await api.saveProject(p.cloudId, p.name, p, p.cloudVersion);
    s.patchProject({ cloudId: r.id, cloudVersion: r.version });
    return r.id;
  };
  const create = async (role: 'view' | 'edit') => {
    setState('busy'); setErr('');
    try { const id = await ensureCloud(); const r = await api.share(id, role, role === 'edit' ? email || undefined : undefined); setLinks([...links, { token: r.token, role, email }]); navigator.clipboard?.writeText(url(r.token)); }
    catch (e) { setErr(e instanceof ApiError && e.status === 409 ? t('تعارض: تم تعديل النسخة السحابية من مستخدم آخر بعد آخر مزامنة لك. صدّر نسختك ثم افتح الرابط المشترك لمقارنة التعديلات.', 'Conflict: the cloud copy was changed by someone else since your last sync. Export your copy, then open the shared link to compare.') : e instanceof ApiError ? e.message : String(e)); }
    setState('idle');
  };
  return (
    <Modal title={t('المشاركة', 'Share')} onClose={onClose}>
      {state === 'nobackend' && <div className="space-y-2"><p>{t('المشاركة بالروابط والتعاون اللحظي تتطلب تشغيل الخادم الخلفي لـ CodeMind (مضمّن في المشروع، راجع README). في هذه النسخة يمكنك:', 'Link sharing and live collaboration need the CodeMind backend (included, see README). In this build you can:')}</p>
        <ul className="list-disc ps-5 text-muted"><li>{t('تصدير المشروع كملف JSON أو ZIP وإرساله.', 'Export the project as JSON or ZIP and send it.')}</li><li>{t('ضبط عنوان الخادم من الإعدادات إن كان لديك خادم.', 'Set the backend URL in Settings if you run one.')}</li></ul></div>}
      {state === 'login' && <p>{t('سجّل الدخول لمشاركة المشروع. ', 'Sign in to share this project. ')}<a className="text-synapse underline" href="#/login">{t('تسجيل الدخول', 'Sign in')}</a></p>}
      {(state === 'idle' || state === 'busy') && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <button className="btn" onClick={() => create('view')} disabled={state === 'busy'}><Link2 size={14} />{t('رابط للعرض فقط', 'View-only link')}</button>
          </div>
          <div className="flex gap-2">
            <input className="field" type="email" placeholder={t('بريد المستخدم المصرح له بالتعديل', 'Email of the authorised editor')} value={email} onChange={(e) => setEmail(e.target.value)} />
            <button className="btn" onClick={() => create('edit')} disabled={state === 'busy' || !email}><Share2 size={14} />{t('رابط تعديل', 'Edit link')}</button>
          </div>
          {err && <p className="text-danger">{err}</p>}
          <ul className="space-y-1">
            {links.map((l) => (
              <li key={l.token} className="flex items-center gap-2 text-[12px]">
                <span className="chip">{l.role === 'edit' ? t('تعديل', 'edit') : t('عرض', 'view')}</span>
                <input className="field mono ltr h-7" readOnly value={url(l.token)} onFocus={(e) => e.target.select()} />
                <button className="btn btn-ghost btn-icon" aria-label="revoke" onClick={async () => { await api.revokeShare(p.cloudId!, l.token); setLinks(links.filter((x) => x.token !== l.token)); }}><Trash2 size={13} /></button>
              </li>
            ))}
          </ul>
          <p className="text-[12px] text-muted">{t('روابط التعديل تتطلب أن يسجل المستخدم الدخول بنفس البريد. يمكنك إلغاء أي رابط في أي وقت.', 'Edit links require the person to sign in with that email. Revoke any link at any time.')}</p>
        </div>
      )}
    </Modal>
  );
}
