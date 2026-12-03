import { useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useApp } from '../../state/store';
import { useT } from '../i18n';

/** "A new version is ready": the work is saved, then the page switches to the new version. */
export function UpdateBanner() {
  const t = useT();
  const ready = useApp((s) => s.updateReady);
  const [later, setLater] = useState(false);
  if (!ready || later) return null;
  const update = async () => {
    try { const s = useApp.getState(); if (s.project) await s.save(); } catch { /* saving is best effort */ }
    ready();
  };
  return (
    <div className="no-print fixed inset-x-3 top-[calc(8px+env(safe-area-inset-top))] z-[80] flex justify-center">
      <div role="status" className="pill slide-in flex max-w-[520px] items-center gap-2.5 px-3.5 py-2 text-[13px] shadow-[var(--shadow-lg)]">
        <RefreshCw size={16} className="shrink-0 text-brand" />
        <span className="min-w-0 flex-1">{t('نسخة جديدة من CodeMind جاهزة.', 'A new version of CodeMind is ready.')}</span>
        <button className="btn btn-primary h-8" onClick={update}>{t('تحديث الآن', 'Update now')}</button>
        <button className="icon-btn h-8 w-8" onClick={() => setLater(true)} aria-label={t('لاحقًا', 'Later')}><X size={15} /></button>
      </div>
    </div>
  );
}
