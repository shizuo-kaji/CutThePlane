import { describe, expect, it } from 'vitest';
import {
  applyMove,
  candidateMoves,
  createInitialState,
  decodeGameFromHash,
  encodeGameToHash,
  exportToSvg,
  exportToTikz,
  isPuzzleSolved,
  PUZZLES,
  puzzleHumanPlayer,
  solveSimplePlane,
} from '../index';
import type { GameState, Move } from '../types';
import { lineKey } from '../../geom';
import { boardViewport, fitViewport } from '../../ui/boardMath';
import { en } from '../../i18n/en';
import { ja } from '../../i18n/ja';

function solveExact(state: GameState, memo = new Map<string, number>()): number {
  if (state.status === 'finished') {
    return state.winner === null ? 0 : state.winner === state.turn ? 1 : -1;
  }
  const key = state.lines.map(lineKey).sort().join(';');
  const cached = memo.get(key);
  if (cached !== undefined) return cached;
  let best = -1;
  for (const move of candidateMoves(state.config)) {
    const res = applyMove(state, move);
    if (res.error) continue;
    const val = -solveExact(res.state, memo);
    if (val > best) {
      best = val;
      if (best === 1) break;
    }
  }
  memo.set(key, best);
  return best;
}

describe('URL hash serialization', () => {
  it('round-trips configs, custom directions, capacities, and moves', () => {
    const config = createInitialState({
      size: 9,
      targetRooms: 25,
      scoring: 'plane',
      rule: 'race',
      allowTriplePoints: false,
      directions: [
        { dx: 1, dy: 0 },
        { dx: 0, dy: 1 },
        { dx: 2, dy: 1 },
      ],
      capacities: { '1,0': 2, '0,1': 3, '2,1': 1 },
    }).config;
    const moves: Move[] = [
      { a: { x: 0, y: 2 }, b: { x: 9, y: 2 } },
      { a: { x: 3, y: 0 }, b: { x: 3, y: 9 } },
    ];
    const hash = encodeGameToHash(config, moves);
    const decoded = decodeGameFromHash(hash);
    expect(decoded).not.toBeNull();
    expect(decoded!.config).toEqual(config);
    expect(decoded!.moves).toEqual(moves);
  });

  it('normalizes direction keys for capacities in hand-edited hashes', () => {
    const decoded = decodeGameFromHash('#s=11&m=20&sc=p&r=a&tp=1&d=2,0;0,1&cap=1,1');
    expect(decoded).not.toBeNull();
    expect(decoded!.config.capacities).toEqual({ '1,0': 1, '0,1': 1 });
  });

  it('returns null on malformed or illegal hashes', () => {
    expect(decodeGameFromHash('')).toBeNull();
    expect(decodeGameFromHash('#garbage=1')).toBeNull();
    expect(decodeGameFromHash('#s=11&m=20&sc=b&r=a&tp=1&d=1,0&mv=0,0-0,0')).toBeNull();
    expect(decodeGameFromHash('#s=11&m=20&sc=b&r=a&tp=1&d=1,0&mv=0,1-11,1;0,1-11,1')).toBeNull();
  });
});

