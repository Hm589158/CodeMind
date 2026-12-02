import type { CNode } from './types';
import { walk } from './types';
import { paramsText } from './labels';

/**
 * Deterministic, rule-based explanations generated from the IR (no AI involved).
 * The AI assistant can go deeper; these are always available offline.
 */
export type UILang = 'ar' | 'en';
export type Depth = 0 | 1 | 2 | 3 | 4; // very beginner … expert

const T = (lang: UILang, ar: string, en: string) => (lang === 'ar' ? ar : en);
const q = (s?: string) => (s ? `«${s.length > 80 ? s.slice(0, 79) + '…' : s}»` : '');

export function explainNode(n: CNode, lang: UILang = 'ar', depth: Depth = 2): string {
  const P = n.props;
  const parts: string[] = [];
  const simple = depth <= 1;
  switch (n.kind) {
    case 'file': case 'program': {
      const s = summarize(n);
      parts.push(T(lang, `هذا ${n.kind === 'file' ? 'الملف' : 'البرنامج'} يحتوي على ${s.classes} صنف/بنية و${s.functions} دالة و${s.variables} متغير، و${s.branches} تفرّع شرطي و${s.loops} حلقة.`,
        `This ${n.kind} contains ${s.classes} classes/structs, ${s.functions} functions, ${s.variables} variables, ${s.branches} branches and ${s.loops} loops.`));
      if (n.doc || P.description) parts.push(T(lang, `الهدف المعلن: ${n.doc || P.description}`, `Stated goal: ${n.doc || P.description}`));
      if (s.entry) parts.push(T(lang, `نقطة البدء: ${s.entry}.`, `Entry point: ${s.entry}.`));
      if (s.io) parts.push(T(lang, `يتعامل مع المستخدم عبر ${s.io} عملية إدخال/إخراج.`, `It interacts through ${s.io} input/output operations.`));
      break;
    }
    case 'import':
      parts.push(T(lang, `يستورد المكتبة/الوحدة ${q(P.module)} لاستخدام ما فيها من أدوات${P.names?.length ? `: ${P.names.join('، ')}` : ''}.`, `Imports ${q(P.module)}${P.names?.length ? ` (${P.names.join(', ')})` : ''} so its tools can be used here.`));
      break;
    case 'class': case 'struct': case 'interface': case 'enum': {
      const methods = n.children.filter((c) => ['method', 'function', 'constructor'].includes(c.kind)).length;
      const fields = n.children.filter((c) => c.kind === 'field').length + (P.names?.length || 0);
      const what = { class: T(lang, 'صنف (قالب لإنشاء كائنات)', 'class (a blueprint for objects)'), struct: T(lang, 'بنية بيانات', 'data structure'), interface: T(lang, 'واجهة (عقد يحدد الدوال المطلوبة)', 'interface (a contract of required methods)'), enum: T(lang, 'تعداد (مجموعة قيم ثابتة)', 'enumeration (fixed set of values)') }[n.kind as 'class'];
      parts.push(T(lang, `${q(n.name)} هو ${what} يحتوي على ${fields} خاصية و${methods} دالة.`, `${q(n.name)} is a ${what} with ${fields} fields and ${methods} methods.`));
      if (P.bases?.length) parts.push(T(lang, `يرث من ${P.bases.join('، ')}؛ أي يحصل تلقائيًا على خصائصها ودوالها ويمكنه تعديلها (تعدد الأشكال).`, `It inherits from ${P.bases.join(', ')}, reusing and possibly overriding their behaviour (polymorphism).`));
      if (n.doc) parts.push(T(lang, `التوثيق: ${n.doc}`, `Docs: ${n.doc}`));
      break;
    }
    case 'function': case 'method': case 'constructor': {
      const ps = paramsText(n);
      const name = n.kind === 'constructor' ? T(lang, 'المُنشئ', 'The constructor') : `${T(lang, 'الدالة', 'Function')} ${q(n.name)}`;
      parts.push(T(lang, `${name} ${ps ? `تستقبل المدخلات (${ps})` : 'لا تستقبل مدخلات'}${P.returnType ? ` وتُرجع قيمة من النوع ${P.returnType}` : ''}.`, `${name} ${ps ? `takes (${ps})` : 'takes no parameters'}${P.returnType ? ` and returns ${P.returnType}` : ''}.`));
      if (n.kind === 'constructor') parts.push(T(lang, 'يُنفَّذ تلقائيًا عند إنشاء كائن جديد لتهيئة خصائصه.', 'It runs automatically when a new object is created, to initialise its fields.'));
      if (n.kind === 'method') parts.push(T(lang, 'هي دالة تابعة لصنف وتعمل على بيانات الكائن.', 'It belongs to a class and works on the object’s data.'));
      if (n.doc) parts.push(T(lang, `الغرض: ${n.doc}`, `Purpose: ${n.doc}`));
      const s = summarize(n);
      if (!simple) parts.push(T(lang, `بداخلها ${s.statements} خطوة، ${s.branches} شرط و${s.loops} حلقة${s.returns ? ` و${s.returns} نقطة إرجاع` : ''}.`, `Inside: ${s.statements} steps, ${s.branches} conditions, ${s.loops} loops${s.returns ? `, ${s.returns} return points` : ''}.`));
      if (depth >= 3) parts.push(T(lang, `التعقيد الدوري التقريبي (McCabe): ${s.branches + s.loops + 1}.`, `Approx. cyclomatic complexity: ${s.branches + s.loops + 1}.`));
      if (depth >= 3) parts.push(complexityHint(n, lang));
      break;
    }
    case 'field':
      parts.push(T(lang, `خاصية ${q(n.name)}${P.dataType ? ` من النوع ${P.dataType}` : ''} يحملها كل كائن${P.value ? `، قيمتها الابتدائية ${q(P.value)}` : ''}.`, `Field ${q(n.name)}${P.dataType ? ` of type ${P.dataType}` : ''} stored in each object${P.value ? `, initially ${q(P.value)}` : ''}.`));
      break;
    case 'variable': case 'constant':
      parts.push(T(lang, `${n.kind === 'constant' ? 'ثابت' : 'متغير'} اسمه ${q(n.name)}${P.dataType ? ` من النوع ${P.dataType}` : ''} يُخزِّن القيمة ${q(P.value)}.`, `${n.kind === 'constant' ? 'Constant' : 'Variable'} ${q(n.name)}${P.dataType ? ` (${P.dataType})` : ''} stores ${q(P.value)}.`));
      if (simple) parts.push(T(lang, 'تخيّل المتغير كصندوق عليه اسم نضع فيه قيمة لنستخدمها لاحقًا.', 'Think of a variable as a labelled box holding a value for later use.'));
      if (n.kind === 'constant') parts.push(T(lang, 'الثابت لا يُفترض أن تتغير قيمته أثناء التشغيل.', 'A constant is not meant to change while the program runs.'));
      if (P.reads?.length && !simple) parts.push(T(lang, `يعتمد على: ${P.reads.join('، ')}.`, `Depends on: ${P.reads.join(', ')}.`));
      break;
    case 'assign':
      parts.push(T(lang, `يحدّث قيمة ${q(n.name)} باستخدام العملية ${q(P.op || '=')} والقيمة ${q(P.value)}.`, `Updates ${q(n.name)} using ${q(P.op || '=')} with ${q(P.value)}.`));
      if (P.op && P.op !== '=' && simple) parts.push(T(lang, `مثلًا ${n.name} ${P.op} ${P.value} تعني: خذ القيمة الحالية وطبّق عليها العملية ثم خزّن الناتج.`, `${n.name} ${P.op} ${P.value} means: take the current value, apply the operation, store the result.`));
      break;
    case 'if':
      parts.push(T(lang, `شرط: إذا كان ${q(P.condition)} صحيحًا تُنفَّذ الخطوات داخله.`, `Condition: if ${q(P.condition)} is true, the steps inside run.`));
      { const b = n.children.filter((c) => c.kind === 'elif').length; const e = n.children.some((c) => c.kind === 'else');
        if (b || e) parts.push(T(lang, `وإلا يتم فحص ${b} شرط بديل${e ? ' ثم يُنفَّذ فرع «وإلا» إذا لم يتحقق أي شرط' : ''}.`, `Otherwise ${b} alternative condition(s) are checked${e ? ', then the else branch runs if none matched' : ''}.`)); }
      break;
    case 'elif': parts.push(T(lang, `يُفحص هذا الشرط ${q(P.condition)} فقط إذا فشلت الشروط السابقة.`, `This condition ${q(P.condition)} is checked only if the previous ones failed.`)); break;
    case 'else': parts.push(T(lang, 'يُنفَّذ هذا الفرع عندما لا يتحقق أي شرط سابق.', 'This branch runs when no previous condition was true.')); break;
    case 'for':
      if (P.rangeEnd) parts.push(T(lang, `حلقة عددية: المتغير ${q(P.iterVar)} يبدأ من ${P.rangeStart} ويتوقف قبل ${P.rangeEnd} بخطوة ${P.rangeStep || 1}، وفي كل دورة تُنفَّذ الخطوات داخلها.`, `Counting loop: ${q(P.iterVar)} goes from ${P.rangeStart} up to (not including) ${P.rangeEnd}, step ${P.rangeStep || 1}.`));
      else parts.push(T(lang, `حلقة تكرار تمرّ على كل عنصر في ${q(P.iterable || P.header)} وتضعه في ${q(P.iterVar)} ثم تنفّذ الخطوات داخلها.`, `Loop over every item of ${q(P.iterable || P.header)}, bound to ${q(P.iterVar)}.`));
      break;
    case 'while':
      parts.push(T(lang, `حلقة «طالما»: تتكرر ما دام الشرط ${q(P.condition)} صحيحًا.`, `While loop: repeats as long as ${q(P.condition)} is true.`));
      if (!simple) parts.push(T(lang, 'انتبه: يجب أن يتغير شيء داخل الحلقة ليصبح الشرط خاطئًا وإلا ستستمر إلى الأبد.', 'Something inside must eventually make the condition false, or it loops forever.'));
      break;
    case 'switch': parts.push(T(lang, `اختيار متعدد حسب قيمة ${q(P.condition)}.`, `Multi-way choice on ${q(P.condition)}.`)); break;
    case 'case': parts.push(T(lang, `حالة: ${q(P.condition)}.`, `Case ${q(P.condition)}.`)); break;
    case 'try': parts.push(T(lang, 'محاولة تنفيذ خطوات قد تفشل؛ إذا حدث خطأ ينتقل التنفيذ إلى معالج الخطأ بدل توقف البرنامج.', 'Tries steps that may fail; errors jump to the handler instead of crashing.')); break;
    case 'catch': parts.push(T(lang, `معالجة الخطأ ${q(P.exception || 'أي خطأ')}${P.alias ? ` ويُحفظ في ${q(P.alias)}` : ''}.`, `Handles ${q(P.exception || 'any error')}${P.alias ? ` stored as ${q(P.alias)}` : ''}.`)); break;
    case 'finally': parts.push(T(lang, 'خطوات تُنفَّذ دائمًا سواء حدث خطأ أم لا (مثل إغلاق الملفات).', 'Always runs, error or not (e.g. closing files).')); break;
    case 'throw': parts.push(T(lang, `يرفع خطأً ${q(P.value)} ليوقف التنفيذ العادي.`, `Raises the error ${q(P.value)}.`)); break;
    case 'return': parts.push(T(lang, `ينهي الدالة ويُرجع ${P.value ? q(P.value) : 'بدون قيمة'} إلى من استدعاها.`, `Ends the function and returns ${P.value ? q(P.value) : 'nothing'} to the caller.`)); break;
    case 'break': parts.push(T(lang, 'يخرج من الحلقة فورًا.', 'Exits the loop immediately.')); break;
    case 'continue': parts.push(T(lang, 'يتخطى بقية الدورة الحالية وينتقل للدورة التالية.', 'Skips to the next iteration.')); break;
    case 'io':
      parts.push(P.direction === 'in'
        ? T(lang, `يقرأ إدخالًا من المستخدم${n.name ? ` ويخزنه في ${q(n.name)}` : ''}.`, `Reads input from the user${n.name ? ` into ${q(n.name)}` : ''}.`)
        : T(lang, `يطبع على الشاشة: ${q(P.args)}.`, `Prints: ${q(P.args)}.`));
      break;
    case 'call': parts.push(T(lang, `يستدعي ${q(P.callee)}${P.args ? ` مع المعطيات (${P.args})` : ''} لتنفيذ ما بداخلها.`, `Calls ${q(P.callee)}${P.args ? ` with (${P.args})` : ''}.`)); break;
    case 'statement': parts.push(T(lang, `تعليمة: ${q(P.text)}.`, `Statement: ${q(P.text)}.`)); break;
    case 'comment': parts.push(T(lang, `تعليق للمبرمج: ${q(P.text)}.`, `Developer comment: ${q(P.text)}.`)); break;
    case 'element': parts.push(T(lang, `عنصر HTML ${q(n.name)}${P.text ? ` يعرض ${q(P.text)}` : ''}.`, `HTML element ${q(n.name)}${P.text ? ` showing ${q(P.text)}` : ''}.`)); break;
    case 'rule': parts.push(T(lang, `قاعدة تنسيق CSS تُطبَّق على ${q(n.name)}.`, `CSS rule applied to ${q(n.name)}.`)); break;
    case 'table': parts.push(T(lang, `جدول قاعدة بيانات ${q(n.name)} بأعمدة: ${(P.columns || []).map((c) => c.name).join('، ')}.`, `Database table ${q(n.name)} with columns ${(P.columns || []).map((c) => c.name).join(', ')}.`)); break;
    case 'query': parts.push(T(lang, `استعلام SQL: ${q(P.text)}.`, `SQL query: ${q(P.text)}.`)); break;
    default: parts.push(n.label || n.kind);
  }
  if (n.comments?.length && depth >= 1) parts.push(T(lang, `تعليق المبرمج: ${n.comments.join(' ')}`, `Author comment: ${n.comments.join(' ')}`));
  if (n.ranges?.node && depth >= 2) parts.push(T(lang, `الموقع: الأسطر ${n.ranges.node.start.row + 1}–${n.ranges.node.end.row + 1}.`, `Location: lines ${n.ranges.node.start.row + 1}–${n.ranges.node.end.row + 1}.`));
  return parts.join(' ');
}

