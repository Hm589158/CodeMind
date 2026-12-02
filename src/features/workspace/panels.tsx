import { useEffect, useMemo, useState } from 'react';
import { Trash2, Copy, Workflow, Plus, AlertCircle, Info, AlertTriangle, Sparkles, X } from 'lucide-react';
import { useApp, currentRoot } from '../../state/store';
import { useT } from '../../shared/i18n';
import { findNode, type CNode, type Kind, type NodeProps } from '../../core/types';
import { paramsText } from '../../core/labels';
import { explainNode, type Depth } from '../../core/explain';
import { checkMap } from '../../core/codegen';
import { suggest } from '../../core/lint';
import { addChild, deleteNodes, duplicateNode, updateNode } from '../../state/actions';
import { KIND_NAME, KindIcon, PALETTE, KIND_COLOR } from '../../shared/kinds';

const SWATCHES = ['#8B7CF6', '#5B9BF5', '#3FC1C9', '#4CC38A', '#F2B544', '#F0955B', '#F06B7E', '#E77BD1', '#94A0C2'];

function Field({ label, value, onCommit, mono = true, multiline, placeholder }: { label: string; value?: string; onCommit: (v: string) => void; mono?: boolean; multiline?: boolean; placeholder?: string }) {
  const [v, setV] = useState(value ?? '');
  useEffect(() => setV(value ?? ''), [value]);
  const commit = () => { if (v !== (value ?? '')) onCommit(v); };
  return (
    <label className="block">
      <span className="label">{label}</span>
      {multiline
        ? <textarea className={`field ${mono ? 'mono ltr' : ''}`} rows={3} value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={commit} />
        : <input className={`field ${mono ? 'mono ltr' : ''}`} value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />}
    </label>
  );
}

