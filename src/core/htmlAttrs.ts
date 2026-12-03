/** HTML attribute lists: `charset="utf-8" defer data-x='1'` ⇄ [{ name, value }]. */
export interface Attr { name: string; value: string | null }

export function parseAttrs(s: string | undefined): Attr[] {
  const out: Attr[] = [];
  if (!s) return out;
  const re = /([^\s"'=<>`/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out.push({ name: m[1], value: m[2] ?? m[3] ?? m[4] ?? null });
  return out;
}

export function serializeAttrs(list: Attr[]): string {
  return list
    .filter((a) => a.name.trim())
    .map((a) => (a.value === null ? a.name.trim() : `${a.name.trim()}="${a.value.replace(/"/g, '&quot;')}"`))
    .join(' ');
}

/**
 * Text written into HTML: a bare `<` (not starting a tag) and a bare `&` (not starting an entity) are escaped;
 * tags and entities the author wrote stay as they are. Running it twice changes nothing.
 */
export function escapeHtmlText(s: string): string {
  return s.replace(/&(?![a-zA-Z][a-zA-Z0-9]*;|#\d+;|#x[0-9a-fA-F]+;)/g, '&amp;').replace(/<(?![a-zA-Z/!])/g, '&lt;');
}
