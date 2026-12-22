import { create } from 'zustand';
import type { AiLevel } from '../ai/levels';
import {
  applyMove,
  createInitialState,
  isPuzzleSolved,
  loadSolvedPuzzles,
  markPuzzleSolved,
  PUZZLES,
  puzzleHumanPlayer,
  settleAvailability,
} from '../core';
import type { AiSpeed, GameConfig, GameState, Locale, Move, MoveError, PlayerIndex, ThemeMode } from '../core';
import type { Point } from '../core/types';

export type MessageCode = MoveError['code'] | 'aiFailed' | 'aiNoMove';

function buildHistory(config: GameConfig, moves: readonly Move[]): { history: GameState[]; validMoves: Move[] } {
  const initial = createInitialState(config);
  const history: GameState[] = [initial];
  const validMoves: Move[] = [];
  let current = initial;
  for (const move of moves) {
    const outcome = applyMove(current, move);
    if (outcome.error) break;
    current = outcome.state;
    validMoves.push(move);
    history.push(current);
  }
  return { history, validMoves };
}

function initialLocale(): Locale {
  if (typeof navigator !== 'undefined' && typeof navigator.language === 'string') {
    if (navigator.language.toLowerCase().startsWith('ja')) return 'ja';
  }
  return 'en';
}

interface GameStoreState {
  game: GameState;
  history: GameState[];
  moves: Move[];
  cursor: number;
  round: number;
  selected: Point | null;
  message: string | null;
  messageCode: MessageCode | null;
  aiPlayers: [boolean, boolean];
  aiLevels: [AiLevel, AiLevel];
  aiRevision: number;
  aiThinking: boolean;
  aiPaused: boolean;
  aiSpeed: AiSpeed;
  aiStepToken: number;
  showMoveIndices: boolean;
  showRegions: boolean;
  showAnalysis: boolean;
  locale: Locale;
  theme: ThemeMode;
  activePuzzleId: string | null;
  solvedPuzzles: string[];
  clearSelection(): void;
  handlePoint(point: Point): void;
  playMove(move: Move): void;
  undo(): void;
  redo(): void;
  jumpToMove(index: number): void;
  startNewGame(config?: GameConfig, aiPlayers?: [boolean, boolean], aiLevels?: [AiLevel, AiLevel]): void;
  loadPosition(
    config: GameConfig,
    moves: Move[],
    aiPlayers?: [boolean, boolean],
    aiLevels?: [AiLevel, AiLevel],
    cursor?: number,
  ): void;
  startPuzzle(puzzleId: string): void;
  exitPuzzle(): void;
  setAiPlayer(player: PlayerIndex, enabled: boolean): void;
  setAiLevel(player: PlayerIndex, level: AiLevel): void;
  setThinking(value: boolean): void;
  setAiPaused(value: boolean): void;
  toggleAiPaused(): void;
  stepAi(): void;
  setAiSpeed(speed: AiSpeed): void;
  acceptAiMove(expected: GameState, move: Move | null, revision: number): void;
  failAi(expected: GameState, message: string, revision: number, code?: MessageCode): void;
  setShowMoveIndices(value: boolean): void;
  setShowRegions(value: boolean): void;
  setShowAnalysis(value: boolean): void;
  setLocale(locale: Locale): void;
  setTheme(theme: ThemeMode): void;
  applySessionPreferences(prefs: {
    showMoveIndices?: boolean;
    showRegions?: boolean;
    showAnalysis?: boolean;
    theme?: ThemeMode;
    locale?: Locale;
    aiSpeed?: AiSpeed;
  }): void;
}

const defaultGame = createInitialState();

