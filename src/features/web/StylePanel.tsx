import { useEffect, useMemo, useState } from 'react';
import { Plus, Check } from 'lucide-react';
import { useT } from '../../shared/i18n';
import { elementStyle, type WebModel } from '../../core/web/model';
import { themeVars, type Rule } from '../../core/web/css';
import { addCss, addThemeVar, editRule, overrideForElement, scopeSelector, type Scope, type Place } from '../../core/web/edit';
import { elLabel, type El } from '../../core/web/dom';
import { Section, RuleBox, ElLink, CodeLink, ScopePicker, PlacePicker, DeclRows, defaultPlace, ErrorNote, inp, isColorProp, toHex, lineOfRule } from './ui';
import { applyEdit } from './nav';

/**
 * The Style tab of an element: every rule that applies to it in cascade order, with each declaration shown as
 * applied or overridden (and by which rule), the rules that apply only in a state or a media query, what it
 * inherits, the rules JavaScript makes apply, the theme variables, and a new style for a chosen scope and place.
 */
export function StylePanel({ m, el, onInspect }: { m: WebModel; el: El; onInspect: (k: 'class' | 'id', n: string) => void }) {
  const t = useT();
  const st = useMemo(() => elementStyle(m, el), [m, el]);
  // applied rules, the strongest first; each declaration's status
  const { rules, status } = useMemo(() => {
    const status = new Map<Rule, Map<number, { applied: boolean; by?: string; resolved?: string }>>();
    const meta = new Map<Rule, { spec: number[]; inline: boolean }>();
    for (const a of st.applied) {
      if (!status.has(a.rule)) status.set(a.rule, new Map());
      status.get(a.rule)!.set(a.decl.start, { applied: a.status === 'applied', by: a.by?.rule.selector, resolved: a.resolved });
      meta.set(a.rule, { spec: a.spec, inline: a.rule.source.kind === 'inline' });
    }
    const rules = [...status.keys()].sort((x, y) => { const a = meta.get(x)!, b = meta.get(y)!; return Number(b.inline) - Number(a.inline) || b.spec[0] - a.spec[0] || b.spec[1] - a.spec[1] || b.spec[2] - a.spec[2] || y.order - x.order; });
    return { rules, status };
  }, [st]);
  const condRules = useMemo(() => [...new Map(st.conditional.map((c) => [c.rule, c.when] as const)).entries()], [st]);
  const vars = useMemo(() => {
    const out = new Map<string, { value?: string; from?: Rule }>();
    for (const a of st.applied) for (const v of a.vars || []) if (!out.has(v.name)) out.set(v.name, { value: v.value, from: v.from });
    return [...out.entries()];
  }, [st]);
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1.5 pb-1">
        <span className="text-muted">{t('يُختار بـ', 'Selected by')}</span>
        {el.id && <button className="chip font-mono hover:bg-hover hover:text-brand" onClick={() => onInspect('id', el.id!)} title={t('افحص هذا المعرّف', 'Inspect this id')}>#{el.id}</button>}
        {el.classes.map((c) => <button key={c} className="chip font-mono hover:bg-hover hover:text-brand" onClick={() => onInspect('class', c)} title={t('افحص هذا الصنف', 'Inspect this class')}>.{c}</button>)}
        <code className="chip font-mono">{el.tag}</code>
      </div>
      {m.css.missing.length > 0 && <p className="text-[11.5px] text-saffron">{t('ملفات غير موجودة في المشروع:', 'Not in the project:')} {m.css.missing.join(', ')}</p>}

      <Section id="s-applied" title={t('القواعد المطبَّقة', 'Applied rules')} count={rules.length}>
        {rules.length === 0 && <p className="text-muted">{t('لا توجد قواعد CSS لهذا العنصر بعد.', 'No CSS rules for this element yet.')}</p>}
        {rules.map((r) => <RuleBox key={r.source.path + r.start} m={m} rule={r} el={el} status={status.get(r)} />)}
      </Section>

      <Section id="s-cond" title={t('في حالة أو شاشة معيّنة', 'In a state or on some screens')} count={condRules.length} open={false}>
        {condRules.length === 0 && <p className="text-muted">{t('لا توجد.', 'None.')}</p>}
        {condRules.map(([r, when]) => (
          <div key={r.source.path + r.start}>
            <p className="text-[11px] text-muted">{t('تنطبق عند', 'Applies when')} <span className="font-mono">{when.join(' · ')}</span></p>
            <RuleBox m={m} rule={r} el={el} />
          </div>
        ))}
      </Section>

      <Section id="s-inh" title={t('موروثة', 'Inherited')} count={st.inherited.length} open={false}>
        {st.inherited.length === 0 && <p className="text-muted">{t('لا شيء موروث.', 'Nothing inherited.')}</p>}
        {st.inherited.map((h, i) => (
          <div key={i} className="flex flex-wrap items-center gap-x-1.5 font-mono text-[12px]">
            <span>{h.decl.prop}: {h.decl.value}</span>
            <span className="text-[11px] text-muted">{t('من', 'from')}</span><ElLink el={h.from} m={m} />
            <span className="text-[11px] text-muted">({h.rule.selector})</span><CodeLink path={h.rule.source.path} line={lineOfRule(m, h.rule)} />
          </div>
        ))}
      </Section>

      {st.pseudo.length > 0 && (
        <Section id="s-pseudo" title={t('أجزاء العنصر (::before…)', 'Parts of the element (::before…)')} count={st.pseudo.length} open={false}>
          {st.pseudo.map((p) => <RuleBox key={p.rule.source.path + p.rule.start} m={m} rule={p.rule} el={el} />)}
        </Section>
      )}

      {st.dynamic.length > 0 && (
        <Section id="s-dyn" title={t('بعد أن يضيف JavaScript صنفًا', 'After JavaScript adds a class')} count={st.dynamic.length}>
          {st.dynamic.map((d) => (
            <div key={d.rule.source.path + d.rule.start}>
              <p className="flex flex-wrap items-center gap-1 text-[11px] text-muted">{t('عندما يُضاف', 'When it gets')} <code>.{d.cls}</code> <CodeLink path={d.change.path} line={d.change.line} /></p>
              <RuleBox m={m} rule={d.rule} el={el} />
            </div>
          ))}
        </Section>
      )}

      <Section id="s-theme" title={t('متغيرات السمة', 'Theme variables')} count={themeVars(m.css).length} open={false}>
        <ThemeVars m={m} el={el} used={vars} />
      </Section>

      <NewStyle m={m} el={el} />
    </div>
  );
}

