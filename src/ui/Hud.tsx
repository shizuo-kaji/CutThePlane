import { directionKey, directionUsage } from '../core';
import { useGameStore } from '../hooks/useGameStore';
import { useT } from '../i18n';
import { AiLevelSelect } from './AiLevelSelect';
import { DirectionIcon } from './DirectionIcon';
import { directionLabel } from './directionLabel';
import { MoveHistoryPanel } from './MoveHistoryPanel';

export function Hud({ onSettings }: { onSettings(): void }) {
  const game = useGameStore((s) => s.game);
  const aiPlayers = useGameStore((s) => s.aiPlayers);
  const aiLevels = useGameStore((s) => s.aiLevels);
  const setAiLevel = useGameStore((s) => s.setAiLevel);
  const thinking = useGameStore((s) => s.aiThinking);
  const setAiPlayer = useGameStore((s) => s.setAiPlayer);
  const { t, locale } = useT();
  const { config } = game;
  const remaining = Math.max(0, config.targetRooms - game.rooms);
  const status = game.status === 'finished'
    ? game.winner === null
      ? t('hud.draw')
      : t('hud.playerWins', { player: game.winner + 1 })
    : thinking
      ? t('hud.playerThinking', { player: game.turn + 1 })
      : t('hud.playerToMove', { player: game.turn + 1 });

  return (
    <aside className="side-panel">
      <section className="score-panel" aria-label={t('hud.scoreSection')}>
        <div className="section-kicker">
          <span>{t('hud.roomCount')}</span>
          <span className="mode-pill">{config.rule === 'race' ? t('hud.race') : t('hud.avoidance')}</span>
        </div>
        <div className="score-line" aria-live="polite" aria-atomic="true">
          <strong key={game.rooms} className="score-number">{game.rooms}</strong>
          <span>/ {config.targetRooms}<small>{t('hud.roomsUnit')}</small></span>
        </div>
        <div
          className="progress-track"
          role="progressbar"
          aria-label={t('hud.progressLabel')}
          aria-valuenow={game.rooms}
          aria-valuemin={0}
          aria-valuemax={Math.max(game.rooms, config.targetRooms)}
        >
          <span style={{ width: `${Math.min(100, (game.rooms / config.targetRooms) * 100)}%` }} />
        </div>
        <p className="score-caption">
          {t(config.rule === 'race' ? 'hud.reachFirst' : 'hud.stayBelow', {
            target: config.targetRooms,
            status: remaining > 0 ? t('hud.toGo', { count: remaining }) : t('hud.targetReached'),
          })}
        </p>
      </section>

      <section className="players-section" aria-label={t('hud.playersSection')}>
        <div className="section-kicker">
          <span aria-live="polite">{status}</span>
          <span>{t('hud.moveBadge', { move: game.moveNumber })}</span>
        </div>
        <div className="player-panel">
          {([0, 1] as const).map((player) => (
            <div key={player} className={`player-card player-${player}${game.status === 'playing' && game.turn === player ? ' is-current' : ''}`}>
              <div className="player-name">
                <span className={`player-dot${player === 1 ? ' shape-square' : ''}`} />
                {t('hud.playerName', { player: player + 1 })}
                {game.winner === player && <span aria-label={t('hud.winner')}>★</span>}
              </div>
              <div className="player-settings">
                <select
                  aria-label={t('hud.playerControl', { player: player + 1 })}
                  value={aiPlayers[player] ? 'computer' : 'human'}
                  onChange={(e) => setAiPlayer(player, e.target.value === 'computer')}
                >
                  <option value="human">{t('hud.human')}</option>
                  <option value="computer">{t('hud.computer')}</option>
                </select>
                {aiPlayers[player] && (
                  <AiLevelSelect player={player} value={aiLevels[player]} onChange={(level) => setAiLevel(player, level)} compact />
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      <MoveHistoryPanel />

      <section className="rules-panel" aria-label={t('hud.rulesSection')}>
        <div className="section-kicker">
          <span>{t('hud.yourRules')}</span>
          <button type="button" className="text-button" onClick={onSettings}>{t('hud.change')}</button>
        </div>
        <dl className="rule-summary">
          <div>
            <dt>{t('hud.count')}</dt>
            <dd>{config.scoring === 'board' ? t('hud.countBoard') : t('hud.countPlane')}</dd>
          </div>
          <div>
            <dt>{t('hud.triplePoints')}</dt>
            <dd>{config.allowTriplePoints ? t('hud.allowed') : t('hud.notAllowed')}</dd>
          </div>
          <div>
            <dt>{t('hud.capacity')}</dt>
            <dd>{config.capacities ? t('hud.limited') : t('hud.unlimited')}</dd>
          </div>
        </dl>
        <div className="direction-summary" aria-label={t('hud.directionUsage')}>
          {config.directions.map((d) => (
            <div className="direction-stat" key={directionKey(d)} title={directionLabel(d, locale)}>
              <DirectionIcon direction={d} />
              <span>
                {directionUsage(game, d)}
                <small> / {config.capacities?.[directionKey(d)] ?? '∞'}</small>
              </span>
            </div>
          ))}
        </div>
        <p className="field-note">{t('hud.capacityFootnote')}</p>
      </section>

      <div className="strategy-note">
        <span aria-hidden="true">✳</span>
        <p>{config.rule === 'race' ? t('hud.strategyRace') : t('hud.strategyAvoid')}</p>
      </div>
    </aside>
  );
}
