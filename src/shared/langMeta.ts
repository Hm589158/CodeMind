import { LANG_BY_ID } from '../core/languages';

/** Display information for the 8 languages: colour dot, short name and group. */
export const LANG_COLORS: Record<string, string> = { python: '#3572A5', javascript: '#E2B400', java: '#B07219', kotlin: '#A97BFF', csharp: '#178600', cpp: '#F34B7D', html: '#E34C26', css: '#563D7C' };
export const PROGRAMMING = ['python', 'javascript', 'java', 'kotlin', 'csharp', 'cpp'] as const;
export const WEB = ['html', 'css'] as const;
export const langName = (id: string) => LANG_BY_ID[id]?.name || id;
