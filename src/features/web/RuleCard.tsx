/**
 * The CSS of a rule topic (a rule of a .css file or of a page's <style>): its properties, edited where they are
 * written, and every other place the same selector is written — with the value each property ends up with — so
 * a selector's CSS is read in one place even when it is written in several. "Gather" merges them into this rule
 * when that changes nothing on the page.
 */
import { useMemo, useState } from 'react';
import { Layers, Check, X } from 'lucide-react';
import { useT } from '../../shared/i18n';
import { useApp, type ProjectFile } from '../../state/store';
import type { CNode } from '../../core/types';
import { webModel, type WebModel } from '../../core/web/model';
import type { Rule } from '../../core/web/css';
import { selectorView, gatherCss, type GatherReport } from '../../core/web/gather';
import { applyFileEdits } from '../../state/actions';
import { RuleBox, CodeLink, SourceBadge, Section, lineOfRule } from './ui';

const NO_FILES: ProjectFile[] = [];
const SHEET_PAGE = '__codemind_sheet__.html';

/** A page model holding the rule of this topic: the open page, a page that links its stylesheet, or the stylesheet alone. */
export function useRuleModel(node: CNode | null): { m: WebModel; rule: Rule; page: string; standalone: boolean } | null {
  const files = useApp((s) => s.project?.files || NO_FILES);
  const active = useApp((s) => s.project?.activeFile || '');
  return useMemo(() => {
    const r = node?.ranges?.node; if (!node || node.kind !== 'rule' || !r) return null;
    const path = node.file || active;
    const find = (m: WebModel | null) => {
      if (!m) return undefined;
      const here = m.css.rules.filter((x) => x.source.path === path && x.source.kind !== 'inline');
      return here.find((x) => x.start === r.start.index) || here.find((x) => x.start <= r.start.index && r.start.index < x.end && x.bodyStart > r.start.index);
    };
    const pages = files.filter((f) => f.lang === 'html');
    const order = [...pages.filter((f) => f.path === active), ...pages.filter((f) => f.path !== active)];
    for (const pg of order) {
      const m = webModel(files, pg.path);
      if (m && (pg.path === path || m.css.sources.some((s) => s.path === path))) { const rule = find(m); if (rule) return { m, rule, page: pg.path, standalone: false }; }
    }
    // a stylesheet no page links: read on its own
    const sheet = [...files, { path: SHEET_PAGE, content: `<link rel="stylesheet" href="${path}">`, lang: 'html' }];
    const m = webModel(sheet, SHEET_PAGE);
    const rule = find(m);
    return m && rule ? { m, rule, page: SHEET_PAGE, standalone: true } : null;
  }, [node, files, active]);
}

