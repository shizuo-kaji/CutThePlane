import { useMemo } from 'react';
import {
  addedRooms,
  candidateMoves,
  directionUsage,
  simplePlaneRooms,
  solveSimplePlane,
  validateMove,
} from '../core';
import { createLineFromPoints } from '../geom';
import { useGameStore } from '../hooks/useGameStore';
import { useT } from '../i18n';
import { DirectionIcon } from './DirectionIcon';
import { directionLabel } from './directionLabel';

export function AnalysisPanel() {
  const game = useGameStore((s) => s.game);
  const showAnalysis = useGameStore((s) => s.showAnalysis);
  const { t, locale } = useT();

  const counts = useMemo(
    () => game.config.directions.map((d) => directionUsage(game, d)),
    [game],
  );

  const dp = useMemo(
    () => (showAnalysis ? solveSimplePlane(game.config, counts, 30_000) : null),
    [showAnalysis, game.config, counts],
  );

  const moveStats = useMemo(() => {
    if (!showAnalysis || game.status !== 'playing') return null;
    const moves = candidateMoves(game.config);
    let legal = 0;
    let safe = 0;
    let wins = 0;
    let minGain = Infinity;
    let maxGain = -Infinity;
    for (const move of moves) {
      if (validateMove(game, move)) continue;
      legal += 1;
      const delta = addedRooms(game.config, game.lines, createLineFromPoints(move.a, move.b));
      if (delta < minGain) minGain = delta;
      if (delta > maxGain) maxGain = delta;
      const nextRooms = game.rooms + delta;
      if (nextRooms >= game.config.targetRooms) {
        if (game.config.rule === 'race') {
          wins += 1;
          safe += 1;
        }
      } else {
        safe += 1;
      }
    }
    return {
      legal,
      safe,
      wins,
      minGain: legal > 0 ? minGain : 0,
      maxGain: legal > 0 ? maxGain : 0,
    };
  }, [showAnalysis, game]);

  if (!showAnalysis) return null;

  const pairSum = counts.reduce((acc, m, i) => {
    let inner = 0;
    for (let j = i + 1; j < counts.length; j += 1) inner += m * counts[j];
    return acc + inner;
  }, 0);
  const sumM = counts.reduce((a, b) => a + b, 0);
  const formulaRooms = simplePlaneRooms(counts);

  const verdictKey = dp?.solved
    ? dp.value === 1
      ? 'analysis.dpWin'
      : dp.value === -1
        ? 'analysis.dpLoss'
        : 'analysis.dpDraw'
    : 'analysis.dpUnknown';
  const verdictClass = dp?.solved
    ? dp.value === 1
      ? 'win'
      : dp.value === -1
        ? 'loss'
        : 'draw'
    : '';

  return (
    <section className="analysis-panel" aria-label={t('analysis.title')}>
      <div className="section-kicker">
        <span>{t('analysis.title')}</span>
        <span>{t('analysis.countsVector', { vector: counts.join(', ') })}</span>
      </div>

      <div className="analysis-formula">
        R = 1 + Σmᵢ + Σmᵢmⱼ = 1 + {sumM} + {pairSum} = <strong>{formulaRooms}</strong>
      </div>

      {game.config.scoring === 'board' && (
        <p className="field-note">{t('analysis.boardNote')}</p>
      )}
      {game.config.allowTriplePoints && (
        <p className="field-note">{t('analysis.tripleActive')}</p>
      )}

      {dp?.applicable && game.status === 'playing' && (
        <>
          <div className={`analysis-verdict ${verdictClass}`}>{t(verdictKey)}</div>
          <div className="analysis-dir-grid">
            {dp.directions.map((entry) => {
              const dir = game.config.directions[entry.directionIndex];
              if (!entry.available) return null;
              return (
                <div
                  key={`${dir.dx},${dir.dy}`}
                  className={`analysis-dir-chip ${entry.outcome}`}
                  title={directionLabel(dir, locale)}
                >
                  <DirectionIcon direction={dir} />
                  <span>+{entry.gain}</span>
                  <span>→ {entry.nextRooms}</span>
                  <strong>{t(`analysis.outcome.${entry.outcome}` as const)}</strong>
                </div>
              );
            })}
          </div>
          <p className="field-note">{t('analysis.finiteNote')}</p>
        </>
      )}

      {moveStats && (
        <div className="field-note">
          <div>{t('analysis.summary', { legal: moveStats.legal, safe: moveStats.safe, wins: moveStats.wins })}</div>
          {moveStats.legal > 0 && (
            <div>{t('analysis.gainRange', { min: moveStats.minGain, max: moveStats.maxGain })}</div>
          )}
        </div>
      )}
    </section>
  );
}
