import { useState } from 'react';
import type { FormEvent } from 'react';
import type { AiLevel } from '../ai/levels';
import { canonicalDirections, createInitialState, DEFAULT_DIRECTIONS, directionKey } from '../core';
import type { Direction, GameConfig } from '../core';
import { useGameStore } from '../hooks/useGameStore';
import { useT } from '../i18n';
import type { TranslationKey } from '../i18n';
import { AiLevelSelect } from './AiLevelSelect';
import { DirectionIcon } from './DirectionIcon';
import { directionLabel } from './directionLabel';
import { Modal } from './Modal';

interface PresetSpec {
  name: 'classic' | 'simple' | 'race' | 'capacity';
  labelKey: TranslationKey;
  detailKey: TranslationKey;
  patch: Partial<GameConfig>;
}

const PRESETS: PresetSpec[] = [
  { name: 'classic', labelKey: 'preset.classic.label', detailKey: 'preset.classic.detail', patch: { scoring: 'board', rule: 'avoidance', allowTriplePoints: true, capacities: null } },
  { name: 'simple', labelKey: 'preset.simple.label', detailKey: 'preset.simple.detail', patch: { scoring: 'plane', rule: 'avoidance', allowTriplePoints: false, capacities: null } },
  { name: 'race', labelKey: 'preset.race.label', detailKey: 'preset.race.detail', patch: { scoring: 'plane', rule: 'race', allowTriplePoints: false, capacities: null } },
  { name: 'capacity', labelKey: 'preset.capacity.label', detailKey: 'preset.capacity.detail', patch: { scoring: 'plane', rule: 'avoidance', allowTriplePoints: true } },
];

function matchingPreset(draft: GameConfig): PresetSpec['name'] | null {
  if (draft.scoring === 'board' && draft.rule === 'avoidance' && draft.allowTriplePoints && draft.capacities === null) return 'classic';
  if (draft.scoring === 'plane' && draft.rule === 'avoidance' && !draft.allowTriplePoints && draft.capacities === null) return 'simple';
  if (draft.scoring === 'plane' && draft.rule === 'race' && !draft.allowTriplePoints && draft.capacities === null) return 'race';
  if (draft.scoring === 'plane' && draft.rule === 'avoidance' && draft.allowTriplePoints && draft.capacities !== null) return 'capacity';
  return null;
}

