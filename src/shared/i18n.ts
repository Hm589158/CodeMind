import { useApp } from '../state/store';
/** Inline bilingual strings: tr('عربي', 'English'). Keeps both languages complete at every call site. */
export function useT() {
  const lang = useApp((s) => s.settings.lang);
  return (ar: string, en: string) => (lang === 'ar' ? ar : en);
}
export function trNow(ar: string, en: string) { return useApp.getState().settings.lang === 'ar' ? ar : en; }
