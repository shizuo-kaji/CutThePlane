import { PUZZLES } from '../core';
import { useGameStore } from '../hooks/useGameStore';
import { useT } from '../i18n';

export function MoveHistoryPanel() {
  const history = useGameStore((s) => s.history);
  const cursor = useGameStore((s) => s.cursor);
  const activePuzzleId = useGameStore((s) => s.activePuzzleId);
  const jumpToMove = useGameStore((s) => s.jumpToMove);
  const undo = useGameStore((s) => s.undo);
  const redo = useGameStore((s) => s.redo);
  const { t } = useT();
  const totalMoves = history.length - 1;
  const spec = activePuzzleId ? PUZZLES.find((p) => p.id === activePuzzleId) : null;
  const minCursor = spec ? spec.setupMoves.length : 0;

  return (
    <section className="history-panel" aria-label={t('history.title')}>
      <div className="section-kicker">
        <span>{t('history.title')}</span>
        {cursor < totalMoves && (
          <span className="mode-pill">{t('history.viewingPast', { cursor, total: totalMoves })}</span>
        )}
      </div>
      <div className="history-controls">
        <button type="button" onClick={() => jumpToMove(minCursor)} disabled={cursor <= minCursor} title={t('history.first')}>
          « {t('history.first')}
        </button>
        <button type="button" onClick={undo} disabled={cursor <= minCursor} title={t('history.prev')}>
          ‹ {t('history.prev')}
        </button>
        <button type="button" onClick={redo} disabled={cursor >= totalMoves} title={t('history.next')}>
          {t('history.next')} ›
        </button>
        <button type="button" onClick={() => jumpToMove(totalMoves)} disabled={cursor >= totalMoves} title={t('history.last')}>
          {t('history.last')} »
        </button>
      </div>
      {totalMoves === 0 ? (
        <p className="field-note" style={{ marginTop: 8 }}>{t('history.empty')}</p>
      ) : (
        <div className="history-list" role="list">
          {minCursor === 0 && (
            <button
              type="button"
              className={`history-chip${cursor === 0 ? ' active' : ''}`}
              onClick={() => jumpToMove(0)}
            >
              {t('history.start')}
            </button>
          )}
          {history.slice(1).map((state, idx) => {
            const moveIndex = idx + 1;
            if (moveIndex < minCursor) return null;
            const player = idx % 2;
            return (
              <button
                key={moveIndex}
                type="button"
                className={`history-chip player-${player}${cursor === moveIndex ? ' active' : ''}`}
                onClick={() => jumpToMove(moveIndex)}
              >
                <span className={`player-dot${player === 1 ? ' shape-square' : ''}`} />
                {t('history.moveItem', { num: moveIndex, player: player + 1, rooms: state.rooms })}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
