import { useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair } from 'lucide-react';
import { useApp } from '../../state/store';
import { useT } from '../../shared/i18n';
import { buildPreview } from './preview';
import { webModel } from '../../core/web/model';
import { selectElement, previewRequest } from '../web/nav';

/**
 * Live preview of the project's web page in a sandboxed frame (scripts run, but cannot reach the app).
 * The inspectors can outline elements in it, and "Pick" (or Alt+click) selects an element's topic on the map.
 */
export function PreviewFrame() {
  const t = useT();
  const s = useApp();
  const p = s.project!;
  const active = p.files.find((f) => f.path === p.activeFile);
  const { html, note } = useMemo(() => buildPreview(p.files, active, { inspect: true }), [p.files, active]);
  const frame = useRef<HTMLIFrameElement>(null);
  const pending = useRef<{ orders?: number[]; selector?: string } | null>(previewRequest.current);
  const [pick, setPick] = useState(false);
  const send = (msg: unknown) => frame.current?.contentWindow?.postMessage(msg, '*');

  useEffect(() => {
    const onShow = (e: Event) => { pending.current = (e as CustomEvent).detail; send({ cm: 'highlight', ...pending.current }); };
    const onMsg = (e: MessageEvent) => {
      // only the preview frame of this page can ask: its messages carry nothing but an element number
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const d = e.data as { cm?: string; order?: number };
      if (d?.cm !== 'pick' || typeof d.order !== 'number') return;
      const st = useApp.getState(); const proj = st.project;
      const page = proj?.files.find((f) => f.path === proj.activeFile && f.lang === 'html');
      const m = page && proj ? webModel(proj.files, page.path) : null;
      const el = m?.dom.all[d.order];
      if (el) { selectElement(el); send({ cm: 'highlight', orders: [el.order] }); }
      setPick(false); send({ cm: 'pick-mode', on: false });
    };
    window.addEventListener('cm-preview', onShow);
    window.addEventListener('message', onMsg);
    return () => { window.removeEventListener('cm-preview', onShow); window.removeEventListener('message', onMsg); };
  }, []);

  if (note === 'no-html') return <p className="p-3 text-[13px] text-muted">{t('أضف ملف HTML لمعاينة هذا التنسيق.', 'Add an HTML file to preview this stylesheet.')}</p>;
  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col">
      <iframe ref={frame} title={t('معاينة الصفحة', 'Page preview')} sandbox="allow-scripts allow-modals allow-forms" srcDoc={html} className="h-full min-h-[160px] w-full flex-1 border-0 bg-white"
        // a new page (after an edit): outline again what was asked for
        onLoad={() => { if (pending.current) send({ cm: 'highlight', ...pending.current }); if (pick) send({ cm: 'pick-mode', on: true }); }} />
      <button className={`btn absolute bottom-2 end-2 h-8 shadow ${pick ? 'btn-primary' : 'bg-panel'}`} aria-pressed={pick}
        title={t('اختر عنصرًا في المعاينة لعرضه في الخريطة (أو Alt+نقرة)', 'Pick an element in the preview to show it on the map (or Alt+click)')}
        onClick={() => { const on = !pick; setPick(on); send({ cm: 'pick-mode', on }); if (!on) { pending.current = null; send({ cm: 'clear' }); } }}>
        <Crosshair size={14} />{t('اختيار', 'Pick')}
      </button>
    </div>
  );
}
