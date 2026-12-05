import type { Node as TSNode, Tree } from 'web-tree-sitter';
import type { CNode, Diagnostic, Edge, FileAnalysis, Kind, Param, Pos, Range } from './types';
import { dict, walk } from './types';
import { COMMENT_TYPES, IO_IN, IO_OUT, LANG_BY_ID, type LangSpec } from './languages';
import { parse } from './parser';
import { labelOf } from './labels';

interface Ctx {
  spec: LangSpec;
  file: string;
  scopes: { name: string; declared: Set<string> }[];
  fnStack: CNode[];
  classStack: CNode[];
  calls: { from: string; callee: string }[];
  pending: string[];
  ids: Map<string, number>;
  ifTypes: Set<string>;
  separateElse: boolean;
  docNodes: Set<number>;
}

const IDENT_RE = /^(identifier|simple_identifier|type_identifier|constant|name|word|field_identifier|property_identifier|private_property_identifier|variable_name|shorthand_property_identifier)$/;

export function toRange(n: TSNode): Range {
  return {
    start: { row: n.startPosition.row, col: n.startPosition.column, index: n.startIndex },
    end: { row: n.endPosition.row, col: n.endPosition.column, index: n.endIndex },
  };
}

function rangeFromTo(a: TSNode, b: TSNode): Range {
  return { start: toRange(a).start, end: toRange(b).end };
}

const firstLine = (s: string, max = 90) => {
  const l = s.split('\n')[0].trim();
  return l.length > max ? l.slice(0, max - 1) + '…' : l;
};

function field(n: TSNode | null | undefined, f: string): TSNode | null {
  if (!n) return null;
  try { return n.childForFieldName(f); } catch { return null; }
}

const same = (a: TSNode | null | undefined, b: TSNode | null | undefined) => !!a && !!b && a.id === b.id;

function named(n: TSNode): TSNode[] {
  return n.namedChildren.filter((c): c is TSNode => !!c && !COMMENT_TYPES.has(c.type));
}

function makeId(ctx: Ctx, parent: CNode, kind: Kind, name?: string) {
  const base = `${parent.id}/${kind}${name ? ':' + name.replace(/[\s/#]+/g, '_').slice(0, 40) : ''}`;
  const n = ctx.ids.get(base) || 0;
  ctx.ids.set(base, n + 1);
  return n ? `${base}#${n}` : base;
}

function mk(ctx: Ctx, parent: CNode, kind: Kind, name: string | undefined, rangeNode: TSNode): CNode {
  const node: CNode = {
    id: makeId(ctx, parent, kind, name),
    kind, name: name || undefined, props: {}, children: [], file: ctx.file, origin: 'code',
    ranges: { node: toRange(rangeNode) },
    scope: ctx.scopes.map((s) => s.name).filter(Boolean).join('.') || 'global',
  };
  parent.children.push(node);
  return node;
}

export function findName(n: TSNode | null, depth = 0): string {
  if (!n || depth > 5) return '';
  if (IDENT_RE.test(n.type)) return n.text;
  const f = field(n, 'name');
  if (f) return f.type === 'pattern' || IDENT_RE.test(f.type) || f.type === 'dotted_name' ? f.text : findName(f, depth + 1) || f.text;
  const d = field(n, 'declarator');
  if (d) return findName(d, depth + 1);
  for (const c of named(n)) if (IDENT_RE.test(c.type)) return c.text;
  const sig = named(n).find((c) => /^(function_signature|method_signature|getter_signature|setter_signature|constructor_signature)$/.test(c.type));
  if (sig) return findName(sig, depth + 1);
  return '';
}

function nameNode(n: TSNode | null, depth = 0): TSNode | null {
  if (!n || depth > 5) return null;
  if (IDENT_RE.test(n.type)) return n;
  const f = field(n, 'name');
  if (f) return IDENT_RE.test(f.type) ? f : nameNode(f, depth + 1) || f;
  const d = field(n, 'declarator');
  if (d) return nameNode(d, depth + 1);
  for (const c of named(n)) if (IDENT_RE.test(c.type)) return c;
  const sig = named(n).find((c) => /^(function_signature|method_signature|getter_signature|setter_signature)$/.test(c.type));
  if (sig) return nameNode(sig, depth + 1);
  return null;
}

function stripParens(n: TSNode | null): TSNode | null {
  let cur = n;
  for (let i = 0; i < 3 && cur; i++) {
    if (['parenthesized_expression', 'condition', 'condition_clause'].includes(cur.type)) {
      const inner = named(cur);
      if (inner.length === 1) { cur = inner[0]; continue; }
      const v = field(cur, 'value');
      if (v) { cur = v; continue; }
    }
    break;
  }
  return cur;
}

function inferType(v: TSNode | null): string | undefined {
  if (!v) return undefined;
  const t = v.type, txt = v.text;
  if (/^(integer|int_literal|decimal_integer_literal|integer_literal|number_literal|hex_integer_literal)$/.test(t)) return 'int';
  if (t === 'number') return /[.eE]/.test(txt) ? 'float' : 'int';
  if (/float|real_literal|decimal_floating/.test(t)) return 'float';
  if (/string|str_lit|encapsed|line_string|char_literal|raw_string/.test(t)) return 'str';
  if (/^(true|false|boolean|boolean_literal)$/.test(t)) return 'bool';
  if (/^(list|array|array_creation_expression|list_literal|initializer_list|vec|array_expression)$/.test(t)) return 'list';
  if (/^(dictionary|object|map_literal|hash|set_or_map_literal)$/.test(t)) return 'dict';
  if (/^(none|null|nil|null_literal)$/.test(t)) return 'null';
  if (/call|new_expression|object_creation|struct_expression|composite_literal|invocation/.test(t)) {
    const m = txt.replace(/^new\s+/, '').match(/^&?([A-Z][\w]*)/);
    if (m) return m[1];
  }
  return undefined;
}

function identifiersIn(n: TSNode | null, out = new Set<string>(), depth = 0): Set<string> {
  if (!n || depth > 30) return out;
  if (/^(identifier|simple_identifier|variable_name)$/.test(n.type)) {
    const p = n.parent;
    // skip property names in member access (obj.prop → only obj)
    if (!(p && /member_expression|attribute|field_access|selector_expression|navigation_suffix/.test(p.type) && field(p, 'property')?.id === n.id)) out.add(n.text.replace(/^\$/, ''));
    return out;
  }
  for (const c of named(n)) identifiersIn(c, out, depth + 1);
  return out;
}

function calleeOf(n: TSNode, _spec: LangSpec): string {
  const fn = field(n, 'function') || field(n, 'constructor') || field(n, 'macro');
  if (n.type === 'macro_invocation') return (fn?.text || '') + '!';
  if (n.type === 'new_expression' || n.type === 'object_creation_expression') {
    const t = field(n, 'constructor') || field(n, 'type') || named(n)[0];
    return 'new ' + (t?.text || '').replace(/<.*$/, '');
  }
  if (fn) return fn.text;
  if (n.type === 'method_invocation') {
    const o = field(n, 'object');
    return (o ? o.text + '.' : '') + (field(n, 'name')?.text || '');
  }
  const first = named(n)[0];
  return first ? first.text : '';
}

function argsOf(n: TSNode): string {
  const a = field(n, 'arguments') || n.namedChildren.find((c) => c && /argument|call_suffix|value_arguments|token_tree/.test(c.type));
  if (!a) return '';
  let t = a.text.trim();
  if ((t.startsWith('(') && t.endsWith(')')) || (t.startsWith('[') && t.endsWith(']'))) t = t.slice(1, -1);
  return t;
}

function ioDirection(callee: string): 'in' | 'out' | null {
  const short = callee.replace(/^new\s+/, '');
  if (IO_OUT.has(short)) return 'out';
  if (IO_IN.has(short)) return 'in';
  const last = short.split(/\.|->|::/).pop() || '';
  if (!short.includes('.') && !short.includes('->')) {
    if (IO_OUT.has(last)) return 'out';
    if (IO_IN.has(last)) return 'in';
  }
  if (/^(System\.out|Console|fmt|console|std::cout)/.test(short) && /print|write|log/i.test(last)) return 'out';
  return null;
}