export function RuleCss({ node }: { node: CNode }) {
  const t = useT();
  const x = useRuleModel(node);
  const [report, setReport] = useState<GatherReport | null>(null);
  const view = useMemo(() => (x ? selectorView(x.m, x.rule.selector) : null), [x]);
  if (!x || !view) return null;
  const { m, rule } = x;
  const others = view.rules.filter((r) => r !== rule);
  const gather = () => setReport(gatherCss(m.files, x.page, { target: { kind: 'rule', rule }, external: true }));
  return (
    <div className="space-y-2" data-rule-css>
      <div>
        <span className="label">{t('الخصائص', 'Properties')} ({rule.decls.length})</span>
        <RuleBox m={m} rule={rule} />
      </div>
      {others.length > 0 && (
        <Section id="rule-everywhere" title={<span className="flex items-center gap-1.5"><Layers size={13} />{t('مكتوب في أماكن أخرى أيضًا', 'Also written elsewhere')}</span>} count={others.length}>
          <p className="text-[11.5px] text-muted">{t('النتيجة: القيمة التي تأخذها كل خاصية من كل الأماكن معًا.', 'Result: the value each property ends up with, from all the places together.')}</p>
          <ul className="space-y-0.5 rounded-lg bg-canvas p-1.5" aria-label={t('النتيجة', 'Result')}>
            {view.result.map((p) => (
              <li key={p.prop} className="flex flex-wrap items-center gap-x-1.5 font-mono text-[12px]" data-result-prop={p.prop}>
                <span>{p.prop}:</span><b className="break-all">{p.value}{p.important ? ' !important' : ''}</b>
                <span className="ms-auto flex items-center gap-1 font-sans"><SourceBadge kind={p.rule.source.kind} />{p.rule !== rule && <CodeLink path={p.rule.source.path} line={lineOfRule(m, p.rule)} />}</span>
                {p.overridden.map((o, i) => <span key={i} className="w-full ps-3 text-[11px] text-muted line-through">{o.decl.value} <span className="no-underline">({o.rule.source.kind === 'external' ? o.rule.source.path : '<style>'})</span></span>)}
              </li>
            ))}
          </ul>
          {view.conditional.map((c) => (
            <p key={c.when} className="text-[11.5px] text-muted"><span className="chip h-5 px-1.5 text-[10.5px]">{c.when}</span> {c.result.map((p) => `${p.prop}: ${p.value}`).join('; ')}</p>
          ))}
          <div className="space-y-1.5">
            {others.map((r) => <RuleBox key={r.source.path + r.start} m={m} rule={r} compact />)}
          </div>
          {!report && <button className="btn h-8" onClick={gather} data-gather-rule>{t('اجمعها في هذه القاعدة', 'Gather them into this rule')}</button>}
          {report && <GatherResult report={report} onApply={() => { applyFileEdits(report.edits); setReport(null); }} onCancel={() => setReport(null)} />}
        </Section>
      )}
      {x.standalone && <p className="text-[11.5px] text-muted">{t('لا توجد صفحة تربط هذا الملف بعد.', 'No page links this stylesheet yet.')}</p>}
    </div>
  );
}

/** What a gathering would do: moved / merged, and what stays where it is (and why); applied only on Apply. */
export function GatherResult({ report, onApply, onCancel }: { report: GatherReport; onApply: () => void; onCancel: () => void }) {
  const t = useT();
  return (
    <div className="space-y-1.5 rounded-lg border border-line p-2 text-[12px]" data-gather-report>
      {report.error && <p className="text-saffron">{report.error}</p>}
      {report.moved.length > 0 && (
        <div>
          <p className="font-medium">{t('سيُجمع', 'Will be gathered')} ({report.moved.length})</p>
          <ul className="space-y-0.5">{report.moved.map((x, i) => <li key={i} className="flex items-center gap-1.5"><Check size={12} className="shrink-0 text-ok" /><code className="min-w-0 flex-1 truncate">{x.label}</code><span className="chip h-5 px-1.5 text-[10.5px]">{x.how === 'merged' ? t('دمج', 'merged') : t('نقل', 'moved')}</span><CodeLink path={x.path} line={x.line} /></li>)}</ul>
        </div>
      )}
      {report.kept.length > 0 && (
        <div>
          <p className="font-medium">{t('يبقى في مكانه', 'Stays where it is')} ({report.kept.length})</p>
          <ul className="space-y-1">{report.kept.map((x, i) => <li key={i}><span className="flex items-center gap-1.5"><X size={12} className="shrink-0 text-saffron" /><code className="min-w-0 flex-1 truncate">{x.label}</code><CodeLink path={x.path} line={x.line} /></span><span className="block ps-5 text-[11px] text-muted">{x.why}</span></li>)}</ul>
        </div>
      )}
      {report.warnings.map((w, i) => <p key={i} className="text-[11.5px] text-muted">{w}</p>)}
      {!report.error && report.moved.length > 0 && <p className="text-[11.5px] text-muted">{t('تم التحقق: كل عناصر الصفحات تبقى بالشكل نفسه. Ctrl+Z يتراجع.', 'Checked: every element of the pages keeps the same look. Ctrl+Z undoes it.')}</p>}
      <div className="flex justify-end gap-1.5">
        <button className="btn h-7 px-2" onClick={onCancel}>{t('إلغاء', 'Cancel')}</button>
        {report.moved.length > 0 && <button className="btn btn-primary h-7 px-2" onClick={onApply} data-gather-apply><Check size={13} />{t('تطبيق', 'Apply')}</button>}
      </div>
    </div>
  );
}