/** Global variables (`:root`), edited where they are declared; an override for this element only; new ones. */
function ThemeVars({ m, el, used }: { m: WebModel; el: El; used: [string, { value?: string; from?: Rule }][] }) {
  const t = useT();
  const list = themeVars(m.css);
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [place, setPlace] = useState<Place>(() => defaultPlace(m, 'css'));
  const [err, setErr] = useState<string>();
  const hasRoot = m.css.rules.some((r) => /^\s*:root\s*$/.test(r.selector) && !r.media);
  return (
    <div className="space-y-1.5">
      {list.length === 0 && <p className="text-muted">{t('لا توجد متغيرات في :root بعد.', 'No variables in :root yet.')}</p>}
      {list.map((v) => <VarRow key={v.rule.source.path + v.decl.start} m={m} el={el} rule={v.rule} index={v.rule.decls.indexOf(v.decl)} />)}
      {used.length > 0 && (
        <div className="rounded-md bg-canvas px-2 py-1 text-[11.5px]">
          <p className="mb-0.5 font-medium text-muted">{t('يستخدمها هذا العنصر', 'This element uses')}</p>
          {used.map(([n, v]) => <p key={n} className="font-mono">{n} = {v.value ?? <span className="text-danger">{t('غير معرَّف', 'not defined')}</span>}{v.from && <span className="text-muted"> ({v.from.selector})</span>}</p>)}
        </div>
      )}
      <div className="rounded-lg border border-dashed border-line p-2">
        <span className="mb-1 block font-medium">{t('متغير جديد', 'New variable')}</span>
        <div className="flex flex-wrap items-center gap-1">
          <input className={`${inp} w-36`} value={name} onChange={(e) => setName(e.target.value)} placeholder="--accent" aria-label={t('اسم المتغير', 'Variable name')} />
          <input className={`${inp} flex-1`} value={value} onChange={(e) => setValue(e.target.value)} placeholder="#ff8800" aria-label={t('قيمة المتغير', 'Variable value')} />
        </div>
        {!hasRoot && <div className="mt-1"><PlacePicker m={m} kind="css" place={place} setPlace={setPlace} allowInline={false} /></div>}
        <ErrorNote msg={err} />
        <div className="mt-1 flex justify-end"><button className="btn h-7 px-2 text-[12px]" disabled={!name.trim() || !value.trim()} onClick={() => { const e = applyEdit(addThemeVar(m, name, value, place)); setErr(e); if (!e) { setName(''); setValue(''); } }}><Plus size={13} />{t('إضافة إلى :root', 'Add to :root')}</button></div>
      </div>
    </div>
  );
}

