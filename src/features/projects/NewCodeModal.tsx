import { useState } from 'react';
import { FileCode2, Sparkles } from 'lucide-react';
import { useApp } from '../../state/store';
import { useT } from '../../shared/i18n';
import { Modal } from '../../shared/ui/Modal';
import { LangDot } from '../../shared/ui/LanguagePicker';
import { PROGRAMMING, WEB, langName } from '../../shared/langMeta';
import { langFromFilename, LANG_BY_ID } from '../../core/languages';
import { createProject } from '../../state/actions';
import { CODE_SAMPLES, WEB_EXAMPLE, starterContent } from './templates';

/** "Map from code": choose the language first, then start empty or from an example. */
export function NewCodeModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  const s = useApp();
  const [lang, setLang] = useState<string>(LANG_BY_ID[s.settings.defaultTarget] ? s.settings.defaultTarget : 'python');
  const sample = CODE_SAMPLES.find((c) => langFromFilename(c.file)?.id === lang);
  const start = (example: boolean) => {
    onClose();
    const name = `${langName(lang)} ${t('مشروع', 'project')}`;
    if (example && lang === 'html') createProject({ name, mode: 'code', files: WEB_EXAMPLE.map((f) => ({ ...f })) });
    else if (example && sample) createProject({ name, mode: 'code', files: [{ path: sample.file, content: sample.content, lang }] });
    else createProject({ name, mode: 'code', lang, content: starterContent(lang) });
  };
  const cell = (id: string) => (
    <button key={id} role="radio" aria-checked={lang === id} onClick={() => setLang(id)} onDoubleClick={() => start(true)}
      className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-start transition ${lang === id ? 'border-brand bg-brand-soft' : 'border-line hover:bg-hover'}`}>
      <LangDot id={id} size={12} /><span className={`text-[14px] ${lang === id ? 'font-semibold text-brand' : ''}`}>{langName(id)}</span>
    </button>
  );
  return (
    <Modal title={t('خريطة من كود — اختر اللغة', 'Map from code — choose the language')} onClose={onClose}
      footer={<>
        <button className="btn" onClick={() => start(false)}><FileCode2 size={15} />{t('ابدأ بملف فارغ', 'Start with an empty file')}</button>
        <button className="btn btn-primary" onClick={() => start(true)} disabled={!sample}><Sparkles size={15} />{t('ابدأ بمثال', 'Start with an example')}</button>
      </>}>
      <div role="radiogroup" aria-label={t('لغة الكود', 'Code language')}>
        <div className="mb-1.5 text-[11px] uppercase tracking-wide text-muted">{t('لغات البرمجة', 'Programming')}</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{PROGRAMMING.map(cell)}</div>
        <div className="mb-1.5 mt-3 text-[11px] uppercase tracking-wide text-muted">{t('الويب', 'Web')}</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{WEB.map(cell)}</div>
      </div>
      <p className="mt-3 text-[12.5px] text-muted">{t('يمكنك تغيير لغة الملف لاحقًا من زر اللغة في أعلى مساحة العمل، أو لصق كود بأي لغة من «استيراد».', 'You can change the file language later from the language button at the top of the workspace, or paste code in any language with Import.')}</p>
    </Modal>
  );
}