function complexityHint(n: CNode, lang: UILang): string {
  let maxDepth = 0;
  const rec = (x: CNode, d: number) => { const loop = x.kind === 'for' || x.kind === 'while'; const nd = d + (loop ? 1 : 0); maxDepth = Math.max(maxDepth, nd); x.children.forEach((c) => rec(c, nd)); };
  rec(n, 0);
  let recursive = false;
  walk(n, (x) => { if (x !== n && (x.kind === 'call' || x.kind === 'io') && (x.props.callee || '').split(/\.|->/).pop() === n.name) recursive = true; });
  const big = maxDepth === 0 ? 'O(1)' : maxDepth === 1 ? 'O(n)' : `O(n^${maxDepth})`;
  return T(lang, `تقدير التعقيد الزمني من تداخل الحلقات: ${big}${recursive ? ' (الدالة تستدعي نفسها — تعاود؛ قد يكون التعقيد أعلى)' : ''}.`, `Time complexity estimated from loop nesting: ${big}${recursive ? ' (recursive — may be higher)' : ''}.`);
}

export function summarize(root: CNode) {
  const s = { classes: 0, functions: 0, variables: 0, branches: 0, loops: 0, statements: 0, returns: 0, io: 0, entry: '' as string };
  walk(root, (x) => {
    if (x === root) return;
    if (['class', 'struct', 'interface', 'enum', 'table'].includes(x.kind)) s.classes++;
    if (['function', 'method', 'constructor'].includes(x.kind)) { s.functions++; if (/^main$/i.test(x.name || '')) s.entry = `${x.name}()`; }
    if (['variable', 'constant', 'field'].includes(x.kind)) s.variables++;
    if (['if', 'elif', 'switch', 'case'].includes(x.kind)) s.branches++;
    if (['for', 'while'].includes(x.kind)) s.loops++;
    if (x.kind === 'return') s.returns++;
    if (x.kind === 'io') s.io++;
    if (!x.props.inline && x.kind !== 'comment') s.statements++;
  });
  return s;
}

