import type { LangSpec } from './spec';
import type { SupportLevel } from '../types';
import { dict } from '../types';
import { python } from './python';
import { javascript } from './javascript';
import { java } from './java';
import { kotlin } from './kotlin';
import { csharp } from './csharp';
import { cpp } from './cpp';
import { html } from './html';
import { css } from './css';

export * from './spec';

/**
 * The 8 languages supported by CodeMind.
 * Adding a language = a grammar in scripts/copy-grammars.mjs + one spec file + one entry here.
 */
export const LANGUAGES: LangSpec[] = [python, javascript, java, kotlin, csharp, cpp, html, css];

// node-type tables without inherited keys (a grammar node named `constructor` must not find Object's constructor)
for (const l of LANGUAGES) l.types = dict(l.types);

export const LANG_BY_ID: Record<string, LangSpec> = dict(Object.fromEntries(LANGUAGES.map((l) => [l.id, l])));

export function langFromFilename(file: string): LangSpec | undefined {
  const ext = file.split('.').pop() || '';
  return LANGUAGES.find((l) => l.exts.includes(ext)) || LANGUAGES.find((l) => l.exts.includes(ext.toLowerCase()));
}

/** Cheap keyword-based guess; refined in the engine by parse-error counts. Returns candidates ordered by score. */
export function guessLanguages(code: string): string[] {
  const scores: [string, number][] = [];
  for (const l of LANGUAGES) {
    const re = new RegExp(l.keywords.source, l.keywords.flags.includes('g') ? l.keywords.flags : l.keywords.flags + 'g');
    const m = code.match(re);
    if (m) scores.push([l.id, m.length]);
  }
  scores.sort((a, b) => b[1] - a[1]);
  return scores.map((s) => s[0]);
}

export const SUPPORT_LABEL: Record<SupportLevel, { ar: string; en: string }> = {
  full: { ar: 'تحليل كامل + توليد كود + مزامنة', en: 'Full analysis + code generation + sync' },
  markup: { ar: 'تحليل بنية العناصر والقواعد + مزامنة', en: 'Structure analysis + sync' },
};
