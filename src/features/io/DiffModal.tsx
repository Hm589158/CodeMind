import { diffLines } from 'diff';
import { CheckCircle2, XCircle, AlertTriangle } from 'lucide-react';
import { useApp } from '../../state/store';
import { useT } from '../../shared/i18n';
import { applyPatch } from '../../state/actions';
import { Modal } from '../../shared/ui/Modal';

export function DiffView({ before, after }: { before: string; after: string }) {
  const parts = diffLines(before, after);
  let ln = 0, rn = 0;
  const rows: { t: 'add' | 'del' | 'ctx'; text: string; l?: number; r?: number }[] = [];
  for (const p of parts) {
    const lines = p.value.replace(/\n$/, '').split('\n');
    for (const l of lines) {
      if (p.added) rows.push({ t: 'add', text: l, r: ++rn });
      else if (p.removed) rows.push({ t: 'del', text: l, l: ++ln });
      else rows.push({ t: 'ctx', text: l, l: ++ln, r: ++rn });
    }
  }
  // collapse long unchanged regions
  const keep = new Set<number>();
  rows.forEach((r, i) => { if (r.t !== 'ctx') for (let k = i - 3; k <= i + 3; k++) keep.add(k); });
  const out: (typeof rows[number] | 'gap')[] = [];
  rows.forEach((r, i) => { if (keep.has(i)) out.push(r); else if (out[out.length - 1] !== 'gap') out.push('gap'); });
  return (
    <div className="mono overflow-auto rounded-lg border border-line text-[12.5px] ltr" style={{ textAlign: 'left' }}>
      {out.map((r, i) => r === 'gap' ? <div key={i} className="bg-panel2 px-3 text-muted">⋯</div> : (
        <div key={i} className="flex" style={{ background: r.t === 'add' ? 'color-mix(in srgb, var(--ok) 16%, transparent)' : r.t === 'del' ? 'color-mix(in srgb, var(--danger) 16%, transparent)' : undefined }}>
          <span className="w-10 shrink-0 select-none pe-2 text-end text-muted">{r.l ?? ''}</span>
          <span className="w-10 shrink-0 select-none pe-2 text-end text-muted">{r.r ?? ''}</span>
          <span className="w-4 shrink-0 select-none">{r.t === 'add' ? '+' : r.t === 'del' ? '−' : ' '}</span>
          <pre className="whitespace-pre-wrap">{r.text || ' '}</pre>
        </div>
      ))}
    </div>
  );
}

export function DiffModal() {
  const t = useT();
  const s = useApp();
  const pp = s.pendingPatch;
  if (!pp || !s.project) return null;
  const before = s.project.files.find((f) => f.path === pp.path)?.content || '';
  const r = pp.result;
  return (
    <Modal wide title={t('معاينة التعديل على الكود', 'Preview the code change')} onClose={() => s.setPending(null)}
      footer={<>
        <label className="me-auto flex items-center gap-2 text-[12.5px] text-muted"><input type="checkbox" checked={s.settings.autoApply} onChange={(e) => s.setSettings({ autoApply: e.target.checked })} />{t('طبّق التعديلات الصالحة تلقائيًا', 'Apply valid edits automatically')}</label>
        <button className="btn" onClick={() => s.setPending(null)}>{t('إلغاء', 'Cancel')}</button>
        <button className="btn btn-primary" onClick={() => applyPatch(pp.path, r.code)}>{t('اعتماد التعديل', 'Apply change')}</button>
      </>}>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-[12.5px]">
        {r.valid ? <span className="chip text-ok"><CheckCircle2 size={13} />{t('الكود الناتج سليم نحويًا', 'Result is syntactically valid')}</span>
          : <span className="chip text-danger"><XCircle size={13} />{t(`أخطاء نحوية: ${r.errorsBefore} ← ${r.errorsAfter}`, `Syntax errors: ${r.errorsBefore} → ${r.errorsAfter}`)}</span>}
        <span className="chip mono">{pp.path}</span>
        <span className="chip">{r.changes.length} {t('تغيير', 'change(s)')}</span>
      </div>
      {(r.warnings.length > 0 || r.infoLoss) && (
        <div className="mb-3 space-y-1 rounded-lg border border-line bg-panel2 p-2.5 text-[12.5px]">
          {r.infoLoss && <div className="flex gap-1.5"><AlertTriangle size={14} className="mt-0.5 shrink-0 text-saffron" />{t('سيُعاد توليد هذه التعليمة من الخريطة وقد يتغير تنسيقها الأصلي.', 'This statement will be regenerated from the map; its original formatting may change.')}</div>}
          {r.warnings.map((w, i) => <div key={i} className="flex gap-1.5"><AlertTriangle size={14} className="mt-0.5 shrink-0 text-saffron" />{w}</div>)}
        </div>
      )}
      <DiffView before={before} after={r.code} />
    </Modal>
  );
}