export function PropertiesPanel() {
  const t = useT();
  const s = useApp();
  const root = currentRoot(s);
  const n = (s.selected && root ? findNode(root, s.selected) : null) || root;
  if (!n || !s.project) return <p className="p-3 text-muted">{t('اختر عقدة لعرض خصائصها.', 'Select a node to see its properties.')}</p>;
  const design = s.project.mode === 'design';
  const P = n.props;
  const style = design ? n.ui || {} : s.project.styles[n.id] || {};
  const up = (props: Partial<NodeProps>) => updateNode(n.id, { props });
  const k = n.kind;
  const hasName = ['function', 'method', 'class', 'struct', 'interface', 'enum', 'variable', 'constant', 'field', 'assign', 'program', 'note', 'module', 'import', 'table'].includes(k) || (k === 'io' && P.direction === 'in');
  return (
    <div className="space-y-3 p-3">
      <div className="flex items-center gap-2">
        <KindIcon kind={k} size={16} dir={P.direction} />
        <span className="font-semibold">{t(...(KIND_NAME[k] || [k, k]))}</span>
        {n.ranges?.node && <span className="chip mono">L{n.ranges.node.start.row + 1}–{n.ranges.node.end.row + 1}</span>}
        <span className="chip">{n.origin === 'code' ? t('من الكود', 'from code') : n.origin === 'import' ? t('مستورد', 'imported') : t('مُصمَّم', 'designed')}</span>
      </div>
      {!design && <p className="rounded-md border border-line bg-panel2 px-2.5 py-1.5 text-[12px] text-muted">{t('أي تعديل هنا يتحول إلى تعديل على الكود مع معاينة الفرق قبل الاعتماد.', 'Edits here become code patches, previewed as a diff before applying.')}</p>}
      {design && n.kind !== 'program' && (
        <label className="block"><span className="label">{t('نوع العقدة', 'Node type')}</span>
          <select className="field" value={k} onChange={(e) => updateNode(n.id, { kind: e.target.value as Kind })}>
            {PALETTE.map((x) => <option key={x} value={x}>{t(...(KIND_NAME[x] || [x, x]))}</option>)}
          </select>
        </label>
      )}
      {hasName && <Field label={k === 'io' ? t('اسم المتغير المستقبِل', 'Target variable') : t('الاسم', 'Name')} value={n.name} onCommit={(v) => updateNode(n.id, { name: v })} />}
      {['function', 'method', 'constructor'].includes(k) && <>
        <Field label={t('المعاملات (اسم: نوع = افتراضي)', 'Parameters (name: type = default)')} value={paramsText(n)} onCommit={(v) => up({ params: v.split(',').map((x) => x.trim()).filter(Boolean).map((x) => { const [l, d] = x.split('=').map((y) => y.trim()); const [nm, ty] = l.split(':').map((y) => y.trim()); return { name: nm, type: ty, default: d }; }) })} />
        <Field label={t('نوع القيمة المرجعة', 'Return type')} value={P.returnType} placeholder="int / str / bool / void" onCommit={(v) => up({ returnType: v || undefined })} />
        {design && <Field label={t('اختبارات (سطر لكل اختبار)', 'Tests (one per line)')} multiline value={(P.tests || []).join('\n')} placeholder='add(2, 3) == 5' onCommit={(v) => up({ tests: v.split('\n').map((x) => x.trim()).filter(Boolean) })} />}
      </>}
      {['class', 'struct', 'interface'].includes(k) && <Field label={t('يرث من', 'Inherits from')} value={(P.bases || []).join(', ')} onCommit={(v) => up({ bases: v.split(',').map((x) => x.trim()).filter(Boolean) })} />}
      {['variable', 'constant', 'field', 'io'].includes(k) && (design || k !== 'io') && <Field label={t('نوع البيانات', 'Data type')} value={P.dataType} placeholder="int / float / str / bool / list / dict" onCommit={(v) => up({ dataType: v || undefined })} />}
      {['variable', 'constant', 'field', 'assign', 'return', 'throw'].includes(k) && <Field label={t('القيمة / التعبير', 'Value / expression')} value={P.value} onCommit={(v) => up({ value: v })} />}
      {k === 'assign' && <Field label={t('العملية', 'Operator')} value={P.op || '='} onCommit={(v) => up({ op: v })} />}
      {['if', 'elif', 'while', 'switch', 'case'].includes(k) && <Field label={t('الشرط', 'Condition')} value={P.condition} onCommit={(v) => up({ condition: v })} />}
      {k === 'for' && (design ? <>
        <Field label={t('متغير الحلقة', 'Loop variable')} value={P.iterVar} onCommit={(v) => up({ iterVar: v })} />
        <Field label={t('مجموعة للمرور عليها (أو اتركها فارغة واستخدم المدى)', 'Collection (or leave empty and use a range)')} value={P.iterable} onCommit={(v) => up({ iterable: v || undefined })} />
        <div className="grid grid-cols-3 gap-2">
          <Field label={t('من', 'From')} value={P.rangeStart} onCommit={(v) => up({ rangeStart: v })} />
          <Field label={t('إلى (غير شامل)', 'To (excl.)')} value={P.rangeEnd} onCommit={(v) => up({ rangeEnd: v || undefined })} />
          <Field label={t('الخطوة', 'Step')} value={P.rangeStep} onCommit={(v) => up({ rangeStep: v })} />
        </div>
      </> : <Field label={t('رأس الحلقة', 'Loop header')} value={P.header} onCommit={(v) => up({ header: v })} />)}
      {k === 'io' && design && (
        <label className="block"><span className="label">{t('الاتجاه', 'Direction')}</span>
          <select className="field" value={P.direction || 'out'} onChange={(e) => up({ direction: e.target.value as 'in' | 'out' })}>
            <option value="out">{t('إخراج (طباعة)', 'Output (print)')}</option><option value="in">{t('إدخال من المستخدم', 'Input from user')}</option>
          </select></label>
      )}
      {k === 'io' && P.direction === 'in' && design && <Field label={t('رسالة الطلب', 'Prompt')} value={P.prompt} onCommit={(v) => up({ prompt: v })} />}
      {(k === 'io' && P.direction !== 'in') && <Field label={t('ما يُطبع (مفصول بفواصل)', 'Printed values (comma separated)')} value={P.args} onCommit={(v) => up({ args: v })} />}
      {k === 'call' && <><Field label={t('الدالة المستدعاة', 'Callee')} value={P.callee} onCommit={(v) => updateNode(n.id, { name: v, props: { callee: v } })} /><Field label={t('المعطيات', 'Arguments')} value={P.args} onCommit={(v) => up({ args: v })} /></>}
      {k === 'catch' && design && <><Field label={t('نوع الخطأ', 'Exception type')} value={P.exception} onCommit={(v) => up({ exception: v })} /><Field label={t('اسم متغير الخطأ', 'Error variable')} value={P.alias} onCommit={(v) => up({ alias: v })} /></>}
      {['statement', 'comment'].includes(k) && <Field label={t('النص البرمجي', 'Code text')} value={P.text} multiline onCommit={(v) => up({ text: v })} />}
      {k === 'import' && design && <Field label={t('الوحدة', 'Module')} value={P.module} onCommit={(v) => updateNode(n.id, { name: v, props: { module: v } })} />}
      <Field label={design ? t('الوصف / الوظيفة (يصبح تعليقًا في الكود)', 'Description (becomes a code comment)') : t('ملاحظة على العقدة', 'Note on this node')} mono={false} multiline value={design ? P.description : style.note} onCommit={(v) => (design ? up({ description: v }) : s.setStyle(n.id, { note: v }))} />

      <fieldset className="space-y-2 border-t border-line pt-3">
        <legend className="label">{t('المظهر', 'Appearance')}</legend>
        <div className="flex flex-wrap gap-1.5">
          {SWATCHES.map((c) => <button key={c} aria-label={c} className="h-6 w-6 rounded-full border-2" style={{ background: c, borderColor: style.color === c ? 'var(--text)' : 'transparent' }} onClick={() => s.setStyle(n.id, { color: c })} />)}
          <button className="chip" onClick={() => s.setStyle(n.id, { color: undefined })}>{t('افتراضي', 'Default')}</button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <select className="field" value={style.shape || ''} onChange={(e) => s.setStyle(n.id, { shape: (e.target.value || undefined) as never })} aria-label={t('الشكل', 'Shape')}>
            <option value="">{t('شكل افتراضي', 'Default shape')}</option><option value="rounded">{t('مستدير', 'Rounded')}</option><option value="rect">{t('مستطيل', 'Rectangle')}</option>
            <option value="pill">{t('كبسولة', 'Pill')}</option><option value="diamond">{t('معين', 'Diamond')}</option><option value="hexagon">{t('سداسي', 'Hexagon')}</option>
          </select>
          <input className="field" maxLength={4} placeholder={t('أيقونة (رمز تعبيري)', 'Icon (emoji)')} value={style.icon || ''} onChange={(e) => s.setStyle(n.id, { icon: e.target.value || undefined })} />
        </div>
      </fieldset>

      <div className="flex flex-wrap gap-1.5 border-t border-line pt-3">
        <select className="field w-auto" value="" onChange={(e) => e.target.value && addChild(n.id, e.target.value as Kind)} aria-label={t('إضافة ابن', 'Add child')}>
          <option value="">+ {t('إضافة عقدة ابن', 'Add child node')}</option>
          {PALETTE.map((x) => <option key={x} value={x}>{t(...(KIND_NAME[x] || [x, x]))}</option>)}
        </select>
        {n !== root && <button className="btn" onClick={() => duplicateNode(n.id)}><Copy size={13} />{t('تكرار', 'Duplicate')}</button>}
        {n !== root && <button className="btn text-danger" onClick={() => deleteNodes([n.id])}><Trash2 size={13} />{t('حذف', 'Delete')}</button>}
        {['function', 'method', 'constructor'].includes(k) && <button className="btn" onClick={() => useApp.setState({ scope: n.id, diagram: 'flowchart' })}><Workflow size={13} />{t('مخططه الانسيابي', 'Its flowchart')}</button>}
      </div>
    </div>
  );
}

