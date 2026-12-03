import { useMemo } from 'react';
import { useApp } from '../../state/store';
import { useT } from '../../shared/i18n';
import { buildPreview } from './preview';

/** Live preview of the project's web page in a sandboxed frame (scripts run, but cannot reach the app). */
export function PreviewFrame() {
  const t = useT();
  const s = useApp();
  const p = s.project!;
  const active = p.files.find((f) => f.path === p.activeFile);
  const { html, note } = useMemo(() => buildPreview(p.files, active), [p.files, active]);
  if (note === 'no-html') return <p className="p-3 text-[13px] text-muted">{t('أضف ملف HTML لمعاينة هذا التنسيق.', 'Add an HTML file to preview this stylesheet.')}</p>;
  return <iframe title={t('معاينة الصفحة', 'Page preview')} sandbox="allow-scripts allow-modals allow-forms" srcDoc={html} className="h-full min-h-[160px] w-full flex-1 border-0 bg-white" />;
}
