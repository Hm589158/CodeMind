import { useEffect, useMemo, useState } from 'react';
import { Plus, Check, Zap, Trash2 } from 'lucide-react';
import { useT } from '../../shared/i18n';
import { elementJs, type WebModel, type Certainty } from '../../core/web/model';
import { addJs, replaceAt, scopeSelector, type Scope, type Place } from '../../core/web/edit';
import { attr, type El } from '../../core/web/dom';
import { EVENTS } from '../../core/webLinks';
import { Section, CertaintyBadge, CodeLink, ScopePicker, PlacePicker, defaultPlace, ErrorNote, FnBox, inp } from './ui';
import { applyEdit } from './nav';

const TEMPLATES: [string, string, string][] = [
  ['رسالة', 'Message', "alert('Hello!');"],
  ['تغيير النص', 'Change text', "event.currentTarget.textContent = 'Done!';"],
  ['تبديل صنف', 'Toggle a class', "event.currentTarget.classList.toggle('active');"],
  ['إظهار/إخفاء', 'Show / hide', "const box = document.querySelector('.box');\nbox.hidden = !box.hidden;"],
];

/**
 * The Behaviour tab of an element: the event listeners that reach it (directly, through a class or tag, or by
 * delegation), its on…="" attributes, the JavaScript that finds it, changes its classes or its style, and the
 * functions involved — each editable where it is written — plus a new handler for a chosen scope and place.
 */
