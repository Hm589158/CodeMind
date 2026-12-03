/**
 * Language idioms that cannot be handled token by token: string interpolation, list methods, lambdas,
 * object literals and the standard library calls people use most. Used by the code generator when a map
 * that came from one language is written in another.
 */

const Cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Methods the program defines itself and the names known to hold lists: `cart.add(x)` stays a method call. */
let USER = new Set<string>(), KNOWN_LISTS = new Set<string>();
export function setProgramNames(methods: Set<string>, lists: Set<string>) { USER = methods; KNOWN_LISTS = lists; }
/** Rename a list method unless the program defines a method of that name and the receiver is not a known list. */
function listMethod(y: string, from: string, to: string): string {
  return y.replace(new RegExp(`([\\w$#]*)\\.${from}(?=\\s*\\(|\\s*$)`, 'g'), (m, r: string) => (USER.has(from) && !KNOWN_LISTS.has(r.replace(/^#/, '_')) && !KNOWN_LISTS.has(r) ? m : `${r}.${to}`));
}

/** Split an interpolated string into literal text and expressions. */
function parts(body: string, open: RegExp): { text: string[]; exprs: string[] } {
  const text: string[] = [], exprs: string[] = [];
  let cur = '', i = 0;
  while (i < body.length) {
    const m = body.slice(i).match(open);
    if (m && m.index === 0) {
      let depth = 1, j = i + m[0].length, e = '';
      while (j < body.length && depth) { const ch = body[j]; if (ch === '{') depth++; if (ch === '}') depth--; if (depth) e += ch; j++; }
      text.push(cur); exprs.push(e.trim()); cur = ''; i = j;
      continue;
    }
    cur += body[i++];
  }
  text.push(cur);
  return { text, exprs };
}

/** Writes literal text + expressions as an interpolated string of the target language. */
function interpolate(text: string[], exprs: string[], lang: string, conv: (e: string) => string): string {
  const esc = (s: string, q = '"') => s.replace(/\\/g, '\\\\').replace(new RegExp(q, 'g'), '\\' + q).replace(/\n/g, '\\n');
  const ex = exprs.map(conv);
  switch (lang) {
    case 'python': return 'f"' + text.map((t, i) => esc(t).replace(/[{}]/g, (b) => b + b) + (i < ex.length ? `{${ex[i]}}` : '')).join('') + '"';
    case 'javascript': return '`' + text.map((t, i) => t.replace(/`/g, '\\`') + (i < ex.length ? '${' + ex[i] + '}' : '')).join('') + '`';
    case 'kotlin': return '"' + text.map((t, i) => esc(t).replace(/\$/g, '\\$') + (i < ex.length ? '${' + ex[i] + '}' : '')).join('') + '"';
    case 'csharp': return '$"' + text.map((t, i) => esc(t).replace(/[{}]/g, (b) => b + b) + (i < ex.length ? `{${ex[i]}}` : '')).join('') + '"';
    default: { // java, c++: concatenation
      const pieces: string[] = [];
      text.forEach((t, i) => { if (t) pieces.push(`"${esc(t)}"`); if (i < ex.length) pieces.push(lang === 'cpp' ? `to_string(${ex[i]})` : `(${ex[i]})`); });
      if (lang === 'cpp' && pieces.length && !pieces[0].startsWith('"')) pieces.unshift('string("")');
      else if (lang === 'cpp' && pieces[0]?.startsWith('"')) pieces[0] = `string(${pieces[0]})`;
      return pieces.join(' + ') || '""';
    }
  }
}

/** JS template literals and Python f-strings → the target language's interpolation. */
export function convertInterpolation(t: string, src: string, lang: string, conv: (e: string) => string): string {
  if (src === 'javascript' && lang !== 'javascript') {
    return t.replace(/`((?:[^`\\]|\\.)*)`/g, (_m, body: string) => { const p = parts(body, /\$\{/); return interpolate(p.text, p.exprs, lang, conv); });
  }
  if (src === 'kotlin' && lang !== 'kotlin') {
    // "Hello, $name! You have ${items.size} items" (a `\$` is a plain dollar sign)
    return t.replace(/"((?:[^"\\]|\\.)*)"/g, (m, body: string) => {
      if (!/(?<!\\)\$[{A-Za-z_]/.test(body)) return m;
      const p = parts(body.replace(/(?<!\\)\$([A-Za-z_]\w*)/g, '${$1}'), /(?<!\\)\$\{/);
      return interpolate(p.text.map((x) => x.replace(/\\\$/g, '$')), p.exprs, lang, conv);
    });
  }
  if (src === 'csharp' && lang !== 'csharp') {
    // $"{name} costs {price:F2}" (formats: F/N with digits become fixed decimals in JavaScript)
    return t.replace(/\$"((?:[^"\\]|\\.)*)"/g, (_m, body: string) => {
      const p = parts(body.replace(/\{\{/g, '\u0001').replace(/\}\}/g, '\u0002'), /\{/);
      const exprs = p.exprs.map((e) => {
        const f = e.match(/^([\s\S]+?)(?:,\s*-?\d+)?(?::([A-Za-z])(\d*))?$/);
        if (!f) return e;
        return f[2] && /[FfNn]/.test(f[2]) && lang === 'javascript' ? `(${f[1].trim()}).toFixed(${f[3] || 2})` : f[1].trim();
      });
      return interpolate(p.text.map((x) => x.replace(/\u0001/g, '{').replace(/\u0002/g, '}')), exprs, lang, conv);
    });
  }
  if (src === 'python' && lang !== 'python') {
    return t.replace(/\bf(["'])((?:(?!\1)[^\\]|\\.)*)\1/g, (_m, _q, body: string) => { const p = parts(body.replace(/\{\{/g, '\u0001').replace(/\}\}/g, '\u0002'), /\{/); return interpolate(p.text.map((x) => x.replace(/\u0001/g, '{').replace(/\u0002/g, '}')), p.exprs, lang, conv); });
  }
  return t;
}

/** `", ".join(xs)` (python) ⇄ `xs.join(", ")` (js) — works on the whole text because the separator is a string. */
export function convertJoin(t: string, src: string, lang: string): string {
  if (src === 'python' && lang !== 'python') {
    return t.replace(/(["'][^"']*["'])\.join\(([^()]+)\)/g, (_m, sep, xs) => ({ javascript: `${xs}.join(${sep})`, java: `String.join(${sep}, ${xs})`, kotlin: `${xs}.joinToString(${sep})`, csharp: `string.Join(${sep}, ${xs})` } as Record<string, string>)[lang] ?? _m);
  }
  if (src === 'javascript' && lang === 'python') return t.replace(/([\w.[\]]+)\.join\((["'][^"']*["'])\)/g, '$2.join($1)');
  return t;
}

/** Code (outside strings) written with JavaScript idioms → the target language. */
export function jsIdioms(y: string, lang: string, lists?: Set<string>): string {
  if (lang === 'javascript') return y;
  const py = lang === 'python';
  y = y.replace(/(\.|\b)#([A-Za-z_]\w*)/g, '$1_$2'); // private fields
  y = y.replace(/\bconsole\.(log|error|warn|info)(?=\s*\(|\s*$)/g, () => ({ python: 'print', java: 'System.out.println', kotlin: 'println', csharp: 'Console.WriteLine', cpp: 'printf' } as Record<string, string>)[lang]);
  y = y.replace(/\bMath\.(round|floor|ceil|abs|max|min|sqrt|pow|PI|E|random|trunc|sign)\b(\()?/g, (_m, f: string, call?: string) => {
    const c = call || '';
    if (py) return ({ round: 'round', abs: 'abs', max: 'max', min: 'min', pow: 'pow', floor: 'math.floor', ceil: 'math.ceil', sqrt: 'math.sqrt', PI: 'math.pi', E: 'math.e', random: 'random.random', trunc: 'math.trunc', sign: 'math.copysign' } as Record<string, string>)[f] + c;
    if (lang === 'csharp') return `Math.${f === 'PI' || f === 'E' ? f : Cap(f)}${c}`;
    if (lang === 'cpp') return (f === 'PI' ? 'M_PI' : f === 'E' ? 'M_E' : f) + c;
    return `Math.${f}${c}`;
  });
  y = listMethod(y, 'push', ADD[lang].slice(1));
  // arrays declared in the source: xs.length → the list size of the target
  if (lists?.size && !py) y = y.replace(/\b([A-Za-z_]\w*)\.length\b/g, (m, v: string) => (lists.has(v) ? ({ java: `${v}.size()`, kotlin: `${v}.size`, csharp: `${v}.Count`, cpp: `${v}.size()` } as Record<string, string>)[lang] ?? m : m));
  // simple arrow functions with an expression body
  y = y.replace(/(?:\(([\w\s,]*)\)|\b([A-Za-z_]\w*))\s*=>\s*(?!\{)/g, (m, list?: string, one?: string) => {
    const ps = (list ?? one ?? '').split(',').map((s) => s.trim()).filter(Boolean).join(', ');
    if (py) return `lambda${ps ? ' ' + ps : ''}: `;
    if (lang === 'java') return `(${ps}) -> `;
    if (lang === 'csharp') return `(${ps}) => `;
    return m;
  });
  if (py) {
    y = y.replace(/\bthis\b/g, 'self');
    // flat object literals { a: 1, b } → SimpleNamespace(a=1, b=b), so `obj.a` keeps working
    y = y.replace(/\{\s*((?:[A-Za-z_]\w*\s*(?::\s*[^,{}]+)?\s*,\s*)*[A-Za-z_]\w*\s*(?::\s*[^,{}]+)?)\s*\}/g, (_m, body: string) =>
      'SimpleNamespace(' + body.split(',').map((kv) => { const [k, v] = kv.split(':').map((s) => s.trim()); return `${k}=${v ?? k}`; }).join(', ') + ')');
  }
  return y;
}

/** Code (outside strings) written with Python idioms → the target language. */
export function pyIdioms(y: string, lang: string): string {
  if (lang === 'python') return y;
  y = listMethod(y, 'append', ADD[lang].slice(1));
  y = y.replace(/\blambda\s*([\w\s,]*):\s*/g, (m, ps: string) => {
    const p = ps.split(',').map((s) => s.trim()).filter(Boolean).join(', ');
    return lang === 'javascript' || lang === 'csharp' ? `(${p}) => ` : lang === 'java' ? `(${p}) -> ` : m;
  });
  return y;
}

/**
 * Lines of generated code that still contain constructs of another language (so the user is told to review
 * them instead of being told the map is complete).
 */
export function foreignLeftovers(code: string, lang: string): { line: number; text: string }[] {
  const comment = lang === 'python' ? /^\s*#/ : /^\s*(\/\/|\/\*|\*)/;
  const rules: Record<string, RegExp> = {
    python: /=>|`|\bthis\.|\.#\w|\.then\(|\bconsole\.|&&|\|\||\bnew\s+[A-Z]|\+\+|--\s*$|\bnull\b|\btrue\b|\bfalse\b|\bMath\.|\bString\.format|\bStringBuilder\b|\.size\(\)|\.add\(|\.get\(|\bSystem\.|\bConsole\./,
    javascript: /\blambda\b|\bf["']|\bself\.|\bNone\b|\bTrue\b|\bFalse\b|\belif\b|\.append\(|\bString\.format|\bStringBuilder\b|\.size\(\)|\bSystem\.|\bConsole\./,
    java: /`|\blambda\b|\bf["']|\bself\.|\.then\(|=>|\.#\w|\bconsole\./,
    kotlin: /`|\blambda\b|\bf["']|\bself\.|\.then\(|=>|\.#\w|\bconsole\./,
    csharp: /`|\blambda\b|\bf["']|\bself\.|\.then\(|\.#\w|\bconsole\./,
    cpp: /`|\blambda\b|\bf["']|\bself\.|\.then\(|=>|\.#\w|\bconsole\./,
  };
  const re = rules[lang]; if (!re) return [];
  const strip = (l: string) => l.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""').replace(/\.(\w+)\(/g, (m, f) => (USER.has(f) ? '.user(' : m));
  const out: { line: number; text: string }[] = [];
  code.split('\n').forEach((l, i) => { if (!comment.test(l) && re.test(strip(l).replace(lang === 'python' ? /f""/g : /$^/, ''))) out.push({ line: i + 1, text: l.trim() }); });
  return out;
}

/** xs.map(f) / xs.filter(f) → list(map(f, xs)) / list(filter(f, xs)) (receiver is a name or a dotted name). */
export function pyMapFilter(y: string): string {
  const re = /((?:#?[A-Za-z_]\w*\.)*#?[A-Za-z_]\w*)\.(map|filter)\(/g;
  let m: RegExpExecArray | null, out = '', last = 0;
  while ((m = re.exec(y))) {
    let depth = 1, j = m.index + m[0].length, q = '';
    while (j < y.length && depth) {
      const ch = y[j];
      if (q) { if (ch === '\\') j++; else if (ch === q) q = ''; }
      else if (ch === '"' || ch === "'" || ch === '`') q = ch;
      else if (ch === '(') depth++; else if (ch === ')') depth--;
      j++;
    }
    if (depth) break;
    const fn = y.slice(m.index + m[0].length, j - 1);
    out += y.slice(last, m.index) + `list(${m[2]}(${fn}, ${m[1]}))`;
    last = j; re.lastIndex = j;
  }
  return out + y.slice(last);
}

const ADD: Record<string, string> = { python: '.append', javascript: '.push', java: '.add', kotlin: '.add', csharp: '.Add', cpp: '.push_back' };
const MATH_FNS = 'round|floor|ceil|abs|max|min|sqrt|pow|PI|E|random';

/** Code (outside strings) written with Java / Kotlin / C# / C++ collection and math idioms → the target language. */
export function typedIdioms(y: string, src: string, lang: string): string {
  if (src === lang) return y;
  const R = '((?:this\\.|self\\.)?[A-Za-z_]\\w*(?:\\.[A-Za-z_]\\w*)*)';
  const size = (x: string) => ({ python: `len(${x})`, javascript: `${x}.length`, java: `${x}.size()`, kotlin: `${x}.size`, csharp: `${x}.Count`, cpp: `${x}.size()` } as Record<string, string>)[lang];
  // adding to a list
  const addName = ({ java: 'add', kotlin: 'add', csharp: 'Add', cpp: 'push_back' } as Record<string, string>)[src];
  if (addName) y = listMethod(y, addName, ADD[lang].slice(1));
  // list size
  const mine = (x: string, f: string) => USER.has(f) && !KNOWN_LISTS.has(x.split('.').pop() || '');
  if (src === 'java' || src === 'cpp') y = y.replace(new RegExp(`${R}\\.size\\(\\)`, 'g'), (m, x) => (mine(x, 'size') ? m : size(x)));
  if (src === 'csharp') y = y.replace(new RegExp(`${R}\\.(Count|Length)\\b(?!\\s*\\()`, 'g'), (_m, x) => size(x));
  if (src === 'kotlin') y = y.replace(new RegExp(`${R}\\.size\\b(?!\\s*\\()`, 'g'), (_m, x) => size(x));
  // list.get(i) → list[i]
  if ((src === 'java' || src === 'kotlin') && lang !== 'java' && lang !== 'kotlin') y = y.replace(new RegExp(`${R}\\.get\\(([^()]*)\\)`, 'g'), (m, x, i) => (mine(x, 'get') ? m : `${x}[${i}]`));
  // Math
  if (src === 'java' || src === 'csharp' || src === 'kotlin') {
    y = y.replace(new RegExp(`\\bMath\\.(${MATH_FNS}|Round|Floor|Ceiling|Abs|Max|Min|Sqrt|Pow)\\b`, 'g'), (_m, f: string) => {
      const g = f === 'Ceiling' ? 'ceil' : f === 'PI' || f === 'E' ? f : f[0].toLowerCase() + f.slice(1);
      if (lang === 'python') return ({ round: 'round', abs: 'abs', max: 'max', min: 'min', pow: 'pow', floor: 'math.floor', ceil: 'math.ceil', sqrt: 'math.sqrt', PI: 'math.pi', E: 'math.e', random: 'random.random' } as Record<string, string>)[g];
      if (lang === 'javascript' || lang === 'java') return `Math.${g}`;
      if (lang === 'csharp') return `Math.${g === 'PI' || g === 'E' ? g : g === 'ceil' ? 'Ceiling' : g[0].toUpperCase() + g.slice(1)}`;
      if (lang === 'cpp') return g === 'PI' ? 'M_PI' : g === 'E' ? 'M_E' : g;
      return `Math.${g}`; // kotlin: kotlin.math has the same names via Math
    });
  }
  // StringBuilder → a plain string that grows
  if (src === 'java' || src === 'csharp' || src === 'kotlin') {
    y = y.replace(/\bnew\s+StringBuilder\(\s*\)|\bStringBuilder\(\s*\)/g, '""');
  }
  return y;
}

/** String.format("%.2f", x) (Java / Kotlin "%.2f".format(x)) → the target's number formatting; works on the whole text. */
export function convertFormat(t: string, src: string, lang: string): string {
  if (src === lang) return t;
  const fix = (n: string, x: string) => ({ python: `f"{${x}:.${n}f}"`, javascript: `(${x}).toFixed(${n})`, java: `String.format("%.${n}f", ${x})`, kotlin: `"%.${n}f".format(${x})`, csharp: `(${x}).ToString("F${n}")`, cpp: `to_string(${x})` } as Record<string, string>)[lang] ?? t;
  return t
    .replace(/\bString\.format\(\s*"%\.(\d)f"\s*,\s*([^()]+(?:\([^()]*\))?[^()]*)\)/g, (_m, n, x) => fix(n, x.trim()))
    .replace(/"%\.(\d)f"\.format\(([^()]+(?:\([^()]*\))?[^()]*)\)/g, (_m, n, x) => fix(n, x.trim()));
}

/** sb.append(a).append(b) with a StringBuilder turned into a string: `sb += a + b` style statement. */
export function appendChain(text: string, sbNames: Set<string>, lang: string): string | null {
  const m = text.trim().replace(/;$/, '').match(/^([A-Za-z_]\w*)((?:\.append\((?:[^()]|\([^()]*\))*\))+)$/);
  if (!m || !sbNames.has(m[1])) return null;
  const parts = [...m[2].matchAll(/\.append\(((?:[^()]|\([^()]*\))*)\)/g)].map((x) => x[1].trim());
  const str = (p: string) => (/^["']/.test(p) ? p : lang === 'python' ? `str(${p})` : lang === 'cpp' ? `to_string(${p})` : lang === 'javascript' ? `String(${p})` : `"" + ${p}`);
  const rhs = parts.map((p, i) => (i === 0 && lang !== 'python' && lang !== 'cpp' && !/^["']/.test(p) ? str(p) : str(p))).join(' + ');
  return `${m[1]} += ${rhs}`;
}
