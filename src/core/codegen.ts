import { convertInterpolation, convertJoin, convertFormat, appendChain, jsIdioms, pyIdioms, typedIdioms, pyMapFilter, foreignLeftovers, setProgramNames } from './idioms';
import type { CNode, Kind, Param } from './types';
import { dict, walk } from './types';
import { LANG_BY_ID } from './languages';
import { generateWeb } from './codegen-web';

/**
 * Deterministic code generators: IR (mind map) → source code.
 * Supported targets: python, javascript, java, kotlin, cpp, csharp.
 */
export const CODEGEN_TARGETS = ['python', 'javascript', 'java', 'kotlin', 'csharp', 'cpp'] as const;
export type Target = (typeof CODEGEN_TARGETS)[number];

/** Web targets: markup and stylesheets (see codegen-web.ts). */
export const WEB_TARGETS = ['html', 'css'] as const;
/** Every language a map can be turned into. */
export const GEN_TARGETS = [...CODEGEN_TARGETS, ...WEB_TARGETS] as const;
export type GenTarget = (typeof GEN_TARGETS)[number];

export interface GenOptions {
  lang: GenTarget;
  comments?: boolean;
  tests?: boolean;
  sourceLang?: string;       // language the expressions in the map were written in (for raw statements)
  title?: string;            // html: page title (defaults to the central topic)
}
export interface GenIssue { severity: 'error' | 'warning' | 'assumption'; nodeId?: string; message: string }
export interface GenResult { files: { path: string; content: string }[]; main: string; mainPath: string; issues: GenIssue[] }

const CLASS_KINDS: Kind[] = ['class', 'interface', 'struct', 'enum'];
const FN_KINDS: Kind[] = ['function', 'method', 'constructor'];
const BRANCH_KINDS: Kind[] = ['elif', 'else'];
const HANDLER_KINDS: Kind[] = ['catch', 'finally'];

// ---------------------------------------------------------------- expression helpers

/** Apply `fn` only to code outside string literals. */
function outsideStrings(src: string, fn: (s: string) => string): string {
  const re = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/g;
  let out = '', last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(src))) { out += fn(src.slice(last, m.index)) + m[0]; last = m.index + m[0].length; }
  return out + fn(src.slice(last));
}

