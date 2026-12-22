import { describe, expect, it } from 'vitest';
import {
  addedRooms,
  applyMove,
  countRooms,
  createInitialState,
  describeAddedCrossings,
  simplePlaneGain,
  simplePlaneRooms,
  solveSimplePlane,
} from '../index';
import type { GameConfig, Line } from '../types';
import {
  createLineFromPoints,
  exactIntersection,
  exactToPoint,
  isExactPointInOrOnBox,
  isExactPointInsideBox,
} from '../../geom';

const m = (ax: number, ay: number, bx: number, by: number) => ({
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
});

const mkLine = (ax: number, ay: number, bx: number, by: number): Line =>
  createLineFromPoints({ x: ax, y: ay }, { x: bx, y: by });

describe('exact integer rational intersections', () => {
  it('accurately classifies interior vs boundary vs outside on a large 61x61 board', () => {
    const size = 61;
    // Near-boundary crossing with steep slopes: y = (1/60)x + 0 and y = x - 59
    const a = mkLine(0, 0, 60, 1);
    const b = mkLine(59, 0, 60, 1);
    const hit = exactIntersection(a, b)!;
    expect(hit).not.toBeNull();
    expect(hit.d).toBeGreaterThan(0);
    expect(exactToPoint(hit)).toEqual({ x: 60, y: 1 });
    expect(isExactPointInsideBox(hit, size)).toBe(true);
    expect(isExactPointInOrOnBox(hit, size)).toBe(true);

    // Intersection exactly on right boundary (61, 1)
    const c = mkLine(61, 0, 61, 61);
    const edgeHit = exactIntersection(a, c)!;
    expect(isExactPointInsideBox(edgeHit, size)).toBe(false);
    expect(isExactPointInOrOnBox(edgeHit, size)).toBe(true);

    // Intersection just outside right boundary (62, 1)
    const d = mkLine(62, 0, 61, 61);
    const outHit = exactIntersection(a, d)!;
    expect(isExactPointInsideBox(outHit, size)).toBe(false);
    expect(isExactPointInOrOnBox(outHit, size)).toBe(false);
  });

  it('matches addedRooms and countRooms and identifies triple+ crossings', () => {
    const boardCfg = createInitialState({ size: 8, scoring: 'board' }).config;
    const planeCfg = createInitialState({ size: 8, scoring: 'plane' }).config;
    const lines = [mkLine(0, 4, 8, 4), mkLine(4, 0, 4, 8)];
    // Diagonal through (4,4) meets 2 existing lines at 1 shared point
    const diag = mkLine(0, 0, 8, 8);
    const summaryBoard = describeAddedCrossings(boardCfg, lines, diag);
    expect(summaryBoard.delta).toBe(2);
    expect(summaryBoard.counted).toHaveLength(1);
    expect(summaryBoard.counted[0].existingLines).toBe(2);
    expect(summaryBoard.delta).toBe(addedRooms(boardCfg, lines, diag));
    expect(countRooms(8, [...lines, diag])).toBe(countRooms(8, lines) + summaryBoard.delta);

    // Off-board crossing excluded in board mode, counted in plane mode
    const l1 = mkLine(0, 0, 8, 8);
    const l2 = mkLine(0, 5, 2, 6);
    const bSum = describeAddedCrossings(boardCfg, [l1], l2);
    const pSum = describeAddedCrossings(planeCfg, [l1], l2);
    expect(bSum.delta).toBe(1);
    expect(bSum.excluded).toHaveLength(1);
    expect(pSum.delta).toBe(2);
    expect(pSum.counted).toHaveLength(1);
  });
});

describe('simple whole-plane DP solver', () => {
  function bruteForce(config: GameConfig, counts: number[]): number {
    const rooms = simplePlaneRooms(counts);
    const caps = config.directions.map((d) => config.capacities?.[`${d.dx},${d.dy}`] ?? Infinity);
    let hasMove = false;
    let best = -1;
    for (let i = 0; i < counts.length; i++) {
      if (counts[i] >= caps[i]) continue;
      hasMove = true;
      const gain = simplePlaneGain(counts, i);
      const nextRooms = rooms + gain;
      let val: number;
      if (nextRooms >= config.targetRooms) {
        val = config.rule === 'race' ? 1 : -1;
      } else {
        const next = [...counts];
        next[i] += 1;
        if (next.every((c, j) => c >= caps[j])) val = 0;
        else val = -bruteForce(config, next);
      }
      if (val > best) best = val;
    }
    return hasMove ? best : 0;
  }

  it('matches the formula and brute-force oracle across avoidance, race, and capacities', () => {
    const dirs = [
      { dx: 1, dy: 0 },
      { dx: 0, dy: 1 },
      { dx: 1, dy: 1 },
    ];
    for (const rule of ['avoidance', 'race'] as const) {
      for (const limited of [false, true]) {
        for (const targetRooms of [5, 7, 10, 12]) {
          const config: GameConfig = {
            size: 11,
            directions: dirs,
            targetRooms,
            scoring: 'plane',
            rule,
            allowTriplePoints: false,
            capacities: limited ? { '1,0': 2, '0,1': 3, '1,1': 2 } : null,
          };
          const startCounts = [0, 0, 0];
          const dp = solveSimplePlane(config, startCounts);
          expect(dp.applicable).toBe(true);
          expect(dp.solved).toBe(true);
          expect(dp.value).toBe(bruteForce(config, startCounts));
        }
      }
    }
  });

  it('reports inapplicable when scoring is board or triple points are allowed', () => {
    const board = createInitialState({ scoring: 'board', allowTriplePoints: false }).config;
    const triple = createInitialState({ scoring: 'plane', allowTriplePoints: true }).config;
    expect(solveSimplePlane(board, [0, 0, 0, 0]).applicable).toBe(false);
    expect(solveSimplePlane(triple, [0, 0, 0, 0]).applicable).toBe(false);
  });

  it('matches the game state on a real simple whole-plane match', () => {
    let state = createInitialState({
      size: 11,
      scoring: 'plane',
      rule: 'avoidance',
      allowTriplePoints: false,
      targetRooms: 20,
    });
    state = applyMove(state, m(0, 1, 11, 1)).state;
    state = applyMove(state, m(2, 0, 2, 11)).state;
    state = applyMove(state, m(0, 0, 11, 11)).state;
    expect(state.rooms).toBe(simplePlaneRooms([1, 1, 1, 0]));
  });
});