export function ExplainPanel({ onAskAI }: { onAskAI: (n: CNode) => void }) {
  const t = useT();
  const s = useApp();
  const root = currentRoot(s);
  const n = (s.selected && root ? findNode(root, s.selected) : null) || root;
  const depth = s.settings.explainDepth;
  const levels = [t('مبتدئ جدًا', 'Absolute beginner'), t('مبتدئ', 'Beginner'), t('متوسط', 'Intermediate'), t('متقدم', 'Advanced'), t('خبير', 'Expert')];
  if (!n) return <p className="p-3 text-muted">{t('لا يوجد ما يُشرح بعد.', 'Nothing to explain yet.')}</p>;
  const kids = n.children.filter((c) => !c.props.inline && c.kind !== 'comment').slice(0, 30);
  return (
    <div className="space-y-3 p-3">
      <select className="field" value={depth} onChange={(e) => s.setSettings({ explainDepth: Number(e.target.value) as Depth })} aria-label={t('مستوى الشرح', 'Explanation level')}>
        {levels.map((l, i) => <option key={i} value={i}>{l}</option>)}
      </select>
      <div className="rounded-lg border border-line bg-panel2 p-3">
        <div className="mb-1 flex items-center gap-1.5 font-semibold"><KindIcon kind={n.kind} dir={n.props.direction} /><span className="mono ltr truncate">{n.label}</span></div>
        <p className="leading-7">{explainNode(n, s.settings.lang, depth)}</p>
      </div>
      {depth >= 2 && kids.length > 0 && (
        <div>
          <div className="label">{t('الأجزاء الداخلية بالترتيب', 'Inner parts, in order')}</div>
          <ol className="space-y-1.5">
            {kids.map((c) => (
              <li key={c.id}><button className="w-full rounded-md border border-line px-2 py-1.5 text-start hover:border-synapse" onClick={() => s.select(c.id)}>
                <span className="flex items-center gap-1.5 text-[12px]"><KindIcon kind={c.kind} dir={c.props.direction} /><span className="mono ltr truncate">{c.label}</span></span>
                {depth >= 3 && <span className="mt-0.5 block text-[12px] text-muted">{explainNode(c, s.settings.lang, 1)}</span>}
              </button></li>
            ))}
          </ol>
        </div>
      )}
      <p className="text-[11.5px] text-muted">{t('هذا الشرح مولَّد محليًا من تحليل الكود الفعلي (بدون ذكاء اصطناعي).', 'This explanation is generated locally from the real code analysis (no AI).')}</p>
      <button className="btn w-full justify-center" onClick={() => onAskAI(n)}><Sparkles size={14} />{t('شرح أعمق بالمساعد الذكي', 'Deeper explanation with the AI assistant')}</button>
    </div>
  );
}

