// CodeMind AI — Intermediate Representation (IR)
// One tree shape is shared by: code analysis output, the mind map, and the code generator input.

export type Kind =
  | 'program' | 'file' | 'module' | 'import'
  | 'class' | 'interface' | 'struct' | 'enum'
  | 'function' | 'method' | 'constructor' | 'field'
  | 'variable' | 'constant' | 'assign'
  | 'if' | 'elif' | 'else' | 'switch' | 'case'
  | 'for' | 'while'
  | 'try' | 'catch' | 'finally' | 'throw'
  | 'return' | 'break' | 'continue'
  | 'call' | 'io'
  | 'statement' | 'comment'
  | 'element' | 'rule' | 'query' | 'table'
  | 'note';

export interface Pos { row: number; col: number; index: number }
export interface Range { start: Pos; end: Pos }

export interface Param { name: string; type?: string; default?: string }

export interface NodeProps {
  description?: string;
  params?: Param[];
  returnType?: string;
  dataType?: string;
  /** the type was guessed from the value (not written in the code): kept for translation, not shown on the topic */
  typeInferred?: boolean;
  /** output: false when the print does not end the line (System.out.print, Console.Write, Kotlin print, cout without endl, printf) */
  newline?: boolean;
  value?: string;
  op?: string;               // assignment operator: = += -= ...
  condition?: string;
  header?: string;           // raw loop header text
  iterVar?: string;
  iterable?: string;
  rangeStart?: string;
  rangeEnd?: string;
  rangeStep?: string;
  bases?: string[];
  module?: string;
  names?: string[];
  callee?: string;
  args?: string;
  text?: string;             // original statement text (first line for display)
  exception?: string;        // catch: exception type
  alias?: string;            // catch: variable name
  isConst?: boolean;
  isStatic?: boolean;
  isAbstract?: boolean;
  /** an HTML comment (<!-- … -->) */
  html?: boolean;
  accessor?: 'get' | 'set';  // js getter / setter
  isAsync?: boolean;
  direction?: 'in' | 'out';
  prompt?: string;
  inline?: boolean;          // expression nested inside a statement (never emitted as its own statement)
  reads?: string[];          // identifiers read (data-flow)
  writes?: string[];         // identifiers written
  tests?: string[];          // e.g. "add(2, 3) == 5"
  selector?: string;         // css
  tag?: string;              // html
  attrs?: string;            // html: raw attribute text, e.g. `id="f" class="card"`
  content?: string;          // html: raw content of <script>/<style>; full text of an element
  /**
   * html <style>/<script>: its code is a virtual document of another language, parsed with that language's parser.
   * Its topics are this element's children, with ranges in the page; `start`/`end` is where the code is in the page.
   */
  embed?: { lang: 'css' | 'javascript'; start: Pos; end: Pos };
  /** a topic made by a view of the page (a group, a source, a class): not code itself; `target` is the real topic it stands for */
  virtual?: boolean;
  target?: string;
  columns?: { name: string; type: string; ref?: string; pk?: boolean }[]; // sql tables
}

export interface UIProps {
  color?: string;
  shape?: 'rounded' | 'rect' | 'pill' | 'diamond' | 'circle' | 'hexagon';
  icon?: string;
  note?: string;
  collapsed?: boolean;
}

export interface Ranges {
  node?: Range;
  name?: Range;
  cond?: Range;
  value?: Range;
  header?: Range;
  params?: Range;
  returnType?: Range;
  /** the declared type of a variable or field (Kotlin's includes its ": ") */
  type?: Range;
  body?: Range;
}

export interface CNode {
  id: string;
  kind: Kind;
  name?: string;
  label?: string;
  props: NodeProps;
  ranges?: Ranges;
  children: CNode[];
  comments?: string[];
  doc?: string;
  scope?: string;
  file?: string;
  origin?: 'code' | 'map' | 'ai' | 'import';
  ui?: UIProps;
}

export interface Edge {
  from: string;
  to: string;
  type: 'calls' | 'inherits' | 'imports' | 'uses' | 'writes' | 'reads' | 'custom' | 'memberOf' | 'fk';
  label?: string;
}

export interface Diagnostic {
  severity: 'error' | 'warning' | 'info';
  message: string;
  line: number; // 0-based
  col: number;
  endLine?: number;
  endCol?: number;
  hint?: string;
}

