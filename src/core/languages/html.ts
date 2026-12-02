import type { LangSpec } from './spec';

export const html: LangSpec = {
  id: 'html', name: 'HTML', exts: ['html', 'htm'], wasm: 'html', support: 'markup', codegen: false, run: null, comment: '<!--', indent: '  ',
  types: { element: 'element', script_element: 'element', style_element: 'element' },
  blocks: ['document', 'element'], calls: [], wrappers: [], bases: [], declVars: [], assigns: [],
  keywords: /(<!DOCTYPE html|<html|<div|<body)/i,
};
