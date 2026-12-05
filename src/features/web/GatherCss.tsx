/**
 * "Gather CSS in one place" for a page: its <style> blocks (and, if wanted, its style="" attributes and other
 * linked stylesheets) moved into one stylesheet or one <style>, rules with the same selector merged. The result is
 * checked against the cascade first; what would change the page stays where it is. The place chosen becomes the
 * project's home for new CSS (where CSS written from the map and the cards goes).
 */
import { useMemo, useState } from 'react';
import { useT } from '../../shared/i18n';
import { useApp } from '../../state/store';
import { Modal } from '../../shared/ui/Modal';
import { webModel } from '../../core/web/model';
import { styleBlocks } from '../../core/web/edit';
import { gatherCss, type GatherReport } from '../../core/web/gather';
import { applyFileEdits } from '../../state/actions';
import { GatherResult } from './RuleCard';
import { inp } from './ui';

export function GatherCssDialog({ page, onClose }: { page: string; onClose: () => void }) {
  const t = useT();
  const files = useApp((s) => s.project!.files);
  const m = useMemo(() => webModel(files, page), [files, page]);
  const sheets = useMemo(() => files.filter((f) => f.lang === 'css' || /\.css$/i.test(f.path)).map((f) => f.path), [files]);
  const linked = m?.css.sources.filter((s) => s.kind === 'external').map((s) => s.path) || [];
  const home = useApp((s) => s.project?.cssHome);
  const dir = page.includes('/') ? page.slice(0, page.lastIndexOf('/') + 1) : '';
  // what the list shows is what is used: an existing place, else a new file (style.css next to the page)
  const [target, setTarget] = useState<string>(() => (home && (home === '<style>' || sheets.includes(home)) ? home : linked[0] || sheets[0] || '__new__'));
  const [newPath, setNewPath] = useState(dir + 'style.css');
  const [inline, setInline] = useState(false);
  const [external, setExternal] = useState(false);
  const [report, setReport] = useState<GatherReport | null>(null);
  if (!m) return null;
  const counts = { blocks: styleBlocks(m).length, inline: m.css.inline.size, linked: linked.length };
  const path = target === '__new__' ? newPath.trim() : target;
  const check = () => setReport(gatherCss(files, page, { target: path === '<style>' ? { kind: 'internal' } : { kind: 'external', path }, inline, external }));
  const apply = () => {
    if (!report) return;
    applyFileEdits(report.edits);
    useApp.getState().patchProject({ cssHome: path });
    useApp.getState().log_('info', t(`جُمع ${report.moved.length} جزء CSS في ${path}.`, `Gathered ${report.moved.length} piece(s) of CSS in ${path}.`));
    onClose();
  };
  return (
    <Modal title={t('جمع CSS في مكان واحد', 'Gather CSS in one place')} onClose={onClose}>
      <div className="space-y-3 text-[13px]" data-gather-dialog>
        <p className="text-muted">{t(
          `في هذه الصفحة: ${counts.linked} ملف مرتبط، ${counts.blocks} وسم <style>، ${counts.inline} سمة style="". يُنقل الكود دون تغيير شكل الصفحة: ما قد يغيّرها يبقى في مكانه مع السبب.`,
          `This page has ${counts.linked} linked stylesheet(s), ${counts.blocks} <style> block(s) and ${counts.inline} style="" attribute(s). CSS is moved only where the page keeps the same look; what would change it stays where it is, with the reason.`)}</p>
        <label className="block">
          <span className="label">{t('اجمعها في', 'Gather into')}</span>
          <select className={`${inp} w-full`} value={target} onChange={(e) => { setTarget(e.target.value); setReport(null); }} aria-label={t('اجمعها في', 'Gather into')}>
            {sheets.map((p) => <option key={p} value={p}>{p}{linked.includes(p) ? '' : t(' (سيُربط)', ' (will be linked)')}</option>)}
            <option value="<style>">{t('<style> في الصفحة', '<style> of the page')}</option>
            <option value="__new__">{t('ملف جديد…', 'New file…')}</option>
          </select>
        </label>
        {target === '__new__' && <input className={`${inp} w-full`} value={newPath} onChange={(e) => { setNewPath(e.target.value); setReport(null); }} aria-label={t('اسم الملف الجديد', 'New file name')} />}
        <fieldset className="space-y-1">
          <legend className="label">{t('ما يُجمع', 'What is gathered')}</legend>
          <label className="flex items-center gap-2 text-muted"><input type="checkbox" checked disabled className="h-4 w-4" />{t('وسوم <style> في الصفحة', 'The <style> blocks of the page')}</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={inline} onChange={(e) => { setInline(e.target.checked); setReport(null); }} />{t('سمات style="" (تصبح قواعد #id)', 'style="" attributes (they become #id rules)')}</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={external} onChange={(e) => { setExternal(e.target.checked); setReport(null); }} />{t('ملفات CSS الأخرى المرتبطة', 'The other linked stylesheets')}</label>
        </fieldset>
        {!report && <div className="flex justify-end"><button className="btn btn-primary h-9" onClick={check} data-gather-check>{t('افحص', 'Check')}</button></div>}
        {report && <GatherResult report={report} onApply={apply} onCancel={() => setReport(null)} />}
        <p className="text-[11.5px] text-muted">{t('المكان الذي تختاره يصبح مكان CSS الجديد الذي تكتبه من الخريطة والبطاقات.', 'The place you choose becomes where new CSS written from the map and the cards goes.')}</p>
      </div>
    </Modal>
  );
}