/** variable declaration / assignment parts across grammars */
function varParts(n: TSNode) {
  let d: TSNode | null = field(n, 'declarator') || n.namedChildren.find((c) => !!c && /^(variable_declarator|init_declarator|variable_declaration|initialized_variable_definition|var_spec|initialized_identifier|const_spec|property_element)$/.test(c.type)) || null;
  let typeNode: TSNode | null = field(n, 'type');
  if (d && d.type === 'variable_declaration' && n.type !== 'property_declaration') {
    typeNode = typeNode || field(d, 'type');
    d = d.namedChildren.find((c) => !!c && c.type === 'variable_declarator') || d;
  }
  let nameN: TSNode | null = field(n, 'name') || field(n, 'left') || field(n, 'pattern') || field(n, 'target');
  let valueN: TSNode | null = field(n, 'value') || field(n, 'right') || field(n, 'result') || field(n, 'default_value');
  if (d) {
    nameN = nameN || field(d, 'name') || field(d, 'pattern') || field(d, 'left');
    if (!nameN) {
      const dd = field(d, 'declarator');
      nameN = dd ? (IDENT_RE.test(dd.type) ? dd : nameNode(dd)) : nameNode(d);
    }
    valueN = valueN || field(d, 'value') || field(d, 'right');
    typeNode = typeNode || field(d, 'type');
    if (!valueN) {
      const eq = d.namedChildren.find((c) => !!c && c.type === 'equals_value_clause');
      if (eq) valueN = named(eq)[0] || null;
    }
  }
  if (n.type === 'property_declaration' && !valueN) {
    const kids = named(n);
    const last = kids[kids.length - 1];
    if (last && !/variable_declaration|modifiers|binding_pattern_kind/.test(last.type)) valueN = last;
    const vd = kids.find((c) => c.type === 'variable_declaration');
    if (!nameN) nameN = vd ? nameNode(vd) : null;
    if (!typeNode && vd) typeNode = named(vd).find((c) => /^(user_type|nullable_type)$/.test(c.type)) || null;
  }
  if (n.type === 'assignment' && !valueN && named(n).length >= 2) { // kotlin
    nameN = nameN || named(n)[0];
    valueN = named(n)[named(n).length - 1];
  }
  if (!nameN && (n.type === 'inc_statement' || n.type === 'dec_statement')) nameN = named(n)[0] || null;
  if (nameN && nameN.type === 'expression_list') nameN = named(nameN)[0] || nameN;
  if (valueN && valueN.type === 'expression_list' && named(valueN).length === 1) valueN = named(valueN)[0];
  let op = '=';
  const opN = field(n, 'operator');
  if (opN) op = opN.text;
  else if (nameN && valueN && valueN.startIndex > nameN.endIndex) {
    const between = n.text.slice(nameN.endIndex - n.startIndex, valueN.startIndex - n.startIndex).trim();
    const m = between.match(/(:=|\+=|-=|\*=|\/=|%=|\|\|=|&&=|\?\?=|<-|=)\s*$/);
    if (m) op = m[1];
  } else if (n.type === 'inc_statement') op = '++';
  else if (n.type === 'dec_statement') op = '--';
  return { nameN, valueN, typeNode, op };
}

function paramsOf(n: TSNode, spec: LangSpec): { list: Param[]; node: TSNode | null } {
  let p: TSNode | null = field(n, 'parameters');
  if (!p) {
    const d = field(n, 'declarator');
    if (d) p = field(d, 'parameters') || (field(d, 'declarator') ? field(field(d, 'declarator'), 'parameters') : null);
  }
  if (!p) p = n.namedChildren.find((c) => !!c && /^(parameters|parameter_list|formal_parameters|formal_parameter_list|function_value_parameters|method_parameters|lambda_parameters)$/.test(c.type)) || null;
  if (!p) {
    const direct = named(n).filter((c) => c.type === 'parameter');
    if (!direct.length) return { list: [], node: null };
    return { list: direct.map((c) => ({ name: (field(c, 'name')?.text || findName(c)).replace(/^\$/, ''), type: named(c).find((x) => /type/.test(x.type))?.text })), node: null };
  }
  const list: Param[] = [];
  for (const c of named(p)) {
    if (/^(self_parameter|this)$/.test(c.type) || c.text === 'void') continue;
    const nm = IDENT_RE.test(c.type) ? c.text : (field(c, 'name')?.text || field(c, 'pattern')?.text || (field(c, 'declarator') ? findName(field(c, 'declarator')) : '') || findName(c) || c.text);
    if (nm === 'self' || nm === 'cls') continue;
    const tN = field(c, 'type') || (spec.id === 'kotlin' ? named(c).find((x) => /^(user_type|nullable_type|function_type)$/.test(x.type)) || null : null);
    const dv = field(c, 'value') || field(c, 'default_value');
    list.push({ name: nm.replace(/^\$/, ''), type: tN ? tN.text.replace(/^:\s*/, '') : undefined, default: dv ? dv.text : undefined });
  }
  return { list, node: p };
}

function bodyOf(n: TSNode, spec: LangSpec): TSNode | null {
  const b = field(n, 'body');
  if (b) return b;
  if (n.type === 'type_spec') {
    const t = field(n, 'type');
    return t ? t.namedChildren.find((c) => !!c && spec.blocks.includes(c.type)) || null : null;
  }
  const d = field(n, 'declarator');
  if (d && field(d, 'body')) return field(d, 'body');
  for (const c of n.namedChildren) if (c && spec.blocks.includes(c.type)) return c;
  // arrow functions / lambdas: value node
  const v = field(n, 'value');
  if (v && field(v, 'body')) return field(v, 'body');
  return null;
}

