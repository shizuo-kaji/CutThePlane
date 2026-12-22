import { PUZZLES } from '../core';
import { useGameStore } from '../hooks/useGameStore';
import { useT } from '../i18n';
import type { TranslationKey } from '../i18n';
import { Modal } from './Modal';

export function PuzzleModal({ open, onClose }: { open: boolean; onClose(): void }) {
  const solvedPuzzles = useGameStore((s) => s.solvedPuzzles);
  const startPuzzle = useGameStore((s) => s.startPuzzle);
  const { t } = useT();

  return (
    <Modal open={open} title={t('puzzle.modalTitle')} onClose={onClose} wide>
      <div className="modal-body">
        <p className="muted">{t('puzzle.modalIntro')}</p>
        <div className="puzzle-list">
          {PUZZLES.map((puzzle) => {
            const solved = solvedPuzzles.includes(puzzle.id);
            return (
              <div key={puzzle.id} className={`puzzle-card${solved ? ' is-solved' : ''}`}>
                <div className="puzzle-card-meta">
                  <div className="puzzle-card-header">
                    <strong>{t(puzzle.titleKey as TranslationKey)}</strong>
                    <span className="difficulty-pill">
                      {t(`puzzle.difficulty.${puzzle.difficulty}` as TranslationKey)}
                    </span>
                    {solved && (
                      <span className="difficulty-pill solved">✓ {t('puzzle.solved')}</span>
                    )}
                  </div>
                  <p className="field-note">{t(puzzle.promptKey as TranslationKey)}</p>
                </div>
                <button
                  type="button"
                  className={solved ? 'secondary compact-btn' : 'primary compact-btn'}
                  onClick={() => {
                    startPuzzle(puzzle.id);
                    onClose();
                  }}
                >
                  {t('puzzle.play')}
                </button>
              </div>
            );
          })}
        </div>
      </div>
      <footer className="modal-footer">
        <button type="button" className="secondary" onClick={onClose}>{t('export.close')}</button>
      </footer>
    </Modal>
  );
}