export function BehaviourPanel({ m, el, onInspect }: { m: WebModel; el: El; onInspect: (k: 'class' | 'id', n: string) => void }) {
  const t = useT();
  const js = useMemo(() => elementJs(m, el), [m, el]);
  const count = js.listeners.length + js.inline.length;
  return (
    <div className="space-y-1">
      {m.js.missing.length > 0 && <p className="text-[11.5px] text-saffron">{t('ملفات غير موجودة في المشروع:', 'Not in the project:')} {m.js.missing.join(', ')}</p>}
      <Section id="b-events" title={t('الأحداث', 'Events')} count={count}>
        {count === 0 && <p className="text-muted">{t('لا يستمع شيء لأحداث هذا العنصر بعد.', 'Nothing listens to this element yet.')}</p>}
        {js.listeners.map(({ l, certainty, delegated, fns }) => (
          <CodeBox key={'l' + l.path + l.start} m={m} path={l.path} start={l.start} end={l.end} line={l.line} certainty={certainty}
            head={<><Zap size={12} className="shrink-0 text-saffron" /><b className="font-mono text-[12px]">{l.event}</b>
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted">{l.target.lookup?.text || l.target.global || l.target.name}</span>
              {delegated && <span className="chip h-5 px-1.5 text-[10.5px]" title={l.delegate?.join(', ')}>{t('مفوَّض', 'delegated')}</span>}</>}
            note={fns.length ? `${t('يستدعي', 'Calls')} ${fns.map((f) => f.name + '()').join(', ')}` : undefined} />
        ))}
        {js.inline.map((h) => (
          <CodeBox key={'i' + h.start} m={m} path={h.path} start={h.start} end={h.end} line={h.line} certainty="confirmed" oneLine
            head={<><Zap size={12} className="shrink-0 text-saffron" /><b className="font-mono text-[12px]">on{h.event}</b><span className="flex-1" /></>}
            note={h.fns.length ? `${t('يستدعي', 'Calls')} ${h.fns.map((f) => f.name + '()').join(', ')}` : undefined}
            onRemove={() => {
              // the whole attribute, with the space before it
              const text = m.dom.text;
              let s = text.toLowerCase().lastIndexOf('on' + h.event, h.start); while (s > 0 && /\s/.test(text[s - 1])) s--;
              const q = text[h.end] === '"' || text[h.end] === "'" ? 1 : 0;
              return applyEdit(replaceAt(m, h.path, s, h.end + q, ''));
            }} />
        ))}
      </Section>

      <Section id="b-changes" title={t('يغيّره JavaScript', 'Changed by JavaScript')} count={js.classChanges.length + js.styleChanges.length} open={js.classChanges.length + js.styleChanges.length > 0}>
        {js.classChanges.length + js.styleChanges.length === 0 && <p className="text-muted">{t('لا يغيّر JavaScript أصنافه أو تنسيقه.', 'JavaScript does not change its classes or style.')}</p>}
        {js.classChanges.map(({ c, certainty }) => (
          <div key={'c' + c.path + c.start} className="flex items-center gap-1.5 rounded-md bg-canvas px-2 py-1">
            <span className="chip h-5 px-1.5 text-[10.5px]">{c.op}</span>
            {c.classes.map((k) => <button key={k} className="font-mono text-[12px] text-brand hover:underline" onClick={() => onInspect('class', k)}>.{k}</button>)}
            <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted">{c.text}</code><CertaintyBadge c={certainty} /><CodeLink path={c.path} line={c.line} />
          </div>
        ))}
        {js.styleChanges.map(({ c, certainty }) => (
          <div key={'s' + c.path + c.start} className="flex items-center gap-1.5 rounded-md bg-canvas px-2 py-1">
            <span className="chip h-5 px-1.5 font-mono text-[10.5px]">style.{c.prop}</span>
            <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted">{c.text}</code><CertaintyBadge c={certainty} /><CodeLink path={c.path} line={c.line} />
          </div>
        ))}
      </Section>

      <Section id="b-lookups" title={t('يجده JavaScript', 'Found by JavaScript')} count={js.lookups.length} open={false}>
        {js.lookups.length === 0 && <p className="text-muted">{t('لا يوجد كود يبحث عنه.', 'No code looks it up.')}</p>}
        {js.lookups.map(({ lk, certainty }) => (
          <div key={'k' + lk.path + lk.start} className="flex items-center gap-1.5 rounded-md bg-canvas px-2 py-1">
            <code className="min-w-0 flex-1 truncate font-mono text-[11.5px]">{lk.variable ? `${lk.variable} = ` : ''}{lk.text}</code><CertaintyBadge c={certainty} /><CodeLink path={lk.path} line={lk.line} />
          </div>
        ))}
      </Section>

      <Section id="b-fns" title={t('الدوال', 'Functions')} count={js.functions.length} open={js.functions.length > 0}>
        {js.functions.length === 0 && <p className="text-muted">{t('لا توجد دوال مرتبطة.', 'No functions involved.')}</p>}
        {js.functions.map((f) => <FnBox key={f.path + f.start} m={m} fn={f} />)}
      </Section>

      <NewHandler m={m} el={el} />
    </div>
  );
}

/** A piece of JavaScript shown with what it is, editable in place. */
function CodeBox({ m, path, start, end, line, certainty, head, note, oneLine, onRemove }: {
  m: WebModel; path: string; start: number; end: number; line: number; certainty: Certainty; head: React.ReactNode; note?: string; oneLine?: boolean; onRemove?: () => string | undefined;
}) {
  const t = useT();
  const src = (m.files.find((f) => f.path === path)?.content ?? '').slice(start, end);
  const shown = oneLine ? src.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&') : src;
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState(shown);
  const [err, setErr] = useState<string>();
  useEffect(() => { setCode(shown); }, [shown]);
  return (
    <div className="rounded-md bg-canvas px-2 py-1">
      <div className="flex items-center gap-1.5">
        {head}
        <CertaintyBadge c={certainty} /><CodeLink path={path} line={line} />
      </div>
      {note && <p className="text-[11px] text-muted">{note}</p>}
      <button className="text-[11.5px] text-brand hover:underline" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? t('إخفاء الكود', 'Hide code') : t('عرض الكود وتعديله', 'Show and edit the code')}</button>
      {open && (
        <div className="mt-1">
          {oneLine
            ? <input className={`${inp} w-full`} value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && code !== shown) setErr(applyEdit(replaceAt(m, path, start, end, code))); }} aria-label={t('كود المعالج', 'Handler code')} spellCheck={false} />
            : <textarea className="field min-h-[90px] w-full font-mono text-[12px] max-md:text-[16px]" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.stopPropagation()} aria-label={t('كود المعالج', 'Handler code')} spellCheck={false} />}
          <ErrorNote msg={err} />
          <div className="mt-1 flex justify-end gap-1.5">
            {onRemove && <button className="btn h-7 px-2 text-[12px] hover:text-danger" onClick={() => setErr(onRemove())}><Trash2 size={13} />{t('حذف', 'Remove')}</button>}
            {code !== shown && <>
              <button className="btn h-7 px-2 text-[12px]" onClick={() => { setCode(shown); setErr(undefined); }}>{t('تراجع', 'Reset')}</button>
              <button className="btn btn-primary h-7 px-2 text-[12px]" onClick={() => setErr(applyEdit(replaceAt(m, path, start, end, code)))}><Check size={13} />{t('حفظ', 'Save')}</button>
            </>}
          </div>
        </div>
      )}
    </div>
  );
}

