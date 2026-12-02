export const TASKS: { id: string; ar: string; en: string }[];
export function buildSystem(task: string, level?: number, lang?: string): string;
export function buildUser(message: string, context?: { code?: string; file?: string; language?: string; selected?: string; target?: string }): string;
export function validateOutline(obj: unknown): string | null;
export function extractJson(text: string): unknown;