export function RelationsPanel() {
  const t = useT();
  const s = useApp();
  const root = currentRoot(s);
  const p = s.project!;
  const id = s.selected || root?.id;
  const all = Object.values(s.analyses).flatMap((a) => a.edges);
  const name = (x: string) => { for (const a of Object.values(s.analyses)) { const n = findNode(a.root, x); if (n) return n.name || n.label || x; } const n = root && findNode(root, x); return n?.name || n?.label || x; };
  const out = all.filter((e) => e.from === id);
  const inc = all.filter((e) => e.to === id);
  const node = id && root ? findNode(root, id) : null;
  const vars = node ? [...new Set(collect(node, 'reads'))] : [];
  const writes = node ? [...new Set(collect(node, 'writes'))] : [];
  const rel = p.relations.filter((r) => r.from === id || r.to === id);
  const row = (label: string, items: { id?: string; text: string }[]) => items.length > 0 && (
    <div><div className="label">{label}</div><div className="flex flex-wrap gap-1">{items.map((x, i) => <button key={i} className="chip mono hover:border-synapse" onClick={() => x.id && s.select(x.id)}>{x.text}</button>)}</div></div>
  );
  return (
    <div className="space-y-3 p-3">
      {row(t('يستدعي', 'Calls'), out.filter((e) => e.type === 'calls').map((e) => ({ id: e.to, text: name(e.to) })))}
      {row(t('يُستدعى من', 'Called by'), inc.filter((e) => e.type === 'calls').map((e) => ({ id: e.from, text: name(e.from) })))}
      {row(t('يرث من', 'Inherits from'), out.filter((e) => e.type === 'inherits').map((e) => ({ id: e.to, text: name(e.to) })))}
      {row(t('ترثه', 'Inherited by'), inc.filter((e) => e.type === 'inherits').map((e) => ({ id: e.from, text: name(e.from) })))}
      {row(t('يقرأ المتغيرات', 'Reads variables'), vars.map((v) => ({ text: v })))}
      {row(t('يكتب المتغيرات', 'Writes variables'), writes.map((v) => ({ text: v })))}
      <div>
        <div className="label">{t('علاقات مخصصة (اسحب من طرف عقدة إلى أخرى لإنشائها)', 'Custom relations (drag from a node handle to another)')}</div>
        {rel.length === 0 && <p className="text-[12px] text-muted">{t('لا توجد.', 'None.')}</p>}
        {rel.map((r) => (
          <div key={r.id} className="flex items-center gap-1 text-[12px]"><span className="truncate">{name(r.from)} → {name(r.to)} {r.label && `(${r.label})`}</span>
            <button className="btn btn-ghost btn-icon ms-auto" aria-label="remove" onClick={() => s.patchProject({ relations: p.relations.filter((x) => x.id !== r.id) }, true)}><X size={13} /></button></div>
        ))}
      </div>
      {!out.length && !inc.length && !vars.length && !rel.length && <p className="text-muted">{t('لا توجد علاقات لهذه العقدة.', 'No relations for this node.')}</p>}
    </div>
  );
}
function collect(n: CNode, k: 'reads' | 'writes'): string[] { const o: string[] = []; const rec = (x: CNode) => { o.push(...(x.props[k] || [])); x.children.forEach(rec); }; rec(n); return o; }