function cleanImport(text: string): string {
  return text
    .replace(/^\s*(#include|import|from|using|use|package|require_once|require|include|@import)\s*/, '')
    .replace(/\s+import\s+.*/, '')
    .replace(/[;"'<>]/g, '')
    .replace(/^static\s+/, '')
    .replace(/\s+as\s+\w+$/, '')
    .trim();
}

// ---------------------------------------------------------------------------

function classify(n: TSNode, ctx: Ctx, stmt: boolean, parentIR: CNode): Kind | null {
  const { spec } = ctx;
  const t = n.type;
  if (spec.calls.includes(t)) {
    const callee = calleeOf(n, spec);
    return ioDirection(callee) ? 'io' : 'call';
  }
  if (stmt && spec.id === 'cpp' && /^(std::)?(cout|cerr)\s*<</.test(n.text)) return 'io';
  if (stmt && spec.id === 'cpp' && /^(std::)?cin\s*>>/.test(n.text)) return 'io';
  if (spec.declVars.includes(t)) {
    if (t === 'declaration' && n.namedChildren.some((c) => c?.type === 'function_declarator')) return null; // C++ prototype
    const { valueN, nameN } = varParts(n);
    if (spec.fnValueTypes && valueN && spec.fnValueTypes.includes(valueN.type)) return 'function';
    const isConst = /^\s*(const|final|static final|val)\b/.test(n.text) || n.children.some((c) => c?.type === 'const' || c?.text === 'const' || c?.text === 'final');
    const nm = nameN?.text || '';
    if (isConst && (/^[A-Z_][A-Z0-9_]*$/.test(nm) || ctx.fnStack.length === 0)) return 'constant';
    return 'variable';
  }
  if (spec.assigns.includes(t)) {
    if (!stmt) return null;
    const { nameN } = varParts(n);
    const nm = nameN?.text || '';
    if (spec.firstAssignDeclares && nameN && /^(identifier|variable_name|instance_variable)$/.test(nameN.type) && t !== 'augmented_assignment' && t !== 'operator_assignment') {
      const scope = ctx.scopes[ctx.scopes.length - 1];
      if (!scope.declared.has(nm)) {
        if (/^[A-Z_][A-Z0-9_]*$/.test(nm) && ctx.fnStack.length === 0) return 'constant';
        return 'variable';
      }
    }
    return 'assign';
  }
  let k = spec.types[t];
  if (!k) return null;
  if (spec.id === 'kotlin' && t === 'property_declaration') {
    if (['class', 'interface', 'struct', 'enum'].includes(parentIR.kind)) return 'field';
    const nm = varParts(n).nameN?.text || '';
    const isVal = /^\s*(\w+\s+)*val\b/.test(n.text);
    if (isVal && (/^[A-Z_][A-Z0-9_]*$/.test(nm) || /^\s*const\b/.test(n.text))) return 'constant';
    return 'variable';
  }
  if (t === 'jump_expression' || t === 'control_transfer_statement') {
    const w = n.text.trim().split(/\s|@/)[0];
    return w === 'return' ? 'return' : w === 'break' ? 'break' : w === 'continue' ? 'continue' : w === 'throw' ? 'throw' : 'statement';
  }
  if (t === 'struct_specifier' || t === 'enum_specifier' || t === 'class_specifier') {
    if (!field(n, 'body')) return null; // just a type reference
  }
  if (t === 'field_declaration' && n.namedChildren.some((c) => c?.type === 'function_declarator')) return 'method';
  if (spec.id === 'kotlin' && t === 'class_declaration' && /^\s*(\w+\s+)*interface\b/.test(n.text)) k = 'interface';
  if (k === 'function' || k === 'method') {
    const inClass = ['class', 'interface', 'struct', 'enum'].includes(parentIR.kind);
    if (inClass) k = 'method';
    const nm = findName(n);
    if (k === 'method' && /^(__init__|constructor|initialize|__construct|init)$/.test(nm)) k = 'constructor';
    if (k === 'method' && ctx.classStack.length && nm === ctx.classStack[ctx.classStack.length - 1].name && ['java', 'cpp', 'csharp'].includes(spec.id)) k = 'constructor';
  }
  return k;
}

function visitChildren(ts: TSNode, parent: CNode, ctx: Ctx, stmt: boolean) {
  const kids = ts.namedChildren.filter((c): c is TSNode => !!c);
  for (let i = 0; i < kids.length; i++) {
    const c = kids[i];
    if (COMMENT_TYPES.has(c.type)) {
      if (stmt) {
        const txt = c.text.replace(/^(<!--|\/\/+|#+|\/\*+|--|%)\s?|(\*+\/|-->)$/g, '').trim();
        ctx.pending.push(txt);
        const cm = mk(ctx, parent, 'comment', undefined, c);
        cm.props.text = txt;
        if (ctx.spec.id === 'html') cm.props.html = true;
      }
      continue;
    }
    visitNode(c, parent, ctx, stmt);
  }
}

function visitInline(ts: TSNode | null, parent: CNode, ctx: Ctx) {
  if (!ts) return;
  const { spec } = ctx;
  if (spec.calls.includes(ts.type)) {
    visitNode(ts, parent, ctx, false);
    return;
  }
  if (spec.fnValueTypes?.includes(ts.type) || ts.type === 'lambda') return; // don't dive into callbacks
  for (const c of named(ts)) visitInline(c, parent, ctx);
}

function visitBody(b: TSNode | null, ir: CNode, ctx: Ctx) {
  if (!b) return;
  // comments placed between a header and its block belong to the block's first statement
  const lead: string[] = [];
  for (let p = b.previousSibling; p && COMMENT_TYPES.has(p.type); p = p.previousSibling) lead.unshift(p.text.replace(/^(\/\/+|#+|\/\*+|--|%)\s?|\*+\/$/g, '').trim());
  if (lead.length) ctx.pending.push(...lead);
  ir.ranges = ir.ranges || {};
  ir.ranges.body = toRange(b);
  if (ctx.spec.blocks.includes(b.type) || /block|body|statements|do_group|then|compound/.test(b.type)) visitChildren(b, ir, ctx, true);
  // a single statement without braces (`if (x) return 1;`) is a statement; only an arrow's `=> expr` is an expression
  else if (ctx.spec.fnValueTypes && !/statement|declaration/.test(b.type) && !ctx.spec.types[b.type]) visitInline(b, ir, ctx);
  else visitNode(b, ir, ctx, true);
}

function visitNode(n: TSNode, parent: CNode, ctx: Ctx, stmt: boolean, bodyOverride?: TSNode, rangeNode?: TSNode) {
  if (!n.isNamed) return;
  const { spec } = ctx;
  if (n.type === 'ERROR') { visitChildren(n, parent, ctx, stmt); return; }
  if (ctx.docNodes.has(n.id)) return;
  if (spec.wrappers.includes(n.type)) {
    const cands = named(n);
    const target = cands.find((c) => spec.types[c.type] || spec.calls.includes(c.type) || spec.assigns.includes(c.type) || spec.declVars.includes(c.type))
      ?? (cands.length === 1 ? cands[0] : null);
    if (target && !(spec.id === 'cpp' && /^(std::)?(cout|cin|cerr)/.test(n.text))) {
      if (cands.length === 1 || target === cands[cands.length - 1]) { visitNode(target, parent, ctx, stmt, bodyOverride, rangeNode ?? n); return; }
    }
  }
  const kind = classify(n, ctx, stmt, parent);
  if (!kind && spec.id === 'cpp' && n.type === 'declaration' && n.namedChildren.some((c) => c?.type === 'function_declarator')) return; // prototype
  if (!kind) {
    if (spec.blocks.includes(n.type)) { visitChildren(n, parent, ctx, true); return; }
    const R0 = rangeNode ?? n;
    const cm = stmt && !spec.calls.length ? R0.text.match(/^([A-Za-z_][\w.]*)\s*\(([\s\S]*)\)\s*;?$/) : null;
    if (cm) {
      const dir = ioDirection(cm[1]);
      const c = mk(ctx, parent, dir ? 'io' : 'call', cm[1], R0);
      c.props.callee = cm[1]; c.props.args = cm[2]; c.props.text = firstLine(R0.text, 120);
      if (dir) c.props.direction = dir;
      ctx.calls.push({ from: ctx.fnStack.length ? ctx.fnStack[ctx.fnStack.length - 1].id : '__file__', callee: cm[1] });
      attachComments(c, ctx);
      return;
    }
    if (stmt && !/^(else_clause|elif_clause|else|elsif|block|comment|decorator|annotation|marker_annotation|modifiers|php_tag|text|access_specifier|package_identifier|program)$/.test(n.type)) {
      const s = mk(ctx, parent, 'statement', undefined, rangeNode ?? n);
      s.props.text = firstLine((rangeNode ?? n).text);
      attachComments(s, ctx);
      visitInline(n, s, ctx);
      return;
    }
    visitChildren(n, parent, ctx, false);
    return;
  }
  build(kind, n, parent, ctx, stmt, bodyOverride, rangeNode);
}

function attachComments(ir: CNode, ctx: Ctx) {
  if (ctx.pending.length) { ir.comments = ctx.pending.slice(); ctx.pending.length = 0; }
}

function pushScope(ctx: Ctx, name: string) { ctx.scopes.push({ name, declared: new Set() }); }
function popScope(ctx: Ctx) { ctx.scopes.pop(); }

function build(kind: Kind, n: TSNode, parent: CNode, ctx: Ctx, stmt: boolean, bodyOverride?: TSNode, rangeNode?: TSNode) {
  const { spec } = ctx;
  const R = rangeNode ?? n;
  const scope = ctx.scopes[ctx.scopes.length - 1];
  switch (kind) {
    case 'import': {
      const ir = mk(ctx, parent, 'import', undefined, R);
      const mod = n.type === 'import_from_statement' ? (field(n, 'module_name')?.text || cleanImport(n.text)) : (field(n, 'source')?.text.replace(/['"]/g, '') || field(n, 'path')?.text.replace(/[<>"]/g, '') || cleanImport(n.text));
      ir.props.module = mod;
      ir.name = mod;
      if (n.type === 'import_from_statement') ir.props.names = n.childrenForFieldName('name').filter((c): c is TSNode => !!c).map((c) => c.text);
      attachComments(ir, ctx);
      return;
    }
    case 'module': {
      const name = findName(n) || cleanImport(n.text).split(/\s/)[0];
      const ir = mk(ctx, parent, 'module', name, R);
      attachComments(ir, ctx);
      const b = bodyOf(n, spec);
      if (b) { pushScope(ctx, name); visitBody(b, ir, ctx); popScope(ctx); }
      return;
    }
    case 'class': case 'interface': case 'struct': case 'enum': {
      let name = findName(n);
      if (n.type === 'impl_item') { const ty = field(n, 'type'); const tr = field(n, 'trait'); name = 'impl ' + (tr ? tr.text + ' for ' : '') + (ty?.text || name); }
      const ir = mk(ctx, parent, kind, name, R);
      const nn = nameNode(n);
      if (nn) ir.ranges!.name = toRange(nn);
      const bases: string[] = [];
      for (const c of n.namedChildren) {
        if (c && (spec.bases.includes(c.type) || (spec.id === 'python' && same(c, field(n, 'superclasses'))))) {
          if (spec.id === 'python' && !same(c, field(n, 'superclasses'))) continue;
          const ids = new Set<string>();
          const collect = (x: TSNode) => { if (/^(identifier|type_identifier|constant|name|user_type|qualified_name|scoped_type_identifier|attribute)$/.test(x.type)) { ids.add(x.text); return; } for (const y of named(x)) collect(y); };
          collect(c);
          bases.push(...ids);
        }
      }
      if (spec.id === 'python') {
        const sc = field(n, 'superclasses');
        if (sc) for (const c of named(sc)) if (/identifier|attribute/.test(c.type)) bases.includes(c.text) || bases.push(c.text);
      }
      if (bases.length) ir.props.bases = [...new Set(bases)].filter((b) => b !== 'object');
      attachComments(ir, ctx);
      const b = bodyOverride || bodyOf(n, spec);
      ctx.classStack.push(ir);
      pushScope(ctx, name);
      if (b) {
        captureDoc(b, ir, ctx);
        visitBody(b, ir, ctx);
      }
      if (spec.id === 'kotlin') kotlinPrimaryCtor(n, ir);
      if (n.type === 'enum_specifier' || n.type === 'enum_declaration' || n.type === 'enum_item') {
        ir.props.names = (b ? named(b) : []).map((c) => findName(c) || c.text).filter(Boolean).slice(0, 50);
      }
      popScope(ctx);
      ctx.classStack.pop();
      return;
    }
    case 'function': case 'method': case 'constructor': {
      let fnNode = n;
      let name = findName(n);
      if (spec.declVars.includes(n.type)) { // const f = () => {}
        const { nameN, valueN } = varParts(n);
        name = nameN?.text || name;
        fnNode = valueN || n;
      }
      const fn = buildFn(kind, n, fnNode, name, parent, ctx, R, bodyOverride);
      const deleg = spec.id === 'kotlin' ? named(n).find((c) => c.type === 'constructor_delegation_call') : null;
      if (deleg && /^super\b/.test(deleg.text)) {
        fn.children.unshift({ id: fn.id + '/super', kind: 'call', name: 'super', props: { callee: 'super', args: argsOf(deleg), text: deleg.text }, children: [], origin: 'code', file: ctx.file });
      }
      return;
    }
    case 'field': {
      const parts = varParts(n);
      const { nameN, typeNode } = parts;
      // C# auto-properties: `{ get; set; }` is an accessor list, not an initial value
      const valueN = parts.valueN && /accessor_list|arrow_expression_clause/.test(parts.valueN.type) ? null : parts.valueN;
      const name = (nameN ? nameN.text : findName(n)).replace(/^\$/, '');
      const ir = mk(ctx, parent, 'field', name, R);
      if (nameN) ir.ranges!.name = toRange(nameN);
      ir.props.dataType = typeNode?.text.replace(/^:\s*/, '') || inferType(valueN);
      if (!typeNode && ir.props.dataType) ir.props.typeInferred = true;
      if (typeNode) ir.ranges!.type = toRange(typeNode);
      if (valueN) { ir.props.value = valueN.text; ir.ranges!.value = toRange(valueN); }
      ir.props.isStatic = /\bstatic\b/.test(n.text.split('\n')[0]);
      ir.props.isConst = /\b(final|const|readonly|val)\b/.test(n.text.split('\n')[0]);
      attachComments(ir, ctx);
      return;
    }
    case 'variable': case 'constant': case 'assign': {
      const { nameN, valueN, typeNode, op } = varParts(n);
      let name = nameN ? nameN.text : findName(n);
      const ir = mk(ctx, parent, kind, name, R);
      if (nameN) ir.ranges!.name = toRange(nameN);
      if (valueN) { ir.props.value = spec.id === 'cpp' && valueN.type === 'argument_list' && typeNode ? `${typeNode.text}${valueN.text}` : valueN.text; /* C++ `Counter c(0)` constructs a Counter */ ir.ranges!.value = toRange(valueN); }
      ir.props.op = op;
      ir.props.dataType = typeNode?.text.replace(/^:\s*/, '') || inferType(valueN);
      if (!typeNode && ir.props.dataType) ir.props.typeInferred = true;
      if (typeNode) ir.ranges!.type = toRange(typeNode);
      ir.props.writes = [name.replace(/^(self|this)(\.|->)|^@/, '')];
      ir.props.reads = valueN ? [...identifiersIn(valueN)] : [];
      if (op !== '=' && op !== ':=' && op !== '<-') ir.props.reads.push(name);
      if (kind === 'constant' || (spec.id === 'kotlin' && /^\s*(\w+\s+)*val\b/.test(n.text))) ir.props.isConst = true;
      if (kind !== 'assign') scope.declared.add(name);
      else ir.props.text = firstLine(R.text).replace(/;\s*$/, '');
      if (/^(self|this)(\.|->)|^@/.test(name) && ctx.classStack.length) {
        const cls = ctx.classStack[ctx.classStack.length - 1];
        const f = name.replace(/^(self|this)(\.|->)|^@/, '');
        cls.props.names = cls.props.names || [];
        if (!cls.props.names.includes(f)) cls.props.names.push(f);
      }
      attachComments(ir, ctx);
      visitInline(valueN, ir, ctx);
      return;
    }
    case 'if': {
      if (ctx.separateElse) { buildIfGeneric(n, parent, ctx, R); return; }
      buildIf(n, parent, ctx, R);
      return;
    }
    case 'elif': case 'else': { // languages with separate clause nodes (php, ruby, bash)
      const ir = mk(ctx, parent, kind, undefined, R);
      const c = stripParens(field(n, 'condition'));
      if (c && kind === 'elif') { ir.props.condition = c.text; ir.ranges!.cond = toRange(c); }
      for (const ch of n.namedChildren) if (ch && !same(ch, field(n, 'condition'))) {
        if (spec.blocks.includes(ch.type) || /then|block|body|compound/.test(ch.type)) visitBody(ch, ir, ctx);
        else visitNode(ch, ir, ctx, true);
      }
      return;
    }
    case 'for': {
      const ir = mk(ctx, parent, 'for', undefined, R);
      attachComments(ir, ctx);
      const body = bodyOverride || bodyOf(n, spec) || field(n, 'block');
      const hdrEnd = body ? body.startIndex : n.endIndex;
      let header = n.text.slice(0, hdrEnd - n.startIndex).replace(/^\s*(for|foreach)\s*/, '').replace(/[:{]\s*$|\bdo\s*$/, '').trim();
      if (header.startsWith('(') && header.endsWith(')')) header = header.slice(1, -1).trim();
      ir.props.header = header;
      const kwLen = (n.text.match(/^\s*(for|foreach)\s*\(?\s*/)?.[0].length) || 0;
      const hs = n.startIndex + kwLen;
      let he = hdrEnd;
      const raw = n.text.slice(0, hdrEnd - n.startIndex);
      // the closing parenthesis is the header's own only when it was opened right after `for` (not `range(10)`)
      const paren = /^\s*(for|foreach)\s*\(/.test(n.text);
      const trail = raw.match(paren ? /\s*\)?\s*[:{]?\s*(do)?\s*$/ : /\s*[:{]?\s*(do)?\s*$/)?.[0].length || 0;
      he = hdrEnd - trail;
      ir.ranges!.header = { start: { row: n.startPosition.row, col: n.startPosition.column + kwLen, index: hs }, end: { row: n.startPosition.row, col: n.startPosition.column + (he - n.startIndex), index: he } };
      let left = field(n, 'left') || field(n, 'pattern') || field(n, 'item') || field(n, 'variable') || (n.type === 'enhanced_for_statement' ? field(n, 'name') : null) || (n.type === 'for_range_loop' ? field(n, 'declarator') : null);
      let right = field(n, 'right') || (n.type !== 'for_statement' || spec.id === 'python' ? field(n, 'value') : null) || field(n, 'collection');
      if (spec.id === 'kotlin') {
        const kids = named(n);
        const vd = kids.find((c) => c.type === 'variable_declaration');
        if (vd) { left = vd; right = kids[kids.indexOf(vd) + 1] && kids[kids.indexOf(vd) + 1].type !== 'control_structure_body' ? kids[kids.indexOf(vd) + 1] : null; }
      }
      if (left) ir.props.iterVar = left.text;
      if (right) ir.props.iterable = right.text;
      const m = header.match(/^(?:let |var |int |auto |long |size_t |var\s+)?(\w+)\s*:?=\s*([^;]+);\s*\1\s*(<=?|>=?|!=)\s*([^;]+);\s*(.+)$/);
      if (m) {
        ir.props.iterVar = m[1]; ir.props.rangeStart = m[2].trim();
        ir.props.rangeEnd = m[3] === '<=' ? `${m[4].trim()} + 1` : m[4].trim();
        const st = m[5].trim();
        ir.props.rangeStep = /\+\+|\+= *1$/.test(st) ? '1' : /--/.test(st) ? '-1' : (st.match(/\+=\s*(\S+)/)?.[1] || '1');
      }
      const rm = ir.props.iterable?.match(/^range\(([^,()]+)(?:,\s*([^,()]+))?(?:,\s*([^,()]+))?\)$/);
      if (rm) { ir.props.rangeStart = rm[2] ? rm[1] : '0'; ir.props.rangeEnd = rm[2] || rm[1]; ir.props.rangeStep = rm[3] || '1'; }
      // kotlin ranges: a..b (inclusive), a until b / a..<b (exclusive), optional "step k"; a downTo b
      const km = ir.props.iterable?.match(/^(.+?)\s*(\.\.<|\.\.|\buntil\b|\bdownTo\b)\s*(.+?)(?:\s+step\s+(\S+))?$/);
      if (km && spec.id === 'kotlin') {
        const inc = km[2] === '..' || km[2] === 'downTo';
        const down = km[2] === 'downTo';
        ir.props.rangeStart = km[1].trim();
        ir.props.rangeEnd = inc ? (down ? `${km[3].trim()} - 1` : `${km[3].trim()} + 1`) : km[3].trim();
        ir.props.rangeStep = (down ? '-' : '') + (km[4] || '1');
        if (/^\d+$/.test(km[3].trim()) && inc) ir.props.rangeEnd = String(Number(km[3]) + (down ? -1 : 1));
      }
      ir.props.reads = right ? [...identifiersIn(right)] : [];
      if (ir.props.iterVar) { ir.props.writes = [ir.props.iterVar]; scope.declared.add(ir.props.iterVar); }
      visitInline(right, ir, ctx);
      visitBody(body, ir, ctx);
      return;
    }
    case 'while': {
      const ir = mk(ctx, parent, 'while', undefined, R);
      attachComments(ir, ctx);
      const c = stripParens(field(n, 'condition') || (spec.id === 'kotlin' ? named(n).find((x) => !spec.blocks.includes(x.type)) || null : null));
      if (c) { ir.props.condition = c.text; ir.ranges!.cond = toRange(c); ir.props.reads = [...identifiersIn(c)]; visitInline(c, ir, ctx); }
      else ir.props.condition = n.type === 'loop_expression' ? 'true' : '';
      if (n.type === 'do_statement' || n.type === 'repeat_while_statement' || n.type === 'do_while_statement') ir.props.header = 'do-while';
      visitBody(bodyOverride || bodyOf(n, spec), ir, ctx);
      return;
    }
    case 'switch': {
      const ir = mk(ctx, parent, 'switch', undefined, R);
      const v = stripParens(field(n, 'value') || field(n, 'condition') || field(n, 'subject') || named(n).find((c) => c.type === 'when_subject') || null);
      if (v) { ir.props.condition = v.text; ir.ranges!.cond = toRange(v); }
      attachComments(ir, ctx);
      const b = bodyOf(n, spec);
      if (b) visitBody(b, ir, ctx);
      else for (const c of named(n)) if (!same(c, v)) visitNode(c, ir, ctx, true);
      return;
    }
    case 'case': {
      const ir = mk(ctx, parent, 'case', undefined, R);
      const v = field(n, 'value') || field(n, 'pattern') || field(n, 'label') || named(n).find((c) => c.type === 'when_condition') || null;
      ir.props.condition = v ? v.text : (/default|^\s*else\b/.test(n.text.slice(0, 12)) ? 'default' : firstLine(n.text, 40));
      if (v) ir.ranges!.cond = toRange(v);
      for (const c of named(n)) if (!same(c, v) && !/switch_label|case_pattern/.test(c.type)) {
        if (spec.blocks.includes(c.type) || /block/.test(c.type)) visitBody(c, ir, ctx); else visitNode(c, ir, ctx, true);
      }
      return;
    }
    case 'try': {
      const ir = mk(ctx, parent, 'try', undefined, R);
      attachComments(ir, ctx);
      const b = field(n, 'body') || n.namedChildren.find((c) => !!c && spec.blocks.includes(c.type)) || null;
      visitBody(b, ir, ctx);
      for (const c of named(n)) if (!same(c, b)) visitNode(c, ir, ctx, true);
      return;
    }
    case 'catch': {
      const ir = mk(ctx, parent, 'catch', undefined, R);
      const p = field(n, 'parameter') || n.namedChildren.find((c) => !!c && /catch_formal_parameter|catch_declaration|as_pattern|catch_pattern|exceptions|parameter/.test(c.type)) || null;
      if (p) {
        const typeN = field(p, 'type') || p.namedChildren.find((c) => !!c && /catch_type|type|identifier/.test(c.type));
        const alias = field(p, 'name') || field(p, 'alias');
        ir.props.exception = (p.type === 'identifier' ? '' : typeN?.text.replace(/\s+as\s+.*/, '')) || undefined;
        ir.props.alias = alias?.text.replace(/^as\s+/, '') || (p.type === 'identifier' ? p.text : undefined);
        if (p.type === 'as_pattern') { ir.props.exception = named(p)[0]?.text; ir.props.alias = named(p)[1]?.text; }
      } else if (spec.id === 'python') {
        const first = named(n)[0];
        if (first && first.type !== 'block') ir.props.exception = first.text;
      }
      const b = field(n, 'body') || n.namedChildren.find((c) => !!c && (spec.blocks.includes(c.type) || /block|statements/.test(c.type))) || null;
      visitBody(b, ir, ctx);
      return;
    }
    case 'finally': {
      const ir = mk(ctx, parent, 'finally', undefined, R);
      const b = field(n, 'body') || n.namedChildren.find((c) => !!c && (spec.blocks.includes(c.type) || /block|statements/.test(c.type))) || null;
      visitBody(b, ir, ctx);
      return;
    }
    case 'return': case 'throw': {
      const ir = mk(ctx, parent, kind, undefined, R);
      const v = named(n)[0] || null;
      const text = (rangeNode ?? n).text.replace(/^\s*(return|raise|throw)\b\s*/, '').replace(/;\s*$/, '');
      ir.props.value = text;
      if (v) { ir.ranges!.value = toRange(v); ir.props.reads = [...identifiersIn(v)]; }
      attachComments(ir, ctx);
      visitInline(v, ir, ctx);
      return;
    }
    case 'break': case 'continue': {
      const ir = mk(ctx, parent, kind, undefined, R);
      attachComments(ir, ctx);
      return;
    }
    case 'call': case 'io': {
      const callee = calleeOf(n, spec);
      const ir = mk(ctx, parent, kind, callee.split(/\(|\n/)[0].slice(0, 60), R);
      ir.props.callee = callee;
      ir.props.args = argsOf(n);
      ir.props.text = firstLine((rangeNode ?? n).text, 120);
      if (!stmt) ir.props.inline = true;
      if (kind === 'io') {
        const cppIn = /^(std::)?cin\s*>>/.test(n.text);
        const dir = spec.id === 'cpp' && /^(std::)?(cout|cin|cerr)/.test(n.text) ? (cppIn ? 'in' : 'out') : (ioDirection(callee) || 'out');
        ir.props.direction = dir;
        if (spec.id === 'cpp' && /^(std::)?(cout|cin)/.test(n.text)) { ir.props.callee = cppIn ? 'cin' : 'cout'; ir.name = ir.props.callee; ir.props.args = cppStreamArgs(n.text, cppIn); }
        if (n.type === 'echo_statement') { ir.props.callee = 'echo'; ir.name = 'echo'; ir.props.args = n.text.replace(/^echo\s*/, '').replace(/;$/, ''); }
        if (dir === 'out') {
          const c = ir.props.callee || '';
          const endsLine = spec.id === 'cpp' ? (c === 'cout' ? /<<\s*(?:std::)?endl\s*;?\s*$|<<\s*(?:"\\n"|'\\n')\s*;?\s*$/.test(n.text.trim()) : !/^(std::)?printf$/.test(c))
            : spec.id === 'java' ? !/^System\.(out|err)\.(print|printf|format)$/.test(c)
            : spec.id === 'csharp' ? !/^Console(\.Error)?\.Write$/.test(c)
            : spec.id === 'kotlin' ? c !== 'print' : true;
          if (!endsLine) ir.props.newline = false;
        }
      }
      const fnId = ctx.fnStack.length ? ctx.fnStack[ctx.fnStack.length - 1].id : `__file__`;
      ctx.calls.push({ from: fnId, callee });
      const a = field(n, 'arguments') || n.namedChildren.find((c) => !!c && /argument|call_suffix|value_arguments/.test(c.type)) || null;
      ir.props.reads = a ? [...identifiersIn(a)] : [];
      if (a) visitInline(a, ir, ctx);
      else if (spec.id === 'cpp') for (const c of named(n)) visitInline(c, ir, ctx);
      // receiver chains: a.b().c()
      const fn = field(n, 'function') || field(n, 'object') || field(n, 'receiver');
      if (fn) visitInline(fn, ir, ctx);
      return;
    }
    case 'element': {
      const st = n.namedChildren.find((c) => !!c && /start_tag|self_closing_tag/.test(c.type));
      const tag = st ? (st.namedChildren.find((c) => !!c && c.type === 'tag_name')?.text || 'element') : n.type.replace('_element', '');
      const idA = st?.text.match(/\bid=["']?([^"'\s>]+)/)?.[1];
      const clsA = st?.text.match(/\bclass=["']([^"']+)/)?.[1];
      const ir = mk(ctx, parent, 'element', tag + (idA ? '#' + idA : '') + (clsA ? '.' + clsA.split(/\s+/).join('.') : ''), R);
      ir.props.tag = tag;
      const attrs = st ? st.namedChildren.filter((c) => !!c && c.type === 'attribute').map((c) => c!.text).join(' ') : '';
      if (attrs) ir.props.attrs = attrs;
      const raw = n.namedChildren.find((c) => !!c && c.type === 'raw_text');
      if (raw) {
        // <script> / <style>: the code, and its first line as a hint on the topic
        ir.props.content = raw.text;
        const first = raw.text.split('\n').map((l) => l.trim()).find(Boolean);
        if (first) ir.props.text = firstLine(first, 50);
        // CSS and JavaScript written in the page are read with their own parsers (see embedCode)
        const lang = embeddedLang(tag, attrs);
        if (lang) { const r = toRange(raw); ir.props.embed = { lang, start: r.start, end: r.end }; }
      }
      // the element's own text, in order, with entities decoded and inline elements (<em>, <a>…) read as text
      const txt = htmlText(n).replace(/\s+/g, ' ').trim();
      if (txt) ir.props.text = firstLine(txt, 60);
      const st0 = n.namedChildren.find((c) => !!c && /start_tag|self_closing_tag/.test(c.type));
      const et0 = n.namedChildren.find((c) => !!c && c.type === 'end_tag');
      if (!raw && st0 && et0 && !named(n).some((c) => /element/.test(c.type))) {
        const inner = n.text.slice(st0.endIndex - n.startIndex, et0.startIndex - n.startIndex).trim();
        if (inner) ir.props.content = inner; // the source text, entities included, so nothing is lost when it is edited
      }
      for (const c of n.namedChildren) {
        if (!c) continue;
        if (/element/.test(c.type)) visitNode(c, ir, ctx, true);
        else if (c.type === 'comment') { const cm = mk(ctx, ir, 'comment', undefined, c); cm.props.text = c.text.replace(/^<!--\s?|\s?-->$/g, '').trim(); cm.props.html = true; }
      }
      return;
    }
    case 'rule': {
      const sel = n.namedChildren.find((c) => !!c && /selectors|keyframes_name|feature_query|query/.test(c.type));
      const prelude = n.type === 'rule_set' ? (sel?.text || '') : (n.text.slice(0, (n.namedChildren.find((c) => !!c && /block|keyframe_block_list/.test(c.type))?.startIndex ?? n.endIndex) - n.startIndex).trim());
      const ir = mk(ctx, parent, 'rule', firstLine(prelude, 60), R);
      ir.props.selector = prelude;
      const b = n.namedChildren.find((c) => !!c && /block|keyframe_block_list/.test(c.type));
      if (b) visitBody(b, ir, ctx);
      return;
    }
    case 'statement': default: {
      const ir = mk(ctx, parent, 'statement', undefined, R);
      ir.props.text = firstLine((rangeNode ?? n).text);
      attachComments(ir, ctx);
      visitInline(n, ir, ctx);
      return;
    }
  }
}

function captureDoc(body: TSNode, ir: CNode, ctx: Ctx) {
  if (ctx.spec.id !== 'python') return;
  const first = named(body)[0];
  if (first && first.type === 'expression_statement' && named(first)[0]?.type === 'string') {
    ir.doc = named(first)[0].text.replace(/^[rubf]*("""|'''|"|')|("""|'''|"|')$/g, '').trim();
    ctx.docNodes.add(first.id);
  }
}

function buildFn(kind: Kind, n: TSNode, fnNode: TSNode, name: string, parent: CNode, ctx: Ctx, R: TSNode, bodyOverride?: TSNode): CNode {
  const { spec } = ctx;
  const ir = mk(ctx, parent, kind, name, R);
  const nn = spec.declVars.includes(n.type) ? varParts(n).nameN : nameNode(n);
  if (nn) ir.ranges!.name = toRange(nn);
  const { list, node: pn } = paramsOf(fnNode, spec);
  ir.props.params = list;
  if (pn) ir.ranges!.params = toRange(pn);
  const rt = field(fnNode, 'return_type') || field(fnNode, 'result') || (['java', 'cpp', 'csharp'].includes(spec.id) ? field(n, 'type') : null);
  if (rt) { ir.props.returnType = rt.text.replace(/^(:|->)\s*/, ''); ir.ranges!.returnType = toRange(rt); }
  if (spec.id === 'kotlin' && !rt) {
    const kids = named(fnNode);
    const pi = kids.findIndex((c) => c.type === 'function_value_parameters');
    const t = pi >= 0 ? kids.slice(pi + 1).find((c) => /^(user_type|nullable_type)$/.test(c.type)) : null;
    if (t) { ir.props.returnType = t.text; ir.ranges!.returnType = toRange(t); }
  }
  ir.props.isStatic = /\bstatic\b/.test(n.text.split('\n')[0]);
  if (/\babstract\b|=\s*0\s*;\s*$/.test(n.text.split("\n")[0])) ir.props.isAbstract = true;
  if (spec.id === 'javascript') {
    const kw = n.children.find((c) => !!c && !c.isNamed && (c.type === 'get' || c.type === 'set'));
    if (kw) ir.props.accessor = kw.type as 'get' | 'set';
    if (/^\s*(export\s+)?(static\s+)?async\b/.test(n.text) || /^\s*async\b/.test(fnNode.text)) ir.props.isAsync = true;
  }
  attachComments(ir, ctx);
  const body = bodyOverride || bodyOf(fnNode, spec);
  ctx.fnStack.push(ir);
  pushScope(ctx, name);
  for (const p of list) ctx.scopes[ctx.scopes.length - 1].declared.add(p.name);
  if (body) {
    captureDoc(body, ir, ctx);
    const exprBody = (spec.id === 'kotlin' && body.type === 'function_body' && /^\s*=/.test(body.text)) // fun f() = expr
      || body.type === 'arrow_expression_clause'                                                          // C#: int F() => expr;
      || (spec.id === 'javascript' && fnNode.type === 'arrow_function' && body.type !== 'statement_block'); // (x) => expr
    if (exprBody) {
      // expression body  →  return expr
      const e = body.type === 'arrow_expression_clause' || body.type === 'function_body' ? named(body)[0] : body;
      if (e) {
        const ret = mk(ctx, ir, 'return', undefined, e);
        ret.props.value = e.text; ret.ranges!.value = toRange(e); ret.props.reads = [...identifiersIn(e)];
        visitInline(e, ret, ctx);
      }
    } else visitBody(body, ir, ctx);
    ir.ranges!.body = toRange(body);
  }
  if (spec.id === 'cpp') {
    // C++ member initialiser list `Counter(int s) : value(s), n(0) {}` → this.value = s; this.n = 0 (map only, kept in the code)
    const fil = named(fnNode).find((c) => c.type === 'field_initializer_list');
    if (fil) {
      const inits: CNode[] = [];
      for (const fi of named(fil).filter((c) => c.type === 'field_initializer')) {
        const fname = named(fi).find((c) => /identifier/.test(c.type))?.text;
        const args = named(fi).find((c) => c.type === 'argument_list' || c.type === 'initializer_list');
        if (!fname || !args) continue;
        const v = args.text.replace(/^[({]\s*|\s*[)}]$/g, '');
        const as = mk(ctx, ir, 'assign', `this.${fname}`, fi);
        as.props.value = v; as.props.op = '=';
        ir.children.pop();
        inits.push(as);
      }
      ir.children.unshift(...inits);
    }
  }
  popScope(ctx);
  ctx.fnStack.pop();
  return ir;
}

/** Kotlin `class P(val x: Int, var y: Int = 0)` → fields + a constructor that assigns them. */
function kotlinPrimaryCtor(n: TSNode, cls: CNode) {
  const pc = named(n).find((c) => c.type === 'primary_constructor');
  if (!pc) return;
  const params = named(pc).filter((c) => c.type === 'class_parameter');
  if (!params.length) return;
  const fields: CNode[] = [];
  const ps: Param[] = [];
  const assigns: CNode[] = [];
  for (const p of params) {
    const name = named(p).find((c) => c.type === 'simple_identifier')?.text || 'p';
    const type = named(p).find((c) => /^(user_type|nullable_type)$/.test(c.type))?.text;
    const kids = named(p);
    const last = kids[kids.length - 1];
    const def = last && !/simple_identifier|user_type|nullable_type|binding_pattern_kind|modifiers/.test(last.type) ? last.text : undefined;
    ps.push({ name, type, default: def });
    if (named(p).some((c) => c.type === 'binding_pattern_kind')) {
      fields.push({ id: `${cls.id}/field:${name}`, kind: 'field', name, props: { dataType: type, isConst: /^\s*(\w+\s+)*val\b/.test(p.text) }, children: [], origin: 'code', file: cls.file, ranges: { node: toRange(p), name: toRange(named(p).find((c) => c.type === 'simple_identifier') || p) } });
      assigns.push({ id: `${cls.id}/ctor/assign:${name}`, kind: 'assign', name: `this.${name}`, props: { value: name, op: '=' }, children: [], origin: 'code', file: cls.file });
    }
  }
  const ctor: CNode = { id: `${cls.id}/constructor`, kind: 'constructor', props: { params: ps }, children: assigns, origin: 'code', file: cls.file, ranges: { node: toRange(pc), params: toRange(pc) } };
  cls.children.unshift(...fields, ...(cls.children.some((c) => c.kind === 'constructor') ? [] : [ctor]));
}

function isIf(ctx: Ctx, n: TSNode | null) { return !!n && ctx.ifTypes.has(n.type); }

function condOf(n: TSNode, ctx: Ctx): TSNode | null {
  const c = field(n, 'condition');
  if (c) return stripParens(c);
  const kids = named(n);
  return kids.find((k) => !ctx.spec.blocks.includes(k.type) && !/block|body|else/.test(k.type)) || null;
}

function consOf(n: TSNode, ctx: Ctx): TSNode | null {
  return field(n, 'consequence') || field(n, 'body') || named(n).find((k) => ctx.spec.blocks.includes(k.type) || /block|body|statements/.test(k.type)) || null;
}

function buildIf(n: TSNode, parent: CNode, ctx: Ctx, R: TSNode) {
  const ir = mk(ctx, parent, 'if', undefined, R);
  attachComments(ir, ctx);
  const c = condOf(n, ctx);
  if (c) { ir.props.condition = c.text; ir.ranges!.cond = toRange(c); ir.props.reads = [...identifiersIn(c)]; visitInline(c, ir, ctx); }
  const cons = consOf(n, ctx);
  visitBody(cons, ir, ctx);
  let alts = n.childrenForFieldName('alternative').filter((x): x is TSNode => !!x);
  if (!alts.length && !field(n, 'consequence')) {
    const kids = named(n);
    const idx = cons ? kids.findIndex((k) => same(k, cons)) : -1;
    alts = kids.slice(idx + 1).filter((k) => !same(k, c));
  }
  for (const a of alts) addAlternative(a, ir, ctx);
}

function elseTokenBefore(n: TSNode): TSNode {
  const prev = n.previousSibling;
  return prev && !prev.isNamed && prev.type === 'else' ? prev : n;
}

function addAlternative(alt: TSNode, top: CNode, ctx: Ctx) {
  if (alt.type === 'elif_clause') {
    const ir = mk(ctx, top, 'elif', undefined, alt);
    const c = stripParens(field(alt, 'condition'));
    if (c) { ir.props.condition = c.text; ir.ranges!.cond = toRange(c); ir.props.reads = [...identifiersIn(c)]; visitInline(c, ir, ctx); }
    visitBody(field(alt, 'consequence'), ir, ctx);
    return;
  }
  if (isIf(ctx, alt)) { elifFromIf(alt, elseTokenBefore(alt), top, ctx); return; }
  const inner = named(alt);
  if ((alt.type === 'else_clause' || /control_structure_body|else/.test(alt.type)) && inner.length === 1 && isIf(ctx, inner[0])) {
    elifFromIf(inner[0], alt, top, ctx);
    return;
  }
  if (inner.length === 1 && ['block', 'statement_block', 'compound_statement'].includes(inner[0].type) && inner[0].namedChildren.length === 1 && isIf(ctx, named(inner[0])[0] || null) && false) return;
  const start = alt.type === 'else_clause' ? alt : elseTokenBefore(alt);
  const ir = mk(ctx, top, 'else', undefined, start);
  ir.ranges!.node = rangeFromTo(start, alt);
  const b = field(alt, 'body') || (inner.length === 1 && (ctx.spec.blocks.includes(inner[0].type) || /block|statements/.test(inner[0].type)) ? inner[0] : null);
  if (b) visitBody(b, ir, ctx);
  else if (ctx.spec.blocks.includes(alt.type) || /block|body|statements/.test(alt.type)) visitBody(alt, ir, ctx);
  else for (const x of inner) visitNode(x, ir, ctx, true);
}

function elifFromIf(ifn: TSNode, startNode: TSNode, top: CNode, ctx: Ctx) {
  const cons = consOf(ifn, ctx);
  const ir = mk(ctx, top, 'elif', undefined, startNode);
  ir.ranges!.node = rangeFromTo(startNode, cons || ifn);
  const c = condOf(ifn, ctx);
  if (c) { ir.props.condition = c.text; ir.ranges!.cond = toRange(c); ir.props.reads = [...identifiersIn(c)]; visitInline(c, ir, ctx); }
  visitBody(cons, ir, ctx);
  let alts = ifn.childrenForFieldName('alternative').filter((x): x is TSNode => !!x);
  if (!alts.length && !field(ifn, 'consequence')) {
    const kids = named(ifn);
    const idx = cons ? kids.findIndex((k) => same(k, cons)) : -1;
    alts = kids.slice(idx + 1).filter((k) => !same(k, c));
  }
  for (const a of alts) addAlternative(a, top, ctx);
}

/** php/ruby/bash: elif/else are typed children of the if node */
function buildIfGeneric(n: TSNode, parent: CNode, ctx: Ctx, R: TSNode) {
  const ir = mk(ctx, parent, 'if', undefined, R);
  attachComments(ir, ctx);
  const cRaw = field(n, 'condition');
  const c = stripParens(cRaw);
  if (c) { ir.props.condition = c.text.replace(/;\s*$/, ''); ir.ranges!.cond = toRange(c); ir.props.reads = [...identifiersIn(c)]; }
  for (const ch of n.namedChildren) {
    if (!ch || same(ch, cRaw) || COMMENT_TYPES.has(ch.type)) continue;
    const k = ctx.spec.types[ch.type];
    if (k === 'elif' || k === 'else') visitNode(ch, ir, ctx, true);
    else if (ctx.spec.blocks.includes(ch.type) || /then|block|body|compound|do_group/.test(ch.type)) visitBody(ch, ir, ctx);
    else {
      if (cRaw && ch.startIndex < cRaw.endIndex) continue;
      visitNode(ch, ir, ctx, true);
    }
  }
  if (n.type === 'unless' && ir.props.condition) ir.props.condition = `not (${ir.props.condition})`;
}

function collectDiagnostics(tree: Tree, max = 50): Diagnostic[] {
  const out: Diagnostic[] = [];
  const rec = (n: TSNode) => {
    if (out.length >= max) return;
    if (n.type === 'ERROR' || n.isMissing) {
      const missing = n.isMissing;
      out.push({
        severity: 'error',
        message: missing ? `Missing "${n.type}"` : `Syntax error near "${firstLine(n.text, 30)}"`,
        line: n.startPosition.row, col: n.startPosition.column, endLine: n.endPosition.row, endCol: n.endPosition.column,
        hint: missing ? `Insert "${n.type}" here` : 'Check brackets, colons, quotes and indentation on this line',
      });
      if (!missing) return;
    }
    if (!n.hasError && !n.isMissing) return;
    for (const c of n.children) if (c) rec(c);
  };
  if (tree.rootNode.hasError) rec(tree.rootNode);
  return out;
}

/** `cout << a << " " << b` → "a, b" (printed with spaces); `cout << "n=" << n` → one concatenation, so no space is added. */
const ENTITIES: Record<string, string> = dict({
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', trade: '™', euro: '€', pound: '£', yen: '¥', cent: '¢',
  hellip: '…', mdash: '—', ndash: '–', laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', deg: '°', times: '×', divide: '÷',
  middot: '·', bull: '•', larr: '←', rarr: '→', uarr: '↑', darr: '↓', hearts: '♥', check: '✓', sect: '§', para: '¶', plusmn: '±', frac12: '½',
  aacute: 'á', agrave: 'à', acirc: 'â', auml: 'ä', atilde: 'ã', aring: 'å', aelig: 'æ', ccedil: 'ç', eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë',
  iacute: 'í', igrave: 'ì', icirc: 'î', iuml: 'ï', ntilde: 'ñ', oacute: 'ó', ograve: 'ò', ocirc: 'ô', ouml: 'ö', otilde: 'õ', oslash: 'ø',
  uacute: 'ú', ugrave: 'ù', ucirc: 'û', uuml: 'ü', yacute: 'ý', szlig: 'ß', Eacute: 'É', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', Ccedil: 'Ç', Ntilde: 'Ñ',
});
const INLINE_TAGS = /^(a|abbr|b|bdi|bdo|cite|code|data|dfn|em|i|kbd|mark|q|s|samp|small|span|strong|sub|sup|time|u|var)$/i;
const decodeEntities = (t: string) => t.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, (m, e: string) =>
  e.startsWith('#x') ? String.fromCodePoint(parseInt(e.slice(2), 16)) : e.startsWith('#') ? String.fromCodePoint(parseInt(e.slice(1), 10)) : ENTITIES[e] ?? m);

/** Text of an HTML element in reading order: its text (from the source, spaces included), decoded entities, and the text of inline elements inside it. */
function htmlText(n: TSNode): string {
  const src = n.text, base = n.startIndex;
  const kids = n.namedChildren.filter((c): c is TSNode => !!c);
  const st = kids.find((c) => /start_tag/.test(c.type));
  const et = kids.find((c) => c.type === 'end_tag');
  let pos = st ? st.endIndex : n.startIndex;
  const stop = et ? et.startIndex : n.endIndex;
  let out = '';
  for (const c of kids) {
    if (c === st || c === et || c.startIndex < pos) continue;
    if (c.startIndex >= stop) break;
    if (/element$/.test(c.type)) {
      out += decodeEntities(src.slice(pos - base, c.startIndex - base));
      const tag = c.namedChildren.find((x) => !!x && /start_tag/.test(x.type))?.namedChildren.find((x) => !!x && x.type === 'tag_name')?.text || '';
      out += c.type === 'element' && INLINE_TAGS.test(tag) ? htmlText(c) : ' ';
      pos = c.endIndex;
    } else if (c.type === 'comment') {
      out += decodeEntities(src.slice(pos - base, c.startIndex - base));
      pos = c.endIndex;
    }
  }
  out += decodeEntities(src.slice(pos - base, stop - base));
  return out;
}

function cppStreamArgs(text: string, input: boolean): string {
  const pieces = text.replace(/^(std::)?(cout|cin|cerr)\s*(<<|>>)\s*/, '').replace(/;\s*$/, '').split(/\s*(?:<<|>>)\s*/)
    .filter((x) => !/^(std::)?endl$|^'\\n'$|^"\\n"$/.test(x.trim()));
  if (input || pieces.length < 2) return pieces.filter((x) => !/^["']\s*["']$/.test(x)).join(', ');
  // a << " " << b: values separated by spaces (not when a space ends the line: `cout << i << " "`)
  const spaced = pieces.length % 2 === 1 && pieces.every((x, i) => (i % 2 === 1 ? /^["'] ["']$/.test(x) : !/^["']\s*["']$/.test(x)));
  if (spaced) return pieces.filter((_, i) => i % 2 === 0).join(', ');
  const isStr = (x: string) => /^"(?:[^"\\]|\\.)*"$/.test(x);
  return (isStr(pieces[0]) ? '' : '"" + ') + pieces.map((x) => (/^'.'$/.test(x) ? `"${x.slice(1, -1)}"` : x)).join(' + ');
}

export async function analyzeCode(code: string, langId: string, file = 'main'): Promise<FileAnalysis> {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const spec = LANG_BY_ID[langId];
  if (!spec) throw new Error(`Unknown language: ${langId}`);
  if (!spec.wasm) throw new Error(`No grammar for ${langId}`);
  const tree = await parse(langId, code, file);
  if (!tree) throw new Error('Parser unavailable for ' + langId);
  const root: CNode = {
    id: file, kind: 'file', name: file, props: {}, children: [], file, origin: 'code',
    ranges: { node: toRange(tree.rootNode), body: toRange(tree.rootNode) }, scope: 'global',
  };
  const ifTypes = new Set(Object.entries(spec.types).filter(([, k]) => k === 'if').map(([t]) => t));
  const ctx: Ctx = {
    spec, file, scopes: [{ name: '', declared: new Set() }], fnStack: [], classStack: [], calls: [], pending: [], ids: new Map(),
    ifTypes, separateElse: Object.values(spec.types).includes('else'), docNodes: new Set(),
  };
  // python module docstring
  const firstStmt = named(tree.rootNode)[0];
  if (spec.id === 'python' && firstStmt?.type === 'expression_statement' && named(firstStmt)[0]?.type === 'string') {
    root.doc = named(firstStmt)[0].text.replace(/^("""|'''|"|')|("""|'''|"|')$/g, '').trim();
    ctx.docNodes.add(firstStmt.id);
  }
  visitChildren(tree.rootNode, root, ctx, true);

  // CSS in <style> and JavaScript in <script>: each is a virtual document read with its own parser
  const embedded: { diagnostics: Diagnostic[]; edges: Edge[] } = { diagnostics: [], edges: [] };
  if (spec.id === 'html') await embedCode(root, code, file, embedded);

  // HTML void elements (<meta>, <link>, <img>…) come back with the whitespace after them: end ranges at the element
  if (spec.id === 'html') {
    walk(root, (x) => {
      const r = x.ranges?.node; if (!r || x.kind !== 'element') return;
      let end = r.end.index;
      while (end > r.start.index && /\s/.test(code[end - 1])) end--;
      if (end === r.end.index) return;
      const before = code.slice(0, end);
      const row = (before.match(/\n/g) || []).length;
      r.end = { index: end, row, col: end - (before.lastIndexOf('\n') + 1) };
    });
  }

  // ---- relations
  const edges: Edge[] = [];
  const fnIndex = new Map<string, string>();
  const classIndex = new Map<string, string>();
  let functions = 0, classes = 0, nodes = 0;
  walk(root, (x) => {
    nodes++;
    if (['function', 'method', 'constructor'].includes(x.kind) && x.name) { functions++; if (!fnIndex.has(x.name)) fnIndex.set(x.name, x.id); }
    if (['class', 'interface', 'struct', 'enum'].includes(x.kind) && x.name) { classes++; if (!x.name.startsWith('impl ') || !classIndex.has(x.name)) classIndex.set(x.name, x.id); }
  });
  const seen = new Set<string>();
  for (const c of ctx.calls) {
    let short = c.callee.replace(/^new\s+/, '').replace(/!$/, '').split(/\.|->|::/).pop() || '';
    short = short.replace(/<.*$/, '');
    const target = fnIndex.get(short) || classIndex.get(short);
    const from = c.from === '__file__' ? root.id : c.from;
    if (target && target !== from) {
      const k = from + '>' + target;
      if (!seen.has(k)) { seen.add(k); edges.push({ from, to: target, type: 'calls' }); }
    }
  }
  walk(root, (x) => {
    if (x.props.bases && ['class', 'interface', 'struct', 'enum'].includes(x.kind)) {
      for (const b of x.props.bases) { const t = classIndex.get(b.replace(/\(.*$/, '').replace(/<.*$/, '')); if (t) edges.push({ from: x.id, to: t, type: 'inherits' }); }
    }
  });
  const diagnostics = [...collectDiagnostics(tree), ...embedded.diagnostics];
  edges.push(...embedded.edges);
  finalize(root);
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    file, language: langId, root, edges, diagnostics, engine: 'tree-sitter',
    stats: { lines: code.split('\n').length, nodes, functions, classes, ms: Math.round((t1 - t0) * 10) / 10 },
  };
}

// ---------------------------------------------------------------- embedded languages

/** The language of the code inside a <style> or <script>, or null (a script from a file, JSON, a template…). */
export function embeddedLang(tag: string, attrs: string): 'css' | 'javascript' | null {
  const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase() ?? '';
  if (/^style$/i.test(tag)) return !type || type === 'text/css' ? 'css' : null;
  if (/^script$/i.test(tag)) {
    if (/\bsrc\s*=/i.test(attrs)) return null;
    return !type || type === 'module' || /^(text|application)\/(x-)?(java|ecma)script$/.test(type) ? 'javascript' : null;
  }
  return null;
}

const shiftPos = (p: Pos, by: Pos): Pos => ({ index: p.index + by.index, row: p.row + by.row, col: p.row === 0 ? p.col + by.col : p.col });

/**
 * Read the code of every <style> and <script> of a page with the CSS / JavaScript parser, as a virtual document,
 * and hang its topics under the element. Ranges are moved to their place in the page, so the editor, the
 * inspectors and the edits work on the page itself; diagnostics and call relations are kept with them.
 */
async function embedCode(root: CNode, code: string, file: string, out: { diagnostics: Diagnostic[]; edges: Edge[] }) {
  const hosts: CNode[] = [];
  walk(root, (n) => { if (n.props.embed) hosts.push(n); });
  for (const host of hosts) {
    const e = host.props.embed!;
    const text = code.slice(e.start.index, e.end.index);
    if (!text.trim()) continue;
    let sub: FileAnalysis;
    try { sub = await analyzeCode(text, e.lang, host.id); } catch { continue; }
    walk(sub.root, (n) => {
      if (n === sub.root) return;
      n.file = file;
      const r = n.ranges as Record<string, Range | undefined> | undefined;
      if (r) for (const k of Object.keys(r)) { const x = r[k]; if (x) r[k] = { start: shiftPos(x.start, e.start), end: shiftPos(x.end, e.start) }; }
    });
    host.children.push(...sub.root.children);
    host.props.text = embedSummary(sub.root, e.lang);
    for (const d of sub.diagnostics) out.diagnostics.push({ ...d, line: d.line + e.start.row, col: d.line === 0 ? d.col + e.start.col : d.col, ...(d.endLine !== undefined ? { endLine: d.endLine + e.start.row, endCol: d.endLine === 0 && d.endCol !== undefined ? d.endCol + e.start.col : d.endCol } : {}) });
    out.edges.push(...sub.edges);
  }
}

/** What a <style> / <script> holds, for its topic: "CSS · 3 rules", "JavaScript · 2 functions, 4 statements". */
function embedSummary(r: CNode, lang: 'css' | 'javascript'): string {
  const count = (pred: (n: CNode) => boolean) => r.children.filter(pred).length;
  const parts: string[] = [];
  const add = (n: number, one: string, many: string) => { if (n) parts.push(`${n} ${n === 1 ? one : many}`); };
  if (lang === 'css') {
    add(count((n) => n.kind === 'rule' && !/^@/.test(n.props.selector || '')), 'rule', 'rules');
    add(count((n) => n.kind === 'rule' && /^@/.test(n.props.selector || '')), 'at-rule', 'at-rules');
    return `CSS · ${parts.join(', ') || 'empty'}`;
  }
  add(count((n) => n.kind === 'function'), 'function', 'functions');
  add(count((n) => n.kind === 'class'), 'class', 'classes');
  add(count((n) => ['variable', 'constant'].includes(n.kind)), 'variable', 'variables');
  add(count((n) => !['function', 'class', 'variable', 'constant', 'comment'].includes(n.kind)), 'statement', 'statements');
  return `JavaScript · ${parts.join(', ') || 'empty'}`;
}

function finalize(root: CNode) {
  walk(root, (n) => { n.label = labelOf(n); });
}