function maybeRecordPuzzleSolved(
  state: GameState,
  activePuzzleId: string | null,
  solvedPuzzles: string[],
): string[] {
  if (!activePuzzleId || state.status !== 'finished') return solvedPuzzles;
  const spec = PUZZLES.find((p) => p.id === activePuzzleId);
  if (!spec || !isPuzzleSolved(spec, state)) return solvedPuzzles;
  if (solvedPuzzles.includes(activePuzzleId)) return solvedPuzzles;
  return markPuzzleSolved(activePuzzleId);
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  game: defaultGame,
  history: [defaultGame],
  moves: [],
  cursor: 0,
  round: 0,
  selected: null,
  message: null,
  messageCode: null,
  aiPlayers: [false, false],
  aiLevels: ['normal', 'normal'],
  aiRevision: 0,
  aiThinking: false,
  aiPaused: false,
  aiSpeed: 'normal',
  aiStepToken: 0,
  showMoveIndices: true,
  showRegions: true,
  showAnalysis: false,
  locale: initialLocale(),
  theme: 'light',
  activePuzzleId: null,
  solvedPuzzles: loadSolvedPuzzles(),

  clearSelection() {
    set({ selected: null, message: null, messageCode: null });
  },

  handlePoint(point) {
    const { selected, game, aiPlayers } = get();
    if (game.status !== 'playing' || aiPlayers[game.turn]) return;
    if (!selected) {
      set({ selected: { ...point }, message: null, messageCode: null });
      return;
    }
    if (selected.x === point.x && selected.y === point.y) {
      get().clearSelection();
      return;
    }
    get().playMove({ a: selected, b: point });
  },

  playMove(move) {
    const { game, aiPlayers, history, moves, cursor, activePuzzleId, solvedPuzzles } = get();
    if (game.status !== 'playing' || aiPlayers[game.turn]) return;
    const outcome = applyMove(game, move);
    if (outcome.error) {
      set({ message: outcome.error.message, messageCode: outcome.error.code });
      return;
    }
    const nextMoves = [...moves.slice(0, cursor), move];
    const nextHistory = [...history.slice(0, cursor + 1), outcome.state];
    const nextCursor = nextHistory.length - 1;
    const nextSolved = maybeRecordPuzzleSolved(outcome.state, activePuzzleId, solvedPuzzles);
    set({
      game: outcome.state,
      moves: nextMoves,
      history: nextHistory,
      cursor: nextCursor,
      selected: null,
      message: null,
      messageCode: null,
      solvedPuzzles: nextSolved,
    });
  },

  undo() {
    const { cursor, activePuzzleId } = get();
    const spec = activePuzzleId ? PUZZLES.find((p) => p.id === activePuzzleId) : null;
    const minCursor = spec ? spec.setupMoves.length : 0;
    if (cursor <= minCursor) return;
    get().jumpToMove(cursor - 1);
  },

  redo() {
    const { cursor, history } = get();
    if (cursor >= history.length - 1) return;
    get().jumpToMove(cursor + 1);
  },

  jumpToMove(index) {
    const { history, aiPlayers, aiRevision, activePuzzleId } = get();
    const spec = activePuzzleId ? PUZZLES.find((p) => p.id === activePuzzleId) : null;
    const minCursor = spec ? spec.setupMoves.length : 0;
    const clamped = Math.max(minCursor, Math.min(history.length - 1, index));
    const target = history[clamped];
    const pauseAi = target.status === 'playing' && aiPlayers[target.turn];
    set({
      cursor: clamped,
      game: target,
      selected: null,
      message: null,
      messageCode: null,
      aiRevision: aiRevision + 1,
      aiThinking: false,
      aiPaused: pauseAi,
    });
  },

  startNewGame(config, aiPlayers, aiLevels) {
    const game = createInitialState(config ?? get().game.config);
    set({
      game,
      history: [game],
      moves: [],
      cursor: 0,
      round: get().round + 1,
      aiPlayers: aiPlayers ?? get().aiPlayers,
      aiLevels: aiLevels ?? get().aiLevels,
      aiRevision: get().aiRevision + 1,
      selected: null,
      message: null,
      messageCode: null,
      aiThinking: false,
      aiPaused: false,
      activePuzzleId: null,
    });
  },

  loadPosition(config, inputMoves, aiPlayers, aiLevels, cursor) {
    const { history, validMoves } = buildHistory(config, inputMoves);
    const nextCursor = cursor === undefined
      ? history.length - 1
      : Math.max(0, Math.min(history.length - 1, cursor));
    const game = history[nextCursor];
    const nextAiPlayers = aiPlayers ?? get().aiPlayers;
    set({
      game,
      history,
      moves: validMoves,
      cursor: nextCursor,
      round: get().round + 1,
      aiPlayers: nextAiPlayers,
      aiLevels: aiLevels ?? get().aiLevels,
      aiRevision: get().aiRevision + 1,
      selected: null,
      message: null,
      messageCode: null,
      aiThinking: false,
      aiPaused: nextCursor < history.length - 1 && game.status === 'playing' && nextAiPlayers[game.turn],
      activePuzzleId: null,
    });
  },

  startPuzzle(puzzleId) {
    const spec = PUZZLES.find((p) => p.id === puzzleId);
    if (!spec) return;
    const { history, validMoves } = buildHistory(spec.config, spec.setupMoves);
    const last = history[history.length - 1];
    const human = puzzleHumanPlayer(spec);
    const aiPlayers: [boolean, boolean] = human === 0 ? [false, true] : [true, false];
    set({
      game: last,
      history,
      moves: validMoves,
      cursor: history.length - 1,
      round: get().round + 1,
      aiPlayers,
      aiLevels: [spec.aiLevel, spec.aiLevel],
      aiRevision: get().aiRevision + 1,
      selected: null,
      message: null,
      messageCode: null,
      aiThinking: false,
      aiPaused: false,
      activePuzzleId: spec.id,
    });
  },

  exitPuzzle() {
    set({ activePuzzleId: null });
  },

  setAiPlayer(player, enabled) {
    const next = [...get().aiPlayers] as [boolean, boolean];
    next[player] = enabled;
    set({
      aiPlayers: next,
      aiRevision: get().aiRevision + 1,
      selected: null,
      message: null,
      messageCode: null,
      aiThinking: false,
      aiPaused: false,
      activePuzzleId: null,
    });
  },

  setAiLevel(player, level) {
    if (get().aiLevels[player] === level) return;
    const levels = [...get().aiLevels] as [AiLevel, AiLevel];
    levels[player] = level;
    set({ aiLevels: levels, aiRevision: get().aiRevision + 1, aiThinking: false, message: null, messageCode: null });
  },

  setThinking(aiThinking) {
    set({ aiThinking });
  },

  setAiPaused(aiPaused) {
    set({ aiPaused, aiThinking: aiPaused ? false : get().aiThinking, aiRevision: get().aiRevision + 1 });
  },

  toggleAiPaused() {
    get().setAiPaused(!get().aiPaused);
  },

  stepAi() {
    set({ aiStepToken: get().aiStepToken + 1 });
  },

  setAiSpeed(aiSpeed) {
    set({ aiSpeed });
  },

  acceptAiMove(expected, move, revision) {
    const { game, aiPlayers, history, moves, cursor, activePuzzleId, solvedPuzzles } = get();
    if (game !== expected || get().aiRevision !== revision || !aiPlayers[game.turn] || game.status !== 'playing') return;
    if (!move) {
      const settled = settleAvailability(game);
      if (settled.status === 'playing') {
        get().failAi(expected, 'The computer could not choose a move. This turn is now yours.', revision, 'aiNoMove');
        return;
      }
      const nextHistory = [...history.slice(0, cursor + 1)];
      nextHistory[cursor] = settled;
      set({
        game: settled,
        history: nextHistory,
        aiThinking: false,
        selected: null,
        solvedPuzzles: maybeRecordPuzzleSolved(settled, activePuzzleId, solvedPuzzles),
      });
      return;
    }
    const outcome = applyMove(game, move);
    if (outcome.error) {
      get().failAi(expected, outcome.error.message, revision, outcome.error.code);
      return;
    }
    const nextMoves = [...moves.slice(0, cursor), move];
    const nextHistory = [...history.slice(0, cursor + 1), outcome.state];
    const nextSolved = maybeRecordPuzzleSolved(outcome.state, activePuzzleId, solvedPuzzles);
    set({
      game: outcome.state,
      moves: nextMoves,
      history: nextHistory,
      cursor: nextHistory.length - 1,
      selected: null,
      message: null,
      messageCode: null,
      aiThinking: false,
      solvedPuzzles: nextSolved,
    });
  },

  failAi(expected, message, revision, code?: MessageCode) {
    if (get().game !== expected || get().aiRevision !== revision) return;
    const next = [...get().aiPlayers] as [boolean, boolean];
    next[expected.turn] = false;
    set({
      aiPlayers: next,
      aiRevision: get().aiRevision + 1,
      aiThinking: false,
      message,
      messageCode: code ?? 'aiFailed',
    });
  },

  setShowMoveIndices(showMoveIndices) {
    set({ showMoveIndices });
  },

  setShowRegions(showRegions) {
    set({ showRegions });
  },

  setShowAnalysis(showAnalysis) {
    set({ showAnalysis });
  },

  setLocale(locale) {
    set({ locale });
  },

  setTheme(theme) {
    set({ theme });
  },

  applySessionPreferences(prefs) {
    set({
      ...(prefs.showMoveIndices !== undefined ? { showMoveIndices: prefs.showMoveIndices } : {}),
      ...(prefs.showRegions !== undefined ? { showRegions: prefs.showRegions } : {}),
      ...(prefs.showAnalysis !== undefined ? { showAnalysis: prefs.showAnalysis } : {}),
      ...(prefs.theme !== undefined ? { theme: prefs.theme } : {}),
      ...(prefs.locale !== undefined ? { locale: prefs.locale } : {}),
      ...(prefs.aiSpeed !== undefined ? { aiSpeed: prefs.aiSpeed } : {}),
    });
  },
}));
