// What the card of a code topic edits, by kind (pure data: also used by the tests).
import { dict, type NodeProps } from '../../core/types';

export const FN = ['function', 'method', 'constructor'];
/** Kinds that get a card, and the fields it edits. */
export type FieldKey = 'name' | 'dataType' | 'condition' | 'value' | 'header' | 'args' | 'text' | 'selector' | 'prop' | 'val';
export type Field = { key: FieldKey; label: [string, string] };
const FIELDS: Record<string, Field[]> = dict({
  if: [{ key: 'condition', label: ['الشرط', 'Condition'] }],
  elif: [{ key: 'condition', label: ['الشرط', 'Condition'] }],
  while: [{ key: 'condition', label: ['الشرط', 'Condition'] }],
  switch: [{ key: 'condition', label: ['القيمة المختبرة', 'Value tested'] }],
  for: [{ key: 'header', label: ['رأس الحلقة', 'Loop header'] }],
  variable: [{ key: 'name', label: ['الاسم', 'Name'] }, { key: 'value', label: ['القيمة', 'Value'] }],
  constant: [{ key: 'name', label: ['الاسم', 'Name'] }, { key: 'value', label: ['القيمة', 'Value'] }],
  field: [{ key: 'name', label: ['الاسم', 'Name'] }, { key: 'value', label: ['القيمة', 'Value'] }],
  assign: [{ key: 'text', label: ['الكود', 'Code'] }],
  return: [{ key: 'value', label: ['القيمة المرجعة', 'Returned value'] }],
  call: [{ key: 'args', label: ['المعطيات', 'Arguments'] }],
  io: [{ key: 'args', label: ['ما يُطبع', 'What is printed'] }],
  statement: [{ key: 'text', label: ['الكود', 'Code'] }],
  class: [{ key: 'name', label: ['اسم الصنف', 'Class name'] }],
  struct: [{ key: 'name', label: ['الاسم', 'Name'] }],
  interface: [{ key: 'name', label: ['الاسم', 'Name'] }],
  rule: [{ key: 'selector', label: ['المحدد', 'Selector'] }],
});
/** A CSS declaration `color: red;` is edited as a property and its value. */
export const cssDecl = (n: { kind: string; props: NodeProps }, lang: string) => {
  if (lang !== 'css' || n.kind !== 'statement') return null;
  const m = (n.props.text || '').trim().match(/^([\w-]+)\s*:\s*([\s\S]*?)\s*;?$/);
  return m ? { prop: m[1], val: m[2] } : null;
};
/** Languages where a variable's type can be written (Python: an optional annotation). */
export const TYPED_VARS = new Set(['java', 'csharp', 'cpp', 'kotlin', 'python']);
const TYPE_FIELD: Field = { key: 'dataType', label: ['النوع', 'Type'] };
export const fieldsOf = (n: { kind: string; props: NodeProps }, lang: string): Field[] => {
  if (cssDecl(n, lang)) return [{ key: 'prop', label: ['الخاصية', 'Property'] }, { key: 'val', label: ['القيمة', 'Value'] }];
  const f = FIELDS[n.kind] || [];
  // variables, constants and fields: name, value, then the type (it follows the value until it is changed by hand)
  return TYPED_VARS.has(lang) && ['variable', 'constant', 'field'].includes(n.kind) ? [...f, TYPE_FIELD] : f;
};
export const origOf = (n: { kind: string; name?: string; props: NodeProps }, lang: string, key: FieldKey): string => {
  const d = cssDecl(n, lang);
  if (d && (key === 'prop' || key === 'val')) return d[key];
  if (key === 'name') return n.name || '';
  if (key === 'selector') return n.props.selector || n.name || '';
  // a type the analyser guessed is not written in the code: the field is empty
  if (key === 'dataType') return n.props.typeInferred ? '' : n.props.dataType || '';
  return String((n.props as Record<string, unknown>)[key] ?? '');
};
export const hasCodeCard = (kind: string) => FN.includes(kind) || !!FIELDS[kind];

