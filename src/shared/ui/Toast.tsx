import { useEffect } from 'react';
import { AlertTriangle, XCircle, X } from 'lucide-react';
import { useApp } from '../../state/store';
import { useT } from '../i18n';

/** Shows the last warning or error for a few seconds, so an action that could not be done never fails silently. */
export function Toast() {
  const t = useT();
  const toast = useApp((s) => s.toast);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => { if (useApp.getState().toast?.ts === toast.ts) useApp.setState({ toast: null }); }, toast.level === 'error' ? 9000 : 6500);
    return () => clearTimeout(id);
  }, [toast]);
  if (!toast) return null;
  const err = toast.level === 'error';
  return (
    <div className="no-print pointer-events-none fixed inset-x-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[70] flex justify-center md:bottom-6">
      <div role="alert" className={`pill slide-in pointer-events-auto flex max-w-[560px] items-start gap-2.5 px-3.5 py-2.5 text-[13px] leading-5 shadow-[var(--shadow-lg)] ${err ? 'border-danger/40' : ''}`}>
        {err ? <XCircle size={17} className="mt-0.5 shrink-0 text-danger" /> : <AlertTriangle size={17} className="mt-0.5 shrink-0 text-saffron" />}
        <span className="min-w-0 flex-1" dir="auto">{toast.msg}</span>
        <button className="icon-btn -my-1 -me-1 h-7 w-7" onClick={() => useApp.setState({ toast: null })} aria-label={t('إغلاق', 'Close')}><X size={14} /></button>
      </div>
    </div>
  );
}
