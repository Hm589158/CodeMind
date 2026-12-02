import type { ProjectFile } from '../../state/store';

const base = (p: string) => p.split('/').pop() || p;
/** A file next to the page (not a web address): it can only come from the project. */
const isLocal = (u: string) => !/^([a-z][\w+.-]*:|\/\/)/i.test(u);

/**
 * Builds a self-contained page for the sandboxed preview: local stylesheets and scripts referenced by the HTML
 * are inlined from the project files (the preview frame has no access to the project's other files).
 */
export function buildPreview(files: ProjectFile[], active: ProjectFile | undefined): { html: string; note?: 'no-html' } {
  if (!active) return { html: '', note: 'no-html' };
  const page = active.lang === 'html' ? active : files.find((f) => f.lang === 'html');
  if (!page) return { html: '', note: 'no-html' };
  const find = (href: string, lang: string) => files.find((f) => f.lang === lang && (f.path === href.replace(/^\.\//, '') || base(f.path) === base(href)));
  let html = page.content
    .replace(/<link\b[^>]*\brel=["']?stylesheet["']?[^>]*>/gi, (tag) => {
      const href = tag.match(/\bhref=["']?([^"'\s>]+)/i)?.[1];
      const css = href && find(href, 'css');
      if (css) return `<style>\n${css.content}\n</style>`;
      return href && isLocal(href) ? `<!-- ${href} is not in the project -->` : tag;
    })
    .replace(/<script\b([^>]*)\bsrc=["']?([^"'\s>]+)["']?([^>]*)>\s*<\/script>/gi, (tag, _a, src) => {
      const js = find(src, 'javascript');
      if (js) return `<script>\n${js.content.replace(/<\/script/gi, '<\\/script')}\n</script>`;
      return isLocal(src) ? `<!-- ${src} is not in the project -->` : tag;
    });
  // a stylesheet being edited without being linked from the page is still applied
  if (active.lang === 'css' && !page.content.includes(base(active.path))) {
    const style = `<style>\n${active.content}\n</style>\n`;
    html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `${style}</head>`) : style + html;
  }
  return { html };
}
