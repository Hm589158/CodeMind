import type { Graph } from '../../core/diagrams';

/** What the export menu should capture: the active canvas registers itself here. */
export interface ExportTarget {
  el: HTMLElement;
  width?: number;
  height?: number;
  style?: Partial<CSSStyleDeclaration>;
}
export const exportTarget: { current: (() => ExportTarget | null) | null } = { current: null };

/** Last graph rendered by the diagram canvas (used for Mermaid export). */
export const lastGraph: { current: Graph | null } = { current: null };
