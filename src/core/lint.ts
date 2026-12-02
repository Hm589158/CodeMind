import type { CNode } from './types';
import { walk } from './types';

export interface Suggestion { nodeId: string; severity: 'warning' | 'info'; ar: string; en: string }

/** Deterministic code-quality suggestions computed from the IR. */
export function suggest(root: CNode): Suggestion[] {
  const out: Suggestion[] = [];
  const FN = ['function', 'method', 'constructor'];
  walk(root, (n) => {
    if (FN.includes(n.kind)) {
      let stmts = 0, depth = 0, maxDepth = 0;
      const rec = (x: CNode, d: number) => { for (const c of x.children) { if (c.props.inline || c.kind === 'comment') continue; stmts++; const nest = ['if', 'for', 'while', 'try', 'switch'].includes(c.kind); maxDepth = Math.max(maxDepth, d + (nest ? 1 : 0)); rec(c, d + (nest ? 1 : 0)); } };
      rec(n, 0); void depth;
      if (stmts > 40) out.push({ nodeId: n.id, severity: 'warning', ar: `الدالة ${n.name} طويلة (${stmts} تعليمة). فكّر في تقسيمها إلى دوال أصغر.`, en: `${n.name} is long (${stmts} statements). Consider splitting it.` });
      if (maxDepth > 3) out.push({ nodeId: n.id, severity: 'warning', ar: `تداخل عميق (${maxDepth} مستويات) في ${n.name}. استخدم الإرجاع المبكر أو دوال مساعدة.`, en: `Deep nesting (${maxDepth} levels) in ${n.name}. Use early returns or helpers.` });
      if ((n.props.params?.length || 0) > 5) out.push({ nodeId: n.id, severity: 'info', ar: `${n.name} تستقبل ${n.props.params!.length} معاملات؛ قد يكون تجميعها في كائن أوضح.`, en: `${n.name} takes ${n.props.params!.length} parameters; consider an object.` });
      if (!n.doc && !n.comments?.length && stmts > 8) out.push({ nodeId: n.id, severity: 'info', ar: `أضف توثيقًا يشرح هدف ${n.name}.`, en: `Add documentation describing ${n.name}.` });
      // unused locals
      const written = new Map<string, CNode>(); const read = new Set<string>();
      walk(n, (x) => { if (x.kind === 'variable' && x.name) written.set(x.name, x); for (const r of x.props.reads || []) read.add(r); if (x.props.text) for (const m of x.props.text.matchAll(/[A-Za-z_]\w*/g)) read.add(m[0]); if (x.props.args) for (const m of x.props.args.matchAll(/[A-Za-z_]\w*/g)) read.add(m[0]); });
      for (const [name, v] of written) if (!read.has(name)) out.push({ nodeId: v.id, severity: 'info', ar: `المتغير ${name} يُعرَّف ولا يُستخدم.`, en: `Variable ${name} is assigned but never used.` });
    }
    if (n.kind === 'catch' && !n.children.some((c) => !c.props.inline && c.kind !== 'comment' && !/^(pass|;)$/.test(c.props.text || ''))) out.push({ nodeId: n.id, severity: 'warning', ar: 'معالج خطأ فارغ يخفي الأخطاء. سجّل الخطأ على الأقل.', en: 'Empty error handler hides failures; at least log the error.' });
    if (n.kind === 'catch' && (!n.props.exception || /^(Exception|Throwable|BaseException)$/.test(n.props.exception))) out.push({ nodeId: n.id, severity: 'info', ar: 'التقاط كل الأخطاء بشكل عام؛ حدد نوع الخطأ المتوقع إن أمكن.', en: 'Catching all exceptions; catch a specific type when possible.' });
    if (n.kind === 'while' && /^(true|True|1)$/.test((n.props.condition || '').trim())) {
      let brk = false; walk(n, (x) => { if (x.kind === 'break' || x.kind === 'return' || x.kind === 'throw') brk = true; });
      if (!brk) out.push({ nodeId: n.id, severity: 'warning', ar: 'حلقة لا نهائية بدون break أو return.', en: 'Infinite loop without break or return.' });
    }
    if ((n.kind === 'if' || n.kind === 'elif') && /==\s*(True|true)\b|==\s*(False|false)\b/.test(n.props.condition || '')) out.push({ nodeId: n.id, severity: 'info', ar: 'لا داعي لمقارنة قيمة منطقية بـ True/False.', en: 'No need to compare a boolean with True/False.' });
    if (n.kind === 'for' && /range\(len\(/.test(n.props.iterable || n.props.header || '')) out.push({ nodeId: n.id, severity: 'info', ar: 'استخدم enumerate() بدل range(len(...)).', en: 'Use enumerate() instead of range(len(...)).' });
    if ((n.kind === 'assign' || n.kind === 'variable') && n.props.op === '+=' && /["']/.test(n.props.value || '')) {
      let inLoop = false; walk(root, (x) => { if ((x.kind === 'for' || x.kind === 'while') && x.children.includes(n)) inLoop = true; });
      if (inLoop) out.push({ nodeId: n.id, severity: 'info', ar: 'دمج النصوص داخل حلقة بطيء؛ اجمعها في قائمة ثم استخدم join.', en: 'String concatenation in a loop is slow; collect then join.' });
    }
  });
  return out;
}
