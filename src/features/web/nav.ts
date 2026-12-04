/**
 * Moving between the views of a web page: an element on the map, a line of CSS or JavaScript in the code editor,
 * and the element in the live preview. The workspace and the preview listen for these requests.
 */
import { useMemo } from 'react';
import { useApp, currentRoot, type ProjectFile } from '../../state/store';
import { applyFileEdits } from '../../state/actions';
import { walk, type CNode } from '../../core/types';
import { webModel, type WebModel } from '../../core/web/model';
import { elementAt, type El } from '../../core/web/dom';
import type { EditResult } from '../../core/web/edit';

const NO_FILES: ProjectFile[] = [];
/** The connected model of a page (recomputed when any project file changes). */
export function useWebModel(pagePath: string | undefined): WebModel | null {
  const files = useApp((s) => s.project?.files || NO_FILES);
  return useMemo(() => (pagePath ? webModel(files, pagePath) : null), [files, pagePath]);
}

/** The element of the page a map topic stands for. */
export function elementOf(m: WebModel | null, node: CNode | null): El | undefined {
  const at = node?.ranges?.node?.start.index;
  return m && at !== undefined ? elementAt(m.dom, at) : undefined;
}

/** Select the element's topic on the map (the map centres on it). */
export function selectElement(el: El): boolean {
  const s = useApp.getState();
  const root = currentRoot(s);
  if (!root) return false;
  let hit: CNode | null = null;
  walk(root, (n) => { if (!hit && n.kind === 'element' && n.ranges?.node?.start.index === el.start) hit = n; });
  if (!hit) return false;
  s.select((hit as CNode).id);
  return true;
}

/** Open a file in the code editor at a line. */
export function revealCode(path: string, line: number) {
  const s = useApp.getState();
  if (s.project && s.project.activeFile !== path && s.project.files.some((f) => f.path === path)) s.setActiveFile(path);
  window.dispatchEvent(new CustomEvent('cm-reveal', { detail: { path, line } }));
}

/** the last request, for a preview that opens after it was made */
export const previewRequest: { current: { orders?: number[]; selector?: string } | null } = { current: null };
/** Show elements in the live preview (by their place in the page, or by a selector for elements made at run time). */
export function showInPreview(target: { orders?: number[]; selector?: string }) {
  previewRequest.current = target;
  window.dispatchEvent(new CustomEvent('cm-preview', { detail: target }));
}

/** Apply an edit: one undo step for every file it changes. Returns the error to show (the form keeps what was typed). */
export function applyEdit(r: EditResult): string | undefined {
  if (r.error) return r.error;
  if (!r.edits.length) return undefined;
  applyFileEdits(r.edits);
  const s = useApp.getState();
  for (const w of r.warnings) s.log_('info', w);
  return undefined;
}

/** A request to open a tab of an element's card (from a badge on the map): the card may mount after it is made. */
export const cardTabRequest: { ref: string; tab: 'style' | 'js'; at: number } = { ref: '', tab: 'style', at: 0 };
export function openCardTab(ref: string, tab: 'style' | 'js') {
  Object.assign(cardTabRequest, { ref, tab, at: Date.now() });
  useApp.getState().select(ref);
  window.dispatchEvent(new CustomEvent('cm-card-tab', { detail: { ref, tab } }));
}
