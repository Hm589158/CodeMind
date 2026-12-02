import { Parser, Language, type Tree, type Edit } from 'web-tree-sitter';
import { LANG_BY_ID } from './languages';

/**
 * Tree-sitter loader that works both in the browser (wasm served from /grammars) and in Node (tests).
 * Call `configureParser` once with a resolver for wasm file locations.
 */
type Resolver = (file: string) => string;
let resolver: Resolver = (f) => `/grammars/${f}`;
let initPromise: Promise<void> | null = null;
const langCache = new Map<string, Promise<Language>>();
const parserCache = new Map<string, Parser>();

export function configureParser(r: Resolver) {
  resolver = r;
}

export function initParser(): Promise<void> {
  if (!initPromise) {
    initPromise = Parser.init({ locateFile: (f: string) => resolver(f) });
  }
  return initPromise;
}

export async function getLanguage(langId: string): Promise<Language | null> {
  const spec = LANG_BY_ID[langId];
  if (!spec?.wasm) return null;
  await initParser();
  if (!langCache.has(langId)) {
    langCache.set(langId, Language.load(resolver(`tree-sitter-${spec.wasm}.wasm`)));
  }
  return langCache.get(langId)!;
}

export async function getParser(langId: string): Promise<Parser | null> {
  const lang = await getLanguage(langId);
  if (!lang) return null;
  let p = parserCache.get(langId);
  if (!p) {
    p = new Parser();
    p.setLanguage(lang);
    parserCache.set(langId, p);
  }
  return p;
}

/** Previous trees per document key, for incremental re-parsing. */
const treeCache = new Map<string, { text: string; tree: Tree }>();

function indexToPoint(text: string, index: number) {
  let row = 0, last = -1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) { row++; last = i; }
  return { row, column: index - last - 1 };
}

/**
 * Parse with incremental reuse: computes the single changed span between the previous and new text
 * (common prefix/suffix), applies `tree.edit`, then re-parses re-using unchanged subtrees.
 * Note: tree-sitter indexes are UTF-16 code units in web-tree-sitter for JS strings.
 */
export async function parse(langId: string, text: string, key?: string): Promise<Tree | null> {
  const parser = await getParser(langId);
  if (!parser) return null;
  const k = key ? `${langId}:${key}` : '';
  const prev = k ? treeCache.get(k) : undefined;
  let tree: Tree | null;
  if (prev && prev.text !== text) {
    const a = prev.text, b = text;
    let s = 0;
    const max = Math.min(a.length, b.length);
    while (s < max && a.charCodeAt(s) === b.charCodeAt(s)) s++;
    let ea = a.length, eb = b.length;
    while (ea > s && eb > s && a.charCodeAt(ea - 1) === b.charCodeAt(eb - 1)) { ea--; eb--; }
    const edit: Edit = {
      startIndex: s, oldEndIndex: ea, newEndIndex: eb,
      startPosition: indexToPoint(a, s), oldEndPosition: indexToPoint(a, ea), newEndPosition: indexToPoint(b, eb),
    } as Edit;
    prev.tree.edit(edit);
    tree = parser.parse(text, prev.tree);
    prev.tree.delete();
  } else if (prev && prev.text === text) {
    return prev.tree;
  } else {
    tree = parser.parse(text);
  }
  if (tree && k) treeCache.set(k, { text, tree });
  return tree;
}

export function forgetTree(langId: string, key: string) {
  const k = `${langId}:${key}`;
  const t = treeCache.get(k);
  if (t) { t.tree.delete(); treeCache.delete(k); }
}
