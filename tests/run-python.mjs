// Runs Python programs the way the Run button does (Pyodide + the app's wrapper), outside Vite.
// Input on stdin: { PY_RUN, PY_TRACE, cases: [{ src, stdin, interactive, trace }] } → JSON results on stdout.
import { loadPyodide } from 'pyodide';
let raw = ''; for await (const c of process.stdin) raw += c;
const { PY_RUN, PY_TRACE, cases } = JSON.parse(raw);
const py = await loadPyodide();
const results = [];
for (const c of cases) {
  let out = '', need = -1;
  const g = py.globals.get('dict')();
  g.set('__cm_src', c.src); g.set('__cm_file', 'main.py'); g.set('__cm_stdin', py.toPy(c.stdin || []));
  g.set('__cm_interactive', c.interactive !== false); g.set('__cm_seed', c.seed ?? 7); g.set('__cm_trace', !!c.trace);
  g.set('__cm_write', (s) => { if (need < 0) out += s; }); g.set('__cm_need', () => { if (need < 0) need = out.length; });
  py.runPython(PY_TRACE.replace(/__CM_MAX/g, '2000'), { globals: g });
  py.runPython(PY_RUN, { globals: g });
  const e = g.get('__cm_error');
  results.push({ out, needInput: need >= 0, error: e ? String(e) : undefined, steps: c.trace ? g.get('__cm_steps').toJs().length : 0 });
  g.destroy();
}
process.stdout.write(JSON.stringify(results));