describe('curated puzzles (exhaustive verification)', () => {
  it('every puzzle has both winning/solving moves and genuinely losing moves', () => {
    for (const puzzle of PUZZLES) {
      let state = createInitialState(puzzle.config);
      for (const mv of puzzle.setupMoves) {
        const res = applyMove(state, mv);
        expect(res.error).toBeUndefined();
        state = res.state;
      }
      expect(state.status).toBe('playing');
      expect(state.turn).toBe(puzzleHumanPlayer(puzzle));

      const memo = new Map<string, number>();
      let goodCount = 0;
      let badCount = 0;
      for (const move of candidateMoves(puzzle.config)) {
        const res = applyMove(state, move);
        if (res.error) continue;
        // Exact value from the human solver's perspective.
        const val = res.state.status === 'finished'
          ? (isPuzzleSolved(puzzle, res.state) ? 1 : -1)
          : -solveExact(res.state, memo);
        if (val > 0 || (puzzle.acceptDraw && val === 0)) goodCount += 1;
        else if (val < 0) badCount += 1;
      }

      expect(goodCount, `${puzzle.id} should have at least one solving move`).toBeGreaterThan(0);
      expect(badCount, `${puzzle.id} should have at least one losing trap move`).toBeGreaterThan(0);
    }
  });

  it('matches exact intended solution and trap moves for avoid-trap and triple-rescue', () => {
    const avoidTrap = PUZZLES.find((p) => p.id === 'avoid-trap')!;
    let s1 = createInitialState(avoidTrap.config);
    for (const mv of avoidTrap.setupMoves) s1 = applyMove(s1, mv).state;
    // Horizontal is a forced loss, vertical wins in 1 ply (no safe reply for P2).
    const hMove = applyMove(s1, { a: { x: 0, y: 1 }, b: { x: 5, y: 1 } }).state;
    const vMove = applyMove(s1, { a: { x: 2, y: 0 }, b: { x: 2, y: 5 } }).state;
    expect(-solveExact(hMove)).toBe(-1);
    expect(-solveExact(vMove)).toBe(1);

    const tripleRescue = PUZZLES.find((p) => p.id === 'triple-rescue')!;
    let s2 = createInitialState(tripleRescue.config);
    for (const mv of tripleRescue.setupMoves) s2 = applyMove(s2, mv).state;
    // Human is Player 2 (index 1).
    expect(puzzleHumanPlayer(tripleRescue)).toBe(1);
    // Diagonal through (3,3) wins and marks solved; generic diagonal loses immediately and is NOT solved.
    const rescue = applyMove(s2, { a: { x: 0, y: 0 }, b: { x: 6, y: 6 } }).state;
    expect(rescue.rooms).toBe(9);
    expect(-solveExact(rescue)).toBe(1);
    const trapDiag = applyMove(s2, { a: { x: 0, y: 2 }, b: { x: 4, y: 6 } }).state;
    expect(trapDiag.status).toBe('finished');
    expect(trapDiag.rooms).toBe(10);
    expect(isPuzzleSolved(tripleRescue, trapDiag)).toBe(false);
  });
});

describe('simplePlaneSolver safety', () => {
  it('aborts cleanly instead of overflowing the stack on huge targets', () => {
    const config = createInitialState({
      size: 11,
      scoring: 'plane',
      allowTriplePoints: false,
      targetRooms: 10000,
    }).config;
    const res = solveSimplePlane(config, [0, 0, 0, 0], { maxStates: 500, maxDepth: 40 });
    expect(res.applicable).toBe(true);
    expect(res.solved).toBe(false);
    expect(res.value).toBeNull();
  });
});

describe('SVG and TikZ export', () => {
  it('generates well-formed SVG and TikZ markup', () => {
    let state = createInitialState({ size: 8, scoring: 'board' });
    state = applyMove(state, { a: { x: 0, y: 4 }, b: { x: 8, y: 4 } }).state;
    state = applyMove(state, { a: { x: 4, y: 0 }, b: { x: 4, y: 8 } }).state;
    const view = boardViewport(8);

    const svg = exportToSvg(state, view, { showRegions: true, showLabels: true, theme: 'light' });
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
    expect(svg).toContain('<polygon');
    expect(svg).toContain('<circle');
    expect(svg).toContain('<rect');

    const tikz = exportToTikz(state, fitViewport(8, state.lines), { showLabels: true });
    expect(tikz).toContain('\\begin{tikzpicture}');
    expect(tikz).toContain('\\end{tikzpicture}');
    expect(tikz).toContain('ctpP1');
    expect(tikz).toContain('ctpP2');
  });

  it('never rounds TikZ scale to 0 for wide whole-plane intersections', () => {
    let state = createInitialState({
      size: 30,
      scoring: 'plane',
      targetRooms: 50,
      directions: [
        { dx: 29, dy: 28 },
        { dx: 28, dy: 27 },
      ],
    });
    state = applyMove(state, { a: { x: 0, y: 0 }, b: { x: 29, y: 28 } }).state;
    state = applyMove(state, { a: { x: 0, y: 3 }, b: { x: 28, y: 30 } }).state;
    const tikz = exportToTikz(state, fitViewport(30, state.lines), { showLabels: false });
    const match = /scale=([0-9.]+)/.exec(tikz);
    expect(match).not.toBeNull();
    expect(Number(match![1])).toBeGreaterThan(0);
    expect(tikz).not.toContain('e-');
  });
});

describe('i18n dictionary parity', () => {
  it('has identical keys in en and ja', () => {
    const enKeys = Object.keys(en).sort();
    const jaKeys = Object.keys(ja).sort();
    expect(jaKeys).toEqual(enKeys);
  });

  it('uses preferred comma/period punctuation (， and ．) in Japanese text', () => {
    for (const [key, value] of Object.entries(ja)) {
      expect(value, `ja[${key}] contains 、`).not.toContain('、');
      expect(value, `ja[${key}] contains 。`).not.toContain('。');
    }
  });
});
