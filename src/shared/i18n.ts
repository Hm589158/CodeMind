import { useApp } from '../state/store';
/** Inline bilingual strings: t(arabic, english). English is the default UI language; Arabic is optional. */
export function useT() {
  const lang = useApp((s) => s.settings.lang);
  return (ar: string, en: string) => (lang === 'ar' ? ar : en);
}
export function trNow(ar: string, en: string) { return useApp.getState().settings.lang === 'ar' ? ar : en; }