function VarRow({ m, el, rule, index }: { m: WebModel; el: El; rule: Rule; index: number }) {
  const t = useT();
  const d = rule.decls[index];
  const [v, setV] = useState(d.value);
  const [err, setErr] = useState<string>();
  useEffect(() => { setV(d.value); }, [d.value]);
  const save = () => setErr(applyEdit(editRule(m, rule, rule.decls.map((x, i) => ({ prop: x.prop, value: i === index ? v : x.value, important: x.important, orig: i })))));
  const here = () => {
    const place: Place = rule.source.kind === 'external' ? { kind: 'external', path: rule.source.path } : { kind: 'inline' };
    const e = applyEdit(overrideForElement(m, el, [{ prop: d.prop, value: v }], place)); setErr(e); if (!e) setV(d.value);
  };
  return (
    <div>
      <div className="flex items-center gap-1">
        <code className="w-[38%] truncate font-mono text-[12px]" title={d.prop}>{d.prop}</code>
        <input className={`${inp} flex-1`} value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') save(); }} aria-label={`${t('قيمة', 'Value of')} ${d.prop}`} />
        {(isColorProp(d.prop) || /^#|rgb|hsl/.test(d.value)) && <input type="color" className="h-7 w-7 shrink-0 cursor-pointer rounded border border-line bg-transparent p-0.5" value={toHex(v)} onChange={(e) => setV(e.target.value)} aria-label={`${t('اختيار لون', 'Pick a colour for')} ${d.prop}`} />}
      </div>
      {v !== d.value && (
        <div className="mt-1 flex flex-wrap justify-end gap-1">
          <button className="btn h-7 px-2 text-[12px]" onClick={here} title={t('المتغير العام يبقى كما هو', 'The global variable stays as it is')}>{t(`لـ ${elLabel(el)} فقط`, `For ${elLabel(el)} only`)}</button>
          <button className="btn btn-primary h-7 px-2 text-[12px]" onClick={save}><Check size={13} />{t('حفظ للجميع', 'Save for all')}</button>
        </div>
      )}
      <ErrorNote msg={err} />
    </div>
  );
}

/** A new style rule: what it applies to (with the elements it affects), where it is written, its declarations. */
function NewStyle({ m, el }: { m: WebModel; el: El }) {
  const t = useT();
  const [scope, setScope] = useState<Scope>(() => (el.classes.length ? { kind: 'class', name: el.classes[0] } : { kind: 'element' }));
  const [place, setPlace] = useState<Place>(() => defaultPlace(m, 'css'));
  const [rows, setRows] = useState([{ prop: '', value: '' }]);
  const [err, setErr] = useState<string>();
  useEffect(() => { setScope(el.classes.length ? { kind: 'class', name: el.classes[0] } : { kind: 'element' }); setErr(undefined); }, [el.start]); // eslint-disable-line react-hooks/exhaustive-deps
  const effPlace: Place = place.kind === 'inline' && scope.kind !== 'element' ? defaultPlace(m, 'css') : place;
  const selector = place.kind === 'inline' ? 'style=""' : scopeSelector(m, el, scope).selector;
  const existing = place.kind === 'inline' ? [] : m.css.rules.filter((r) => r.selector.trim() === selector && !r.media);
  const add = () => { const e = applyEdit(addCss(m, el, { scope, place: effPlace, decls: rows })); setErr(e); if (!e) setRows([{ prop: '', value: '' }]); };
  return (
    <div className="mt-2 space-y-1.5 rounded-lg border border-dashed border-line p-2">
      <span className="block font-medium">{t('تنسيق جديد', 'New style')}</span>
      <ScopePicker m={m} el={el} scope={scope} setScope={setScope} />
      <PlacePicker m={m} kind="css" place={effPlace} setPlace={setPlace} allowInline={scope.kind === 'element'} />
      {existing.length > 0 && <p className="text-[11.5px] text-muted">{t('توجد قاعدة لهذا المحدد في', 'A rule for this selector already exists in')} {existing.map((r) => <CodeLink key={r.source.path + r.start} path={r.source.path} line={lineOfRule(m, r)} />)} — {t('عدّلها في الأعلى، أو أضف قاعدة جديدة.', 'edit it above, or add a new one.')}</p>}
      <DeclRows rows={rows} setRows={setRows} onEnter={add} listId="cm-props-new" />
      <ErrorNote msg={err} />
      <div className="flex justify-end"><button className="btn btn-primary h-8" onClick={add} disabled={!rows.some((r) => r.prop.trim() && r.value.trim())}><Plus size={14} />{t('إضافة', 'Add')} <span className="max-w-[12rem] truncate font-mono">{selector}</span></button></div>
    </div>
  );
}
