import { useMemo } from 'react';
import { ArrowLeft, Eye, AlertTriangle, Zap } from 'lucide-react';
import { useT } from '../../shared/i18n';
import { inspect, type WebModel } from '../../core/web/model';
import { elLabel, type El } from '../../core/web/dom';
import { Section, CertaintyBadge, CodeLink, ElLink, RuleBox, FnBox } from './ui';
import { showInPreview } from './nav';

/**
 * Everything connected to one class or id of the page: the elements that have it (in the HTML or added by
 * JavaScript), the CSS rules that use it — edited where they are written, so a rule shared by many elements is
 * changed once — the JavaScript that looks it up, the events, handlers and functions, and other HTML pointing at it.
 */
export function Inspector({ m, kind, name, el, onBack, onInspect }: { m: WebModel; kind: 'class' | 'id'; name: string; el?: El; onBack: () => void; onInspect: (k: 'class' | 'id', n: string) => void }) {
  const t = useT();
  const r = useMemo(() => inspect(m, kind, name), [m, kind, name]);
  const sel = kind === 'class' ? '.' + name : '#' + name;
  const jsCount = r.lookups.length + r.listeners.length + r.classChanges.length + r.inline.length;
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1.5 pb-1">
        <button className="icon-btn h-7 w-7" onClick={onBack} aria-label={t('رجوع إلى العنصر', 'Back to the element')}><ArrowLeft size={15} /></button>
        <code className="font-mono text-[13px] font-semibold text-brand">{sel}</code>
        <span className="text-muted">{kind === 'class' ? t('صنف', 'class') : t('معرّف', 'id')}</span>
        <button className="btn ms-auto h-7 px-2 text-[12px]" onClick={() => showInPreview({ orders: r.elements.map((e) => e.order), selector: sel })}><Eye size={13} />{t('في المعاينة', 'In preview')}</button>
      </div>
      {r.warnings.map((w) => <p key={w} className="flex items-start gap-1.5 text-[11.5px] text-saffron"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{w}</p>)}

      <Section id="i-els" title={t('العناصر', 'Elements')} count={r.elements.length + r.dynamic.length}>
        {r.elements.map((e) => <div key={e.order} className={e === el ? 'rounded bg-hover px-1' : ''}><ElLink el={e} m={m} /></div>)}
        {r.dynamic.map((d) => (
          <div key={'d' + d.el.order} className="flex flex-wrap items-center gap-1.5">
            <ElLink el={d.el} m={m} />
            <span className="text-[11px] text-muted">{t('يضيفه JavaScript', 'gets it from JavaScript')}</span>
            <CertaintyBadge c="inferred" /><CodeLink path={d.change.path} line={d.change.line} />
          </div>
        ))}
        {r.htmlRefs.length > 0 && <p className="pt-1 text-[11.5px] font-medium text-muted">{t('يشير إليه في HTML', 'Pointed at in the HTML')}</p>}
        {r.htmlRefs.map((h, i) => <div key={'h' + i} className="flex items-center gap-1.5"><ElLink el={h.el} m={m} /><code className="truncate text-[11px] text-muted">{h.attr}</code></div>)}
      </Section>

      <Section id="i-css" title={t('قواعد CSS', 'CSS rules')} count={r.rules.length}>
        {r.rules.length === 0 && <p className="text-muted">{t('لا توجد قواعد تستخدمه.', 'No rule uses it.')}</p>}
        {r.rules.map((u) => <RuleBox key={u.rule.source.path + u.rule.start} m={m} rule={u.rule} el={el} role={u.role} />)}
      </Section>

      <Section id="i-js" title="JavaScript" count={jsCount}>
        {jsCount === 0 && <p className="text-muted">{t('لا يوجد JavaScript يستخدمه.', 'No JavaScript uses it.')}</p>}
        {r.lookups.map(({ lk, certainty, elements }) => (
          <div key={'l' + lk.path + lk.start} className="rounded-md bg-canvas px-2 py-1">
            <div className="flex items-center gap-1.5"><code className="min-w-0 flex-1 truncate font-mono text-[11.5px]">{lk.variable ? `${lk.variable} = ` : ''}{lk.text}</code><CertaintyBadge c={certainty} /><CodeLink path={lk.path} line={lk.line} /></div>
            {!lk.selector && <p className="text-[11px] text-muted">{t('المحدد يُبنى أثناء التشغيل', 'The selector is built while the page runs')}</p>}
            {lk.selector && <p className="text-[11px] text-muted">{t('يجد', 'Finds')} {elements.length} {t('عنصر', elements.length === 1 ? 'element' : 'elements')}{lk.global ? '' : t(' (داخل عنصر آخر)', ' (inside another element)')}</p>}
          </div>
        ))}
        {r.listeners.map(({ l, certainty, fns }) => (
          <div key={'e' + l.path + l.start} className="rounded-md bg-canvas px-2 py-1">
            <div className="flex items-center gap-1.5">
              <Zap size={12} className="shrink-0 text-saffron" /><b className="font-mono text-[12px]">{l.event}</b>
              <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted">{l.handler?.kind === 'name' ? `→ ${l.handler.name}()` : l.text}</code>
              {l.delegate && <span className="chip h-5 px-1.5 text-[10.5px]" title={l.delegate.join(', ')}>{t('مفوَّض', 'delegated')}</span>}
              <CertaintyBadge c={certainty} /><CodeLink path={l.path} line={l.line} />
            </div>
            {fns.length > 0 && <p className="text-[11px] text-muted">{t('يستدعي', 'Calls')} {fns.map((f) => f.name + '()').join(', ')}</p>}
          </div>
        ))}
        {r.inline.map((h) => (
          <div key={'h' + h.start} className="flex items-center gap-1.5 rounded-md bg-canvas px-2 py-1">
            <Zap size={12} className="shrink-0 text-saffron" /><code className="min-w-0 flex-1 truncate font-mono text-[11.5px]">on{h.event}="{h.code}"</code><span className="text-[11px] text-muted">{elLabel(h.el)}</span><CodeLink path={h.path} line={h.line} />
          </div>
        ))}
        {r.classChanges.map((c) => (
          <div key={'c' + c.path + c.start} className="flex items-center gap-1.5 rounded-md bg-canvas px-2 py-1">
            <code className="min-w-0 flex-1 truncate font-mono text-[11.5px]">{c.text}</code><span className="chip h-5 px-1.5 text-[10.5px]">{c.op}</span><CodeLink path={c.path} line={c.line} />
          </div>
        ))}
      </Section>

      <Section id="i-fns" title={t('الدوال', 'Functions')} count={r.functions.length} open={r.functions.length > 0}>
        {r.functions.length === 0 && <p className="text-muted">{t('لا توجد دوال مرتبطة.', 'No functions involved.')}</p>}
        {r.functions.map((f) => <FnBox key={f.path + f.start} m={m} fn={f} />)}
      </Section>

      <Section id="i-ev" title={t('الأحداث', 'Events')} count={r.events.length} open={r.events.length > 0}>
        <div className="flex flex-wrap gap-1">{r.events.length ? r.events.map((e) => <span key={e} className="chip font-mono">{e}</span>) : <span className="text-muted">{t('لا أحداث.', 'No events.')}</span>}</div>
      </Section>

      {el && (el.classes.length > 1 || (el.id && kind === 'class')) && (
        <div className="flex flex-wrap items-center gap-1 pt-1 text-[11.5px]">
          <span className="text-muted">{t('أيضًا على العنصر', 'Also on the element')}:</span>
          {el.id && !(kind === 'id' && el.id === name) && <button className="chip font-mono hover:bg-hover" onClick={() => onInspect('id', el.id!)}>#{el.id}</button>}
          {el.classes.filter((c) => !(kind === 'class' && c === name)).map((c) => <button key={c} className="chip font-mono hover:bg-hover" onClick={() => onInspect('class', c)}>.{c}</button>)}
        </div>
      )}
    </div>
  );
}