export function splitTopLevel(s: string, sep = ','): string[] {
  const out: string[] = [];
  let depth = 0, cur = '', q: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { cur += ch; if (ch === '\\') { cur += s[++i] ?? ''; continue; } if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { q = ch; cur += ch; continue; }
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) depth--;
    if (depth === 0 && s.startsWith(sep, i)) { out.push(cur.trim()); cur = ''; i += sep.length - 1; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function isPy(l: string) { return l === 'python'; }

// ---------------------------------------------------------------- formatted output → JavaScript

/** The text of a string literal ("…" or '…'), or null. */
function strLit(a: string): string | null { const m = a.trim().match(/^"((?:[^"\\]|\\.)*)"$/); return m ? m[1] : null; }
const tplText = (t: string) => t.replace(/`/g, '\\`').replace(/\$\{/g, '\\${');

/** printf-style format ("%d items%n", "%.2f", "%-10s|", "%05d") with its arguments → a JavaScript template literal. */
export function cFormatToJs(fmt: string, args: string[]): string {
  let i = 0;
  const body = tplText(fmt).replace(/%([-+ 0#,]*)(\d+)?(?:\.(\d+))?([a-zA-Z%])/g, (m, flags: string, width: string | undefined, prec: string | undefined, conv: string) => {
    if (conv === '%') return '%';
    if (conv === 'n') return '\\n';
    const a = args[i++]; if (a === undefined) return m;
    let v: string;
    switch (conv) {
      case 'f': case 'F': v = `(${a}).toFixed(${prec ?? 6})`; break;
      case 'e': case 'E': v = `(${a}).toExponential(${prec ?? 6})`; break;
      case 'd': case 'i': case 'u': v = flags.includes(',') ? `Math.trunc(${a}).toLocaleString("en-US")` : `Math.trunc(${a})`; break;
      case 'x': v = `(${a}).toString(16)`; break;
      case 'X': v = `(${a}).toString(16).toUpperCase()`; break;
      case 'o': v = `(${a}).toString(8)`; break;
      case 'c': v = `String(${a})`; break;
      case 'b': case 'B': v = `String(!!(${a}))`; break;
      case 'S': v = `String(${a}).toUpperCase()`; break;
      default: v = prec ? `String(${a}).slice(0, ${prec})` : `${a}`;
    }
    if (width) v = flags.includes('-') ? `String(${v}).padEnd(${width})` : `String(${v}).padStart(${width}${flags.includes('0') && conv !== 's' ? ', "0"' : ''})`;
    return '${' + v + '}';
  });
  return '`' + body + '`';
}

/** C# composite format ("{0} costs {1:F2}", "{0,5}") with its arguments → a JavaScript template literal. */
export function csFormatToJs(fmt: string, args: string[]): string {
  const body = tplText(fmt).replace(/\{\{/g, '\u0001').replace(/\}\}/g, '\u0002').replace(/\{(\d+)(?:,(-?\d+))?(?::([A-Za-z])(\d*))?\}/g, (m, n: string, w: string | undefined, spec: string | undefined, digits: string) => {
    const a = args[Number(n)]; if (a === undefined) return m;
    let v = `${a}`;
    if (spec && /[FfNn]/.test(spec)) v = `(${a}).toFixed(${digits || 2})`;
    else if (spec && /[Dd]/.test(spec)) v = digits ? `String(${a}).padStart(${digits}, "0")` : `${a}`;
    else if (spec && /[Xx]/.test(spec)) v = `(${a}).toString(16)${spec === 'X' ? '.toUpperCase()' : ''}`;
    if (w) v = Number(w) < 0 ? `String(${v}).padEnd(${-Number(w)})` : `String(${v}).padStart(${w})`;
    return '${' + v + '}';
  }).replace(/\u0001/g, '{').replace(/\u0002/g, '}');
  return '`' + body + '`';
}

/** C# interpolated string $"…{x:F2}…" → a JavaScript template literal. */
function csInterpToJs(lit: string): string {
  return '`' + tplText(lit).replace(/\{\{/g, '\u0001').replace(/\}\}/g, '\u0002').replace(/\{([^{}:]+)(?::([A-Za-z])(\d*))?\}/g, (_m, e: string, spec: string | undefined, d: string) => '${' + (spec && /[FfNn]/.test(spec) ? `(${e.trim()}).toFixed(${d || 2})` : e.trim()) + '}').replace(/\u0001/g, '{').replace(/\u0002/g, '}') + '`';
}

/** Replace every call that starts with `head` (a regex ending just before the opening parenthesis) using its arguments. */
function mapCalls(s: string, head: RegExp, fn: (args: string[], m: RegExpExecArray) => string | null): string {
  const re = new RegExp(head.source + '\\s*\\(', 'g');
  let out = '', last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    let depth = 1, j = m.index + m[0].length, q = '';
    for (; j < s.length && depth; j++) {
      const ch = s[j];
      if (q) { if (ch === '\\') j++; else if (ch === q) q = ''; continue; }
      if (ch === '"' || ch === "'" || ch === '`') q = ch;
      else if (ch === '(') depth++;
      else if (ch === ')') depth--;
    }
    if (depth) break;
    const r = fn(splitTopLevel(s.slice(m.index + m[0].length, j - 1)), m);
    if (r === null) continue;
    out += s.slice(last, m.index) + r; last = j; re.lastIndex = j;
  }
  return out + s.slice(last);
}

/** Is this (JavaScript) expression a number computed with at least one double (Java/Kotlin types)? */
function isDoubleExpr(e: string): boolean {
  const t = e.trim();
  if (!t || /["'`]/.test(t) || /[^\w\s.+\-*/%()]/.test(t)) return false;
  const ids = t.match(/[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*/g) || [];
  if (ids.some((id) => !NUM_TYPES.has(id) && id !== 'Math.PI' && id !== 'Math.E')) return false;
  return ids.some((id) => NUM_TYPES.get(id) === 'float' || id.startsWith('Math.')) || /\d\.\d/.test(t);
}
/** Wrap the double parts of a printed value: a whole expression, or the pieces joined to a string with +. */
function withDoubles(a: string): string {
  if (isDoubleExpr(a)) return `__dbl(${a})`;
  const ps = splitTopLevel(a, '+');
  if (ps.length < 2 || !/^["'`]/.test(ps[0])) return a;
  let changed = false;
  const out = ps.map((p) => { if (isDoubleExpr(p)) { changed = true; return `__dbl(${p})`; } return p; });
  return changed ? out.join(' + ') : a;
}

/** String.format / "…".format / "…".formatted / string.Format / $"…" in Java, Kotlin, C# and C++ → JavaScript. */
function formatsToJs(s: string, src: string): string {
  const js = (a: string) => expr(a, 'javascript');
  if (src === 'java' || src === 'kotlin') {
    s = mapCalls(s, /\bString\.format/, (a) => { const f = strLit(a[0] || ''); return f === null ? null : cFormatToJs(f, a.slice(1).map(js)); });
    s = mapCalls(s, /"((?:[^"\\]|\\.)*)"\.(?:format|formatted)/, (a, m) => cFormatToJs(m[1], a.map(js)));
  }
  if (src === 'csharp') {
    s = mapCalls(s, /\b[Ss]tring\.Format/, (a) => { const f = strLit(a[0] || ''); return f === null ? null : csFormatToJs(f, a.slice(1).map(js)); });
    s = s.replace(/\$"((?:[^"\\]|\\.)*)"/g, (_m, lit: string) => csInterpToJs(lit));
  }
  return s;
}

export function expr(e: string | undefined, lang: string, _selfName = 'this'): string {
  if (e === undefined || e === null) return '';
  let s = String(e).trim();
  // Kotlin `(x).trim().toInt()` → Number((x).trim()) (on the whole text: the parentheses may hold strings)
  if (lang === 'javascript' && SRC && ['java', 'kotlin', 'csharp'].includes(SRC)) s = formatsToJs(s, SRC);
  if (lang === 'javascript' && SRC === 'kotlin') for (let i = 0; i < 3; i++) s = s.replace(/(\((?:[^()]|\([^()]*\))*\)|[\w.]+(?:\(\))?)((?:\.trim\(\))?)\.to(?:Int|Double|Long|Float)(?:OrNull)?\(\)/g, 'Number($1$2)');
  s = outsideStrings(s, (x) => {
    let y = x;
    if (SRC === 'javascript') y = jsIdioms(y, lang, LISTS);
    else if (SRC === 'python') y = pyIdioms(y, lang);
    else if (SRC && SRC !== lang && ['java', 'kotlin', 'csharp', 'cpp'].includes(SRC)) {
      y = typedIdioms(y, SRC, lang);
      if (SBS.size) y = y.replace(/\b([A-Za-z_]\w*)\.(toString|ToString)\(\)/g, (m, v) => (SBS.has(v) ? v : m));
    }
    if (lang === 'javascript' && SRC && SRC !== 'javascript') y = readsToJs(y, SRC);
    if (isPy(lang)) {
      y = y.replace(/&&/g, ' and ').replace(/\|\|/g, ' or ').replace(/!(?!=)/g, 'not ')
        .replace(/===/g, '==').replace(/!==/g, '!=')
        .replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False').replace(/\b(null|nil|nullptr|undefined)\b/g, 'None')
        .replace(/\bthis\s*(\.|->)/g, 'self.').replace(/\b((?:\w+\.)*\w+)\.length\b/g, 'len($1)');
    } else {
      if (SRC === 'python' && LISTS.size) y = y.replace(/\bnot\s+((?:self\.|this\.)?([A-Za-z_]\w*))\b(?!\s*[.([])/g, (m, whole: string, nm: string) => (LISTS.has(nm) ? `len(${whole}) == 0` : m));
      y = y.replace(/\band\b/g, '&&').replace(/\bor\b/g, '||').replace(/\bnot\s+/g, '!')
        .replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false');
      const nul = lang === 'cpp' ? 'nullptr' : 'null';
      y = y.replace(/\b(None|null|nil|nullptr|undefined)\b/g, nul);
      if (lang === 'javascript') y = y.replace(/([^=!<>])==([^=])/g, '$1===$2').replace(/!=([^=])/g, '!==$1');
      else y = y.replace(/===/g, '==').replace(/!==/g, '!=');
      // python super().method(...) / C# base.method(...) → the target's way of calling the parent class
      y = y.replace(/\b(?:super\(\)|super|base)\.(\w+)\s*\(/g, (_m, f) => (lang === 'csharp' ? `base.${f}(` : lang === 'cpp' ? `${CUR_BASE || 'Base'}::${f}(` : `super.${f}(`));
      const self = lang === 'cpp' ? 'this->' : 'this.';
      y = y.replace(/\b(self|this)\s*(\.|->)/g, self);
      y = y.replace(/\blen\(([^()]+)\)/g, (_m, a) => lang === 'java' || lang === 'cpp' ? `${a}.size()` : lang === 'csharp' ? `${a}.Count` : lang === 'kotlin' ? `${a}.size` : `${a}.length`);
      y = y.replace(/\bstr\(([^()]+)\)/g, (_m, a) => lang === 'java' ? `String.valueOf(${a})` : lang === 'cpp' ? `to_string(${a})` : lang === 'csharp' ? `${a}.ToString()` : lang === 'kotlin' ? `${a}.toString()` : `String(${a})`);
      y = y.replace(/(\w+(?:\[[^\]]*\])?|\([^()]*\))\s*\/\/\s*(\w+|\([^()]*\))/g, (_m, a, b) => (lang === 'javascript' ? `Math.floor(${a} / ${b})` : `${a} / ${b}`));
      if (SRC === 'python') y = pyBuiltins(y, lang);
    }
    return y;
  });
  if (!isPy(lang) && /^'[^']*'$/.test(s) && lang !== 'javascript') s = `"${s.slice(1, -1).replace(/"/g, '\\"')}"`;
  if (lang === 'java' || lang === 'cpp' || lang === 'kotlin' || lang === 'csharp') s = s.replace(/'((?:[^'\\]|\\.){2,})'/g, (_m, a) => `"${a}"`);
  return s;
}

/**
 * Reading what the user types, in each language, as JavaScript (the Run button runs translated programs):
 * scanner.nextLine(), Console.ReadLine(), readLine() ?: "", input() → prompt(); number parsing → Number().
 */
function readsToJs(y: string, src: string): string {
  if (src === 'java') y = y.replace(/\b\w+\.next(?:Int|Double|Long|Float)\(\)/g, 'Number(prompt())').replace(/\b\w+\.next(?:Line)?\(\)/g, 'prompt()')
    .replace(/\b(?:Integer\.parseInt|Long\.parseLong|Double\.parseDouble|Float\.parseFloat)\(/g, 'Number(');
  if (src === 'csharp') y = y.replace(/\bConsole\.ReadLine\(\)/g, 'prompt()').replace(/\b(?:int|long|double|float|decimal)\.Parse\(/g, 'Number(').replace(/\bConvert\.To(?:Int32|Int64|Double)\(/g, 'Number(');
  if (src === 'kotlin') {
    y = y.replace(/\b(?:readLine|readln|readlnOrNull)\(\)/g, 'prompt()').replace(/\?:/g, '??');
  }
  if (src === 'python') y = y.replace(/\binput\(/g, 'prompt(').replace(/\b(?:int|float)\((?=\s*prompt\()/g, 'Number(');
  return y;
}

/** Python built-ins used in maps that came from Python code, written the target language's way. */
function pyBuiltins(y: string, lang: string): string {
  const arg = '([^()]*(?:\\([^()]*\\)[^()]*)*)';
  return y
    .replace(new RegExp(`\\bsum\\(${arg}\\)`, 'g'), (_m, a) => ({
      javascript: `${a}.reduce((s, v) => s + v, 0)`, java: `${a}.stream().mapToDouble(v -> v).sum()`, kotlin: `${a}.sum()`,
      csharp: `${a}.Sum()`, cpp: `accumulate(${a}.begin(), ${a}.end(), 0.0)`,
    } as Record<string, string>)[lang] ?? _m)
    .replace(new RegExp(`\\b(max|min)\\(${arg}\\)`, 'g'), (_m, f: string, a: string) => {
      const many = splitTopLevel(a).length > 1;
      const F = f[0].toUpperCase() + f.slice(1);
      if (many) return ({ javascript: `Math.${f}(${a})`, java: `Math.${f}(${a})`, kotlin: `${f}Of(${a})`, csharp: `Math.${F}(${a})`, cpp: `${f}(${a})` } as Record<string, string>)[lang] ?? _m;
      return ({ javascript: `Math.${f}(...${a})`, java: `Collections.${f}(${a})`, kotlin: `${a}.${f}OrNull()!!`, csharp: `${a}.${F}()`, cpp: `*${f}_element(${a}.begin(), ${a}.end())` } as Record<string, string>)[lang] ?? _m;
    })
    .replace(new RegExp(`\\bround\\(${arg}\\)`, 'g'), (_m, a: string) => {
      const [x, d] = splitTopLevel(a);
      if (d === undefined) return _m;
      if (lang === 'csharp') return `Math.Round(${x}, ${d})`;
      const p = lang === 'cpp' ? `pow(10, ${d})` : `Math.pow(10, ${d})`;
      return `${lang === 'cpp' ? 'round' : 'Math.round'}((${x}) * ${p}) / ${p}`;
    })
    .replace(/\bmath\.(pi|e)\b/g, (_m, c: string) => (lang === 'cpp' ? (c === 'pi' ? 'M_PI' : 'M_E') : lang === 'csharp' ? `Math.${c.toUpperCase()}` : `Math.${c.toUpperCase()}`))
    .replace(/\bmath\.(\w+)\(/g, (_m, f: string) => {
      const g = f === 'fabs' ? 'abs' : f;
      return lang === 'cpp' ? `${g}(` : lang === 'csharp' ? `Math.${g[0].toUpperCase()}${g.slice(1)}(` : `Math.${g}(`;
    })
    .replace(/\b(?<!\.)abs\(/g, ({ javascript: 'Math.abs(', java: 'Math.abs(', kotlin: 'Math.abs(', csharp: 'Math.Abs(', cpp: 'abs(' } as Record<string, string>)[lang] ?? 'abs(')
    .replace(/\b(?<!\.)round\(/g, ({ javascript: 'Math.round(', java: 'Math.round(', kotlin: 'Math.round(', csharp: 'Math.Round(', cpp: 'round(' } as Record<string, string>)[lang] ?? 'round(');
}

type AType = 'int' | 'float' | 'str' | 'bool' | 'list' | 'dict' | 'void' | 'any' | string;

export function abstractType(t?: string): AType | undefined {
  if (!t) return undefined;
  const s = t.trim().replace(/^:\s*/, '');
  if (/^(int|integer|long|short|i32|i64|u32|usize|Int|Integer|Long|int64|int32)$/.test(s)) return 'int';
  if (/^(float|double|decimal|number|f32|f64|Double|Float|float64|real)$/i.test(s)) return 'float';
  if (/^(str|string|String|char\s*\*|&str|text)$/i.test(s)) return 'str';
  if (/^(bool|boolean|Boolean|Bool)$/i.test(s)) return 'bool';
  if (/^(list|array|List.*|\[\].*|.*\[\]|vector<.*>|ArrayList.*|Vec<.*>|any\[\])$/i.test(s)) return 'list';
  if (/^(dict|map|object|Map.*|HashMap.*|Record<.*>|Dictionary.*|dictionary)$/i.test(s)) return 'dict';
  if (/^(void|None|null|unit|\(\))$/i.test(s)) return 'void';
  if (/^(var|auto|let|val|const)$/.test(s)) return undefined; // the type is inferred from the value
  if (/^(any|Any|Any\?|Object|object|dynamic)$/.test(s)) return 'any';
  return s;
}

function inferFromValue(v?: string): AType | undefined {
  if (v === undefined) return undefined;
  const s = v.trim();
  if (/^-?\d+$/.test(s)) return 'int';
  if (/^-?\d*\.\d+([eE][-+]?\d+)?$/.test(s)) return 'float';
  if (/^(["'`]).*\1$/s.test(s) || /^f["']/.test(s)) return 'str';
  if (/^(true|false|True|False)$/.test(s)) return 'bool';
  if (/^\[.*\]$/s.test(s)) return 'list';
  if (/^\{.*\}$/s.test(s)) return 'dict';
  if (/^(input|prompt)\(/.test(s)) return 'str';
  if (/^(int|parseInt|Integer\.parseInt|len)\(/.test(s)) return 'int';
  if (/^(float|parseFloat|Double\.parseDouble)\(/.test(s)) return 'float';
  if (/[<>]=?|==|!=|\b(and|or|not)\b|&&|\|\|/.test(s) && !/["']/.test(s)) return 'bool';
  const m = s.match(/^(?:new\s+)?([A-Z]\w*)\s*[({]/);
  if (m) return m[1];
  if (/^-?[\d.]+(\s*[-+*/%]\s*-?[\d.]+)+$/.test(s)) return /\./.test(s) || /\//.test(s) ? 'float' : 'int';
  return undefined;
}

function elemTypeOfList(v: string): AType {
  const inner = v.trim().replace(/^\[|\]$/g, '');
  const first = splitTopLevel(inner)[0];
  return inferFromValue(first) || 'any';
}

/** Element type of a declared list type: List<Shape>, ArrayList<Integer>, vector<int>, int[], MutableList<String> … */
function declaredElem(t?: string): AType | undefined {
  if (!t) return undefined;
  const m = t.trim().match(/^(?:java\.util\.|std::|typing\.)?(?:List|ArrayList|LinkedList|MutableList|Array|IList|IEnumerable|ICollection|vector|Vec|list)\s*[<[]\s*(.+?)\s*[>\]]$/) || t.trim().match(/^(.+?)\s*\[\]$/);
  return m ? abstractType(m[1]) : undefined;
}

function concreteType(t: AType | undefined, lang: Target, value?: string, declared?: string): string {
  const a = t || 'any';
  if (a === 'list') {
    const el = declaredElem(declared) || (value && /^\[/.test(value.trim()) ? elemTypeOfList(value) : 'any');
    const sub = (l: Target, fallback: string) => (el === 'any' || el === 'list' ? fallback : concreteType(el, l));
    switch (lang) {
      case 'python': return 'list';
      case 'java': return `List<${boxed(sub('java', 'Object'))}>`;
      case 'cpp': return `vector<${sub('cpp', 'int')}>`;
      case 'kotlin': return `MutableList<${sub('kotlin', 'Any')}>`;
      case 'csharp': return `List<${sub('csharp', 'object')}>`;
      default: return 'list';
    }
  }
  const m: Record<string, Record<string, string>> = {
    python: { int: 'int', float: 'float', str: 'str', bool: 'bool', dict: 'dict', void: 'None', any: 'object' },
    javascript: {},
    java: { int: 'int', float: 'double', str: 'String', bool: 'boolean', dict: 'Map<String, Object>', void: 'void', any: 'Object' },
    cpp: { int: 'int', float: 'double', str: 'string', bool: 'bool', dict: 'map<string, string>', void: 'void', any: 'auto' },
    kotlin: { int: 'Int', float: 'Double', str: 'String', bool: 'Boolean', dict: 'MutableMap<String, Any>', void: 'Unit', any: 'Any' },
    csharp: { int: 'int', float: 'double', str: 'string', bool: 'bool', dict: 'Dictionary<string, object>', void: 'void', any: 'object' },
  };
  return (Object.hasOwn(m, lang) && Object.hasOwn(m[lang], a) ? m[lang][a] : undefined) ?? a;
}
const BOXED = dict({ int: 'Integer', double: 'Double', boolean: 'Boolean', char: 'Character', long: 'Long' });
function boxed(t: string) { return BOXED[t] || t; }

function defaultValue(t: AType | undefined, lang: Target): string {
  const py = lang === 'python';
  switch (t) {
    case 'int': return '0';
    case 'float': return '0.0';
    case 'str': return '""';
    case 'bool': return py ? 'False' : 'false';
    case 'list': return py || lang === 'javascript' ? '[]' : lang === 'java' ? 'new ArrayList<>()' : lang === 'kotlin' ? 'mutableListOf()' : lang === 'csharp' ? 'new()' : '{}';
    case 'dict': return py || lang === 'javascript' ? '{}' : lang === 'java' ? 'new HashMap<>()' : lang === 'kotlin' ? 'mutableMapOf()' : lang === 'csharp' ? 'new()' : '{}';
    default: return py ? 'None' : lang === 'cpp' ? '{}' : 'null';
  }
}

function listLiteral(v: string, lang: Target): string {
  const inner = v.trim().replace(/^\[|\]$/g, '');
  const items = splitTopLevel(inner).map((x) => (/^\[|[(,]\s*\[/.test(x.trim()) ? value(x, lang) : expr(x, lang)));
  const el = elemTypeOfList(v);
  switch (lang) {
    case 'java': return items.length ? `new ArrayList<>(List.of(${items.join(', ')}))` : 'new ArrayList<>()';
    case 'cpp': return `{${items.join(', ')}}`;
    case 'kotlin': return `mutableListOf(${items.join(', ')})`;
    case 'csharp': return `new List<${el === 'any' ? 'object' : concreteType(el, 'csharp')}> { ${items.join(', ')} }`;
    default: return `[${items.join(', ')}]`;
  }
}

let CLASSES: Set<string> = new Set();
let SRC: string | undefined;
let MAIN_RENAME = false;
let CUR_BASE: string | undefined;            // parent class of the class being generated (C++ base calls)
let KT_OPEN: Set<string> = new Set();        // kotlin: classes that are extended → open
let OVERRIDDEN: Set<string> = new Set();     // "Base.method" pairs that a subclass overrides (C#: virtual)
let KT_OVERRIDES: Set<string> = new Set();   // kotlin: "Class.method" pairs that override a base method
let KT_FIELDS: Map<string, string[]> = new Map();
/** Field names reachable without `this` in the source language (java/kotlin/c#/c++) while generating a method body. */
let IMPLICIT: { names: Set<string>; prefix: string } | null = null;
let GETTERS = new Set<string>();
let LISTS = new Set<string>();
let SBS = new Set<string>(); // StringBuilders turned into strings
let IFACES = new Set<string>(); // interfaces of the program
let CLASS_NODES = new Map<string, CNode>();
/** variables of a dynamic language that start as whole numbers but later receive decimals (total = 0; total += avg) */
let FLOAT_VARS = new Set<string>();
/** C++ source: declared type of each variable (what `cin >> x` reads) */
let CPP_TYPES = new Map<string, string>();
/** Java / Kotlin source: number variables (int or float) and the Scanner variables, for running as JavaScript */
let NUM_TYPES = new Map<string, string>();
let SCANNERS = new Set<string>();
const IMPLICIT_THIS_LANGS = ['java', 'kotlin', 'csharp', 'cpp'];
function qualifyFields(s: string): string {
  if (!IMPLICIT || !IMPLICIT.names.size) return s;
  const { names, prefix } = IMPLICIT;
  return outsideStrings(s, (x) => x.replace(/(^|[^\w.$>])([A-Za-z_]\w*)\b(?!\s*\()/g, (m, pre, id) => (names.has(id) ? pre + prefix + id : m)));
}
function ctorCalls(s: string, lang: Target): string {
  if (!CLASSES.size || lang === 'python' || lang === 'cpp' || lang === 'kotlin') return s;
  return outsideStrings(s, (x) => x.replace(/(^|[^\w.])([A-Z]\w*)\s*\(/g, (m, pre, name) => {
    if (!CLASSES.has(name) || /new\s+$/.test(pre)) return m;
    return `${pre}new ${name}(`;
  }).replace(/new\s+new\s+/g, 'new '));
}
function value(v: string | undefined, lang: Target, self = 'this'): string {
  if (v === undefined) return '';
  let t = v.trim();
  if (SRC && SRC !== lang) t = normalizeForeign(t, SRC);
  if (/^\[.*\]$/s.test(t) && !['python', 'javascript'].includes(lang)) return ctorCalls(listLiteral(t, lang), lang);
  if (!['python', 'javascript'].includes(lang) && /[(,]\s*\[/.test(t)) {
    // list literals passed as arguments: Student("Sara", [90, 95]) → Student("Sara", List.of(90, 95)) …
    t = outsideStrings(t, (x) => x.replace(/([(,]\s*)\[([^[\]]*)\]/g, (_m, pre, inner) => pre + listLiteral(`[${inner}]`, lang)));
  }
  if (SRC && SRC !== lang) {
    t = convertJoin(t, SRC, lang);
    t = convertFormat(t, SRC, lang);
    if (SRC === 'javascript' && lang === 'python') t = pyMapFilter(t);
    t = convertInterpolation(t, SRC, lang, (e) => expr(qualifyFields(e), lang, self));
  }
  if (GETTERS.size && lang !== 'python' && lang !== 'javascript') {
    // getters are methods in typed targets: `cart.total` → `cart.total()`
    t = outsideStrings(t, (x) => x.replace(/\.([A-Za-z_]\w*)\b(?!\s*\()/g, (m, g) => (GETTERS.has(g) ? `.${g}()` : m)));
  }
  const py = lang === 'python';
  if (py && SRC && SRC !== 'python') t = concatToFString(t);
  if (SRC === 'python' && !py && LISTS.size) {
    // `not items` (an empty list) → a length test; `!list` is wrong in typed languages and always false in JavaScript
    t = outsideStrings(t, (x) => x.replace(/\bnot\s+((?:self\.)?([A-Za-z_]\w*))\b(?!\s*[.([])/g, (m, whole: string, nm: string) => (LISTS.has(nm) ? `len(${whole}) == 0` : m)));
  }
  let out = expr(qualifyFields(t), lang, self);
  if (py || lang === 'cpp' || lang === 'kotlin') out = out.replace(/\bnew\s+([A-Z]\w*)\s*(?:<[^>]*>)?\s*\(/g, '$1(');
  if (MAIN_RENAME) out = out.replace(/(^|[^\w.])main\s*\(/g, '$1appMain(');
  return ctorCalls(out, lang);
}

/** "Total: " + n + "!" (other languages convert numbers implicitly) → f"Total: {n}!" in Python. */
function concatToFString(t: string): string {
  const parts = splitTopLevel(t, '+');
  if (parts.length < 2 || !/^"(?:[^"\\]|\\.)*"$/.test(parts[0])) return t;
  const isLit = (p: string) => /^"(?:[^"\\]|\\.)*"$/.test(p);
  if (parts.some((p) => !isLit(p) && /["'`]/.test(p))) return parts.map((p) => (isLit(p) ? p : `str(${p})`)).join(' + ');
  return 'f"' + parts.map((p) => (isLit(p) ? p.slice(1, -1).replace(/[{}]/g, (b) => b + b) : `{${p}}`)).join('') + '"';
}

const EXC_MAP: Record<string, Record<string, string>> = {
  java: { ValueError: 'NumberFormatException', ZeroDivisionError: 'ArithmeticException', IndexError: 'IndexOutOfBoundsException', Error: 'RuntimeException', Exception: 'Exception', TypeError: 'ClassCastException', KeyError: 'java.util.NoSuchElementException' },
  csharp: { ValueError: 'FormatException', ZeroDivisionError: 'DivideByZeroException', IndexError: 'IndexOutOfRangeException', Error: 'Exception', KeyError: 'KeyNotFoundException' },
  python: { Error: 'Exception', ArithmeticException: 'ZeroDivisionError', NumberFormatException: 'ValueError', RuntimeException: 'Exception', IllegalArgumentException: 'ValueError' },
  kotlin: { ValueError: 'NumberFormatException', ZeroDivisionError: 'ArithmeticException', IndexError: 'IndexOutOfBoundsException', Error: 'RuntimeException', Exception: 'Exception', TypeError: 'ClassCastException', KeyError: 'NoSuchElementException' },
  cpp: {}, javascript: {},
};

// ---------------------------------------------------------------- cross-language normalisation

/** Canonicalise language-specific literals so expressions can be re-emitted in another language. */
export function normalizeForeign(v: string, src?: string): string {
  if (!src) return v;
  let s = v.trim();
  const list = (inner: string) => `[${splitTopLevel(inner).join(', ')}]`;
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^new\s+(?:java\.util\.)?(?:ArrayList|LinkedList|Vector)\s*<[^>]*>\s*\(\s*(?:List\.of|Arrays\.asList)\(([\s\S]*)\)\s*\)$/))) return list(m[1]);
  if ((m = s.match(/^(?:List\.of|Arrays\.asList|Set\.of)\(([\s\S]*)\)$/))) return list(m[1]);
  if (/^new\s+(?:ArrayList|LinkedList)\s*<[^>]*>\s*\(\s*\)$/.test(s)) return '[]';
  if ((m = s.match(/^new\s+\w+(?:<[^>]*>)?\s*\[\s*\]\s*\{([\s\S]*)\}$/))) return list(m[1]);
  if ((m = s.match(/^new\s*\[\s*\]\s*\{([\s\S]*)\}$/))) return list(m[1]);
  if ((m = s.match(/^new\s+List\s*<[^>]*>\s*(?:\(\s*\))?\s*\{([\s\S]*)\}$/))) return list(m[1]);
  if ((m = s.match(/^(?:mutableListOf|listOf|arrayListOf|arrayOf|intArrayOf)\s*(?:<[^>]*>)?\(([\s\S]*)\)$/))) return list(m[1]);
  if ((m = s.match(/^(?:vector<[^>]*>\s*)?\{([\s\S]*)\}$/)) && src === 'cpp') return list(m[1]);
  // the same literals inside a larger expression, e.g. a call's argument: total(new int[] {3, 4, 5})
  s = s.replace(/\bnew\s+\w+(?:<[^>]*>)?\s*\[\s*\]\s*\{([^{}]*)\}/g, (_, x: string) => list(x)).replace(/\bnew\s*\[\s*\]\s*\{([^{}]*)\}/g, (_, x: string) => list(x));
  if (src === 'kotlin') s = s.replace(/\b(?:mutableListOf|listOf|arrayListOf|arrayOf|intArrayOf)\s*(?:<[^>]*>)?\(([^()]*)\)/g, (_, x: string) => list(x));
  if (src === 'java') s = s.replace(/\b(?:List\.of|Arrays\.asList)\(([^()]*)\)/g, (_, x: string) => list(x));
  if (src === 'cpp') s = s.replace(/([(,]\s*)(?:std::)?(?:vector<[^>]*>\s*)?\{([^{}]*)\}/g, (_, pre: string, x: string) => pre + list(x)); // f({1, 2})
  s = s.replace(/\bstd::/g, '');
  if (src === 'python') s = s.replace(/\bself\./g, 'this.');
  return s;
}

/** println(a + " " + b) / cout << a << " " << b → [a, b] */
export function splitPrintArgs(args: string, src?: string): string[] {
  const parts = splitTopLevel(args);
  if (parts.length !== 1 || !src || src === 'python' || src === 'javascript') return parts;
  // kotlin / c# string templates: "${a} ${b}" or $"{a} {b}" → [a, b]
  const tpl = parts[0].match(/^\$?"((?:\$\{[^}]*\}|\$\w+|\{[^}]*\}|\s)+)"$/);
  if (tpl && (src === 'kotlin' || src === 'csharp')) {
    const items = [...tpl[1].matchAll(/\$\{([^}]*)\}|\$(\w+)|\{([^}]*)\}/g)].map((m) => (m[1] ?? m[2] ?? m[3]).trim());
    if (items.length) return items;
  }
  const plus = splitTopLevel(parts[0], '+');
  if (plus.length > 1 && plus.some((p) => /^["'] ["']$/.test(p))) return plus.filter((p) => !/^["'] ["']$/.test(p));
  return parts;
}

const EXC_RE = /^(?:new\s+)?(?:[\w.]+\.)?(\w*(?:Exception|Error)|runtime_error|logic_error|invalid_argument|out_of_range|panic|errors\.New)\s*\(([\s\S]*)\)$/;

/** Entry-point lifting: main()/Main class/__main__ guards become top-level statements. */
function liftEntry(root: CNode, src?: string): CNode {
  const kids: CNode[] = [];
  const isEntryGuard = (n: CNode) => n.kind === 'if' && /__name__\s*==\s*['"]__main__['"]|require\.main\s*===?\s*module|process\.argv|import\.meta\.main/.test(n.props.condition || '');
  const entryLangs = ['java', 'csharp', 'cpp', 'kotlin'];
  const flatten = (list: CNode[]) => {
    for (const k of list) {
      if (k.kind === 'module' || (k.kind === 'file' && k !== root)) { flatten(k.children); continue; }
      if (isEntryGuard(k)) { kids.push(...k.children.filter((c) => !BRANCH_KINDS.includes(c.kind))); continue; }
      const mainM = CLASS_KINDS.includes(k.kind) && k.children.find((c) => FN_KINDS.includes(c.kind) && /^main$/i.test(c.name || '') && c.props.isStatic);
      if (mainM && src && ['java', 'csharp'].includes(src)) {
        for (const c of k.children) {
          if (c === mainM) continue;
          if (c.kind === 'field') kids.push({ ...c, kind: c.props.isConst ? 'constant' : 'variable' });
          else if (FN_KINDS.includes(c.kind) && c.kind !== 'constructor') kids.push({ ...c, kind: 'function' });
          else kids.push(c);
        }
        kids.push(...mainM.children.filter((c) => !c.props.inline));
        continue;
      }
      if (src && entryLangs.includes(src) && k.kind === 'function' && /^main$/.test(k.name || '')) {
        kids.push(...k.children.filter((c) => !c.props.inline && !(c.kind === 'return' && /^0?$/.test((c.props.value || '').trim()))));
        continue;
      }
      kids.push(k);
    }
  };
  flatten(root.kind === 'file' || root.kind === 'program' ? root.children : [root]);
  return { ...root, children: kids };
}

/** Fill missing parameter types from literal arguments at call sites (e.g. Student("Mona") → name: str). */
function inferParamTypes(root: CNode) {
  const fns = new Map<string, CNode>();
  const walkAll = (n: CNode, cls?: CNode) => {
    if (FN_KINDS.includes(n.kind)) fns.set(n.kind === 'constructor' && cls ? cls.name || '' : n.name || '', n);
    for (const c of n.children) walkAll(c, CLASS_KINDS.includes(n.kind) ? n : cls);
  };
  walkAll(root);
  const texts: string[] = [];
  const collect = (n: CNode) => { const P = n.props; for (const t of [P.value, P.args, P.condition, P.iterable, P.text, P.callee && P.args !== undefined ? `${P.callee}(${P.args})` : undefined]) if (t) texts.push(t); n.children.forEach(collect); };
  collect(root);
  for (const [name, fn] of fns) {
    const ps = fn.props.params || [];
    if (!name || !ps.some((p) => !p.type)) continue;
    const re = new RegExp(`(?:^|[^\\w])${name.replace(/[$]/g, '\\$')}\\s*\\(([^()]*(?:\\([^()]*\\)[^()]*)*)\\)`, 'g');
    for (const t of texts) for (const mm of t.matchAll(re)) {
      const args = splitTopLevel(mm[1]);
      ps.forEach((p, i) => { if (!p.type && args[i] !== undefined) { const ty = inferFromValue(args[i]); if (ty && ty !== 'bool') p.type = ty; } });
    }
  }
}

// ---------------------------------------------------------------- core generator

interface Ctx {
  /** C++: name of the exception variable of the current catch (printed with .what()) */
  cppErr?: string;
  lang: Target;
  unit: string;
  issues: GenIssue[];
  comments: boolean;
  sourceLang?: string;
  self: string;               // receiver name (reserved)
  inClass?: CNode;
  globals: Set<string>;       // java/csharp: top-level variables promoted to static fields
  needs: Set<string>;         // imports/features required
  fnReturn?: string;
  declared: Set<string>;      // typed languages: variables declared in current function
  classNames: Set<string>;
}

const lines = (ctx: Ctx, depth: number, s: string) => s.split('\n').map((l) => (l ? ctx.unit.repeat(depth) + l : l));

function bodyKids(n: CNode): CNode[] {
  return n.children.filter((c) => !c.props.inline && !BRANCH_KINDS.includes(c.kind) && !HANDLER_KINDS.includes(c.kind) && c.kind !== 'note');
}

function commentLine(ctx: Ctx, text: string): string {
  const tok = ctx.lang === 'python' ? '#' : '//';
  return text.split('\n').map((l) => `${tok} ${l}`.trimEnd()).join('\n');
}

function paramList(ps: Param[] | undefined, ctx: Ctx, nodeId: string): string {
  return (ps || []).map((p) => {
    const name = p.name.replace(/^\$/, '');
    const at = abstractType(p.type) || inferFromValue(p.default);
    const def = p.default !== undefined ? value(p.default, ctx.lang) : undefined;
    switch (ctx.lang) {
      case 'python': return `${name}${p.type ? `: ${concreteType(at, 'python')}` : ''}${def !== undefined ? ` = ${def}` : ''}`;
      case 'javascript': return `${name}${def !== undefined ? ` = ${def}` : ''}`;
      case 'kotlin': {
        if (!at) ctx.issues.push({ severity: 'assumption', nodeId, message: `Parameter "${name}" has no type → assumed Int` });
        return `${name}: ${concreteType(at || 'int', 'kotlin', p.default, p.type)}${def !== undefined ? ` = ${def}` : ''}`;
      }
      default: {
        if (!at) ctx.issues.push({ severity: 'assumption', nodeId, message: `Parameter "${name}" has no type → assumed int` });
        const t = concreteType(at || 'int', ctx.lang, undefined, p.type);
        return `${t === 'auto' ? 'int' : t} ${name}${def !== undefined && (ctx.lang === 'cpp' || ctx.lang === 'csharp') ? ` = ${def}` : ''}`;
      }
    }
  }).join(', ');
}

function inferReturn(n: CNode): AType {
  if (n.props.returnType) return abstractType(n.props.returnType)!;
  let found: AType | undefined;
  let hasValue = false;
  const rec = (x: CNode) => {
    if (x !== n && FN_KINDS.includes(x.kind)) return;
    if (x.kind === 'return' && x.props.value) { hasValue = true; found = found || inferFromValue(x.props.value); }
    x.children.forEach(rec);
  };
  rec(n);
  if (!hasValue) return 'void';
  return found || 'int';
}

function printArgs(args: string, ctx: Ctx): string[] {
  return splitTopLevel(args || '').map((a) => value(a, ctx.lang, ctx.self));
}

function genNode(n: CNode, depth: number, ctx: Ctx): string[] {
  const L = ctx.lang;
  const py = L === 'python';
  const out: string[] = [];
  const P = n.props;
  if (ctx.comments) {
    for (const c of n.comments || []) out.push(...lines(ctx, depth, commentLine(ctx, c)));
    if (P.description && !FN_KINDS.includes(n.kind) && !CLASS_KINDS.includes(n.kind) && n.origin !== 'code') out.push(...lines(ctx, depth, commentLine(ctx, P.description)));
  }
  const block = (head: string, kids: CNode[], tail = true): string[] => {
    const inner = genBlock(kids, depth + 1, ctx);
    if (py) return [...lines(ctx, depth, head + ':'), ...orPass(inner, ctx, depth + 1)];
    return [...lines(ctx, depth, head + ' {'), ...inner, ...(tail ? lines(ctx, depth, '}') : [])];
  };
  const kt = L === 'kotlin';
  const semi = py || kt ? '' : ';';
  switch (n.kind) {
    case 'comment': if (ctx.comments) out.push(...lines(ctx, depth, commentLine(ctx, P.text || n.name || ''))); return out;
    case 'note': return out;
    case 'import': {
      const mod = P.module || n.name || '';
      if (!mod) return out;
      if (py) out.push(...lines(ctx, depth, P.names?.length ? `from ${mod} import ${P.names.join(', ')}` : `import ${mod}`));
      else if (L === 'javascript') out.push(...lines(ctx, depth, P.names?.length ? `const { ${P.names.join(', ')} } = require('${mod}');` : `const ${mod.replace(/\W/g, '_')} = require('${mod}');`));
      else ctx.needs.add('import:' + mod);
      return out;
    }
    case 'variable': case 'constant': case 'field': {
      const name = n.name || 'x';
      // a Java Scanner has no counterpart: its reads become the target's own input
      if (SRC === 'java' && L !== 'java' && /^new\s+(?:java\.util\.)?Scanner\s*\(/.test((P.value || '').trim())) return out;
      let at = SBS.has(name) ? 'str' : abstractType(P.dataType) || inferFromValue(P.value);
      if (at === 'int' && FLOAT_VARS.has(name)) at = 'float'; // only set for dynamic source languages
      let v = P.value !== undefined && P.value !== '' ? value(P.value, L, ctx.self) : undefined;
      if (v === undefined) {
        if (!at) ctx.issues.push({ severity: 'assumption', nodeId: n.id, message: `Variable "${name}" has no value or type → initialised as ${defaultValue(undefined, L)}` });
        v = defaultValue(at, L);
      }
      if (at === 'list' && !py && L !== 'javascript' && P.value !== undefined && SRC && normalizeForeign(P.value, SRC) === '[]') v = defaultValue('list', L);
      if (at === 'int' && SRC && ['java', 'kotlin', 'csharp', 'cpp'].includes(SRC) && (py || L === 'javascript' || (L === 'cpp' && SRC !== 'cpp')) && /[^/]\/[^/=]/.test(outsideStrings(v, (x) => x).replace(/"[^"]*"/g, ''))) {
        // integer division: `int x = a / b` keeps whole numbers
        const two = splitTopLevel(v, '/');
        if (py) v = outsideStrings(v, (x) => x.replace(/([^/])\/(?![/=])/g, '$1//'));
        else if (two.length === 2) { v = `intDiv(${two[0]}, ${two[1]})`; ctx.needs.add('intDiv'); } // also throws on division by zero, like Java/C#
        else if (L === 'cpp') v = `(int)(${v})`;
        else v = `Math.trunc(${v})`;
      }
      if (at === 'list') ctx.needs.add('list');
      if (at === 'dict') ctx.needs.add('dict');
      const isConst = n.kind === 'constant' || P.isConst;
      if (py) { out.push(...lines(ctx, depth, `${name} = ${v}`)); return out; }
      if (n.kind !== 'field' && ctx.declared.has(name)) { out.push(...lines(ctx, depth, `${name} = ${v}${semi}`)); return out; }
      if (n.kind !== 'field') ctx.declared.add(name);
      if (L === 'javascript') {
        // a snippet added straight into a class body is a class field
        if (ctx.inClass && depth === 0) out.push(...lines(ctx, depth, `${isConst ? 'static ' : ''}${name} = ${v};`));
        else out.push(...lines(ctx, depth, `${isConst ? 'const' : 'let'} ${name} = ${v};`));
        return out;
      }
      if (kt) {
        const needT = at && (P.value === undefined || P.value === '' || /^(mutableListOf|mutableMapOf)\(\)$/.test(v) || v === 'null' || at === 'list' || at === 'dict');
        if (at === 'float' && /^-?\d+$/.test(v)) v += '.0';
        const tt = needT || (at === 'float' && P.dataType) ? `: ${concreteType(at, 'kotlin', P.value, P.dataType)}${v === 'null' ? '?' : ''}` : '';
        out.push(...lines(ctx, depth, `${isConst ? 'val' : 'var'} ${name}${tt} = ${v}`));
        return out;
      }
      let t = at ? concreteType(at, L, P.value, P.dataType) : (L === 'java' || L === 'csharp' ? 'var' : 'auto');
      if (L === 'cpp' && at === 'list') { const el = declaredElem(P.dataType); if (el && IFACES.has(el)) ctx.issues.push({ severity: 'warning', nodeId: n.id, message: `C++: a list of "${el}" objects needs pointers (vector<${el}*>) for the overridden methods to be called — review it` }); }
      if (L === 'cpp' && at === 'list' && v.startsWith('{')) { /* vector<int> xs = {..} */ }
      if (L === 'cpp' && at === 'str') ctx.needs.add('string');
      ctx.declared.add(name);
      const prefix = isConst ? (L === 'java' ? 'final ' : L === 'csharp' && /^[-\d."]/.test(v) ? 'const ' : L === 'cpp' && (SRC !== 'javascript' || /^[-\d."']/.test(v)) ? 'const ' : '') : '';
      if (L === 'csharp' && prefix === 'const ' && t === 'var') t = concreteType(inferFromValue(P.value) || 'int', 'csharp');
      out.push(...lines(ctx, depth, `${prefix}${t} ${name} = ${v};`));
      return out;
    }
    case 'assign': {
      let name = n.name || 'x';
      name = name.replace(/^this->/, 'this.');
      if (IMPLICIT?.names.has(name)) name = 'this.' + name;
      name = py ? name.replace(/^this\./, 'self.') : name.replace(/^(self|this)\./, L === 'cpp' ? 'this->' : 'this.');
      const op = P.op || '=';
      if (op === '++' || op === '--') { out.push(...lines(ctx, depth, py ? `${name} ${op[0]}= 1` : `${name}${op}${semi}`)); return out; }
      const finalOp = op === ':=' || op === '<-' ? '=' : op;
      const isField = !!ctx.inClass && classFields(ctx.inClass).some((f) => f.name === name);
      if ((kt || L === 'cpp' || L === 'java' || L === 'csharp') && finalOp === '=' && !isField && !name.includes('.') && !name.includes('[') && !name.includes('->') && !ctx.declared.has(name) && !ctx.globals.has(name)) {
        // assignment to an undeclared local in a typed language → declare it
        return genNode({ ...n, kind: 'variable' }, depth, ctx);
      }
      out.push(...lines(ctx, depth, `${name} ${finalOp} ${value(P.value, L, ctx.self)}${semi}`));
      return out;
    }
    case 'io': {
      if (P.direction === 'in') {
        // C++ `cin >> a >> b`: the variables, declared before, receive what is typed
        if (SRC === 'cpp' && L !== 'cpp' && (n.name === 'cin' || P.callee === 'cin') && P.args) {
          for (const v of splitTopLevel(P.args.replace(/\s*>>\s*/g, ', ')).map((x) => x.trim()).filter(Boolean)) {
            const num = ['int', 'float'].includes(CPP_TYPES.get(v) || '');
            out.push(...lines(ctx, depth, L === 'python' ? `${v} = ${num ? 'int(input())' : 'input()'}` : `${v} = ${num ? 'Number(prompt())' : 'prompt()'}${semi}`));
          }
          return out;
        }
        const name = n.name && !/^(input|prompt|scanf|readline|readLine|cin|Console\.ReadLine)$/.test(n.name) ? n.name : (P.value || 'value');
        const t = abstractType(P.dataType) || 'str';
        const pr = P.prompt ? value(P.prompt, L) : '""';
        switch (L) {
          case 'python': out.push(...lines(ctx, depth, `${name} = ${t === 'int' ? 'int(' : t === 'float' ? 'float(' : ''}input(${P.prompt ? pr : ''})${t === 'int' || t === 'float' ? ')' : ''}`)); break;
          case 'javascript': out.push(...lines(ctx, depth, `const ${name} = ${t === 'int' || t === 'float' ? 'Number(' : ''}prompt(${pr})${t === 'int' || t === 'float' ? ')' : ''};`)); break;
          case 'kotlin': if (P.prompt) out.push(...lines(ctx, depth, `print(${pr})`)); out.push(...lines(ctx, depth, `val ${name} = ${t === 'int' ? '(readLine() ?: "0").trim().toInt()' : t === 'float' ? '(readLine() ?: "0").trim().toDouble()' : 'readLine() ?: ""'}`)); break;
          case 'java': ctx.needs.add('scanner'); if (P.prompt) out.push(...lines(ctx, depth, `System.out.print(${pr});`)); out.push(...lines(ctx, depth, `${concreteType(t, 'java')} ${name} = ${t === 'int' ? 'Integer.parseInt(__in.nextLine().trim())' : t === 'float' ? 'Double.parseDouble(__in.nextLine().trim())' : '__in.nextLine()'};`)); break;
          case 'cpp': ctx.needs.add('string'); if (P.prompt) out.push(...lines(ctx, depth, `cout << ${pr};`)); out.push(...lines(ctx, depth, `${concreteType(t, 'cpp')} ${name};`), ...lines(ctx, depth, t === 'str' ? `getline(cin, ${name});` : `cin >> ${name};`)); break;
          case 'csharp': if (P.prompt) out.push(...lines(ctx, depth, `Console.Write(${pr});`)); out.push(...lines(ctx, depth, `${concreteType(t, 'csharp')} ${name} = ${t === 'int' ? 'int.Parse(Console.ReadLine() ?? "0")' : t === 'float' ? 'double.Parse(Console.ReadLine() ?? "0")' : 'Console.ReadLine() ?? ""'};`)); break;
        }
        ctx.declared.add(name);
        return out;
      }
      if (n.origin === 'code' && P.text && ctx.sourceLang === L) { out.push(...lines(ctx, depth, P.text.replace(/;?\s*$/, semi))); return out; }
      const S = ctx.sourceLang && ctx.sourceLang !== L ? ctx.sourceLang : undefined;
      const callee = (P.callee || n.name || '').replace(/^std::/, '');
      let nl = P.newline !== false;
      // printf / String.format-style output and C# "{0}" formats: run as JavaScript template literals
      const raw = splitTopLevel(P.args || P.value || '');
      const f0 = raw.length ? strLit(raw[0]) : null;
      if (L === 'javascript' && S && f0 !== null && ((S === 'java' && /^System\.(out|err)\.(printf|format)$/.test(callee)) || (S === 'cpp' && callee === 'printf') || (S === 'csharp' && raw.length > 1 && /\{\d/.test(f0)))) {
        const tpl = S === 'csharp' ? csFormatToJs(f0, raw.slice(1).map((a) => value(a, L, ctx.self))) : cFormatToJs(f0, raw.slice(1).map((a) => value(a, L, ctx.self)));
        out.push(...lines(ctx, depth, nl ? `console.log(${tpl});` : `process.stdout.write(${tpl});`));
        return out;
      }
      // Python print(..., sep=…, end=…)
      let sep: string | undefined, end: string | undefined;
      const parts = S === 'python' ? raw.filter((a) => { const m = a.match(/^(sep|end)\s*=\s*([\s\S]+)$/); if (!m) return true; if (m[1] === 'sep') sep = m[2]; else end = m[2]; return false; }) : null;
      if (end !== undefined && !/^(["'])\\n\1$/.test(end.trim())) nl = false;
      // (an unfinished line is printed exactly as written: `cout << i << " "` keeps its space)
      const args = (parts ?? (S && nl ? splitPrintArgs(P.args || P.value || '', S) : raw)).map((a) => value(a, L, ctx.self));
      // Java / Kotlin print a double that is a whole number with ".0" (8 * 2.5 → 20.0): the same when run as JavaScript
      if (L === 'javascript' && (S === 'java' || S === 'kotlin') && NUM_TYPES.size) {
        for (let i = 0; i < args.length; i++) { const d = withDoubles(args[i]); if (d !== args[i]) { args[i] = d; ctx.needs.add('jdouble'); } }
      }
      if (!nl) {
        // the line is not ended: the next output continues on it
        const joined = args.length <= 1 ? `String(${args[0] ?? '""'})` : `[${args.join(', ')}].join(${sep ? value(sep, L) : '" "'})`;
        const tail = end !== undefined && !/^(["'])\1$/.test(end.trim()) ? ` + ${value(end, L)}` : '';
        switch (L) {
          case 'javascript': out.push(...lines(ctx, depth, `process.stdout.write(${joined}${tail});`)); break;
          case 'python': out.push(...lines(ctx, depth, `print(${args.join(', ')}${sep ? `, sep=${sep}` : ''}, end=${end ?? '""'})`)); break;
          case 'kotlin': out.push(...lines(ctx, depth, `print(${args.length <= 1 ? args[0] || '""' : '"' + args.map((a) => '${' + a + '}').join(' ') + '"'})`)); break;
          case 'java': out.push(...lines(ctx, depth, `System.out.print(${args.length ? args.length === 1 ? args[0] : args.join(' + " " + ') : '""'});`)); break;
          case 'cpp': out.push(...lines(ctx, depth, `cout${args.map((a, i) => (i ? ' << " " << ' : ' << ') + a).join('') || ' << ""'};`)); break;
          case 'csharp': out.push(...lines(ctx, depth, `Console.Write(${args.length <= 1 ? args[0] || '""' : '$"' + args.map((a) => `{${a}}`).join(' ') + '"'});`)); break;
        }
        return out;
      }
      switch (L) {
        case 'python': out.push(...lines(ctx, depth, `print(${args.join(', ')})`)); break;
        case 'javascript': out.push(...lines(ctx, depth, `console.log(${args.join(', ')});`)); break;
        case 'kotlin': out.push(...lines(ctx, depth, `println(${args.length <= 1 ? args[0] || '' : '"' + args.map((a) => '${' + a + '}').join(' ') + '"'})`)); break;
        case 'java': out.push(...lines(ctx, depth, `System.out.println(${args.length ? args.length === 1 ? args[0] : args.join(' + " " + ') : '""'});`)); break;
        case 'cpp': {
          // "a" + x + "b" is not string concatenation in C++: stream the pieces instead; exceptions print their message
          const piece = (a: string) => {
            if (ctx.cppErr && a.trim() === ctx.cppErr) return `${a.trim()}.what()`;
            const ps = splitTopLevel(a, '+');
            return ps.length > 1 && /^"/.test(ps[0]) ? ps.join(' << ') : a;
          };
          out.push(...lines(ctx, depth, `cout${args.map((a, i) => (i ? ' << " " << ' : ' << ') + piece(a)).join('')} << endl;`));
          break;
        }
        case 'csharp': out.push(...lines(ctx, depth, `Console.WriteLine(${args.length <= 1 ? args[0] || '""' : '$"' + args.map((a) => `{${a}}`).join(' ') + '"'});`)); break;
      }
      return out;
    }
    case 'call': {
      // the Scanner is not translated, so neither is closing it
      if (SRC === 'java' && L !== 'java' && SCANNERS.has(((P.callee || n.name || '').match(/^(\w+)\.close$/) || [])[1] || '')) return out;
      if (SRC === 'cpp' && L !== 'cpp' && /^(?:std::)?getline$/.test(P.callee || n.name || '')) {
        const v = splitTopLevel(P.args || '')[1]?.trim();
        if (v) { out.push(...lines(ctx, depth, L === 'python' ? `${v} = input()` : `${v} = prompt()${semi}`)); return out; }
      }
      if (SBS.size) { const ap = appendChain(P.text || `${P.callee || n.name}(${P.args || ''})`, SBS, L); if (ap) { out.push(...lines(ctx, depth, value(ap, L, ctx.self) + semi)); return out; } }
      if (n.origin === 'code' && P.text && ctx.sourceLang === L) { out.push(...lines(ctx, depth, P.text.replace(/;?\s*$/, semi))); return out; }
      let callee = ctorCalls(expr(SRC && SRC !== L ? normalizeForeign(P.callee || n.name || 'f', SRC) : P.callee || n.name || 'f', L, ctx.self), L);
      if (MAIN_RENAME && callee === 'main') callee = 'appMain';
      if ((L === 'python' || L === 'cpp' || kt) && /^new\s+/.test(callee)) callee = callee.replace(/^new\s+/, '');
      out.push(...lines(ctx, depth, `${callee}(${printArgs(P.args || '', ctx).join(', ')})${semi}`));
      return out;
    }
    case 'return': {
      const v = P.value ? value(P.value, L, ctx.self) : '';
      out.push(...lines(ctx, depth, `return${v ? ' ' + v : ''}${semi}`));
      return out;
    }
    case 'break': case 'continue': out.push(...lines(ctx, depth, n.kind + semi)); return out;
    case 'throw': {
      const em = (P.value || '').trim().match(EXC_RE);
      const v = em ? (em[2].trim() ? value(em[2], L) : '"error"') : P.value ? value(P.value, L) : '"error"';
      const isStr = /^["'`]/.test(v) || !!em;
      const msg = isStr ? v : v;
      switch (L) {
        case 'python': out.push(...lines(ctx, depth, `raise ${isStr ? `Exception(${v})` : v.replace(/^new\s+/, '')}`)); break;
        case 'javascript': out.push(...lines(ctx, depth, `throw ${isStr ? `new Error(${v})` : /^new\s/.test(v) || /^[a-z]/.test(v) ? v : 'new ' + v};`)); break;
        case 'java': out.push(...lines(ctx, depth, `throw ${isStr ? `new RuntimeException(${msg})` : /^new\s/.test(v) ? v : 'new ' + v};`)); break;
        case 'cpp': ctx.needs.add('stdexcept'); out.push(...lines(ctx, depth, `throw runtime_error(${isStr ? msg : '"' + v.replace(/"/g, "'") + '"'});`)); break;
        case 'kotlin': out.push(...lines(ctx, depth, `throw ${isStr ? `RuntimeException(${msg})` : v.replace(/^new\s+/, '')}`)); break;
        case 'csharp': out.push(...lines(ctx, depth, `throw ${isStr ? `new Exception(${msg})` : /^new\s/.test(v) ? v : 'new ' + v};`)); break;
      }
      return out;
    }
    case 'if': {
      const c = value(P.condition || 'true', L, ctx.self);
      if (!P.condition) ctx.issues.push({ severity: 'error', nodeId: n.id, message: 'Condition is empty' });
      const head = py ? `if ${c}` : `if (${c})`;
      const branches = n.children.filter((x) => BRANCH_KINDS.includes(x.kind));
      out.push(...block(head, bodyKids(n), branches.length === 0));
      branches.forEach((b, i) => {
        const last = i === branches.length - 1;
        if (b.kind === 'elif') {
          const bc = value(b.props.condition || 'true', L, ctx.self);
          if (!b.props.condition) ctx.issues.push({ severity: 'error', nodeId: b.id, message: 'Else-if condition is empty' });
          if (py) out.push(...block(`elif ${bc}`, bodyKids(b)));
          else { out.push(...block(`} else if (${bc})`, bodyKids(b), last)); }
        } else {
          if (py) out.push(...block('else', bodyKids(b)));
          else out.push(...block('} else', bodyKids(b), true));
        }
      });
      return out;
    }
    case 'elif': case 'else': // stray branch without if
      ctx.issues.push({ severity: 'error', nodeId: n.id, message: `"${n.kind}" must be placed under an "if" node` });
      return genBlock(bodyKids(n), depth, ctx);
    case 'for': {
      const v = P.iterVar || 'i';
      const hasRange = P.rangeEnd !== undefined && P.rangeEnd !== '';
      const s = value(P.rangeStart || '0', L), e = value(P.rangeEnd || '0', L), st = P.rangeStep || '1';
      const neg = /^-/.test(st.trim());
      const stepExpr = st === '1' ? (py ? '' : `${v}++`) : st === '-1' ? `${v}--` : `${v} ${neg ? '-=' : '+='} ${st.replace(/^-/, '')}`;
      const cmp = neg ? '>' : '<';
      if (!hasRange && !P.iterable && !P.header) ctx.issues.push({ severity: 'error', nodeId: n.id, message: 'Loop needs a collection to iterate or a numeric range' });
      let head = '';
      if (hasRange) {
        switch (L) {
          case 'python': head = `for ${v} in range(${s === '0' && st === '1' ? e : [s, e, ...(st !== '1' ? [st] : [])].join(', ')})`; break;
          case 'javascript': head = `for (let ${v} = ${s}; ${v} ${cmp} ${e}; ${stepExpr})`; break;
          case 'java': case 'csharp': case 'cpp': head = `for (int ${v} = ${s}; ${v} ${cmp} ${e}; ${stepExpr})`; break;
          case 'kotlin': {
            const k = st.replace(/^-/, '').trim();
            head = neg ? `for (${v} in ${s} downTo ${/^-?\d+$/.test(e) ? String(Number(e) + 1) : `(${e}) + 1`}${k !== '1' ? ` step ${k}` : ''})` : `for (${v} in ${s} until ${e}${k !== '1' ? ` step ${k}` : ''})`;
            break;
          }
        }
      } else if (P.iterable) {
        const it = value(P.iterable, L, ctx.self);
        switch (L) {
          case 'python': head = `for ${v} in ${it}`; break;
          case 'javascript': head = `for (const ${v} of ${it})`; break;
          case 'kotlin': head = `for (${v} in ${it})`; break;
          case 'java': head = `for (var ${v} : ${it})`; break;
          case 'cpp': head = `for (auto ${v} : ${it})`; break;
          case 'csharp': head = `foreach (var ${v} in ${it})`; break;
        }
      } else {
        head = py ? `for ${P.header || '_ in range(0)'}` : `for (${P.header || ';;'})`;
        if (n.origin === 'code' && ctx.sourceLang !== L) ctx.issues.push({ severity: 'warning', nodeId: n.id, message: 'Loop header copied verbatim; review it for the target language' });
      }
      ctx.declared.add(v);
      out.push(...block(head, bodyKids(n)));
      return out;
    }
    case 'while': {
      const c = value(P.condition || 'true', L, ctx.self);
      if (!P.condition) ctx.issues.push({ severity: 'warning', nodeId: n.id, message: 'While condition is empty → infinite loop (true)' });
      if (P.header === 'do-while' && !py) {
        out.push(...lines(ctx, depth, 'do {'), ...genBlock(bodyKids(n), depth + 1, ctx), ...lines(ctx, depth, `} while (${c})${semi}`));
        return out;
      }
      out.push(...block(py ? `while ${c}` : `while (${c})`, bodyKids(n)));
      return out;
    }
    case 'switch': {
      const c = value(P.condition || 'x', L, ctx.self);
      const cases = n.children.filter((x) => x.kind === 'case');
      if (py) {
        out.push(...lines(ctx, depth, `match ${c}:`));
        for (const k of cases) {
          const cv = k.props.condition === 'default' || !k.props.condition ? '_' : value(k.props.condition, L);
          const inner = genBlock(bodyKids(k).filter((x) => x.kind !== 'break'), depth + 2, ctx);
          out.push(...lines(ctx, depth + 1, `case ${cv}:`), ...orPass(inner, ctx, depth + 2));
        }
        return out;
      }
      if (kt) {
        out.push(...lines(ctx, depth, `when (${c}) {`));
        for (const k of cases) {
          const isDef = k.props.condition === 'default' || !k.props.condition;
          out.push(...lines(ctx, depth + 1, `${isDef ? 'else' : value(k.props.condition, L)} -> {`), ...genBlock(bodyKids(k).filter((x) => x.kind !== 'break'), depth + 2, ctx), ...lines(ctx, depth + 1, '}'));
        }
        out.push(...lines(ctx, depth, '}'));
        return out;
      }
      out.push(...lines(ctx, depth, `switch (${c}) {`));
      for (const k of cases) {
        const isDef = k.props.condition === 'default' || !k.props.condition;
        out.push(...lines(ctx, depth + 1, isDef ? 'default:' : `case ${value(k.props.condition, L)}:`));
        const kids = bodyKids(k);
        out.push(...genBlock(kids, depth + 2, ctx));
        if (!kids.some((x) => ['break', 'return', 'throw'].includes(x.kind))) out.push(...lines(ctx, depth + 2, 'break;'));
      }
      out.push(...lines(ctx, depth, '}'));
      return out;
    }
    case 'case': return genBlock(bodyKids(n), depth, ctx);
    case 'try': {
      const handlers = n.children.filter((x) => HANDLER_KINDS.includes(x.kind));
      out.push(...block(py ? 'try' : 'try', bodyKids(n), false));
      if (py) out.push();
      for (const h of handlers) {
        if (h.kind === 'catch') {
          const exRaw = h.props.exception;
          const ex = exRaw ? (EXC_MAP[L]?.[exRaw] || exRaw) : '';
          const al = h.props.alias || 'e';
          let head = '';
          switch (L) {
            case 'python': head = `except${ex ? ' ' + ex : ' Exception'} as ${al}`; break;
            case 'javascript': head = `} catch (${al})`; break;
            case 'kotlin': head = `} catch (${al}: ${ex || 'Exception'})`; break;
            case 'java': head = `} catch (${ex || 'Exception'} ${al})`; break;
            case 'cpp': ctx.needs.add('stdexcept'); head = `} catch (const ${ex && /^(std::)?(exception|runtime_error|logic_error|invalid_argument|out_of_range|overflow_error|range_error|domain_error|length_error)$/.test(ex) ? ex : 'exception'}& ${al})`; ctx.cppErr = al; break;
            case 'csharp': head = `} catch (${ex || 'Exception'} ${al})`; break;
          }
          out.push(...(py ? block(head, bodyKids(h)) : [...lines(ctx, depth, head + ' {'), ...genBlock(bodyKids(h), depth + 1, ctx)]));
        } else {
          if (L === 'cpp') { ctx.issues.push({ severity: 'warning', nodeId: h.id, message: 'C++ has no finally: emitted after the try block' }); continue; }
          out.push(...(py ? block('finally', bodyKids(h)) : [...lines(ctx, depth, '} finally {'), ...genBlock(bodyKids(h), depth + 1, ctx)]));
        }
      }
      if (!py) {
        if (!handlers.some((h) => h.kind === 'catch' || (h.kind === 'finally' && L !== 'cpp'))) {
          out.push(...lines(ctx, depth, L === 'cpp' ? '} catch (...) {' : L === 'java' || L === 'csharp' ? '} catch (Exception e) {' : kt ? '} catch (e: Exception) {' : '} catch (e) {'));
        }
        out.push(...lines(ctx, depth, '}'));
        if (L === 'cpp') { const f = handlers.find((h) => h.kind === 'finally'); if (f) out.push(...genBlock(bodyKids(f), depth, ctx)); }
      }
      if (py && !handlers.length) out.push(...lines(ctx, depth, 'except Exception:'), ...lines(ctx, depth + 1, 'pass'));
      return out;
    }
    case 'statement': case 'query': {
      const text = (P.text || n.name || '').trim();
      if (!text) return out;
      if (SBS.size) { const ap = appendChain(text, SBS, L); if (ap) { out.push(...lines(ctx, depth, value(ap, L, ctx.self) + semi)); return out; } }
      const sup = text.match(/^super\s*\(([\s\S]*)\)\s*;?$/);
      if (sup && ctx.sourceLang && ctx.sourceLang !== L && (py || L === 'javascript' || L === 'java')) {
        // calling the parent constructor
        const args = splitTopLevel(sup[1]).map((x) => value(x, L, ctx.self)).join(', ');
        out.push(...lines(ctx, depth, py ? `super().__init__(${args})` : `super(${args});`));
        return out;
      }
      const inc = text.match(/^([A-Za-z_$][\w$.[\]]*)\s*(\+\+|--);?$/) || text.match(/^(\+\+|--)\s*([A-Za-z_$][\w$.[\]]*);?$/);
      if (inc) {
        // x++ / --x as a statement
        const [target, op] = inc[1] === '++' || inc[1] === '--' ? [inc[2], inc[1]] : [inc[1], inc[2]];
        const v = value(target, L, ctx.self);
        out.push(...lines(ctx, depth, py ? `${v} ${op[0]}= 1` : `${v}${op}${semi}`));
        return out;
      }
      if (n.origin === 'code' && ctx.sourceLang && ctx.sourceLang !== L) {
        ctx.issues.push({ severity: 'warning', nodeId: n.id, message: `Statement could not be translated automatically: "${text.slice(0, 50)}"` });
        out.push(...lines(ctx, depth, commentLine(ctx, `TODO (${ctx.sourceLang}): ${text}`)));
        return out;
      }
      let t = text;
      if (!py && !kt && !/[;{}]$/.test(t)) t += ';';
      out.push(...lines(ctx, depth, t));
      return out;
    }
    case 'function': case 'method': case 'constructor':
      return genFunction(n, depth, ctx);
    case 'class': case 'struct': case 'interface': case 'enum':
      return genClass(n, depth, ctx);
    default:
      if (n.children.length) return genBlock(bodyKids(n), depth, ctx);
      return out;
  }
}

/** A Python body that holds only comments (or nothing) needs `pass`. */
function orPass(body: string[], ctx: Ctx, depth: number): string[] {
  return body.some((l) => l.trim() && !/^\s*#/.test(l)) ? body : [...body, ...lines(ctx, depth, 'pass')];
}

function genBlock(kids: CNode[], depth: number, ctx: Ctx): string[] {
  const out: string[] = [];
  kids.forEach((k, i) => {
    // a comment is kept both as its own topic and attached to the next statement: write it once
    if (k.kind === 'comment') {
      const next = kids.slice(i + 1).find((x) => x.kind !== 'comment');
      if (next?.comments?.includes((k.props.text || '').trim())) return;
    }
    out.push(...genNode(k, depth, ctx));
  });
  return out;
}

function docLines(n: CNode, depth: number, ctx: Ctx): string[] {
  const d = n.doc || n.props.description;
  if (!d || !ctx.comments) return [];
  if (ctx.lang === 'python') return lines(ctx, depth, `"""${d.replace(/"""/g, "'''")}"""`);
  if (ctx.lang === 'cpp') return lines(ctx, depth, commentLine(ctx, `${n.name || ''} ${d}`.trim()));
  if (ctx.lang === 'csharp') return lines(ctx, depth, `/// <summary>${d}</summary>`);
  return lines(ctx, depth, `/** ${d} */`);
}

/** The call of the parent class's constructor in a constructor body (super(...), super().__init__(...), base(...)): its arguments, removed from the body. */
function takeSuperCall(kids: CNode[]): string | null {
  const i = kids.findIndex((k) => /^(super|base)(\(\)\.__init__)?\s*\(/.test((k.props.text || '').trim()) || /^(super|super\(\)\.__init__|base)$/.test((k.props.callee || '').trim()));
  if (i < 0) return null;
  const k = kids[i];
  kids.splice(i, 1);
  return k.props.callee ? k.props.args || '' : (k.props.text || '').trim().replace(/^(super|base)(\(\)\.__init__)?\s*\(/, '').replace(/\)\s*;?\s*$/, '');
}

function genFunction(n: CNode, depth: number, ctx: Ctx): string[] {
  const L = ctx.lang;
  const out: string[] = [];
  const name = n.kind === 'constructor' ? '' : (n.name || 'func');
  if (!n.name && n.kind !== 'constructor') ctx.issues.push({ severity: 'error', nodeId: n.id, message: 'Function has no name' });
  const savedDeclared = ctx.declared;
  ctx.declared = new Set((n.props.params || []).map((p) => p.name));
  const params = paramList(n.props.params, ctx, n.id);
  const rt = n.kind === 'constructor' ? 'void' : inferReturn(n);
  if (n.kind !== 'constructor' && !n.props.returnType && rt !== 'void' && L !== 'python' && L !== 'javascript') {
    ctx.issues.push({ severity: 'assumption', nodeId: n.id, message: `Return type of "${name}" inferred as ${rt}` });
  }
  const kids = bodyKids(n);
  const prevImplicit = IMPLICIT;
  if (ctx.inClass && SRC && IMPLICIT_THIS_LANGS.includes(SRC) && (L === 'python' || L === 'javascript')) {
    const locals = new Set((n.props.params || []).map((p) => p.name));
    const rec = (x: CNode) => { if ((x.kind === 'variable' || x.kind === 'constant') && x.name) locals.add(x.name); if (x.kind === 'for' && x.props.iterVar) locals.add(x.props.iterVar); x.children.forEach(rec); };
    kids.forEach(rec);
    IMPLICIT = { names: new Set(classFields(ctx.inClass).map((f) => f.name).filter((f) => !locals.has(f))), prefix: 'this.' };
  } else IMPLICIT = null;
  const abstract = !kids.length && !!ctx.inClass && n.kind !== 'constructor' && (ctx.inClass.kind === 'interface' || !!n.props.isAbstract);
  if (!kids.length && !abstract) ctx.issues.push({ severity: 'warning', nodeId: n.id, message: `"${name || 'constructor'}" has an empty body` });
  if (n.props.isAsync && L !== 'javascript') ctx.issues.push({ severity: 'warning', nodeId: n.id, message: `"${name}" is async in the source; it was written as an ordinary function — review the awaits` });
  if (n.props.accessor === 'set' && L !== 'javascript') ctx.issues.push({ severity: 'warning', nodeId: n.id, message: `Setter "${name}" was written as a method` });
  const cls = ctx.inClass;
  const isMethod = !!cls && (n.kind === 'method' || n.kind === 'function' || n.kind === 'constructor');
  const body = (d: number) => {
    const b = genBlock(kids, d, ctx);
    if (n.kind === 'constructor' && cls && L === 'python') {
      const pre: string[] = [];
      for (const f of cls.children) if ((f.kind === 'field' || f.kind === 'variable') && f.props.value !== undefined && !f.props.isStatic && !kids.some((k) => k.name === `self.${f.name}` || k.name === `this.${f.name}`)) pre.push(...lines(ctx, d, `self.${f.name} = ${value(f.props.value, L)}`));
      b.unshift(...pre);
    }
    if (n.kind === 'constructor' && cls?.props.bases?.length && !kids.some((k) => /\bsuper\b/.test(k.props.text || k.props.callee || ''))) {
      const sup = L === 'python' ? 'super().__init__()' : L === 'javascript' ? 'super();' : '';
      if (sup) b.unshift(...lines(ctx, d, sup));
    }
    return b;
  };
  out.push(...[]);
  switch (L) {
    case 'python': {
      const ps = isMethod ? ['self', ...(params ? [params] : [])].join(', ') : params;
      const fname = n.kind === 'constructor' ? '__init__' : name;
      if (isMethod && n.props.accessor === 'get') out.push(...lines(ctx, depth, '@property'));
      out.push(...lines(ctx, depth, `def ${fname}(${ps})${n.props.returnType ? ` -> ${concreteType(abstractType(n.props.returnType), 'python')}` : ''}:`));
      out.push(...docLines(n, depth + 1, ctx));
      const b = body(depth + 1);
      out.push(...orPass(b, ctx, depth + 1));
      break;
    }
    case 'javascript': {
      out.push(...docLines(n, depth, ctx));
      const head = isMethod ? (n.kind === 'constructor' ? `constructor(${params})` : `${n.props.isStatic ? 'static ' : ''}${n.props.accessor && isMethod ? n.props.accessor + ' ' : ''}${n.props.isAsync ? 'async ' : ''}${name}(${params})`) : `function ${name}(${params})`;
      out.push(...lines(ctx, depth, head + ' {'), ...body(depth + 1), ...lines(ctx, depth, '}'));
      break;
    }
    case 'java': case 'csharp': {
      out.push(...docLines(n, depth, ctx));
      const t = concreteType(rt, L);
      const pub = L === 'csharp' ? 'public ' : '';
      if (abstract) { out.push(...lines(ctx, depth, `${cls?.kind === 'interface' ? '' : (L === 'java' ? 'public ' : 'public ') + 'abstract '}${t === 'auto' || t === 'var' ? 'Object' : t} ${name}(${params});`)); break; }
      const baseCall = n.kind === 'constructor' && L === 'csharp' && cls?.props.bases?.some((b) => CLASSES.has(b) && !IFACES.has(b)) ? takeSuperCall(kids) : null;
      const head = n.kind === 'constructor' ? `${pub}${cls?.name || 'Main'}(${params})${baseCall !== null ? ` : base(${printArgs(baseCall, ctx).join(', ')})` : ''}`
        : `${isMethod ? (L === 'java' && cls?.kind !== 'interface' ? 'public ' : pub) : (L === 'csharp' ? 'public ' : '') + 'static '}${L === 'csharp' && isMethod && cls && cls.kind !== 'interface' ? (KT_OVERRIDES.has(`${cls.name}.${name}`) && !(cls.props.bases || []).every((b) => IFACES.has(b)) ? 'override ' : OVERRIDDEN.has(`${cls.name}.${name}`) ? 'virtual ' : '') : ''}${n.props.isStatic && isMethod ? 'static ' : ''}${t === 'auto' || t === 'var' ? 'Object' : t} ${L === 'csharp' && !isMethod ? name : name}(${params})`;
      out.push(...lines(ctx, depth, head + ' {'), ...body(depth + 1), ...lines(ctx, depth, '}'));
      break;
    }
    case 'cpp': {
      out.push(...docLines(n, depth, ctx));
      const t = concreteType(rt, 'cpp');
      if (abstract) { out.push(...lines(ctx, depth, `virtual ${t === 'auto' ? 'int' : t} ${name}(${params}) = 0;`)); break; }
      const virt = isMethod && cls && KT_OPEN.has(cls.name || '') && n.kind !== 'constructor' ? 'virtual ' : '';
      const cppBase = cls?.props.bases?.find((b) => CLASSES.has(b));
      const baseInit = n.kind === 'constructor' && cppBase ? takeSuperCall(kids) : null;
      const head = n.kind === 'constructor' ? `${cls?.name || 'Obj'}(${params})${baseInit !== null ? ` : ${cppBase}(${printArgs(baseInit, ctx).join(', ')})` : ''}` : `${virt}${t === 'auto' ? 'int' : t} ${name}(${params})`;
      out.push(...lines(ctx, depth, head + ' {'), ...body(depth + 1), ...lines(ctx, depth, '}'));
      break;
    }
    case 'kotlin': {
      out.push(...docLines(n, depth, ctx));
      const t = concreteType(rt, 'kotlin');
      if (n.kind === 'constructor') {
        const base = cls?.props.bases?.find((b) => CLASSES.has(b) && !IFACES.has(b));
        let deleg = '';
        if (base) {
          const sc = kids.find((k) => /^super(\(\))?(\.__init__)?$/.test((k.props.callee || '').trim()) || /^super(\(\)\.__init__)?\(/.test((k.props.text || '').trim()));
          const args = sc ? (sc.props.callee ? sc.props.args || '' : (sc.props.text || '').replace(/^super(\(\)\.__init__)?\(/, '').replace(/\);?\s*$/, '')) : '';
          deleg = ` : super(${printArgs(args, ctx).join(', ')})`;
          if (sc) kids.splice(kids.indexOf(sc), 1);
        }
        out.push(...lines(ctx, depth, `constructor(${params})${deleg} {`), ...body(depth + 1), ...lines(ctx, depth, '}'));
        break;
      }
      if (n.props.isStatic && isMethod) ctx.issues.push({ severity: 'warning', nodeId: n.id, message: `Static method "${name}" emitted as an instance method (Kotlin uses companion objects)` });
      const mod = isMethod && cls ? (KT_OVERRIDES.has(`${cls.name}.${name}`) ? 'override ' : KT_OPEN.has(cls.name || '') ? 'open ' : '') : '';
      const sig = `fun ${name}(${params})${t && t !== 'Unit' ? ': ' + (t === 'Any' ? 'Any?' : t) : ''}`;
      if (abstract) { out.push(...lines(ctx, depth, `${cls?.kind === 'interface' ? '' : 'abstract '}${sig}`)); break; }
      out.push(...lines(ctx, depth, `${mod}${sig} {`), ...body(depth + 1), ...lines(ctx, depth, '}'));
      break;
    }
  }
  ctx.declared = savedDeclared;
  IMPLICIT = prevImplicit;
  return out;
}

/** Java: interfaces are implemented (or extended by other interfaces), classes are extended. */
function javaExtends(bases: string[], isInterface: boolean): string {
  if (isInterface) return ` extends ${bases.join(', ')}`;
  const cls = bases.filter((b) => !IFACES.has(b)), ifs = bases.filter((b) => IFACES.has(b));
  const ext = cls.length ? ` extends ${cls[0]}` : '';
  const impl = [...cls.slice(1), ...ifs];
  return ext + (impl.length ? ` implements ${impl.join(', ')}` : '');
}

function classFields(cls: CNode): { name: string; type?: string; value?: string }[] {
  const fs: { name: string; type?: string; value?: string }[] = [];
  for (const c of cls.children) if (c.kind === 'field' || c.kind === 'variable' || c.kind === 'constant') fs.push({ name: c.name || 'f', type: c.props.dataType, value: c.props.value });
  // fields assigned in constructor (self.x = …)
  const ctor = cls.children.find((c) => c.kind === 'constructor');
  if (ctor) for (const a of ctor.children) if ((a.kind === 'assign' || a.kind === 'variable') && /^(self|this)\./.test(a.name || '')) {
    const nm = a.name!.replace(/^(self|this)\./, '');
    const p = ctor.props.params?.find((x) => x.name === (a.props.value || '').trim());
    if (!fs.some((f) => f.name === nm)) fs.push({ name: nm, type: p?.type || inferFromValue(a.props.value) });
  }
  for (const nm of cls.props.names || []) if (!fs.some((f) => f.name === nm)) fs.push({ name: nm });
  return fs;
}

function genClass(n: CNode, depth: number, ctx: Ctx): string[] {
  const L = ctx.lang;
  const out: string[] = [];
  const name = n.name || 'MyClass';
  if (!n.name) ctx.issues.push({ severity: 'error', nodeId: n.id, message: 'Class has no name' });
  const prev = ctx.inClass;
  const prevSelf = ctx.self;
  ctx.inClass = n;
  const bases = n.props.bases || [];
  const prevBase = CUR_BASE;
  CUR_BASE = bases[0];
  const fields = classFields(n);
  const explicitFields = n.children.filter((c) => c.kind === 'field' || c.kind === 'variable' || c.kind === 'constant');
  const methods = n.children.filter((c) => FN_KINDS.includes(c.kind));
  let ctor = methods.find((m) => m.kind === 'constructor');
  if (!ctor && explicitFields.some((f) => f.props.value === undefined)) {
    // synthesise a constructor that takes fields without default values
    const ps = explicitFields.filter((f) => f.props.value === undefined).map((f) => ({ name: f.name || 'f', type: f.props.dataType }));
    ctor = { id: n.id + '/ctor', kind: 'constructor', props: { params: ps }, origin: 'map', children: ps.map((p) => ({ id: n.id + '/a' + p.name, kind: 'assign' as Kind, name: `self.${p.name}`, props: { value: p.name, op: '=' }, children: [], origin: 'map' as const })) };
    methods.unshift(ctor);
  }
  if (!ctor && L === 'python' && explicitFields.some((f) => !f.props.isStatic && /^[[{]|\(/.test((f.props.value || '').trim()))) {
    // mutable defaults (lists, dicts, objects) must not be shared between instances
    ctor = { id: n.id + '/ctor', kind: 'constructor', props: { params: [] }, origin: 'map', children: explicitFields.filter((f) => !f.props.isStatic && f.props.value !== undefined).map((f) => ({ id: n.id + '/i' + f.name, kind: 'assign' as Kind, name: `self.${f.name}`, props: { value: f.props.value, op: '=' }, children: [], origin: 'map' as const })) };
    methods.unshift(ctor);
  }
  const parent = bases.map((b) => CLASS_NODES.get(b)).find((c) => c && c.kind !== 'interface');
  if (!ctor && parent && L !== 'python' && L !== 'javascript') {
    // typed languages do not inherit constructors: pass the parent's parameters on
    const pc = parent.children.find((c) => c.kind === 'constructor');
    const ps = pc ? (pc.props.params || []).filter((p) => !/^(self|this)$/.test(p.name)) : classFields(parent).filter((f) => f.value === undefined).map((f) => ({ name: f.name, type: f.type }));
    if (ps.length) {
      ctor = { id: n.id + '/ctor', kind: 'constructor', props: { params: ps }, origin: 'map', children: [{ id: n.id + '/super', kind: 'statement', props: { text: `super(${ps.map((p) => p.name).join(', ')})` }, children: [], origin: 'map' }] };
      methods.unshift(ctor);
    }
  }
  const others = methods.filter((m) => m !== ctor);
  const fieldDefault = (f: { type?: string; value?: string }) => f.value !== undefined ? value(f.value, L, ctx.self) : undefined;
  const withCtor = ctor ? [ctor, ...others] : others;
  switch (L) {
    case 'python': {
      out.push(...lines(ctx, depth, `class ${name}${bases.length ? `(${bases.join(', ')})` : ''}:`));
      out.push(...docLines(n, depth + 1, ctx));
      const body: string[] = [];
      for (const f of explicitFields) if (f.props.value !== undefined && (f.props.isStatic || !ctor)) body.push(...lines(ctx, depth + 1, `${f.name} = ${value(f.props.value, L)}`));
      if (!ctor && explicitFields.some((f) => f.props.value !== undefined && !f.props.isStatic)) { /* class attributes act as defaults */ }
      for (const m of withCtor) { if (body.length) body.push(''); body.push(...genFunction(m, depth + 1, ctx)); }
      out.push(...orPass(body, ctx, depth + 1));
      break;
    }
    case 'javascript': {
      out.push(...docLines(n, depth, ctx));
      out.push(...lines(ctx, depth, `class ${name}${bases.length ? ` extends ${bases[0]}` : ''} {`));
      for (const f of explicitFields) if (f.props.value !== undefined) out.push(...lines(ctx, depth + 1, `${f.name} = ${fieldDefault({ value: f.props.value })};`));
      for (const m of withCtor) out.push(...genFunction(m, depth + 1, ctx));
      out.push(...lines(ctx, depth, '}'));
      break;
    }
    case 'java': case 'csharp': {
      out.push(...docLines(n, depth, ctx));
      const ext = bases.length ? (L === 'java' ? javaExtends(bases, n.kind === 'interface') : ` : ${bases.join(', ')}`) : '';
      out.push(...lines(ctx, depth, `${L === 'csharp' ? 'public ' : 'static '}${n.kind === 'interface' ? 'interface' : 'class'} ${name}${ext} {`));
      for (const f of fields) {
        const at = abstractType(f.type) || inferFromValue(f.value);
        if (!at) ctx.issues.push({ severity: 'assumption', nodeId: n.id, message: `Field "${f.name}" type unknown → assumed int` });
        out.push(...lines(ctx, depth + 1, `${L === 'csharp' ? 'public ' : ''}${concreteType(at || 'int', L, f.value, f.type)} ${f.name}${f.value !== undefined ? ` = ${fieldDefault(f)}` : ''};`));
      }
      for (const m of withCtor) out.push(...genFunction(m, depth + 1, ctx));
      out.push(...lines(ctx, depth, '}'));
      break;
    }
    case 'cpp': {
      out.push(...docLines(n, depth, ctx));
      out.push(...lines(ctx, depth, `class ${name}${bases.length ? ` : public ${bases.join(', public ')}` : ''} {`), ...lines(ctx, depth, 'public:'));
      for (const f of fields) {
        const at = abstractType(f.type) || inferFromValue(f.value);
        if (at === 'str') ctx.needs.add('string');
        out.push(...lines(ctx, depth + 1, `${concreteType(at || 'int', 'cpp', f.value, f.type).replace('auto', 'int')} ${f.name}${f.value !== undefined ? ` = ${fieldDefault(f)}` : ''};`));
      }
      for (const m of withCtor) out.push(...genFunction(m, depth + 1, ctx));
      out.push(...lines(ctx, depth, '};'));
      break;
    }
    case 'kotlin': {
      out.push(...docLines(n, depth, ctx));
      const isIface = n.kind === 'interface';
      const sup = bases.map((b, i) => (i === 0 && CLASSES.has(b) && !ctor ? `${b}()` : b));
      out.push(...lines(ctx, depth, `${isIface ? 'interface' : KT_OPEN.has(name) ? 'open class' : 'class'} ${name}${sup.length ? ` : ${sup.join(', ')}` : ''} {`));
      const inherited = new Set<string>();
      for (const b of bases) for (const f of KT_FIELDS.get(b) || []) inherited.add(f);
      if (!isIface) for (const f of fields) {
        if (inherited.has(f.name)) continue;
        const at = abstractType(f.type) || inferFromValue(f.value);
        if (!at) ctx.issues.push({ severity: 'assumption', nodeId: n.id, message: `Field "${f.name}" type unknown → assumed Int` });
        const tt = concreteType(at || 'int', 'kotlin', f.value, f.type);
        const dv = f.value !== undefined ? fieldDefault(f) : defaultValue(at || 'int', 'kotlin');
        out.push(...lines(ctx, depth + 1, `${KT_OPEN.has(name) ? 'open ' : ''}var ${f.name}: ${tt}${dv === 'null' ? '?' : ''} = ${dv}`));
      }
      for (const m of withCtor) { out.push(''); out.push(...genFunction(m, depth + 1, ctx)); }
      out.push(...lines(ctx, depth, '}'));
      break;
    }
  }
  ctx.inClass = prev;
  ctx.self = prevSelf;
  CUR_BASE = prevBase;
  return out;
}

// ---------------------------------------------------------------- top level

function topLevel(root: CNode) {
  const kids = root.kind === 'file' || root.kind === 'program' ? root.children : [root];
  const flat: CNode[] = [];
  for (const k of kids) {
    if (k.kind === 'module' || (k.kind === 'file' && k !== root)) flat.push(...k.children);
    else if (k.kind !== 'comment' || k.origin !== 'code') flat.push(k);
  }
  const imports = flat.filter((k) => k.kind === 'import');
  const classes = flat.filter((k) => CLASS_KINDS.includes(k.kind));
  const functions = flat.filter((k) => FN_KINDS.includes(k.kind));
  // only literal-valued constants are hoisted above classes/functions; other `val`/`final` values keep their order
  const consts = flat.filter((k) => (k.kind === 'constant' || (k.kind === 'variable' && k.props.isConst)) && /^[-\d."'[]/.test((k.props.value || '').trim()));
  const statements = flat.filter((k) => !k.props.inline && !imports.includes(k) && !classes.includes(k) && !functions.includes(k) && !consts.includes(k) && k.kind !== 'note');
  return { imports, classes, functions, consts, statements };
}

function identifiersUsed(nodes: CNode[]): Set<string> {
  const s = new Set<string>();
  const rec = (n: CNode) => {
    const P = n.props;
    for (const t of [P.value, P.condition, P.args, P.iterable, P.rangeEnd, P.rangeStart, P.text, P.callee]) if (t) for (const m of t.matchAll(/[A-Za-z_]\w*/g)) s.add(m[0]);
    n.children.forEach(rec);
  };
  nodes.forEach(rec);
  return s;
}

function testCases(fns: CNode[]): { fn: string; call: string; expected: string }[] {
  const out: { fn: string; call: string; expected: string }[] = [];
  for (const f of fns) for (const t of f.props.tests || []) {
    const parts = splitTopLevel(t, '==');
    if (parts.length === 2) out.push({ fn: f.name || 'f', call: parts[0], expected: parts[1] });
  }
  return out;
}

export function generate(root: CNode, opts: GenOptions): GenResult {
  const L0 = opts.lang;
  if (L0 === 'html' || L0 === 'css') {
    // programs become a page running their JavaScript; idea maps a structured page; element/rule maps their markup
    const script = L0 === 'html' ? generate(root, { ...opts, lang: 'javascript', tests: false }).main : undefined;
    return generateWeb(root, { lang: L0, script, title: opts.title });
  }
  const L: Target = L0;
  const spec = LANG_BY_ID[L];
  const ctx: Ctx = {
    lang: L, unit: spec?.indent || '    ', issues: [], comments: opts.comments !== false, sourceLang: opts.sourceLang,
    self: 's', globals: new Set(), needs: new Set(), declared: new Set(), classNames: new Set(),
  };
  SRC = opts.sourceLang;
  const prepared = opts.sourceLang ? liftEntry(JSON.parse(JSON.stringify(root)), opts.sourceLang) : root;
  if (opts.sourceLang) inferParamTypes(prepared);
  const { imports, classes, functions, consts, statements } = topLevel(prepared);
  MAIN_RENAME = ['java', 'csharp', 'kotlin', 'cpp'].includes(L) && functions.some((f) => /^main$/i.test(f.name || ''));
  if (MAIN_RENAME) for (const f of functions) if (/^main$/i.test(f.name || '')) f.name = 'appMain';
  // the standard library (iostream, java.util.Scanner, System…) is covered by the translation itself: only other imports are worth a note
  const STD_LIB = /^(<?(iostream|string|vector|cmath|algorithm|map|unordered_map|set|sstream|iomanip|cstdlib|cstdio|fstream|numeric|utility|memory|stdexcept)>?|java\.(util|io|lang|math)(\.[\w*]+)*|System(\.[\w.]+)?|kotlin(\.[\w*]+)*|math|random|sys|os|re|typing|dataclasses)$/;
  if (opts.sourceLang && opts.sourceLang !== L) for (const i of imports.filter((x) => !STD_LIB.test((x.props.module || x.name || '').trim()))) ctx.issues.push({ severity: 'warning', nodeId: i.id, message: `Import "${i.props.module || i.name}" from ${opts.sourceLang} has no automatic equivalent and was skipped` });
  const importsOut = opts.sourceLang && opts.sourceLang !== L ? [] : imports;
  CLASSES = new Set(classes.map((c) => c.name || '').filter(Boolean));
  IFACES = new Set(classes.filter((c) => c.kind === 'interface').map((c) => c.name || ''));
  CLASS_NODES = new Map(classes.map((c) => [c.name || '', c]));
  FLOAT_VARS = new Set<string>();
  CPP_TYPES = new Map<string, string>();
  if (opts.sourceLang === 'cpp') walk(root, (x) => { if (x.kind === 'variable' && x.name && x.props.dataType) CPP_TYPES.set(x.name, abstractType(x.props.dataType) || ''); });
  NUM_TYPES = new Map<string, string>(); SCANNERS = new Set<string>();
  if (opts.sourceLang === 'java' || opts.sourceLang === 'kotlin') walk(root, (x) => {
    const num = (name: string | undefined, type?: string, val?: string) => {
      const a = abstractType(type) || (val && /^-?\d+\.\d*([eE][-+]?\d+)?[fFdD]?$/.test(val.trim()) ? 'float' : val && /^-?\d+[lL]?$/.test(val.trim()) ? 'int' : undefined);
      if (name && (a === 'int' || a === 'float')) NUM_TYPES.set(name, a);
    };
    if (['variable', 'constant', 'field'].includes(x.kind)) num(x.name, x.props.dataType, x.props.value);
    for (const prm of x.props.params || []) num(prm.name, prm.type);
    if (x.name && /^new\s+(?:java\.util\.)?Scanner\s*\(/.test((x.props.value || '').trim())) SCANNERS.add(x.name);
  });
  if (opts.sourceLang === 'python' || opts.sourceLang === 'javascript') {
    const floatFns = new Set<string>();
    const vars = new Map<string, string>(); // variable → the value it was given
    walk(prepared, (x) => {
      if (FN_KINDS.includes(x.kind) && x.name && abstractType(x.props.returnType) === 'float') floatFns.add(x.name);
      if (x.kind === 'variable' && x.name && x.props.value) vars.set(x.name, x.props.value);
    });
    const floaty = (v: string) => /\d\.\d|\//.test(v) || [...floatFns].some((f) => new RegExp(`\\b${f}\\s*\\(`).test(v))
      || [...vars].some(([nm, val]) => new RegExp(`\\b${nm}\\b`).test(v) && (/\d\.\d|\//.test(val) || [...floatFns].some((f) => new RegExp(`\\b${f}\\s*\\(`).test(val))));
    walk(prepared, (x) => { if ((x.kind === 'assign' || x.kind === 'variable') && x.name && x.props.value && floaty(x.props.value)) FLOAT_VARS.add(x.name); });

  }
  if (opts.sourceLang === 'javascript' && L !== 'javascript') {
    // JS private names (#x) become _x; mention them in every text property too
    const rec = (x: CNode) => { if (x.name?.startsWith('#')) x.name = '_' + x.name.slice(1); x.children.forEach(rec); };
    rec(prepared);
  }
  if (opts.sourceLang && ['java', 'kotlin', 'csharp', 'cpp'].includes(opts.sourceLang) && (L === 'python' || L === 'javascript')) {
    // typed languages start number and boolean fields at 0 / false; dynamic ones need it written out
    const rec = (x: CNode) => {
      if (x.kind === 'field' && x.props.value === undefined && !x.props.isStatic) {
        const at = abstractType(x.props.dataType);
        if (at === 'int' || at === 'float' || /^(decimal|byte|short|long|unsigned.*|size_t)$/.test(x.props.dataType || '')) x.props.value = '0';
        else if (at === 'bool') x.props.value = 'false';
      }
      x.children.forEach(rec);
    };
    rec(prepared);
  }
  GETTERS = new Set<string>();
  LISTS = new Set<string>();
  {
    // the program's own methods keep their names; variables declared as lists get the list idioms
    const methods = new Set<string>();
    const rec = (x: CNode) => {
      if (FN_KINDS.includes(x.kind) && x.name) methods.add(x.name);
      if ((x.kind === 'variable' || x.kind === 'field' || x.kind === 'constant') && x.name && abstractType(x.props.dataType) === 'list') LISTS.add(x.name.replace(/^(this|self)\./, ''));
      // list parameters, and fields set from them (self.grades = grades)
      for (const p of x.props.params || []) if (abstractType(p.type) === 'list') LISTS.add(p.name);
      if (x.kind === 'assign' && x.name && /^(this|self)\./.test(x.name) && LISTS.has((x.props.value || '').trim())) LISTS.add(x.name.replace(/^(this|self)\./, ''));
      x.children.forEach(rec);
    };
    rec(prepared);
    setProgramNames(methods, LISTS);
  }
  SBS = new Set<string>();
  if (opts.sourceLang && opts.sourceLang !== L && ['java', 'kotlin', 'csharp'].includes(opts.sourceLang)) {
    const rec = (x: CNode) => { if (x.name && /StringBuilder\(/.test(x.props.value || '')) SBS.add(x.name); x.children.forEach(rec); };
    rec(prepared);
  }
  { const rec = (x: CNode) => { if ((x.kind === 'variable' || x.kind === 'constant' || x.kind === 'field') && x.name && /^\[/.test((x.props.value || '').trim())) LISTS.add(x.name.replace(/^(this|self)\./, '')); x.children.forEach(rec); }; rec(prepared); }
  { const rec = (x: CNode) => { if (x.props.accessor === 'get' && x.name) GETTERS.add(x.name); x.children.forEach(rec); }; classes.forEach(rec); }
  KT_OPEN = new Set(classes.flatMap((c) => c.props.bases || []).filter((b) => CLASSES.has(b)));
  KT_FIELDS = new Map(classes.map((c) => [c.name || '', classFields(c).map((f) => f.name)]));
  const methodsOf = new Map(classes.map((c) => [c.name || '', new Set(c.children.filter((x) => x.kind === 'method' || x.kind === 'function').map((x) => x.name || ''))]));
  KT_OVERRIDES = new Set();
  OVERRIDDEN = new Set();
  for (const c of classes) for (const b of c.props.bases || []) for (const m of methodsOf.get(c.name || '') || []) if (methodsOf.get(b)?.has(m)) { KT_OVERRIDES.add(`${c.name}.${m}`); OVERRIDDEN.add(`${b}.${m}`); }
  ctx.classNames = CLASSES;
  const tests = opts.tests ? testCases([...functions, ...classes.flatMap((c) => c.children.filter((x) => FN_KINDS.includes(x.kind)))]) : [];
  const head: string[] = [];
  const desc = root.doc || root.props.description;
  const body: string[] = [];
  const blank = () => { if (body.length && body[body.length - 1] !== '') body.push(''); };
  const fnNames = functions.map((f) => f.name || '');
  const usedInFns = identifiersUsed([...functions, ...classes]);
  const topVars = statements.filter((s) => s.kind === 'variable' || s.kind === 'constant');
  let mainPath = 'main.' + (spec?.exts[0] || 'txt');
  const files: { path: string; content: string }[] = [];

  switch (L) {
    case 'python': {
      if (desc && ctx.comments) head.push(`"""${desc}"""`, '');
      for (const i of importsOut) head.push(...genNode(i, 0, ctx));
      if (importsOut.length) head.push('');
      for (const c of consts) body.push(...genNode(c, 0, ctx));
      for (const c of classes) { blank(); body.push(...genNode(c, 0, ctx), ''); }
      for (const f of functions) { blank(); body.push(...genNode(f, 0, ctx), ''); }
      const st = genBlock(statements, 1, ctx);
      if (st.length) { blank(); body.push('', 'if __name__ == "__main__":', ...st); }
      {
        // standard modules the translated code relies on
        const all = body.join('\n');
        const imps = [/\bmath\./.test(all) && !/^import math$/m.test(head.join('\n')) ? 'import math' : '', /\brandom\./.test(all) ? 'import random' : '', /\bSimpleNamespace\(/.test(all) ? 'from types import SimpleNamespace' : ''].filter(Boolean);
        if (imps.length) head.push(...imps, '');
      }
      if (tests.length) {
        files.push({ path: 'test_main.py', content: ['import unittest', 'from main import *', '', '', 'class TestMain(unittest.TestCase):', ...tests.map((t, i) => `    def test_${t.fn}_${i + 1}(self):\n        self.assertEqual(${expr(t.call, L)}, ${expr(t.expected, L)})\n`), '', 'if __name__ == "__main__":', '    unittest.main()', ''].join('\n') });
      }
      break;
    }
    case 'javascript': {
      if (desc && ctx.comments) head.push(`/** ${desc} */`);
      for (const i of importsOut) head.push(...genNode(i, 0, ctx));
      for (const c of consts) body.push(...genNode(c, 0, ctx));
      for (const c of classes) { blank(); body.push(...genNode(c, 0, ctx)); }
      for (const f of functions) { blank(); body.push(...genNode(f, 0, ctx)); }
      const exported = [...classes.map((c) => c.name), ...functions.map((f) => f.name)].filter(Boolean) as string[];
      const st = genBlock(statements, tests.length ? 1 : 0, ctx);
      if (st.length) {
        blank();
        if (tests.length) body.push('if (typeof module === "undefined" || require.main === module) {', ...st, '}');
        else body.push(...st);
      }
      if (tests.length && exported.length) {
        body.push('', `if (typeof module !== "undefined") module.exports = { ${exported.join(', ')} };`);
        files.push({ path: 'main.test.js', content: [`const assert = require('node:assert');\nconst { ${exported.join(', ')} } = require('./main.js');`, '', ...tests.map((t) => `assert.deepStrictEqual(${expr(t.call, L)}, ${expr(t.expected, L)});`), "console.log('All tests passed');", ''].join('\n') });
      }
      if (ctx.needs.has('intDiv')) head.push('/** Integer division like Java/C#/C++: whole numbers, error on division by zero. */', 'function intDiv(a, b) { if (b === 0) throw new Error("/ by zero"); return Math.trunc(a / b); }', '');
      if (ctx.needs.has('jdouble')) head.push('/** A double prints like in Java: 20.0, not 20. */', 'function __dbl(v) { return Number.isInteger(v) && Math.abs(v) < 1e7 ? v.toFixed(1) : String(v); }', '');
      break;
    }
    case 'java': {
      mainPath = 'Main.java';
      for (const v of topVars) if (usedInFns.has(v.name || '')) ctx.globals.add(v.name || '');
      const statics: string[] = [];
      for (const c of [...consts, ...statements.filter((s) => ctx.globals.has(s.name || ''))]) {
        const g = genNode(c, 1, ctx).map((l) => (/^\s*(\/\/|$)/.test(l) || /^\s*static\b/.test(l) ? l : l.replace(/^(\s*)(final )?/, '$1static $2')));
        statics.push(...g);
      }
      const others: string[] = [];
      for (const c of classes) { others.push(...genNode(c, 1, ctx), ''); }
      const fns: string[] = [];
      for (const f of functions) { fns.push(...genNode(f, 1, ctx), ''); }
      ctx.declared = new Set(ctx.globals);
      const st = genBlock(statements.filter((s) => !ctx.globals.has(s.name || '') || s.kind === 'assign'), 2, ctx);
      const pre: string[] = [];
      if (ctx.needs.has('list') || /List\.of|ArrayList|List</.test([...others, ...fns, ...st, ...statics].join('\n'))) pre.push('import java.util.*;');
      if (ctx.needs.has('scanner')) pre.push('import java.util.Scanner;');
      for (const n of ctx.needs) if (n.startsWith('import:')) pre.push(`import ${n.slice(7)};`);
      if (pre.length) head.push(...[...new Set(pre)], '');
      if (desc && ctx.comments) head.push(`/** ${desc} */`);
      body.push('public class Main {');
      if (ctx.needs.has('scanner')) body.push('    static Scanner __in = new Scanner(System.in);');
      body.push(...statics);
      if (statics.length) body.push('');
      body.push(...others);
      body.push(...fns);
      body.push('    public static void main(String[] args) {', ...st, '    }', '}');
      if (tests.length) files.push({ path: 'MainTest.java', content: ['import org.junit.jupiter.api.Test;', 'import static org.junit.jupiter.api.Assertions.*;', '', 'class MainTest {', ...tests.map((t, i) => `    @Test\n    void test_${t.fn}_${i + 1}() {\n        assertEquals(${expr(t.expected, L)}, Main.${expr(t.call, L)});\n    }`), '}', ''].join('\n') });
      break;
    }
    case 'csharp': {
      mainPath = 'Program.cs';
      for (const v of topVars) if (usedInFns.has(v.name || '')) ctx.globals.add(v.name || '');
      const statics: string[] = [];
      for (const c of [...consts, ...statements.filter((s) => ctx.globals.has(s.name || ''))]) {
        statics.push(...genNode(c, 1, ctx).map((l) => /^\s*(\/\/|$)/.test(l) ? l : l.replace(/^(\s*)(const )?var /, '$1$2object ').replace(/^(\s*)(?![\s]|const )/, '$1static ').replace(/^(\s*)const /, '$1public const ')));
      }
      const others: string[] = [];
      for (const c of classes) others.push(...genNode(c, 1, ctx), '');
      const fns: string[] = [];
      for (const f of functions) fns.push(...genNode(f, 1, ctx), '');
      ctx.declared = new Set(ctx.globals);
      const st = genBlock(statements.filter((s) => !ctx.globals.has(s.name || '') || s.kind === 'assign'), 2, ctx);
      head.push('using System;', 'using System.Collections.Generic;', 'using System.Linq;', '');
      if (desc && ctx.comments) head.push(`// ${desc}`);
      body.push('public class Program {', ...statics, ...(statics.length ? [''] : []), ...others, ...fns, '    public static void Main(string[] args) {', ...st, '    }', '}');
      if (tests.length) files.push({ path: 'ProgramTests.cs', content: ['using Xunit;', '', 'public class ProgramTests {', ...tests.map((t, i) => `    [Fact]\n    public void Test_${t.fn}_${i + 1}() {\n        Assert.Equal(${expr(t.expected, L)}, Program.${expr(t.call, L)});\n    }`), '}', ''].join('\n') });
      break;
    }
    case 'cpp': {
      mainPath = 'main.cpp';
      const glob: string[] = [];
      for (const c of consts) glob.push(...genNode(c, 0, ctx));
      for (const v of topVars) if (usedInFns.has(v.name || '')) { ctx.globals.add(v.name || ''); glob.push(...genNode(v, 0, ctx)); }
      const cls: string[] = [];
      for (const c of classes) cls.push(...genNode(c, 0, ctx), '');
      const protos: string[] = [];
      const fns: string[] = [];
      for (const f of functions) { const g = genNode(f, 0, ctx); fns.push(...g, ''); const sig = g.find((l) => /\{$/.test(l) && !l.startsWith('//')); if (sig) protos.push(sig.replace(/\s*\{$/, ';')); }
      ctx.declared = new Set(ctx.globals);
      const st = genBlock(statements.filter((s) => !ctx.globals.has(s.name || '') || s.kind === 'assign'), 1, ctx);
      const all = [...glob, ...cls, ...fns, ...st].join('\n');
      head.push('#include <iostream>');
      if (/vector</.test(all) || ctx.needs.has('list')) head.push('#include <vector>');
      if (/\bstring\b|to_string|getline/.test(all) || ctx.needs.has('string')) head.push('#include <string>');
      if (ctx.needs.has('stdexcept') || /runtime_error|exception/.test(all)) head.push('#include <stdexcept>');
      if (/\bmap</.test(all)) head.push('#include <map>');
      if (/\b(sqrt|pow|abs|floor|ceil|round)\(/.test(all)) head.push('#include <cmath>');
      if (/\baccumulate\(/.test(all)) head.push('#include <numeric>');
      if (/\b(max_element|min_element|sort)\(/.test(all)) head.push('#include <algorithm>');
      for (const n of ctx.needs) if (n.startsWith('import:') && /^[\w./]+$/.test(n.slice(7)) && !/iostream|vector|string/.test(n)) head.push(`#include <${n.slice(7)}>`);
      head.push('using namespace std;', '');
      if (ctx.needs.has('intDiv')) head.push('// Integer division that fails on division by zero, like Java and C#', 'int intDiv(int a, int b) { if (b == 0) throw runtime_error("/ by zero"); return a / b; }', '');
      if (desc && ctx.comments) head.push(`// ${desc}`, '');
      body.push(...glob, ...(glob.length ? [''] : []), ...cls, ...(protos.length > 1 ? [...protos, ''] : []), ...fns, 'int main() {', ...st, '    return 0;', '}');
      if (tests.length) files.push({ path: 'test_main.cpp', content: ['#include <cassert>', '#define main app_main', '#include "main.cpp"', '#undef main', '', 'int main() {', ...tests.map((t) => `    assert((${expr(t.call, L)}) == (${expr(t.expected, L)}));`), '    cout << "All tests passed" << endl;', '    return 0;', '}', ''].join('\n') });
      break;
    }
    case 'kotlin': {
      mainPath = 'Main.kt';
      const glob: string[] = [];
      for (const c of consts) glob.push(...genNode(c, 0, ctx));
      for (const v of topVars) if (usedInFns.has(v.name || '')) { ctx.globals.add(v.name || ''); glob.push(...genNode(v, 0, ctx)); }
      const cls: string[] = [];
      for (const c of classes) cls.push(...genNode(c, 0, ctx), '');
      const fns: string[] = [];
      for (const f of functions) fns.push(...genNode(f, 0, ctx), '');
      ctx.declared = new Set(ctx.globals);
      const st = genBlock(statements.filter((s) => !ctx.globals.has(s.name || '') || s.kind === 'assign'), 1, ctx);
      for (const n of ctx.needs) if (n.startsWith('import:') && /^[\w.*]+$/.test(n.slice(7))) head.push(`import ${n.slice(7)}`);
      if (head.length) head.push('');
      if (desc && ctx.comments) head.push(`// ${desc}`, '');
      body.push(...glob, ...(glob.length ? [''] : []), ...cls, ...fns, 'fun main() {', ...st, '}');
      if (tests.length) files.push({ path: 'MainTest.kt', content: ['import kotlin.test.Test', 'import kotlin.test.assertEquals', '', 'class MainTest {', ...tests.map((t, i) => `    @Test\n    fun test_${t.fn}_${i + 1}() {\n        assertEquals(${expr(t.expected, L)}, ${expr(t.call, L)})\n    }`), '}', ''].join('\n') });
      break;
    }
  }
  void fnNames;
  const main = [...head, ...body].join('\n').replace(/\n{3,}/g, '\n\n').replace(/^(\s*\n)+/, '').trimEnd() + '\n';
  files.unshift({ path: mainPath, content: main });
  if (opts.sourceLang && opts.sourceLang !== L) {
    const left = foreignLeftovers(main, L);
    for (const x of left.slice(0, 8)) ctx.issues.push({ severity: 'warning', message: `Line ${x.line} may still use ${opts.sourceLang} syntax — review it: ${x.text.slice(0, 60)}` });
    if (left.length > 8) ctx.issues.push({ severity: 'warning', message: `${left.length - 8} more lines may need review` });
  }
  return { files, main, mainPath, issues: dedupeIssues(ctx.issues) };
}

function dedupeIssues(xs: GenIssue[]): GenIssue[] {
  const seen = new Set<string>();
  return xs.filter((x) => { const k = x.severity + x.nodeId + x.message; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** Generate a statement / declaration snippet for one node (used by the sync engine when a node is added). */
export function genSnippet(node: CNode, lang: string, depth: number, unit: string, inClass?: CNode): string | null {
  if (lang === 'html' || lang === 'css') {
    const r = generateWeb({ id: 'snippet', kind: 'file', props: {}, children: [node] }, { lang });
    if (lang === 'css') return r.main.trimEnd();
    if (node.kind !== 'element') return node.kind === 'note' || node.kind === 'statement' ? `<p>${(node.name || node.props.text || '').replace(/</g, '&lt;')}</p>` : null;
    const body = r.main.match(/<body>\n([\s\S]*)\n\s*<\/body>/)?.[1] || '';
    return body.split('\n').map((l) => l.replace(/^ {4}/, '')).join('\n');
  }
  if (!(CODEGEN_TARGETS as readonly string[]).includes(lang)) return null;
  const ctx: Ctx = { lang: lang as Target, unit, issues: [], comments: true, sourceLang: lang, self: 's', globals: new Set(), needs: new Set(), declared: new Set(['*']), inClass, classNames: CLASSES };
  // inside an existing scope assume variables may already exist: don't redeclare assignments
  ctx.declared = new Set();
  const out = genNode(node, depth, ctx);
  return out.join('\n');
}

/** Structural checks on a map before generating code. */
export function checkMap(root: CNode): GenIssue[] {
  const issues: GenIssue[] = [];
  const rec = (n: CNode, parent: CNode | null, inFn: boolean, inLoop: boolean) => {
    const P = n.props;
    if ((FN_KINDS.includes(n.kind) && n.kind !== 'constructor') || CLASS_KINDS.includes(n.kind)) if (!n.name) issues.push({ severity: 'error', nodeId: n.id, message: `${n.kind} without a name` });
    if ((n.kind === 'variable' || n.kind === 'constant' || n.kind === 'assign') && !n.name) issues.push({ severity: 'error', nodeId: n.id, message: 'Variable without a name' });
    if ((n.kind === 'if' || n.kind === 'elif') && !P.condition) issues.push({ severity: 'error', nodeId: n.id, message: 'Missing condition' });
    if (n.kind === 'while' && !P.condition) issues.push({ severity: 'warning', nodeId: n.id, message: 'While loop without condition' });
    if (n.kind === 'for' && !P.iterable && !P.rangeEnd && !P.header) issues.push({ severity: 'error', nodeId: n.id, message: 'Loop needs a collection or a range' });
    if ((n.kind === 'elif' || n.kind === 'else') && parent?.kind !== 'if') issues.push({ severity: 'error', nodeId: n.id, message: `${n.kind} must be a child of an if node` });
    if ((n.kind === 'catch' || n.kind === 'finally') && parent?.kind !== 'try') issues.push({ severity: 'error', nodeId: n.id, message: `${n.kind} must be a child of a try node` });
    if (n.kind === 'return' && !inFn) issues.push({ severity: 'error', nodeId: n.id, message: 'return outside a function' });
    if ((n.kind === 'break' || n.kind === 'continue') && !inLoop) issues.push({ severity: 'error', nodeId: n.id, message: `${n.kind} outside a loop` });
    if (n.kind === 'method' && parent && !CLASS_KINDS.includes(parent.kind)) issues.push({ severity: 'warning', nodeId: n.id, message: 'Method outside a class → generated as a function' });
    if (n.kind === 'io' && P.direction === 'in' && !n.name) issues.push({ severity: 'assumption', nodeId: n.id, message: 'Input without a variable name → stored in "value"' });
    if (n.kind === 'io' && P.direction !== 'in' && !P.args && !P.value) issues.push({ severity: 'warning', nodeId: n.id, message: 'Output node prints nothing' });
    const fn = inFn || FN_KINDS.includes(n.kind);
    const loop = (inLoop || n.kind === 'for' || n.kind === 'while' || n.kind === 'case') && !FN_KINDS.includes(n.kind);
    for (const c of n.children) rec(c, n, fn, loop && !(FN_KINDS.includes(c.kind)));
  };
  rec(root, null, false, false);
  return issues;
}
