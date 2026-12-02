import { guessLanguages, LANG_BY_ID, type LangSpec } from './languages';
import { parse } from './parser';

/** Keyword scoring + parse-error tie-breaking with real grammars. */
export async function detectLanguage(code: string, filename?: string): Promise<LangSpec> {
  if (filename) {
    const ext = filename.split('.').pop()?.toLowerCase();
    const byExt = Object.values(LANG_BY_ID).find((l) => l.exts.includes(ext || ''));
    if (byExt) return byExt;
  }
  const cands = guessLanguages(code).slice(0, 4);
  if (!cands.length) return LANG_BY_ID.python;
  if (cands.length === 1) return LANG_BY_ID[cands[0]];
  let best = cands[0], bestScore = Infinity;
  for (const [i, id] of cands.entries()) {
    const spec = LANG_BY_ID[id];
    if (!spec.wasm) { if (i === 0) return spec; continue; }
    try {
      const t = await parse(id, code);
      if (!t) continue;
      let errs = 0;
      const rec = (n: import('web-tree-sitter').Node) => { if (n.type === 'ERROR' || n.isMissing) errs++; if (n.hasError) for (const c of n.children) if (c) rec(c); };
      rec(t.rootNode);
      t.delete();
      const score = errs * 10 + i; // keyword rank breaks ties
      if (score < bestScore) { bestScore = score; best = id; }
    } catch { /* ignore */ }
  }
  return LANG_BY_ID[best];
}
