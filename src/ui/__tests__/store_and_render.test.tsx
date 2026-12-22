import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import App from '../../App';
import { createInitialState, puzzleHumanPlayer, PUZZLES } from '../../core';
import { useGameStore } from '../../hooks/useGameStore';
import { AnalysisPanel } from '../AnalysisPanel';
import { Controls } from '../Controls';
import { ExportModal } from '../ExportModal';
import { GameOverModal } from '../GameOverModal';
import { HelpModal } from '../HelpModal';
import { Hud } from '../Hud';
import { MoveHistoryPanel } from '../MoveHistoryPanel';
import { PuzzleModal } from '../PuzzleModal';

describe('useGameStore history, replay, pause, and puzzles', () => {
  it('supports undo, redo, jumpToMove, and branching after undo', () => {
    const store = useGameStore.getState();
    store.startNewGame(createInitialState({ size: 6, targetRooms: 30 }).config, [false, false]);
    store.playMove({ a: { x: 0, y: 2 }, b: { x: 6, y: 2 } });
    store.playMove({ a: { x: 2, y: 0 }, b: { x: 2, y: 6 } });
    expect(useGameStore.getState().cursor).toBe(2);
    expect(useGameStore.getState().game.rooms).toBe(4);

    store.undo();
    expect(useGameStore.getState().cursor).toBe(1);
    expect(useGameStore.getState().game.rooms).toBe(2);

    store.redo();
    expect(useGameStore.getState().cursor).toBe(2);
    expect(useGameStore.getState().game.rooms).toBe(4);

    store.jumpToMove(1);
    store.playMove({ a: { x: 0, y: 4 }, b: { x: 6, y: 4 } });
    expect(useGameStore.getState().history).toHaveLength(3);
    expect(useGameStore.getState().game.rooms).toBe(3);
  });

  it('auto-pauses AI when navigating history onto an AI turn and preserves explicit pause after human move', () => {
    const store = useGameStore.getState();
    store.startNewGame(createInitialState({ size: 6, targetRooms: 30 }).config, [true, false]);
    const initial = useGameStore.getState().game;
    store.acceptAiMove(initial, { a: { x: 0, y: 2 }, b: { x: 6, y: 2 } }, useGameStore.getState().aiRevision);
    expect(useGameStore.getState().aiPaused).toBe(false);
    // Explicitly pause on human's turn, then play a move — pause must remain active.
    store.setAiPaused(true);
    store.playMove({ a: { x: 2, y: 0 }, b: { x: 2, y: 6 } });
    expect(useGameStore.getState().aiPaused).toBe(true);

    store.undo();
    store.undo();
    expect(useGameStore.getState().cursor).toBe(0);
    expect(useGameStore.getState().aiPaused).toBe(true);
  });

  it('stores messageCode for localized illegal-move errors', () => {
    const store = useGameStore.getState();
    store.startNewGame(createInitialState({ size: 6, targetRooms: 30 }).config, [false, false]);
    store.playMove({ a: { x: 0, y: 0 }, b: { x: 6, y: 0 } });
    expect(useGameStore.getState().messageCode).toBe('line_matches_boundary');
  });

  it('clamps history navigation during a puzzle and clears activePuzzleId when toggling AI', () => {
    const store = useGameStore.getState();
    const spec = PUZZLES.find((p) => p.id === 'triple-rescue')!;
    store.startPuzzle(spec.id);
    expect(useGameStore.getState().activePuzzleId).toBe(spec.id);
    expect(useGameStore.getState().game.turn).toBe(puzzleHumanPlayer(spec));
    store.jumpToMove(0);
    expect(useGameStore.getState().cursor).toBe(spec.setupMoves.length);
    store.undo();
    expect(useGameStore.getState().cursor).toBe(spec.setupMoves.length);

    store.setAiPlayer(0, false);
    expect(useGameStore.getState().activePuzzleId).toBeNull();
  });

  it('marks triple-rescue solved only when Player 2 wins, not when Player 2 loses', () => {
    const store = useGameStore.getState();
    store.startPuzzle('triple-rescue');
    // Immediate losing diagonal -> Player 1 (index 0) wins -> MUST NOT solve puzzle.
    store.playMove({ a: { x: 0, y: 2 }, b: { x: 4, y: 6 } });
    expect(useGameStore.getState().game.winner).toBe(0);
    expect(useGameStore.getState().solvedPuzzles).not.toContain('triple-rescue');

    // Now play winning diagonal through (3,3) -> 9 rooms; opponent plays any diagonal -> Player 2 wins -> SOLVED.
    store.startPuzzle('triple-rescue');
    store.playMove({ a: { x: 0, y: 0 }, b: { x: 6, y: 6 } });
    const afterHuman = useGameStore.getState().game;
    store.acceptAiMove(afterHuman, { a: { x: 0, y: 6 }, b: { x: 6, y: 0 } }, useGameStore.getState().aiRevision);
    expect(useGameStore.getState().game.winner).toBe(1);
    expect(useGameStore.getState().solvedPuzzles).toContain('triple-rescue');
  });

  it('starts capacity-draw and tracks completion when draw is reached', () => {
    const store = useGameStore.getState();
    store.startPuzzle('capacity-draw');
    expect(useGameStore.getState().activePuzzleId).toBe('capacity-draw');
    expect(useGameStore.getState().game.status).toBe('playing');
    store.playMove({ a: { x: 0, y: 2 }, b: { x: 5, y: 2 } });
    expect(useGameStore.getState().game.status).toBe('finished');
    expect(useGameStore.getState().game.endReason).toBe('capacity');
    expect(useGameStore.getState().solvedPuzzles).toContain('capacity-draw');
  });
});

describe('UI SSR smoke tests', () => {
  it('renders App and all modals/panels cleanly from initial server snapshot', () => {
    const store = useGameStore.getState();
    const noop = () => {};

    expect(renderToStaticMarkup(<App />)).toContain('Cut the Plane');
    expect(renderToStaticMarkup(<Hud onSettings={noop} />)).toContain('score-panel');
    expect(renderToStaticMarkup(<MoveHistoryPanel />)).toContain('history-panel');
    expect(renderToStaticMarkup(<AnalysisPanel />)).toBe('');
    expect(renderToStaticMarkup(<Controls onClose={noop} />)).toContain('preset-grid');
    expect(renderToStaticMarkup(<HelpModal open onClose={noop} />)).toContain('help-body');
    expect(renderToStaticMarkup(<PuzzleModal open onClose={noop} />)).toContain('puzzle-list');
    expect(renderToStaticMarkup(<ExportModal open onClose={noop} />)).toContain('tikzpicture');
    expect(renderToStaticMarkup(
      <GameOverModal
        open
        game={{ ...store.game, status: 'finished', winner: 0, loser: 1, endReason: 'threshold' }}
        onClose={noop}
        onRestart={noop}
        onSettings={noop}
        onPuzzles={noop}
      />,
    )).toContain('result-score');
  });
});
