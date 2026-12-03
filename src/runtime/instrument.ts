import type { CNode, FileAnalysis } from '../core/types';
import { walk } from '../core/types';

const STMT_PARENTS = new Set(['file', 'program', 'function', 'method', 'constructor', 'if', 'elif', 'else', 'for', 'while', 'try', 'catch', 'finally', 'case']);
const SKIP = new Set(['comment', 'elif', 'else', 'catch', 'finally', 'class', 'interface', 'struct', 'enum', 'import', 'function', 'method', 'constructor', 'field', 'case']);

/**
 * Inserts `__t(line, () => ({...vars}))` before every statement of a JavaScript program so that the
 * real execution can be replayed step by step (line + variable values) in learning mode.
 */
export function instrumentJS(code: string, a: FileAnalysis): string {
  const inserts: { at: number; text: string }[] = [];
  const globals = new Set<string>();
  for (const c of a.root.children) if ((c.kind === 'variable' || c.kind === 'constant') && c.name) globals.add(c.name);
  const visit = (n: CNode, fnVars: Set<string>) => {
    for (const c of n.children) {
      let vars = fnVars;
      if (['function', 'method', 'constructor'].includes(c.kind)) {
        vars = new Set(globals);
        (c.props.params || []).forEach((p) => vars.add(p.name.replace(/[^\w$]/g, '')));
        walk(c, (x) => { if ((x.kind === 'variable' || x.kind === 'constant') && x.name && /^[A-Za-z_$][\w$]*$/.test(x.name)) vars.add(x.name); if (x.kind === 'for' && x.props.iterVar && /^[A-Za-z_$][\w$]*$/.test(x.props.iterVar.replace(/^(const|let|var)\s+/, ''))) vars.add(x.props.iterVar.replace(/^(const|let|var)\s+/, '')); });
      }
      const braced = !n.ranges?.body || n.kind === 'file' || code.slice(n.ranges.body.start.index, n.ranges.body.start.index + 1) === '{';
      if (!c.props.inline && !SKIP.has(c.kind) && c.ranges?.node && STMT_PARENTS.has(n.kind) && braced) {
        const names = [...vars].filter((v) => v !== 'this');
        const obj = names.map((v) => `${JSON.stringify(v)}: __g(() => ${v})`).join(', ');
        inserts.push({ at: c.ranges.node.start.index, text: `__t(${c.ranges.node.start.row + 1}, () => ({${obj}})); ` });
      }
      visit(c, vars);
    }
  };
  const top = new Set(globals);
  walk(a.root, (x) => { if (x.kind === 'for' && x.props.iterVar && x.scope === 'global') top.add(x.props.iterVar.replace(/^(const|let|var)\s+/, '')); });
  visit(a.root, top);
  inserts.sort((x, y) => y.at - x.at);
  let out = code;
  for (const i of inserts) out = out.slice(0, i.at) + i.text + out.slice(i.at);
  return out;
}

export const PY_TRACE = `
import sys
__cm_steps = []
def __cm_tr(frame, event, arg):
    if frame.f_code.co_filename != __cm_file:
        return __cm_tr
    if event == 'line':
        if len(__cm_steps) >= __CM_MAX:
            raise RuntimeError('Step limit reached (' + str(__CM_MAX) + ')')
        loc = {}
        for k, v in list(frame.f_locals.items()):
            if k.startswith('__') or callable(v) or type(v).__name__ in ('module',):
                continue
            try:
                r = repr(v)
            except Exception:
                r = '?'
            loc[k] = r[:80]
        __cm_steps.append([frame.f_lineno, frame.f_code.co_name, loc])
    return __cm_tr
`;