export interface FileAnalysis {
  file: string;
  language: string;
  root: CNode;
  edges: Edge[];
  diagnostics: Diagnostic[];
  engine: 'tree-sitter' | 'heuristic';
  stats: { lines: number; nodes: number; functions: number; classes: number; ms: number };
}

export type SupportLevel = 'full' | 'markup';

export const LEVEL_OF = dict<number>({
  program: 1, file: 1, module: 1, class: 1, interface: 1, struct: 1, enum: 1, table: 1,
  function: 1, // top-level functions; nested functions are demoted in filter
  method: 2, constructor: 2, field: 2, import: 2, constant: 2, element: 2, rule: 2, query: 2,
  variable: 3, if: 3, elif: 3, else: 3, switch: 3, case: 3, for: 3, while: 3,
  try: 3, catch: 3, finally: 3, throw: 3, return: 3, io: 3,
  call: 4, assign: 4, break: 4, continue: 4,
  statement: 5, comment: 5, note: 1,
} satisfies Record<Kind, number>) as Record<Kind, number>;

export const CONTAINER_KINDS: Kind[] = [
  'program', 'file', 'module', 'class', 'interface', 'struct', 'enum', 'function', 'method', 'constructor',
  'if', 'elif', 'else', 'for', 'while', 'try', 'catch', 'finally', 'switch', 'case', 'element', 'rule',
];

let _seq = 0;
export function newId(prefix = 'n'): string {
  _seq = (_seq + 1) % 1e9;
  return `${prefix}_${Date.now().toString(36)}_${_seq.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function walk(node: CNode, fn: (n: CNode, parent: CNode | null, depth: number) => void | false, parent: CNode | null = null, depth = 0) {
  if (fn(node, parent, depth) === false) return;
  for (const c of node.children) walk(c, fn, node, depth + 1);
}

export function findNode(root: CNode, id: string): CNode | null {
  let hit: CNode | null = null;
  walk(root, (n) => { if (hit) return false; if (n.id === id) { hit = n; return false; } });
  return hit;
}

export function findParent(root: CNode, id: string): CNode | null {
  let hit: CNode | null = null;
  walk(root, (n, p) => { if (hit) return false; if (n.id === id) { hit = p; return false; } });
  return hit;
}

export type TopicPlacement = 'child' | 'before' | 'after';

/** Code topics that can be relocated or copied as a complete source fragment. */
export function canRearrangeCode(n: CNode): boolean {
  return !n.props.virtual && n.kind !== 'file' && !!n.ranges?.node && !n.props.inline && !['elif', 'else', 'catch', 'finally', 'case'].includes(n.kind);
}

/** Topics whose code can contain other code. */
export function canHoldCode(n: CNode): boolean {
  // a view's topic holds the code it stands for; a page view's CSS / JavaScript group holds new rules and code
  if (n.props.virtual) return !!n.props.target || /::view:(css|js)$/.test(n.id);
  if (n.props.embed) return true; // a <style> / <script>: its CSS / JavaScript
  if (['file', 'program', 'module', 'class', 'struct', 'interface', 'function', 'method', 'constructor', 'if', 'elif', 'else', 'for', 'while', 'try', 'catch', 'finally', 'switch', 'case', 'rule'].includes(n.kind)) return true;
  if (n.kind === 'element') return !/^(meta|link|img|br|hr|input|source|area|base|col|embed|param|track|wbr|title|script|style|textarea)$/i.test(n.props.tag || '');
  return false;
}

export function countNodes(root: CNode): number {
  let c = 0; walk(root, () => { c++; }); return c;
}

export function cloneNode(n: CNode): CNode {
  return JSON.parse(JSON.stringify(n));
}

/** Deep copy with fresh ids (used when duplicating nodes in the visual editor). */
export function cloneWithNewIds(n: CNode): CNode {
  const c = cloneNode(n);
  walk(c, (x) => { x.id = newId(); delete x.ranges; x.origin = 'map'; });
  return c;
}

/**
 * A lookup table with no inherited keys. A plain object answers `constructor`, `toString`, `__proto__`… with
 * built-in values, so a topic kind, a node type or a name from the user's code with one of those names would
 * get a function instead of "not in the table" (opening a constructor's card crashed this way).
 */
export function dict<T>(entries: Record<string, T>): Record<string, T> {
  return Object.assign(Object.create(null) as Record<string, T>, entries);
}
