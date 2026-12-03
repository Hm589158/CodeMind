import type { Kind } from './types';

/**
 * What the add panel offers: only what can be added at that place in that language.
 * `place` describes where the new code goes (the container, not the selected topic itself).
 */
export interface Place {
  /** kind of the node the new code goes into ('file' for the top level) */
  container: string;
  /** kinds of the container and of everything around it, innermost first */
  chain: string[];
  /** kinds of the container's children (to know whether an else / finally already exists) */
  siblings: string[];
  /** HTML: tag of the container element ('' at file level) */
  tag?: string;
  /** HTML: tags of the container's child elements */
  childTags?: string[];
}

const TOP = new Set(['file', 'program', 'module']);
const MEMBERS = new Set(['class', 'struct', 'interface', 'enum']);
const FUNCS = new Set(['function', 'method', 'constructor']);
const LOOPS = new Set(['for', 'while']);

/** Languages whose files may hold statements outside any function. */
const SCRIPTING = new Set(['python', 'javascript']);
/** Languages where functions can be declared inside functions. */
const NESTED_FN = new Set(['python', 'javascript', 'kotlin', 'csharp']);

/** Statements valid inside a function (or a loop, branch…) body. */
function body(lang: string, chain: string[], design: boolean): Kind[] {
  const inFn = design || chain.some((k) => FUNCS.has(k));
  const inLoop = design || chain.some((k) => LOOPS.has(k));
  const inSwitch = chain.includes('switch') || chain.includes('case');
  const py = lang === 'python';
  const out: Kind[] = ['variable'];
  if (!py) out.push('constant');
  out.push('assign', 'if', 'for', 'while');
  if (!py) out.push('switch');
  out.push('io', 'call');
  if (inFn) out.push('return');
  out.push('try', 'throw');
  if (inLoop || (inSwitch && !py)) out.push('break');
  if (inLoop) out.push('continue');
  if (NESTED_FN.has(lang) && !design) out.push('function');
  out.push('comment');
  return out;
}

/** Declarations valid at the top of a file. */
function top(lang: string): Kind[] {
  switch (lang) {
    case 'java': return ['class', 'import', 'comment'];
    case 'csharp': return ['class', 'import', 'comment'];
    case 'kotlin': return ['function', 'class', 'variable', 'constant', 'import', 'comment'];
    case 'cpp': return ['function', 'class', 'variable', 'constant', 'import', 'comment'];
    default: return [];
  }
}

export function addOptions(lang: string | undefined, place: Place, design = false): Kind[] {
  const l = lang || 'python';
  if (l === 'html' && !design) return [];
  if (l === 'css' && !design) return [];
  const c = place.container;
  const has = (k: string) => place.siblings.includes(k);
  let out: Kind[];
  if (design && (c === 'note' || TOP.has(c))) {
    // idea maps: a topic can become any part of the program
    if (l === 'html') return ['note', 'element', 'comment'];
    if (l === 'css') return ['note', 'rule', 'comment'];
    out = ['note', 'function', 'class', ...body(l, place.chain, true).filter((k) => k !== 'function'), 'import'];
    if (l === 'python') out = out.filter((k) => k !== 'constant');
    return [...new Set(out)];
  }
  if (MEMBERS.has(c)) {
    out = l === 'python' ? ['method', 'field', 'comment'] : ['method', 'field', 'constant', 'comment'];
  } else if (c === 'switch') {
    out = ['case', 'comment'];
  } else if (TOP.has(c)) {
    out = SCRIPTING.has(l) ? ['function', 'class', ...body(l, place.chain, false).filter((k) => k !== 'function'), 'import'] : top(l);
    if (l === 'python') out = [...out.filter((k) => k !== 'import'), 'constant', 'import'];
  } else {
    out = body(l, place.chain, design);
    if (c === 'if' && !has('else')) out.push('elif', 'else');
    if (c === 'try') {
      // JavaScript has a single catch; every language has a single finally
      if (!(l === 'javascript' && has('catch')) && !has('finally')) out.push('catch');
      if (!has('finally') && l !== 'cpp') out.push('finally'); // C++ has no finally
    }
  }
  if (design) out = ['note', ...out];
  return [...new Set(out)];
}

/** Ready-made HTML that fits inside an element with this tag ('' = file level / unknown). */
export type Pick = [ar: string, en: string, snippet: string];