/** A new event handler: for this element, its class, its tag or any selector, written where the user chooses. */
function NewHandler({ m, el }: { m: WebModel; el: El }) {
  const t = useT();
  const first = /^(input|textarea|select)$/.test(el.tag) ? 'input' : el.tag === 'form' ? 'submit' : 'click';
  const [event, setEvent] = useState(first);
  const [code, setCode] = useState('');
  const [scope, setScope] = useState<Scope>({ kind: 'element' });
  const [place, setPlace] = useState<Place>(() => defaultPlace(m, 'js'));
  const [err, setErr] = useState<string>();
  useEffect(() => { setEvent(first); setScope({ kind: 'element' }); setErr(undefined); }, [el.start]); // eslint-disable-line react-hooks/exhaustive-deps
  const effPlace: Place = place.kind === 'inline' && scope.kind !== 'element' ? defaultPlace(m, 'js') : place;
  const selector = effPlace.kind === 'inline' ? `on${event}=""` : scopeSelector(m, el, scope).selector;
  const taken = effPlace.kind === 'inline' && attr(el, 'on' + event) !== undefined;
  const add = () => { const e = applyEdit(addJs(m, el, { scope, place: effPlace, event, code })); setErr(e); if (!e) setCode(''); };
  return (
    <div className="mt-2 space-y-1.5 rounded-lg border border-dashed border-line p-2">
      <span className="block font-medium">{t('عند حدوث', 'When this happens')}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        <select className={`${inp} w-auto`} value={event} onChange={(e) => setEvent(e.target.value)} aria-label={t('الحدث', 'Event')}>
          {(EVENTS.includes(event) ? EVENTS : [event, ...EVENTS]).map((e) => <option key={e} value={e}>{e}</option>)}
        </select>
        {TEMPLATES.map(([ar, en, c]) => <button key={en} className="chip hover:bg-hover" onClick={() => setCode(c)}>{t(ar, en)}</button>)}
      </div>
      <ScopePicker m={m} el={el} scope={scope} setScope={setScope} />
      <PlacePicker m={m} kind="js" place={effPlace} setPlace={setPlace} allowInline={scope.kind === 'element'} />
      <textarea className="field min-h-[70px] w-full font-mono text-[12px] max-md:text-[16px]" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder={t('الكود الذي يُنفذ، مثل: alert("مرحبًا")', 'Code to run, e.g. alert("Hello")')} aria-label={t('كود الحدث', 'Event code')} spellCheck={false} />
      {taken && <p className="text-[11.5px] text-saffron">{t(`للعنصر on${event} بالفعل: عدّله في الأعلى.`, `The element already has on${event}: edit it above.`)}</p>}
      <ErrorNote msg={err} />
      <div className="flex justify-end"><button className="btn btn-primary h-8" onClick={add} disabled={taken}><Plus size={14} />{t('إضافة', 'Add')} <span className="max-w-[12rem] truncate font-mono">{selector}</span></button></div>
    </div>
  );
}
