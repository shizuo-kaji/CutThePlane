import { useId } from 'react';
import { AI_LEVEL_KEYS } from '../ai/levels';
import type { AiLevel } from '../ai/levels';
import type { PlayerIndex } from '../core';
import { useT } from '../i18n';

export function AiLevelSelect({ player, value, onChange, compact = false }: {
  player: PlayerIndex;
  value: AiLevel;
  onChange(level: AiLevel): void;
  compact?: boolean;
}) {
  const descriptionId = useId();
  const { t } = useT();
  const desc = t(`ai.${value}.desc` as const);
  return <div className={`ai-level-control${compact ? ' compact' : ''}`}>
    <label>
      <span>{t('ai.level')}</span>
      <select
        aria-label={t('ai.levelAria', { player: player + 1 })}
        aria-describedby={compact ? undefined : descriptionId}
        title={desc}
        value={value}
        onChange={(event) => onChange(event.target.value as AiLevel)}
      >
        {AI_LEVEL_KEYS.map((level) => (
          <option key={level} value={level}>{t(`ai.${level}.label` as const)}</option>
        ))}
      </select>
    </label>
    {!compact && <p className="field-note" id={descriptionId}>{desc}</p>}
  </div>;
}
