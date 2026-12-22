import { useT } from '../i18n';
import { Modal } from './Modal';

export function HelpModal({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t } = useT();
  return (
    <Modal open={open} title={t('help.title')} onClose={onClose}>
      <div className="modal-body help-body">
        <p>{t('help.intro')}</p>
        <ol className="rules-list">
          <li><strong>{t('help.step1Title')}</strong> {t('help.step1Body')}</li>
          <li><strong>{t('help.step2Title')}</strong> {t('help.step2Body')}</li>
          <li><strong>{t('help.step3Title')}</strong> {t('help.step3Body')}</li>
        </ol>
        <h3>{t('help.variationsHeading')}</h3>
        <p><strong>{t('help.boardStrong')}</strong> {t('help.boardText')}</p>
        <p><strong>{t('help.planeStrong')}</strong> {t('help.planeText')}</p>
        <p><strong>{t('help.tripleStrong')}</strong> {t('help.tripleText')}</p>
        <p><strong>{t('help.capacityStrong')}</strong> {t('help.capacityText')}</p>
        <p className="note-box">{t('help.noteBox')}</p>
        <h3>{t('help.inputHeading')}</h3>
        <p>{t('help.inputBody')}</p>
        <p>{t('help.aiBody')}</p>
      </div>
      <footer className="modal-footer">
        <button type="button" className="primary" onClick={onClose}>{t('help.close')}</button>
      </footer>
    </Modal>
  );
}
