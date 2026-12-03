import { useEffect, useRef, useState } from 'react';
import { useT } from '../../shared/i18n';
import { KIND_NAME } from '../../shared/kinds';
import { nodeFromLabel } from '../../core/formats';
import { isCoarse } from '../../shared/useDevice';
import { nodeStyle, fontSize, MONO_FONT, SANS_FONT, isMono } from './theme';
import type { MapNode, Pt } from './layout';

/** In-place editor of a topic's text, with a hint of what the text becomes (an idea, or a code element). */
export function EditBox({ n, p, text, onDone, onTab, hint, caretEnd }: { n: MapNode; p: Pt; text: string; onDone: (t: string | null) => void; onTab: (t: string) => void; hint?: boolean; caretEnd?: boolean }) {
  const t = useT();
  const st = nodeStyle(n.depth, n.boxed);
  const [v, setV] = useState(text);
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  useEffect(() => { const el = ref.current; if (el) { el.focus(); if (text.length > 1 && !caretEnd) el.select(); else el.setSelectionRange(el.value.length, el.value.length); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const finish = (val: string | null) => { if (done.current) return; done.current = true; onDone(val); };
  const lines = Math.max(1, v.split('\n').length);
  const w = Math.max(p.w, Math.min(420, v.length * (st.font * 0.62) + st.padX * 2 + 24));
  const h = Math.max(p.h + 4, lines * st.lineHeight + st.padY * 2 + 6);
  // what the typed text becomes: an idea (plain text) or a code element (if, loop, print, <p>, color: red …)
  const kind = hint && v.trim() && n.depth > 0 ? nodeFromLabel(v.trim()).kind : null;
  return (
    <>
    {kind && (
      <div className="mm-ui pointer-events-none absolute z-20 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11.5px] text-muted shadow-sm" style={{ left: p.x, top: p.y - p.h / 2 + h + 4 }}>
        {kind === 'note' ? <>💡 {t('فكرة (نص)', 'Idea (text)')}</> : <><span className="text-brand">{'</>'}</span>{t('كود:', 'Code:')} <b className="text-text">{t(...(KIND_NAME[kind] || [kind, kind]))}</b></>}
      </div>
    )}
    <textarea
      ref={ref} value={v} dir="auto" spellCheck={false}
      className="mm-edit mm-ui absolute z-20 resize-none rounded-lg border-2 border-brand bg-surface shadow-lg outline-none"
      style={{ left: p.x - w / 2, top: p.y - p.h / 2 - 2, width: w, height: h, padding: `${st.padY}px ${st.padX}px`, fontSize: isCoarse() ? Math.max(16, fontSize(st, n.mono, n.depth)) : fontSize(st, n.mono, n.depth), lineHeight: `${st.lineHeight}px`, fontWeight: st.weight, fontFamily: isMono(n.mono, n.depth) ? MONO_FONT : SANS_FONT, color: 'var(--text)' }}
      onChange={(e) => setV(e.target.value)}
      onPointerDown={(e) => e.stopPropagation()} enterKeyHint="done"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(v); }
        else if (e.key === 'Escape') { e.preventDefault(); finish(null); }
        else if (e.key === 'Tab') { e.preventDefault(); if (!done.current) { done.current = true; onTab(v); } }
      }}
      onBlur={() => finish(v)}
    />
    </>
  );
}