export function Controls({ onClose }: { onClose(): void }) {
  const game = useGameStore((s) => s.game);
  const currentPlayers = useGameStore((s) => s.aiPlayers);
  const currentLevels = useGameStore((s) => s.aiLevels);
  const start = useGameStore((s) => s.startNewGame);
  const { t, locale } = useT();

  const [draft, setDraft] = useState<GameConfig>({ ...game.config });
  const [players, setPlayers] = useState<[boolean, boolean]>([...currentPlayers]);
  const [levels, setLevels] = useState<[AiLevel, AiLevel]>([...currentLevels]);
  const originalDirections = game.config.directions.map(directionKey).join(';');
  const [custom, setCustom] = useState(
    ![DEFAULT_DIRECTIONS, DEFAULT_DIRECTIONS.slice(0, 2)].some(
      (dirs) => dirs.map(directionKey).join(';') === originalDirections,
    ),
  );
  const [directionText, setDirectionText] = useState(game.config.directions.map(directionKey).join('; '));
  const [customWarning, setCustomWarning] = useState('');
  const [error, setError] = useState('');

  const update = (patch: Partial<GameConfig>) => {
    setDraft((value) => ({ ...value, ...patch }));
    setError('');
  };

  const changeDirections = (directions: Direction[]) => {
    update({
      directions,
      capacities: draft.capacities
        ? Object.fromEntries(directions.map((d) => [directionKey(d), draft.capacities?.[directionKey(d)] ?? 3]))
        : null,
    });
    setDirectionText(directions.map(directionKey).join('; '));
    setCustomWarning('');
  };

  const parseCustom = (text: string) => {
    const pieces = text.trim().split(/[;\s]+/).filter(Boolean);
    if (!pieces.length || pieces.some((p) => !/^-?\d+,-?\d+$/.test(p))) {
      throw new Error(t('settings.customErrorSyntax'));
    }
    const dirs = canonicalDirections(
      pieces.map((p) => {
        const [dx, dy] = p.split(',').map(Number);
        return { dx, dy };
      }),
    );
    if (!dirs.length || dirs.length > 8) {
      throw new Error(t('settings.customErrorCount'));
    }
    return dirs;
  };

  const validateCustomLive = (text: string, size: number) => {
    try {
      const dirs = parseCustom(text);
      if (Number.isInteger(size) && dirs.some((d) => Math.max(Math.abs(d.dx), Math.abs(d.dy)) > size)) {
        setCustomWarning(t('settings.customErrorSize', { size }));
      } else {
        setCustomWarning('');
      }
      update({
        directions: dirs,
        capacities: draft.capacities
          ? Object.fromEntries(dirs.map((d) => [directionKey(d), draft.capacities?.[directionKey(d)] ?? 3]))
          : null,
      });
    } catch (caught) {
      setCustomWarning(caught instanceof Error ? caught.message : t('settings.customErrorSyntax'));
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    try {
      let directions = draft.directions;
      if (custom) {
        directions = parseCustom(directionText);
        if (directions.some((d) => Math.max(Math.abs(d.dx), Math.abs(d.dy)) > draft.size)) {
          throw new Error(t('settings.customErrorSize', { size: draft.size }));
        }
      }
      const config = {
        ...draft,
        directions,
        capacities: draft.capacities
          ? Object.fromEntries(directions.map((d) => [directionKey(d), draft.capacities?.[directionKey(d)] ?? 3]))
          : null,
      };
      createInitialState(config);
      start(config, players, levels);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('settings.customErrorSyntax'));
    }
  };

  const activePreset = matchingPreset(draft);

  return (
    <Modal open title={t('settings.title')} onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className="modal-body settings-body">
          <p className="muted">
            {t('settings.intro')}
            {activePreset === null && <> · <strong>{t('preset.customActive')}</strong></>}
          </p>
          <div className="preset-grid">
            {PRESETS.map((preset) => {
              const isActive = activePreset === preset.name;
              return (
                <button
                  key={preset.name}
                  type="button"
                  className={`preset-option${isActive ? ' active' : ''}`}
                  aria-pressed={isActive}
                  onClick={() => update({
                    ...preset.patch,
                    ...(preset.name === 'capacity'
                      ? { capacities: Object.fromEntries(draft.directions.map((d) => [directionKey(d), 3])) }
                      : {}),
                  })}
                >
                  <strong>{t(preset.labelKey)}</strong>
                  <span>{t(preset.detailKey)}</span>
                </button>
              );
            })}
          </div>

          <div className="settings-grid">
            <fieldset>
              <legend>{t('settings.ruleLegend')}</legend>
              <div className="choice-row">
                <button type="button" className={draft.rule === 'avoidance' ? 'choice active' : 'choice'} aria-pressed={draft.rule === 'avoidance'} onClick={() => update({ rule: 'avoidance' })}>
                  <strong>{t('settings.avoidanceTitle')}</strong>
                  <span>{t('settings.avoidanceDesc')}</span>
                </button>
                <button type="button" className={draft.rule === 'race' ? 'choice active' : 'choice'} aria-pressed={draft.rule === 'race'} onClick={() => update({ rule: 'race' })}>
                  <strong>{t('settings.raceTitle')}</strong>
                  <span>{t('settings.raceDesc')}</span>
                </button>
              </div>
            </fieldset>

            <fieldset>
              <legend>{t('settings.scoringLegend')}</legend>
              <div className="choice-row">
                <button type="button" className={draft.scoring === 'board' ? 'choice active' : 'choice'} aria-pressed={draft.scoring === 'board'} onClick={() => update({ scoring: 'board' })}>
                  <strong>{t('settings.boardTitle')}</strong>
                  <span>{t('settings.boardDesc')}</span>
                </button>
                <button type="button" className={draft.scoring === 'plane' ? 'choice active' : 'choice'} aria-pressed={draft.scoring === 'plane'} onClick={() => update({ scoring: 'plane' })}>
                  <strong>{t('settings.planeTitle')}</strong>
                  <span>{t('settings.planeDesc')}</span>
                </button>
              </div>
            </fieldset>

            <fieldset>
              <legend>{t('settings.intersectionsLegend')}</legend>
              <label className="toggle-line">
                <input type="checkbox" checked={draft.allowTriplePoints} onChange={(e) => update({ allowTriplePoints: e.target.checked })} />
                <span>{t('settings.allowTriple')}</span>
              </label>
              <p className="field-note">{t('settings.tripleNote')}</p>
            </fieldset>

            <fieldset>
              <legend>{t('settings.targetBoardLegend')}</legend>
              <div className="input-row">
                <label>
                  {t('settings.targetLabel')}
                  <input type="number" min="2" max="10000" required value={Number.isNaN(draft.targetRooms) ? '' : draft.targetRooms} onChange={(e) => update({ targetRooms: e.target.valueAsNumber })} />
                </label>
                <label>
                  {t('settings.boardSizeLabel')}
                  <input
                    type="number"
                    min="2"
                    max="61"
                    required
                    value={Number.isNaN(draft.size) ? '' : draft.size}
                    onChange={(e) => {
                      const nextSize = e.target.valueAsNumber;
                      update({ size: nextSize });
                      if (custom) validateCustomLive(directionText, nextSize);
                    }}
                  />
                </label>
              </div>
            </fieldset>

            <fieldset className="full-width">
              <legend>{t('settings.directionsLegend')}</legend>
              <div className="direction-settings">
                <label>
                  {t('settings.allowedDirections')}
                  <select
                    value={custom ? 'custom' : draft.directions.length === 2 ? 'orthogonal' : 'diagonals'}
                    onChange={(e) => {
                      if (e.target.value === 'custom') {
                        setCustom(true);
                        validateCustomLive(directionText, draft.size);
                      } else {
                        setCustom(false);
                        changeDirections(e.target.value === 'orthogonal' ? DEFAULT_DIRECTIONS.slice(0, 2) : DEFAULT_DIRECTIONS);
                      }
                    }}
                  >
                    <option value="orthogonal">{t('settings.dirOrthogonal')}</option>
                    <option value="diagonals">{t('settings.dirDiagonals')}</option>
                    <option value="custom">{t('settings.dirCustom')}</option>
                  </select>
                </label>
                <label className="toggle-line">
                  <input
                    type="checkbox"
                    checked={draft.capacities !== null}
                    onChange={(e) => update({ capacities: e.target.checked ? Object.fromEntries(draft.directions.map((d) => [directionKey(d), 3])) : null })}
                  />
                  {t('settings.limitPerDirection')}
                </label>
              </div>

              {custom && (
                <label className="custom-input">
                  {t('settings.customLabel')}
                  <input
                    value={directionText}
                    onChange={(e) => {
                      const text = e.target.value;
                      setDirectionText(text);
                      setError('');
                      validateCustomLive(text, draft.size);
                    }}
                    placeholder="1,0; 0,1; 1,1; 1,-1"
                  />
                  <span className="field-note">{t('settings.customNote')}</span>
                  {customWarning && <span className="inline-error" role="alert">{customWarning}</span>}
                </label>
              )}

              {draft.capacities && (
                <div className="capacity-inputs">
                  {draft.directions.map((d) => (
                    <label key={directionKey(d)}>
                      <span>
                        <DirectionIcon direction={d} />
                        <span>{directionLabel(d, locale)}</span>
                      </span>
                      <input
                        aria-label={t('settings.capacityAria', { label: directionLabel(d, locale) })}
                        type="number"
                        min="0"
                        max="1000"
                        required
                        value={Number.isNaN(draft.capacities?.[directionKey(d)]) ? '' : draft.capacities?.[directionKey(d)] ?? 3}
                        onChange={(e) => update({ capacities: { ...draft.capacities, [directionKey(d)]: e.target.valueAsNumber } })}
                      />
                    </label>
                  ))}
                </div>
              )}
              <p className="field-note">{t('settings.capacityNote')}</p>
            </fieldset>

            <fieldset className="full-width">
              <legend>{t('settings.playersLegend')}</legend>
              <div className="input-row player-setup-row">
                {([0, 1] as const).map((p) => (
                  <div className="player-setup" key={p}>
                    <label>
                      {t('hud.playerName', { player: p + 1 })}
                      <select
                        value={players[p] ? 'computer' : 'human'}
                        onChange={(e) => {
                          const next = [...players] as [boolean, boolean];
                          next[p] = e.target.value === 'computer';
                          setPlayers(next);
                        }}
                      >
                        <option value="human">{t('hud.human')}</option>
                        <option value="computer">{t('hud.computer')}</option>
                      </select>
                    </label>
                    {players[p] && (
                      <AiLevelSelect
                        player={p}
                        value={levels[p]}
                        onChange={(level) => {
                          const next = [...levels] as [AiLevel, AiLevel];
                          next[p] = level;
                          setLevels(next);
                        }}
                      />
                    )}
                  </div>
                ))}
              </div>
            </fieldset>
          </div>
          <p className="field-note">{t('settings.footerNote')}</p>
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
        <footer className="modal-footer">
          <span className="field-note">{game.moveNumber ? t('settings.replaceNote') : t('settings.applyNote')}</span>
          <button className="secondary" type="button" onClick={onClose}>{t('board.cancel')}</button>
          <button className="primary" type="submit">{t('settings.start')}</button>
        </footer>
      </form>
    </Modal>
  );
}
