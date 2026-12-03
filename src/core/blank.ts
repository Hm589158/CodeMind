import type { CNode, Kind, NodeProps } from './types';
import { newId } from './types';
import { labelOf } from './labels';

/** Names given to new topics until the user renames them. */
export const PLACEHOLDER_NAMES = new Set(['myFunction', 'myMethod', 'MyClass', 'x', 'LIMIT', 'value']);

/** A new node of this kind with sensible placeholder values (what the add panel inserts). */
export function blankNode(kind: Kind, extra: Partial<CNode> = {}): CNode {
  const defaults = {
    if: { condition: 'x > 0' }, elif: { condition: 'x < 0' }, while: { condition: 'i < 10' }, for: { iterVar: 'i', rangeStart: '0', rangeEnd: '10', rangeStep: '1' },
    variable: { value: '0' }, constant: { value: '1' }, assign: { op: '=', value: '1' }, return: { value: 'result' }, io: { direction: 'out', args: '"Hello"' },
    call: { callee: 'myFunction', args: '' }, function: { params: [] }, method: { params: [] }, catch: { exception: 'Exception', alias: 'e' }, throw: { value: '"error"' },
    statement: { text: '' }, comment: { text: 'TODO' }, note: {}, field: { dataType: 'int' }, switch: { condition: 'x' }, case: { condition: '1' },
    element: { tag: 'div', attrs: 'class="card"' }, rule: { selector: '.card' },
  } as unknown as Partial<Record<Kind, NodeProps>>;
  const names = { function: 'myFunction', method: 'myMethod', class: 'MyClass', variable: 'x', constant: 'LIMIT', assign: 'x', field: 'value', io: 'print', call: 'myFunction', note: 'Idea', import: 'math', element: 'div.card', rule: '.card' } as unknown as Partial<Record<Kind, string>>;
  const n: CNode = { id: newId(), kind, name: names[kind], props: { ...(defaults[kind] || {}) }, children: [], origin: 'map', ...extra };
  if (kind === 'import') n.props.module = 'math';
  n.label = labelOf(n);
  return n;
}
