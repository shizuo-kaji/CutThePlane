import type { AiSpeed } from '../core';
import { useGameStore } from '../hooks/useGameStore';
import { useT } from '../i18n';

const SPEEDS: AiSpeed[] = ['slow', 'normal', 'fast'];

export function AiPlaybackBar() {
  const aiPlayers = useGameStore((s) => s.aiPlayers);
  const aiPaused = useGameStore((s) => s.aiPaused);
  const aiSpeed = useGameStore((s) => s.aiSpeed);
  const game = useGameStore((s) => s.game);
  const thinking = useGameStore((s) => s.aiThinking);
  const toggleAiPaused = useGameStore((s) => s.toggleAiPaused);
  const stepAi = useGameStore((s) => s.stepAi);
  const setAiSpeed = useGameStore((s) => s.setAiSpeed);
  const { t } = useT();

  if (!aiPlayers[0] && !aiPlayers[1]) return null;
  const aiTurn = game.status === 'playing' && aiPlayers[game.turn];

  return (
    <div className="ai-playback-bar" role="group" aria-label={t('ai.playback')}>
      <button
        type="button"
        className="secondary compact-btn"
        onClick={toggleAiPaused}
        disabled={game.status !== 'playing'}
      >
        {aiPaused ? `▶ ${t('ai.resume')}` : `❚❚ ${t('ai.pause')}`}
      </button>
      {aiPaused && aiTurn && (
        <button
          type="button"
          className="primary compact-btn"
          onClick={stepAi}
          disabled={thinking}
        >
          {t('ai.step')} ›
        </button>
      )}
      <div className="speed-group" aria-label={t('ai.speed')}>
        <span className="tool-label" style={{ marginRight: 4 }}>{t('ai.speed')}</span>
        {SPEEDS.map((speed) => (
          <button
            key={speed}
            type="button"
            className={`speed-btn${aiSpeed === speed ? ' active' : ''}`}
            aria-pressed={aiSpeed === speed}
            onClick={() => setAiSpeed(speed)}
          >
            {t(`ai.speed.${speed}` as const)}
          </button>
        ))}
      </div>
    </div>
  );
}
