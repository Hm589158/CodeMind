import type { Param } from './types';

/** Type to use when a parameter has none in a typed language: from its default value, else a general type. */
export function guessType(def: string | undefined, lang: string): string {
  const d = (def || '').trim();
  const T: Record<string, Record<string, string>> = {
    int: { java: 'int', csharp: 'int', cpp: 'int', kotlin: 'Int', python: 'int' },
    float: { java: 'double', csharp: 'double', cpp: 'double', kotlin: 'Double', python: 'float' },
    str: { java: 'String', csharp: 'string', cpp: 'string', kotlin: 'String', python: 'str' },
    char: { java: 'char', csharp: 'char', cpp: 'char', kotlin: 'Char', python: 'str' },
    bool: { java: 'boolean', csharp: 'bool', cpp: 'bool', kotlin: 'Boolean', python: 'bool' },
    any: { java: 'Object', csharp: 'object', cpp: 'auto', kotlin: 'Any', python: '' },
  };
  const k = /^-?\d+[lL]?$/.test(d) ? 'int' : /^-?(\d*\.\d+|\d+\.)([eE][-+]?\d+)?[fFdD]?$/.test(d) ? 'float'
    : /^'(\\.|[^'\\])'$/.test(d) && lang !== 'python' ? 'char' : /^["']/.test(d) ? 'str'
    : /^(true|false|True|False)$/.test(d) ? 'bool' : d ? 'any' : 'int';
  return T[k][lang] ?? 'int';
}

/** One parameter written the way the language declares it. */
export function formatParam(p: Param, lang: string): string {
  const name = p.name.trim();
  const type = p.type?.trim();
  const def = p.default?.trim();
  switch (lang) {
    case 'python': return `${name}${type ? `: ${type}` : ''}${def ? ` = ${def}` : ''}`;
    case 'javascript': return `${name}${def ? ` = ${def}` : ''}`;
    case 'kotlin': return `${name}: ${type || guessType(def, lang)}${def ? ` = ${def}` : ''}`;
    case 'java': return `${type || guessType(def, lang)} ${name}`; // Java has no default values
    default: return `${type || guessType(def, lang)} ${name}${def ? ` = ${def}` : ''}`; // C#, C++
  }
}

export function formatParams(ps: Param[], lang: string): string {
  return ps.filter((p) => p.name.trim()).map((p) => formatParam(p, lang)).join(', ');
}

/** Languages whose functions declare a return type, and how an empty one is written. */
export const RETURN_TYPES: Record<string, { none: string }> = {
  python: { none: '' }, java: { none: 'void' }, csharp: { none: 'void' }, cpp: { none: 'void' }, kotlin: { none: '' },
};
