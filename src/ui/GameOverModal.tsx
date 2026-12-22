import { isPuzzleSolved, PUZZLES } from '../core';
import type { GameState } from '../core';
import { useGameStore } from '../hooks/useGameStore';
import { useT } from '../i18n';
import { Modal } from './Modal';

export function GameOverModal({ open, game, onClose, onRestart, onSettings, onPuzzles }: {
  open: boolean;
  game: GameState;
  onClose(): void;
  onRestart(): void;
  onSettings(): void;
  onPuzzles?(): void;
}) {
  const activePuzzleId = useGameStore((s) => s.activePuzzleId);
  const { t } = useT();
  const draw = game.winner === null;
  const puzzle = activePuzzleId ? PUZZLES.find((p) => p.id === activePuzzleId) : null;
  const puzzleSolved = puzzle ? isPuzzleSolved(puzzle, game) : false;

  const reason = game.endReason === 'capacity'
    ? t('gameOver.reasonCapacity')
    : game.endReason === 'no_moves'
      ? t('gameOver.reasonNoMoves')
      : game.config.rule === 'race'
        ? t('gameOver.reasonRace', { player: game.winner! + 1 })
        : t('gameOver.reasonAvoid', { player: game.loser! + 1 });

  return (
    <Modal open={open} title={draw ? t('gameOver.drawTitle') : t('gameOver.winTitle', { player: game.winner! + 1 })} onClose={onClose}>
      <div className="modal-body result-body">
        {puzzle && (
          <div className={`puzzle-result-badge ${puzzleSolved ? 'solved' : 'retry'}`}>
            {puzzleSolved ? `✓ ${t('gameOver.puzzleSolved')}` : t('gameOver.puzzleRetry')}
          </div>
        )}
        <div className="result-score">
          {game.rooms}
          <span> / {game.config.targetRooms} {t('hud.roomsUnit')}</span>
        </div>
        <p>{reason}</p>
        <p className="muted">
          {t('gameOver.summary', {
            moves: game.moveNumber,
            plural: game.moveNumber === 1 ? '' : 's',
            rule: game.config.rule === 'race' ? t('settings.raceTitle') : t('settings.avoidanceTitle'),
            scoring: game.config.scoring === 'plane' ? t('hud.countPlane') : t('hud.countBoard'),
          })}
        </p>
        <button type="button" className="text-button" onClick={onClose}>{t('gameOver.keepExploring')}</button>
      </div>
      <footer className="modal-footer">
        {puzzle && onPuzzles ? (
          <button type="button" className="secondary" onClick={onPuzzles}>{t('gameOver.nextPuzzle')}</button>
        ) : (
          <button type="button" className="secondary" onClick={onSettings}>{t('gameOver.changeRules')}</button>
        )}
        <button type="button" className="primary" onClick={onRestart}>{t('gameOver.playAgain')}</button>
      </footer>
    </Modal>
  );
}
