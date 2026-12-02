import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { useT } from '../i18n';
import { LANG_COLORS, PROGRAMMING, WEB, langName } from '../langMeta';
import { LANG_BY_ID } from '../../core/languages';

export const LangDot = ({ id, size = 10 }: { id: string; size?: number }) => <span className="inline-block shrink-0 rounded-full" style={{ width: size, height: size, background: LANG_COLORS[id] || 'var(--muted)' }} aria-hidden />;

/**
 * One clear place to pick a language.
 * - mode "file": the language of the open code file (re-analyses it)
 * - mode "target": the language a map is turned into by "Generate code"
 */
export function LanguagePicker({ value, onChange, mode, fileName, compact, align = 'start', className = '' }: {
  value: string; onChange: (id: string) => void; mode: 'file' | 'target'; fileName?: string; compact?: boolean; align?: 'start' | 'end'; className?: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const f = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('pointerdown', f); window.addEventListener('keydown', k);
    return () => { window.removeEventListener('pointerdown', f); window.removeEventListener('keydown', k); };
  }, [open]);
  const title = mode === 'file' ? t(`لغة ${fileName || 'الملف'}`, `Language of ${fileName || 'this file'}`) : t('توليد الكود بلغة', 'Generate code in');
  const caption = (id: string) => {
    const l = LANG_BY_ID[id];
    if (mode === 'target') return id === 'html' ? t('صفحة ويب من الخريطة', 'Web page from the map') : id === 'css' ? t('ملف تنسيق', 'Stylesheet') : t('برنامج كامل مع اختبارات', 'Complete program with tests');
    return [t('خريطة', 'Map'), l?.codegen ? t('توليد', 'Generate') : '', l?.run ? t('تشغيل', 'Run') : id === 'html' ? t('معاينة', 'Preview') : ''].filter(Boolean).join(' · ');
  };
  const Item = ({ id }: { id: string }) => (
    <button role="menuitemradio" aria-checked={value === id} className="menu-item" onClick={() => { onChange(id); setOpen(false); }}>
      <LangDot id={id} />
      <span className="min-w-0 flex-1"><span className="block font-medium">{langName(id)}</span><span className="block text-[11.5px] text-muted">{caption(id)}</span></span>
      {value === id && <Check size={16} className="text-brand" />}
    </button>
  );
  return (
    <div ref={ref} className={`relative ${className}`}>
      <button type="button" className={`btn ${compact ? 'px-2.5' : ''}`} onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} title={title} aria-label={`${title}: ${langName(value)}`}>
        <LangDot id={value} />
        <span className={compact ? 'max-w-[64px] truncate' : ''}>{langName(value)}</span>
        <ChevronDown size={14} className="text-muted" />
      </button>
      {open && (
        <div className={`menu top-full mt-1.5 w-[260px] slide-in max-sm:fixed max-sm:inset-x-2 max-sm:top-[calc(60px+env(safe-area-inset-top))] max-sm:max-h-[75dvh] max-sm:w-auto max-sm:overflow-auto ${align === 'end' ? 'end-0' : 'start-0'}`} role="menu" aria-label={title}>
          <div className="px-2.5 pb-1 pt-1 text-[12px] font-semibold text-muted">{title}</div>
          <div className="px-2.5 pt-1 text-[11px] uppercase tracking-wide text-muted">{t('لغات البرمجة', 'Programming')}</div>
          {PROGRAMMING.map((id) => <Item key={id} id={id} />)}
          <div className="mt-1 px-2.5 pt-1 text-[11px] uppercase tracking-wide text-muted">{t('الويب', 'Web')}</div>
          {WEB.map((id) => <Item key={id} id={id} />)}
        </div>
      )}
    </div>
  );
}