/** Language-neutral pseudocode from the IR. */
export function pseudocode(root: CNode, lang: UILang = 'ar'): string {
  const out: string[] = [];
  const K = lang === 'ar'
    ? { fn: 'دالة', cls: 'صنف', if: 'إذا', elif: 'وإلا إذا', else: 'وإلا', then: 'إذن', for: 'لكل', in: 'في', from: 'من', to: 'إلى', while: 'طالما', ret: 'أرجع', print: 'اطبع', read: 'اقرأ', set: 'اجعل', call: 'استدعِ', try: 'حاول', catch: 'عند الخطأ', fin: 'أخيرًا', throw: 'ارفع خطأ', end: 'نهاية', brk: 'اخرج من الحلقة', cont: 'تابع', sw: 'اختر حسب', cs: 'حالة', imp: 'استخدم' }
    : { fn: 'FUNCTION', cls: 'CLASS', if: 'IF', elif: 'ELSE IF', else: 'ELSE', then: 'THEN', for: 'FOR EACH', in: 'IN', from: 'FROM', to: 'TO', while: 'WHILE', ret: 'RETURN', print: 'PRINT', read: 'READ', set: 'SET', call: 'CALL', try: 'TRY', catch: 'ON ERROR', fin: 'FINALLY', throw: 'RAISE', end: 'END', brk: 'BREAK', cont: 'CONTINUE', sw: 'SWITCH ON', cs: 'CASE', imp: 'USE' };
  const rec = (n: CNode, d: number) => {
    const ind = '    '.repeat(d);
    const P = n.props;
    const kids = () => n.children.filter((c) => !c.props.inline && c.kind !== 'elif' && c.kind !== 'else' && c.kind !== 'catch' && c.kind !== 'finally').forEach((c) => rec(c, d + 1));
    switch (n.kind) {
      case 'file': case 'program': case 'module': n.children.filter((c) => !c.props.inline).forEach((c) => rec(c, d)); return;
      case 'import': out.push(`${ind}${K.imp} ${P.module}`); return;
      case 'class': case 'struct': case 'interface': out.push(`${ind}${K.cls} ${n.name}${P.bases?.length ? ` (${P.bases.join(', ')})` : ''}`); kids(); out.push(`${ind}${K.end} ${K.cls}`); return;
      case 'function': case 'method': case 'constructor': out.push(`${ind}${K.fn} ${n.name || 'init'}(${paramsText(n)})`); kids(); out.push(`${ind}${K.end} ${K.fn}`); return;
      case 'field': case 'variable': case 'constant': out.push(`${ind}${K.set} ${n.name} ← ${P.value ?? '?'}`); return;
      case 'assign': out.push(`${ind}${K.set} ${n.name} ${P.op && P.op !== '=' ? P.op : '←'} ${P.value}`); return;
      case 'if': {
        out.push(`${ind}${K.if} ${P.condition} ${K.then}`); kids();
        for (const b of n.children.filter((c) => c.kind === 'elif' || c.kind === 'else')) {
          out.push(`${ind}${b.kind === 'elif' ? `${K.elif} ${b.props.condition} ${K.then}` : K.else}`);
          b.children.filter((c) => !c.props.inline).forEach((c) => rec(c, d + 1));
        }
        out.push(`${ind}${K.end} ${K.if}`); return;
      }
      case 'for': out.push(P.rangeEnd ? `${ind}${K.for} ${P.iterVar} ${K.from} ${P.rangeStart} ${K.to} ${P.rangeEnd} - 1` : `${ind}${K.for} ${P.iterVar || '_'} ${K.in} ${P.iterable || P.header}`); kids(); out.push(`${ind}${K.end} ${K.for}`); return;
      case 'while': out.push(`${ind}${K.while} ${P.condition}`); kids(); out.push(`${ind}${K.end} ${K.while}`); return;
      case 'switch': out.push(`${ind}${K.sw} ${P.condition}`); kids(); return;
      case 'case': out.push(`${ind}${K.cs} ${P.condition}:`); kids(); return;
      case 'try': {
        out.push(`${ind}${K.try}`); kids();
        for (const h of n.children.filter((c) => c.kind === 'catch' || c.kind === 'finally')) { out.push(`${ind}${h.kind === 'catch' ? `${K.catch} ${h.props.exception || ''}` : K.fin}`); h.children.filter((c) => !c.props.inline).forEach((c) => rec(c, d + 1)); }
        out.push(`${ind}${K.end} ${K.try}`); return;
      }
      case 'return': out.push(`${ind}${K.ret} ${P.value || ''}`); return;
      case 'throw': out.push(`${ind}${K.throw} ${P.value || ''}`); return;
      case 'break': out.push(`${ind}${K.brk}`); return;
      case 'continue': out.push(`${ind}${K.cont}`); return;
      case 'io': out.push(P.direction === 'in' ? `${ind}${K.read} ${n.name || ''}` : `${ind}${K.print} ${P.args || ''}`); return;
      case 'call': out.push(`${ind}${K.call} ${P.callee}(${P.args || ''})`); return;
      case 'statement': out.push(`${ind}${P.text}`); return;
      case 'comment': out.push(`${ind}// ${P.text}`); return;
      default: if (n.label) out.push(`${ind}${n.label}`); n.children.forEach((c) => rec(c, d + 1));
    }
  };
  rec(root, 0);
  return out.join('\n');
}
