import type { CNode, FileAnalysis, Kind } from './types';

/**
 * Pattern-based analyzer for languages without a bundled tree-sitter grammar (R, MATLAB, SQL).
 * It is intentionally labelled "partial" in the UI: it recognizes common structures line-by-line.
 */
export function analyzeHeuristic(code: string, lang: string, file: string): FileAnalysis {
  const lines = code.split('\n');
  const root: CNode = { id: file, kind: 'file', name: file, props: {}, children: [], file, origin: 'code', scope: 'global' };
  const offsets: number[] = [];
  let acc = 0;
  for (const l of lines) { offsets.push(acc); acc += l.length + 1; }
  const rng = (r1: number, r2: number) => ({
    node: { start: { row: r1, col: 0, index: offsets[r1] }, end: { row: r2, col: lines[r2].length, index: offsets[r2] + lines[r2].length } },
  });
  let seq = 0;
  const mk = (parent: CNode, kind: Kind, row: number, name?: string): CNode => {
    const n: CNode = { id: `${parent.id}/${kind}${name ? ':' + name : ''}#h${seq++}`, kind, name, props: {}, children: [], file, origin: 'code', ranges: rng(row, row) };
    parent.children.push(n);
    return n;
  };
  const edges: FileAnalysis['edges'] = [];

  if (lang === 'sql') {
    const text = code;
    const tableRe = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"[]?(\w+)[`"\]]?\s*\(([\s\S]*?)\)\s*;/gi;
    let m: RegExpExecArray | null;
    const tables = new Map<string, string>();
    while ((m = tableRe.exec(text))) {
      const row = text.slice(0, m.index).split('\n').length - 1;
      const endRow = text.slice(0, m.index + m[0].length).split('\n').length - 1;
      const t = mk(root, 'table', row, m[1]);
      t.ranges = rng(row, endRow);
      t.props.columns = [];
      for (const raw of m[2].split(/,(?![^(]*\))/)) {
        const col = raw.trim();
        if (!col || /^(PRIMARY|FOREIGN|CONSTRAINT|UNIQUE|KEY|INDEX|CHECK)\b/i.test(col)) {
          const fk = col.match(/FOREIGN\s+KEY\s*\((\w+)\)\s*REFERENCES\s+(\w+)/i);
          if (fk) { const c = t.props.columns.find((x) => x.name === fk[1]); if (c) c.ref = fk[2]; }
          continue;
        }
        const cm = col.match(/^[`"[]?(\w+)[`"\]]?\s+([\w()., ]+?)(\s+(NOT NULL|NULL|PRIMARY KEY|REFERENCES|DEFAULT|UNIQUE|AUTO_INCREMENT|CHECK).*)?$/i);
        if (!cm) continue;
        const ref = col.match(/REFERENCES\s+(\w+)/i)?.[1];
        t.props.columns.push({ name: cm[1], type: cm[2].trim(), ref, pk: /PRIMARY KEY/i.test(col) });
        const f = mk(t, 'field', row, cm[1]);
        f.props.dataType = cm[2].trim();
      }
      tables.set(m[1].toLowerCase(), t.id);
    }
    for (const t of root.children) for (const c of t.props.columns || []) if (c.ref && tables.has(c.ref.toLowerCase())) edges.push({ from: t.id, to: tables.get(c.ref.toLowerCase())!, type: 'fk', label: c.name });
    const stmtRe = /\b(SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|ALTER\s+TABLE|DROP\s+TABLE|CREATE\s+(?:UNIQUE\s+)?INDEX|CREATE\s+VIEW)\b[\s\S]*?;/gi;
    while ((m = stmtRe.exec(text))) {
      const row = text.slice(0, m.index).split('\n').length - 1;
      const endRow = text.slice(0, m.index + m[0].length).split('\n').length - 1;
      const q = mk(root, 'query', row, m[1].toUpperCase().split(/\s+/)[0]);
      q.ranges = rng(row, endRow);
      q.props.text = m[0].replace(/\s+/g, ' ').slice(0, 100);
      const used = [...m[0].matchAll(/\b(?:FROM|JOIN|INTO|UPDATE)\s+(\w+)/gi)].map((x) => x[1].toLowerCase());
      q.props.reads = used;
      for (const u of new Set(used)) if (tables.has(u)) edges.push({ from: q.id, to: tables.get(u)!, type: 'uses' });
    }
  } else {
    // R and MATLAB: brace / end based block nesting
    const stack: { node: CNode; closer: 'brace' | 'end' }[] = [{ node: root, closer: 'brace' }];
    const top = () => stack[stack.length - 1].node;
    const isR = lang === 'r';
    lines.forEach((line, row) => {
      const s = line.replace(isR ? /#.*$/ : /%.*$/, '').trim();
      if (!s) return;
      let m: RegExpMatchArray | null;
      if (isR) {
        if ((m = s.match(/^(\w[\w.]*)\s*(<-|=)\s*function\s*\(([^)]*)\)/))) {
          const f = mk(top(), 'function', row, m[1]);
          f.props.params = m[3].split(',').map((p) => p.trim()).filter(Boolean).map((p) => ({ name: p.split('=')[0].trim(), default: p.split('=')[1]?.trim() }));
          if (s.includes('{')) stack.push({ node: f, closer: 'brace' });
        } else if ((m = s.match(/^\}?\s*else\s+if\s*\((.*)\)\s*\{?/))) {
          if (s.startsWith('}')) closeOne();
          const parentIf = lastIf();
          const e = mk(parentIf || top(), 'elif', row); e.props.condition = m[1];
          if (s.endsWith('{')) stack.push({ node: e, closer: 'brace' });
        } else if (/^\}?\s*else\s*\{?$/.test(s)) {
          if (s.startsWith('}')) closeOne();
          const parentIf = lastIf();
          const e = mk(parentIf || top(), 'else', row);
          if (s.endsWith('{')) stack.push({ node: e, closer: 'brace' });
        } else if ((m = s.match(/^if\s*\((.*)\)\s*\{?/))) {
          const e = mk(top(), 'if', row); e.props.condition = m[1];
          if (s.endsWith('{')) stack.push({ node: e, closer: 'brace' });
        } else if ((m = s.match(/^for\s*\((\w+)\s+in\s+(.*)\)\s*\{?/))) {
          const e = mk(top(), 'for', row); e.props.iterVar = m[1]; e.props.iterable = m[2]; e.props.header = `${m[1]} in ${m[2]}`;
          if (s.endsWith('{')) stack.push({ node: e, closer: 'brace' });
        } else if ((m = s.match(/^while\s*\((.*)\)\s*\{?/))) {
          const e = mk(top(), 'while', row); e.props.condition = m[1];
          if (s.endsWith('{')) stack.push({ node: e, closer: 'brace' });
        } else if (s === '}' ) {
          closeOne(row);
        } else if ((m = s.match(/^return\s*\((.*)\)\s*$/))) {
          mk(top(), 'return', row).props.value = m[1];
        } else if ((m = s.match(/^(print|cat|message)\s*\((.*)\)\s*$/))) {
          const e = mk(top(), 'io', row, m[1]); e.props.callee = m[1]; e.props.args = m[2]; e.props.direction = 'out';
        } else if ((m = s.match(/^(library|require|source)\s*\((.*)\)/))) {
          mk(top(), 'import', row, m[2]).props.module = m[2];
        } else if ((m = s.match(/^(\w[\w.]*)\s*(<-|=)\s*(.*)$/))) {
          const e = mk(top(), 'variable', row, m[1]); e.props.value = m[3]; e.props.op = m[2];
        } else {
          mk(top(), 'statement', row).props.text = s;
        }
      } else {
        if ((m = s.match(/^function\s+(?:\[?([\w,\s]*)\]?\s*=\s*)?(\w+)\s*(?:\(([^)]*)\))?/))) {
          const f = mk(top(), 'function', row, m[2]);
          f.props.params = (m[3] || '').split(',').map((p) => p.trim()).filter(Boolean).map((p) => ({ name: p }));
          f.props.returnType = m[1]?.trim() || undefined;
          stack.push({ node: f, closer: 'end' });
        } else if ((m = s.match(/^elseif\s+(.*)$/))) {
          const e = mk(lastIf() || top(), 'elif', row); e.props.condition = m[1].replace(/;$/, '');
          retarget(e);
        } else if (/^else$/.test(s)) {
          const e = mk(lastIf() || top(), 'else', row);
          retarget(e);
        } else if ((m = s.match(/^if\s+(.*)$/))) {
          const e = mk(top(), 'if', row); e.props.condition = m[1].replace(/;$/, ''); stack.push({ node: e, closer: 'end' });
        } else if ((m = s.match(/^for\s+(\w+)\s*=\s*(.*)$/))) {
          const e = mk(top(), 'for', row); e.props.iterVar = m[1]; e.props.iterable = m[2]; e.props.header = `${m[1]} = ${m[2]}`;
          const rm = m[2].match(/^(\w+):(\w+)$/); if (rm) { e.props.rangeStart = rm[1]; e.props.rangeEnd = `${rm[2]} + 1`; e.props.rangeStep = '1'; }
          stack.push({ node: e, closer: 'end' });
        } else if ((m = s.match(/^while\s+(.*)$/))) {
          const e = mk(top(), 'while', row); e.props.condition = m[1]; stack.push({ node: e, closer: 'end' });
        } else if (/^end;?$/.test(s)) {
          closeOne(row);
        } else if ((m = s.match(/^(disp|fprintf|printf)\s*\((.*)\);?$/))) {
          const e = mk(top(), 'io', row, m[1]); e.props.callee = m[1]; e.props.args = m[2]; e.props.direction = 'out';
        } else if ((m = s.match(/^([\w.()]+)\s*=\s*(.*?);?$/))) {
          const e = mk(top(), 'variable', row, m[1]); e.props.value = m[2];
        } else {
          mk(top(), 'statement', row).props.text = s;
        }
      }
    });
    function closeOne(row?: number) {
      if (stack.length > 1) {
        const s = stack.pop()!;
        if (row !== undefined && s.node.ranges?.node) s.node.ranges.node.end = { row, col: lines[row].length, index: offsets[row] + lines[row].length };
        // closing an elif/else also closes their parent if
        if ((s.node.kind === 'elif' || s.node.kind === 'else') && row !== undefined) {
          const p = stack[stack.length - 1]?.node;
          if (p?.kind === 'if' && p.ranges?.node) { p.ranges.node.end = s.node.ranges!.node!.end; if (!isR) stack.pop(); }
        }
      }
    }
    function lastIf(): CNode | null {
      for (let i = stack.length - 1; i >= 0; i--) { const n = stack[i].node; if (n.kind === 'if') return n; }
      const kids = top().children;
      for (let i = kids.length - 1; i >= 0; i--) if (kids[i].kind === 'if') return kids[i];
      return null;
    }
    function retarget(e: CNode) {
      // MATLAB: replace current branch on stack with the new one (if stays below)
      const cur = stack[stack.length - 1];
      if (cur.node.kind === 'elif' || cur.node.kind === 'else') stack.pop();
      stack.push({ node: e, closer: 'end' });
    }
  }
  let nodes = 0, functions = 0, classes = 0;
  const count = (n: CNode) => { nodes++; if (n.kind === 'function') functions++; if (n.kind === 'table' || n.kind === 'class') classes++; n.children.forEach(count); };
  count(root);
  return {
    file, language: lang, root, edges, engine: 'heuristic',
    diagnostics: [{ severity: 'info', message: 'Partial (pattern-based) analysis: no bundled grammar for this language. Use the AI assistant for deeper analysis.', line: 0, col: 0 }],
    stats: { lines: lines.length, nodes, functions, classes, ms: 0 },
  };
}
