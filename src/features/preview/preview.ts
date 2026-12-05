import type { ProjectFile } from '../../state/store';
import { parseHtml } from '../../core/web/dom';
import { resolvePath, imports } from '../../core/web/css';

const base = (p: string) => p.split('/').pop() || p;
/** A file next to the page (not a web address): it can only come from the project. */
const isLocal = (u: string) => !/^([a-z][\w+.-]*:|\/\/)/i.test(u);

/**
 * Builds a self-contained page for the sandboxed preview: local stylesheets and scripts referenced by the HTML
 * are inlined from the project files (the preview frame has no access to the project's other files).
 */
/**
 * Inspect mode (the workspace preview): every element of the page is marked with its place in the source
 * (`data-cm-i`), and a small script inside the sandbox outlines the elements the app asks for and, in pick mode,
 * reports the element tapped. It only answers messages from the app's own window.
 */
const INSPECT = `<script data-cm-inspect>(() => {
  let boxes = [], pick = false;
  const clear = () => { boxes.forEach((b) => b.remove()); boxes = []; };
  const mark = (els) => {
    clear();
    els.forEach((e, i) => {
      const r = e.getBoundingClientRect(), d = document.createElement('div');
      d.setAttribute('data-cm-overlay', '');
      Object.assign(d.style, { position: 'absolute', left: (r.left + scrollX - 3) + 'px', top: (r.top + scrollY - 3) + 'px', width: (r.width + 6) + 'px', height: (r.height + 6) + 'px', outline: '2px solid #6d5efc', background: 'rgba(109,94,252,.14)', borderRadius: '4px', pointerEvents: 'none', zIndex: 2147483647 });
      document.body.appendChild(d); boxes.push(d);
      if (!i) e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  };
  addEventListener('message', (ev) => {
    if (ev.source !== parent) return;
    const d = ev.data || {};
    if (d.cm === 'highlight') {
      let els = [];
      (d.orders || []).forEach((o) => { const e = document.querySelector('[data-cm-i="' + Number(o) + '"]'); if (e) els.push(e); });
      if (d.selector) { try { els = els.concat([...document.querySelectorAll(d.selector)].filter((e) => !els.includes(e))); } catch (_) {} }
      mark(els);
    } else if (d.cm === 'clear') clear();
    else if (d.cm === 'pick-mode') { pick = !!d.on; document.documentElement.style.cursor = pick ? 'crosshair' : ''; }
  });
  document.addEventListener('click', (e) => {
    if (!pick && !e.altKey) return;
    const t = e.target.closest && e.target.closest('[data-cm-i]');
    if (!t) return;
    e.preventDefault(); e.stopPropagation();
    parent.postMessage({ cm: 'pick', order: Number(t.getAttribute('data-cm-i')) }, '*');
  }, true);
})();</script>`;

/** Mark each element with its place in the page source (inserted at the end of its opening tag). */
function markElements(html: string): string {
  const dom = parseHtml(html);
  let out = html;
  for (const el of [...dom.all].reverse()) {
    if (['html', 'head', 'meta', 'link', 'script', 'style', 'title', 'base'].includes(el.tag)) continue;
    out = out.slice(0, el.attrEnd) + ` data-cm-i="${el.order}"` + out.slice(el.attrEnd);
  }
  return out;
}

export function buildPreview(files: ProjectFile[], active: ProjectFile | undefined, opts: { inspect?: boolean } = {}): { html: string; note?: 'no-html' } {
  if (!active) return { html: '', note: 'no-html' };
  const page = active.lang === 'html' ? active : files.find((f) => f.lang === 'html');
  if (!page) return { html: '', note: 'no-html' };
  // `css/site.css?v=2` is the project file css/site.css (relative to the page), else a file of that name
  const find = (href: string, lang: string, from = page.path) => {
    const path = resolvePath(from, href);
    return files.find((f) => f.lang === lang && f.path === path) || files.find((f) => f.lang === lang && base(f.path) === base(path));
  };
  // a stylesheet with the files it @imports put in place (the preview cannot load them)
  const sheet = (css: ProjectFile, seen: Set<string> = new Set()): string => {
    if (seen.has(css.path)) return '';
    seen.add(css.path);
    let text = css.content;
    for (const im of imports(text).reverse()) {
      const f = find(im.href, 'css', css.path);
      if (!f) continue;
      const re = new RegExp(`@import\\s+(?:url\\(\\s*)?["']?${im.href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']?\\s*\\)?[^;]*;`);
      const inner = sheet(f, seen);
      text = text.replace(re, () => (im.media ? `@media ${im.media} {\n${inner}\n}` : inner));
    }
    return text;
  };
  let html = (opts.inspect ? markElements(page.content) : page.content)
    .replace(/<link\b[^>]*\brel=["']?stylesheet["']?[^>]*>/gi, (tag) => {
      const href = tag.match(/\bhref=["']?([^"'\s>]+)/i)?.[1];
      const css = href && find(href, 'css');
      const media = tag.match(/\bmedia=["']([^"']+)["']/i)?.[1];
      if (css) return `<style${media ? ` media="${media}"` : ''}>\n${sheet(css)}\n</style>`;
      return href && isLocal(href) ? `<!-- ${href} is not in the project -->` : tag;
    })
    .replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi, (tag, attrs: string, body: string) => {
      if (!/@import/i.test(body)) return tag;
      return `<style${attrs}>${sheet({ path: page.path, content: body, lang: 'css' } as ProjectFile)}</style>`;
    })
    .replace(/<script\b([^>]*)\bsrc=["']?([^"'\s>]+)["']?([^>]*)>\s*<\/script>/gi, (tag, a1: string, src: string, a2: string) => {
      const js = find(src, 'javascript');
      if (!js) return isLocal(src) ? `<!-- ${src} is not in the project -->` : tag;
      const attrs = `${a1} ${a2}`;
      const module = /\btype=["']?module/i.test(attrs);
      // defer / async keep their timing (a script in <head> that runs after the page is read): loaded as a data: script
      if (!module && /\b(defer|async)\b/i.test(attrs)) return `<script ${/\basync\b/i.test(attrs) ? 'async' : 'defer'} src="data:text/javascript;charset=utf-8,${encodeURIComponent(js.content)}"></script>`;
      return `<script${module ? ' type="module"' : ''}>\n${js.content.replace(/<\/script/gi, '<\\/script')}\n</script>`;
    });
  // a stylesheet being edited without being linked from the page is still applied
  if (active.lang === 'css' && !page.content.includes(base(active.path))) {
    const style = `<style>\n${active.content}\n</style>\n`;
    html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `${style}</head>`) : style + html;
  }
  if (opts.inspect) html = /<\/body\s*>/i.test(html) ? html.replace(/<\/body\s*>(?![\s\S]*<\/body)/i, (m) => INSPECT + m) : html + INSPECT;
  return { html };
}