export function ProblemsPanel({ onJump }: { onJump: (line: number) => void }) {
  const t = useT();
  const s = useApp();
  const p = s.project!;
  const a = s.analyses[p.activeFile];
  const root = currentRoot(s);
  const design = p.mode === 'design' && root ? checkMap(root) : [];
  const diags = a?.diagnostics || [];
  const I = { error: AlertCircle, warning: AlertTriangle, info: Info, assumption: Info } as const;
  return (
    <div className="space-y-1 p-2">
      {!diags.length && !design.length && <p className="p-2 text-muted">{t('لا توجد مشكلات.', 'No problems.')}</p>}
      {diags.map((d, i) => { const Ic = I[d.severity]; return (
        <button key={i} className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-start hover:bg-panel2" onClick={() => onJump(d.line + 1)}>
          <Ic size={14} className={d.severity === 'error' ? 'mt-0.5 text-danger' : 'mt-0.5 text-saffron'} />
          <span className="text-[12.5px]"><span className="mono text-muted">L{d.line + 1}:{d.col + 1}</span> {d.message}{d.hint && <span className="block text-muted">{d.hint}</span>}</span>
        </button>); })}
      {design.map((d, i) => { const Ic = I[d.severity]; return (
        <button key={'d' + i} className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-start hover:bg-panel2" onClick={() => d.nodeId && s.select(d.nodeId)}>
          <Ic size={14} className={d.severity === 'error' ? 'mt-0.5 text-danger' : 'mt-0.5 text-saffron'} /><span className="text-[12.5px]">{d.message}</span>
        </button>); })}
    </div>
  );
}

export function SuggestionsPanel() {
  const t = useT();
  const s = useApp();
  const root = currentRoot(s);
  const list = useMemo(() => (root ? suggest(root) : []), [root]);
  return (
    <div className="space-y-1 p-2">
      {!list.length && <p className="p-2 text-muted">{t('لا توجد اقتراحات تحسين حاليًا.', 'No improvement suggestions right now.')}</p>}
      {list.map((x, i) => (
        <button key={i} className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-start hover:bg-panel2" onClick={() => s.select(x.nodeId)}>
          {x.severity === 'warning' ? <AlertTriangle size={14} className="mt-0.5 shrink-0 text-saffron" /> : <Info size={14} className="mt-0.5 shrink-0 text-synapse" />}
          <span className="text-[12.5px]">{t(x.ar, x.en)}</span>
        </button>
      ))}
      <p className="px-2 pt-2 text-[11.5px] text-muted">{t('قواعد تحليل ثابتة محلية. للاقتراحات الأعمق استخدم المساعد.', 'Local static rules. Use the assistant for deeper suggestions.')}</p>
    </div>
  );
}

export { Plus, KIND_COLOR };
