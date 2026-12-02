import './setup';
import fs from 'node:fs';
import { analyzeCode } from '../src/core/analyze';
import { langFromFilename } from '../src/core/languages';
import type { CNode } from '../src/core/types';
const files = process.argv.slice(2);
for (const f of files) {
  const lang = langFromFilename(f)!.id;
  const r = await analyzeCode(fs.readFileSync(f, 'utf8'), lang, f.split('/').pop());
  console.log(`=== ${f} [${lang}] diag=${r.diagnostics.filter(d=>d.severity==='error').length} edges=${r.edges.map(e=>e.type+':'+e.from.split('/').pop()+'->'+e.to.split('/').pop()).join(' ')}`);
  const pr = (n: CNode, d: number) => { if (n.kind==='comment') return; console.log('  '.repeat(d) + `${n.kind}${n.props.inline?'~':''} ${n.label}`.slice(0, 110)); n.children.forEach(c => pr(c, d + 1)); };
  pr(r.root, 0);
}