const FLOW: Pick[] = [
  ['فقرة', 'Paragraph', '<p>Text</p>'], ['عنوان', 'Heading', '<h2>Title</h2>'], ['رابط', 'Link', '<a href="#">Link</a>'],
  ['صورة', 'Image', '<img src="image.jpg" alt="">'], ['زر', 'Button', '<button type="button">Button</button>'], ['قائمة', 'List', '<ul></ul>'],
  ['قسم', 'Section', '<section></section>'], ['حاوية', 'Container', '<div></div>'], ['نموذج', 'Form', '<form></form>'],
  ['حقل إدخال', 'Input', '<input type="text" name="name">'], ['تسمية', 'Label', '<label for="name">Name</label>'], ['جدول', 'Table', '<table></table>'],
];
const PHRASING: Pick[] = [
  ['غامق', 'Bold', '<strong>Text</strong>'], ['مائل', 'Italic', '<em>Text</em>'], ['رابط', 'Link', '<a href="#">Link</a>'],
  ['نطاق', 'Span', '<span>Text</span>'], ['صورة', 'Image', '<img src="image.jpg" alt="">'], ['سطر جديد', 'Line break', '<br>'],
];
const HEAD: Pick[] = [
  ['العنوان', 'Title', '<title>Page</title>'], ['وصف', 'Meta', '<meta name="description" content="">'],
  ['ملف تنسيق', 'Stylesheet', '<link rel="stylesheet" href="style.css">'], ['سكربت', 'Script', '<script src="app.js" defer></script>'],
];
const FORM: Pick[] = [
  ['تسمية', 'Label', '<label for="name">Name</label>'], ['حقل إدخال', 'Input', '<input type="text" name="name">'],
  ['نص طويل', 'Text area', '<textarea name="message"></textarea>'], ['قائمة اختيار', 'Select', '<select name="choice"></select>'],
  ['زر', 'Button', '<button type="submit">Send</button>'], ['فقرة', 'Paragraph', '<p>Text</p>'], ['حاوية', 'Container', '<div></div>'],
];
const PHRASING_TAGS = /^(p|h[1-6]|a|span|strong|em|b|i|label|button|small|code|td|th|li|dt|dd|caption|figcaption|summary|legend)$/;

export function htmlPicks(place: Place): Pick[] {
  const tag = (place.tag || '').toLowerCase();
  if (tag === 'head') return HEAD;
  if (tag === 'html') return [...((place.childTags || []).includes('head') ? [] : [['الرأس', 'Head', '<head></head>'] as Pick]), ...((place.childTags || []).includes('body') ? [] : [['الجسم', 'Body', '<body></body>'] as Pick])];
  if (tag === 'ul' || tag === 'ol') return [['عنصر قائمة', 'List item', '<li>Item</li>']];
  if (tag === 'select' || tag === 'datalist') return [['خيار', 'Option', '<option>Option</option>']];
  if (tag === 'table' || tag === 'tbody' || tag === 'thead') return [['صف', 'Row', '<tr></tr>']];
  if (tag === 'tr') return [['خلية', 'Cell', '<td>Cell</td>'], ['خلية عنوان', 'Header cell', '<th>Title</th>']];
  if (tag === 'dl') return [['مصطلح', 'Term', '<dt>Term</dt>'], ['تعريف', 'Definition', '<dd>Definition</dd>']];
  if (tag === 'form' || tag === 'fieldset') return FORM;
  if (PHRASING_TAGS.test(tag) && tag !== 'li' && tag !== 'td' && tag !== 'th' && tag !== 'dd') return PHRASING;
  if (tag === 'body' || !tag) return [...FLOW, ['سكربت', 'Script', '<script src="app.js"></script>']];
  return FLOW;
}

const CSS_PROPS: Pick[] = [
  ['اللون', 'Colour', 'color: #1f2937'], ['الخلفية', 'Background', 'background: #ffffff'],
  ['حجم الخط', 'Font size', 'font-size: 1rem'], ['سماكة الخط', 'Bold text', 'font-weight: 600'], ['الحشو', 'Padding', 'padding: 1rem'], ['الهامش', 'Margin', 'margin: 0 auto'],
  ['زوايا مستديرة', 'Rounded corners', 'border-radius: 8px'], ['إطار', 'Border', 'border: 1px solid #d1d5db'], ['صف مرن', 'Flex row', 'display: flex'], ['تباعد', 'Gap', 'gap: 1rem'],
  ['العرض الأقصى', 'Max width', 'max-width: 60rem'], ['محاذاة النص', 'Centre text', 'text-align: center'],
];
const CSS_RULES: Pick[] = [
  ['قاعدة لصنف', 'Class rule', '.new-class'], ['قاعدة لعنصر', 'Element rule', 'p'], ['قاعدة لمعرّف', 'Id rule', '#main'], ['عند المرور', 'Hover rule', '.new-class:hover'],
];

/** CSS: rules at the top of the stylesheet, properties inside a rule. */
export function cssPicks(place: Place): Pick[] {
  return place.container === 'rule' ? CSS_PROPS : CSS_RULES;
}
