/**
 * Visual language of the mind map: branch colours, typography per depth and text measurement.
 * Kept free of React so the layout can be unit-tested.
 */

/** One colour per main branch (cycled). Chosen to read well with white text and as a line colour. */
export const BRANCH_COLORS = ['#4F7DF3', '#F0803C', '#22A06B', '#E5484D', '#8E5BE8', '#E2A400', '#0EA5B7', '#D9489E'];

export interface DepthStyle {
  font: number;        // px
  weight: number;
  lineHeight: number;  // px
  padX: number;
  padY: number;
  maxWidth: number;
  boxed: boolean;      // filled box (root / main topics) vs. underline topic
}

/** Typography and spacing of a topic. Deep topics are underlined, unless a shape/layout asks for a box. */
export function nodeStyle(depth: number, boxed = depth <= 1): DepthStyle {
  if (depth === 0) return { font: 19, weight: 700, lineHeight: 26, padX: 22, padY: 14, maxWidth: 340, boxed: true };
  if (depth === 1) return { font: 15, weight: 600, lineHeight: 21, padX: 14, padY: 8, maxWidth: 280, boxed: true };
  if (boxed) return { font: 13.5, weight: 500, lineHeight: 19, padX: 11, padY: 6, maxWidth: 280, boxed: true };
  return { font: depth === 2 ? 14 : 13.5, weight: 500, lineHeight: 20, padX: 6, padY: 4, maxWidth: 300, boxed: false };
}

/** Font size actually used for a label (code labels are one pixel smaller in monospace). */
export const fontSize = (st: DepthStyle, mono: boolean, depth: number) => (mono && depth >= 2 ? st.font - 1 : st.font);

export const MONO_FONT = '"IBM Plex Mono", ui-monospace, monospace';
export const SANS_FONT = '"IBM Plex Sans Arabic", system-ui, sans-serif';

let ctx: CanvasRenderingContext2D | null = null;
const cache = new Map<string, number>();

function textWidth(text: string, font: string): number {
  const key = font + '|' + text;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  if (!ctx && typeof document !== 'undefined') ctx = document.createElement('canvas').getContext('2d');
  let w: number;
  if (ctx) { ctx.font = font; w = ctx.measureText(text).width; }
  else w = text.length * parseFloat(font.match(/(\d+(\.\d+)?)px/)?.[1] || '14') * 0.58; // node / tests
  if (cache.size > 20000) cache.clear();
  cache.set(key, w);
  return w;
}

export function clearMeasureCache() { cache.clear(); }

/** True when a label is drawn in the monospace font (code topics below the main branches). */
export const isMono = (mono: boolean, depth: number) => mono && depth >= 2;

let fontsP: Promise<void> | null = null;
/** Loads every face the map measures with, so canvas measurement matches the DOM. */
export function loadMapFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  if (!fontsP) {
    const faces = ['400', '500', '600', '700'].map((w) => `${w} 14px "IBM Plex Sans Arabic"`).concat(['400 13px "IBM Plex Mono"', '500 13px "IBM Plex Mono"']);
    fontsP = Promise.all(faces.map((f) => document.fonts.load(f).catch(() => []))).then(() => { cache.clear(); });
  }
  return fontsP;
}

/** Wraps a label into lines that fit `max` px and returns the box size the node needs. */
export function measureLabel(label: string, depth: number, st: DepthStyle, mono: boolean, extra = 0): { w: number; h: number; lines: number } {
  const size = fontSize(st, mono, depth);
  const font = `${st.weight} ${size}px ${isMono(mono, depth) ? MONO_FONT : SANS_FONT}`;
  const inner = st.maxWidth - st.padX * 2 - extra;
  let lines = 0, widest = 0;
  for (const para of (label || ' ').split('\n')) {
    const words = para.split(/(\s+)/);
    let cur = '';
    for (const w of words) {
      const next = cur + w;
      if (cur && textWidth(next.trimEnd(), font) > inner) {
        widest = Math.max(widest, textWidth(cur.trimEnd(), font)); lines++;
        cur = w.trimStart();
        // a single very long token: hard-wrap
        while (textWidth(cur, font) > inner && cur.length > 1) {
          let cut = cur.length - 1;
          while (cut > 1 && textWidth(cur.slice(0, cut), font) > inner) cut--;
          widest = Math.max(widest, textWidth(cur.slice(0, cut), font)); lines++;
          cur = cur.slice(cut);
        }
      } else cur = next;
    }
    widest = Math.max(widest, textWidth(cur.trimEnd(), font)); lines++;
  }
  const w = Math.ceil(Math.min(inner, widest) + st.padX * 2 + extra + 3);
  const h = Math.ceil(lines * st.lineHeight + st.padY * 2 + (st.boxed ? 0 : 2));
  return { w: Math.max(w, depth === 0 ? 120 : depth === 1 ? 64 : 28), h, lines };
}
