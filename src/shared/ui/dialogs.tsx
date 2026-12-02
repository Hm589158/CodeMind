import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { Modal } from './Modal';
import { trNow } from '../i18n';

/** In-app replacements for window.prompt / confirm / alert (work inside sandboxed frames, styled, RTL-aware). */
interface D { kind: 'text' | 'confirm' | 'info'; title: string; value?: string; danger?: boolean; resolve: (v: string | boolean | null) => void }
const useDialog = create<{ d: D | null }>(() => ({ d: null }));

export const askText = (title: string, value = '') => new Promise<string | null>((resolve) => useDialog.setState({ d: { kind: 'text', title, value, resolve: (v) => resolve(v as string | null) } }));
export const askConfirm = (title: string, danger = false) => new Promise<boolean>((resolve) => useDialog.setState({ d: { kind: 'confirm', title, danger, resolve: (v) => resolve(!!v) } }));
export const tell = (title: string) => new Promise<void>((resolve) => useDialog.setState({ d: { kind: 'info', title, resolve: () => resolve() } }));

export function DialogHost() {
  const d = useDialog((s) => s.d);
  const [v, setV] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (d) { setV(d.value || ''); setTimeout(() => ref.current?.select(), 30); } }, [d]);
  if (!d) return null;
  const close = (r: string | boolean | null) => { useDialog.setState({ d: null }); d.resolve(r); };
  return (
    <Modal title={d.title} onClose={() => close(d.kind === 'confirm' ? false : null)}
      footer={<>
        {d.kind !== 'info' && <button className="btn" onClick={() => close(d.kind === 'confirm' ? false : null)}>{trNow('إلغاء', 'Cancel')}</button>}
        <button className={`btn ${d.danger ? 'border-danger text-danger' : 'btn-primary'}`} onClick={() => close(d.kind === 'text' ? v : true)}>{d.kind === 'confirm' ? trNow('تأكيد', 'Confirm') : trNow('موافق', 'OK')}</button>
      </>}>
      {d.kind === 'text' && <input ref={ref} className="field" autoFocus value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') close(v); }} aria-label={d.title} />}
    </Modal>
  );
}
