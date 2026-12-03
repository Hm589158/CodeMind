import {
  Boxes, Braces, Variable, GitBranch, Repeat, ShieldAlert, Printer, Keyboard, ArrowRightLeft, CornerDownLeft, Package, FileCode2,
  StickyNote, Hash, Split, MessageSquare, Code2, Box, Layers, Table2, Database, Type, Square, Play, CircleStop, FileText, Workflow, Ban, SkipForward,
} from 'lucide-react';
import { dict, type Kind } from '../core/types';

export const KIND_COLOR: Record<string, string> = dict({
  program: '#8B7CF6', file: '#8B7CF6', module: '#8B7CF6', class: '#8B7CF6', interface: '#A78BFA', struct: '#8B7CF6', enum: '#A78BFA', table: '#8B7CF6',
  function: '#5B9BF5', method: '#5B9BF5', constructor: '#5B9BF5',
  variable: '#4CC38A', constant: '#2FA874', field: '#4CC38A', assign: '#6BCB9A', var: '#4CC38A',
  if: '#F2B544', elif: '#F2B544', else: '#E0A53A', switch: '#F2B544', case: '#E0A53A', decision: '#F2B544',
  for: '#3FC1C9', while: '#3FC1C9',
  try: '#F06B7E', catch: '#F06B7E', finally: '#E8879A', throw: '#F06B7E',
  io: '#E77BD1', data: '#E77BD1', call: '#7FB8E8',
  return: '#F0955B', break: '#F0955B', continue: '#F0955B',
  import: '#94A0C2', statement: '#94A0C2', comment: '#7D88A8', note: '#C2A878', query: '#7FB8E8', element: '#5B9BF5', rule: '#3FC1C9',
  start: '#4CC38A', end: '#F06B7E', process: '#7FB8E8', layer: '#8B7CF6', ast: '#94A0C2',
});

export const KIND_ICON: Record<string, typeof Box> = dict({
  program: Workflow, file: FileCode2, module: Layers, class: Boxes, interface: Boxes, struct: Box, enum: Hash, table: Table2,
  function: Braces, method: Braces, constructor: Braces, variable: Variable, constant: Hash, field: Type, assign: Variable, var: Variable,
  if: GitBranch, elif: GitBranch, else: Split, switch: Split, case: Split, decision: GitBranch,
  for: Repeat, while: Repeat, try: ShieldAlert, catch: ShieldAlert, finally: ShieldAlert, throw: ShieldAlert,
  io: Printer, data: Printer, call: ArrowRightLeft, return: CornerDownLeft, break: Ban, continue: SkipForward, import: Package,
  statement: Code2, comment: MessageSquare, note: StickyNote, query: Database, element: Square, rule: Type,
  start: Play, end: CircleStop, process: Code2, layer: Layers, ast: FileText,
});

export function ioIcon(dir?: string) { return dir === 'in' ? Keyboard : Printer; }

export const KIND_NAME = dict({
  program: ['برنامج', 'Program'], file: ['ملف', 'File'], module: ['وحدة', 'Module'], class: ['صنف', 'Class'], interface: ['واجهة', 'Interface'], struct: ['بنية', 'Struct'], enum: ['تعداد', 'Enum'],
  function: ['دالة', 'Function'], method: ['دالة صنف', 'Method'], constructor: ['مُنشئ', 'Constructor'], field: ['متغير (خاصية)', 'Variable (field)'],
  variable: ['متغير', 'Variable'], constant: ['ثابت', 'Constant'], assign: ['إسناد', 'Assignment'],
  if: ['شرط', 'If'], elif: ['وإلا إذا', 'Else if'], else: ['وإلا', 'Else'], switch: ['اختيار متعدد', 'Switch'], case: ['حالة', 'Case'],
  for: ['حلقة لكل', 'For loop'], while: ['حلقة طالما', 'While loop'], try: ['محاولة', 'Try'], catch: ['معالجة خطأ', 'Catch'], finally: ['أخيرًا', 'Finally'], throw: ['رفع خطأ', 'Throw'],
  return: ['إرجاع', 'Return'], break: ['خروج', 'Break'], continue: ['تابع', 'Continue'], call: ['استدعاء', 'Call'], io: ['إدخال/إخراج', 'Input/Output'],
  import: ['استيراد', 'Import'], statement: ['تعليمة', 'Statement'], comment: ['تعليق', 'Comment'], note: ['ملاحظة', 'Note'],
  element: ['عنصر HTML', 'HTML element'], rule: ['قاعدة CSS', 'CSS rule'], table: ['جدول', 'Table'], query: ['استعلام', 'Query'],
} as unknown as Record<string, [string, string]>);

/** Palette of node types offered by the visual editor. */
export const PALETTE: Kind[] = ['function', 'class', 'method', 'field', 'variable', 'constant', 'assign', 'if', 'elif', 'else', 'for', 'while', 'switch', 'case', 'io', 'call', 'return', 'try', 'catch', 'finally', 'throw', 'break', 'continue', 'import', 'statement', 'comment', 'note', 'element', 'rule'];

export function KindIcon({ kind, size = 14, dir }: { kind: string; size?: number; dir?: string }) {
  const I = kind === 'io' ? ioIcon(dir) : KIND_ICON[kind] || Code2;
  return <I size={size} style={{ color: KIND_COLOR[kind] || 'currentColor' }} aria-hidden />;
}
