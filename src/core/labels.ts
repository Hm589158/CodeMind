import { parseAttrs } from './htmlAttrs';
import type { CNode } from './types';

const cut = (s: string | undefined, n = 60) => {
  if (!s) return '';
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > n ? one.slice(0, n - 1) + '…' : one;
};

export function paramsText(n: CNode): string {
  return (n.props.params || []).map((p) => p.name + (p.type ? `: ${p.type}` : '') + (p.default ? ` = ${p.default}` : '')).join(', ');
}

/** Human readable one-line label for a node (language neutral). */
export function labelOf(n: CNode): string {
  const p = n.props;
  switch (n.kind) {
    case 'program': case 'file': return n.name || 'program';
    case 'module': return `module ${n.name || ''}`;
    case 'import': return `import ${cut(p.module || n.name, 40)}${p.names?.length ? ` {${cut(p.names.join(', '), 30)}}` : ''}`;
    case 'class': return `class ${n.name || '?'}${p.bases?.length ? ` ⟵ ${p.bases.join(', ')}` : ''}`;
    case 'interface': return `interface ${n.name || '?'}`;
    case 'struct': return `struct ${n.name || '?'}`;
    case 'enum': return `enum ${n.name || '?'}`;
    case 'table': return `table ${n.name || '?'}`;
    case 'function': case 'method': return `${n.name || '?'}(${cut(paramsText(n), 40)})${p.returnType ? ` → ${cut(p.returnType, 20)}` : ''}`;
    case 'constructor': return `constructor(${cut(paramsText(n), 40)})`;
    case 'field': return `${n.name}${p.dataType && !p.typeInferred ? `: ${cut(p.dataType, 20)}` : ''}${p.value ? ` = ${cut(p.value, 24)}` : ''}`;
    case 'variable': case 'constant': return `${n.kind === 'constant' ? 'const ' : ''}${n.name || '?'}${p.dataType && !p.typeInferred ? `: ${cut(p.dataType, 16)}` : ''}${p.value !== undefined ? ` = ${cut(p.value, 36)}` : ''}`;
    case 'assign': return `${n.name || '?'} ${p.op || '='} ${cut(p.value, 40)}`;
    case 'if': return `if ${cut(p.condition, 50)}`;
    case 'elif': return `else if ${cut(p.condition, 50)}`;
    case 'else': return 'else';
    case 'switch': return `switch ${cut(p.condition, 40)}`;
    case 'case': return `case ${cut(p.condition, 40)}`;
    case 'for': return `for ${cut(p.header || (p.iterVar ? `${p.iterVar} in ${p.iterable || `${p.rangeStart}..${p.rangeEnd}`}` : ''), 50)}`;
    case 'while': return `${p.header === 'do-while' ? 'do…while' : 'while'} ${cut(p.condition, 50)}`;
    case 'try': return 'try';
    case 'catch': return `catch ${cut([p.exception, p.alias].filter(Boolean).join(' '), 40)}`;
    case 'finally': return 'finally';
    case 'throw': return `throw ${cut(p.value, 40)}`;
    case 'return': return `return ${cut(p.value, 44)}`;
    case 'break': return 'break';
    case 'continue': return 'continue';
    case 'call': return `${cut(p.callee || n.name, 36)}(${cut(p.args, 30)})`;
    case 'io': {
      const c = p.callee || n.name || '';
      // C++ streams read as they are written: cout << "Hi", cin >> age
      if (/(^|::)(cout|cerr)$/.test(c)) return `${c} << ${cut(p.args, 40)}`;
      if (/(^|::)cin$/.test(c)) return `${c} >> ${cut(p.args || n.name, 40)}`;
      return `${cut(c, 28)}(${cut(p.args || p.prompt, 34)})`;
    }
    case 'statement': return cut(p.text, 60);
    case 'comment': return p.html ? `<!-- ${cut(p.text, 50)} -->` : `# ${cut(p.text, 50)}`;
    case 'element': {
      // every attribute is shown (id and class are already part of the name: tag#id.class)
      const inName = /[#.]/.test(n.name || '');
      const other = parseAttrs(p.attrs).filter((x) => !inName || (x.name !== 'id' && x.name !== 'class'))
        .map((x) => (x.value === null ? x.name : `${x.name}="${cut(x.value, 48)}"`)).join(' ');
      return `<${n.name}${other ? ' ' + other : ''}>${p.text ? ' ' + cut(p.text, 40) : ''}`;
    }
    case 'rule': return cut(n.name, 50);
    case 'query': return cut(p.text, 60);
    case 'note': return cut(n.name || p.description, 1200);
    default: return n.name || n.kind;
  }
}
