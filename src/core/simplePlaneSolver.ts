import { directionKey } from './candidates';
import type { GameConfig } from './types';

export interface SimplePlaneDirectionEval {
  directionIndex: number;
  gain: number;
  nextRooms: number;
  available: boolean;
  /** Outcome for the player who plays this direction now. */
  outcome: 'win' | 'loss' | 'draw' | 'unknown';
}

export interface SimplePlaneAnalysis {
  applicable: boolean;
  rooms: number;
  counts: number[];
  /** Value for the side to move: +1 win, 0 draw, -1 loss, null if unsolved/inapplicable. */
  value: 1 | 0 | -1 | null;
  solved: boolean;
  directions: SimplePlaneDirectionEval[];
}

/** Exact region count for a simple arrangement in the whole plane. */
export function simplePlaneRooms(counts: readonly number[]): number {
  let sum = 0;
  let pairSum = 0;
  for (let i = 0; i < counts.length; i += 1) {
    const m = counts[i];
    pairSum += sum * m;
    sum += m;
  }
  return 1 + sum + pairSum;
}

/** Room increase when adding one more line in direction `dirIndex` to a simple arrangement. */
export function simplePlaneGain(counts: readonly number[], dirIndex: number): number {
  let others = 0;
  for (let i = 0; i < counts.length; i += 1) {
    if (i !== dirIndex) others += counts[i];
  }
  return 1 + others;
}

function outcomeFromValue(value: 1 | 0 | -1): 'win' | 'loss' | 'draw' {
  if (value === 1) return 'win';
  if (value === -1) return 'loss';
  return 'draw';
}

export interface SimplePlaneSolverOptions {
  maxStates?: number;
  maxDepth?: number;
  checkBudget?: () => void;
  memo?: Map<string, 1 | 0 | -1>;
}

/**
 * Memoized negamax DP for simple whole-plane arrangements (no triple points).
 * Assumes infinite lattice availability beyond configured per-direction capacities.
 */
export function solveSimplePlane(
  config: GameConfig,
  counts: readonly number[],
  maxStatesOrOptions: number | SimplePlaneSolverOptions = 40_000,
): SimplePlaneAnalysis {
  const opts: SimplePlaneSolverOptions = typeof maxStatesOrOptions === 'number'
    ? { maxStates: maxStatesOrOptions }
    : maxStatesOrOptions;
  const maxStates = opts.maxStates ?? 40_000;
  const maxDepth = opts.maxDepth ?? 160;
  const checkBudget = opts.checkBudget;
  const rooms = simplePlaneRooms(counts);
  const k = config.directions.length;
  const caps = config.directions.map((d) => config.capacities?.[directionKey(d)] ?? Infinity);
  const currentCounts = counts.slice(0, k);
  while (currentCounts.length < k) currentCounts.push(0);

  if (config.scoring !== 'plane' || config.allowTriplePoints) {
    return {
      applicable: false,
      rooms,
      counts: currentCounts,
      value: null,
      solved: false,
      directions: [],
    };
  }

  // Group indices with equal capacity so counts can be sorted canonically within each group.
  const capGroups = new Map<number, number[]>();
  for (let i = 0; i < k; i += 1) {
    const cap = caps[i];
    let list = capGroups.get(cap);
    if (!list) {
      list = [];
      capGroups.set(cap, list);
    }
    list.push(i);
  }
  const groups = [...capGroups.values()];

  const canonicalKey = (state: number[]): string => {
    const parts: string[] = [];
    for (const group of groups) {
      const vals = group.map((idx) => state[idx]).sort((a, b) => a - b);
      parts.push(vals.join(','));
    }
    return parts.join('|');
  };

  const memo = opts.memo ?? new Map<string, 1 | 0 | -1>();
  let aborted = false;

  const solve = (state: number[], currentRooms: number, depth: number): 1 | 0 | -1 => {
    if (aborted) return 0;
    if (depth >= maxDepth) {
      aborted = true;
      return 0;
    }
    if (checkBudget) {
      try {
        checkBudget();
      } catch {
        aborted = true;
        return 0;
      }
    }
    const key = canonicalKey(state);
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    if (memo.size >= maxStates) {
      aborted = true;
      return 0;
    }

    let hasMove = false;
    let best: 1 | 0 | -1 = -1;
    const seen = new Set<string>();

    for (let i = 0; i < k; i += 1) {
      if (state[i] >= caps[i]) continue;
      hasMove = true;
      const gain = simplePlaneGain(state, i);
      const nextRooms = currentRooms + gain;

      let moveValue: 1 | 0 | -1;
      if (nextRooms >= config.targetRooms) {
        moveValue = config.rule === 'race' ? 1 : -1;
      } else {
        state[i] += 1;
        const childKey = canonicalKey(state);
        if (seen.has(childKey)) {
          state[i] -= 1;
          continue;
        }
        seen.add(childKey);
        const allFull = state.every((count, idx) => count >= caps[idx]);
        if (allFull) {
          moveValue = 0;
        } else {
          const reply = solve(state, nextRooms, depth + 1);
          moveValue = (reply === 0 ? 0 : -reply) as 1 | 0 | -1;
        }
        state[i] -= 1;
      }
      if (aborted) return 0;
      if (moveValue > best) {
        best = moveValue;
        if (best === 1) break;
      }
    }

    const result: 1 | 0 | -1 = hasMove ? best : 0;
    memo.set(key, result);
    return result;
  };

  const directions: SimplePlaneDirectionEval[] = [];
  let hasAvailable = false;
  let rootBest: 1 | 0 | -1 = -1;

  for (let i = 0; i < k; i += 1) {
    const gain = simplePlaneGain(currentCounts, i);
    const nextRooms = rooms + gain;
    const available = currentCounts[i] < caps[i];
    if (!available) {
      directions.push({ directionIndex: i, gain, nextRooms, available: false, outcome: 'unknown' });
      continue;
    }
    hasAvailable = true;
    let moveValue: 1 | 0 | -1;
    let outcome: SimplePlaneDirectionEval['outcome'];
    if (nextRooms >= config.targetRooms) {
      moveValue = config.rule === 'race' ? 1 : -1;
      outcome = outcomeFromValue(moveValue);
    } else {
      currentCounts[i] += 1;
      const allFull = currentCounts.every((count, idx) => count >= caps[idx]);
      if (allFull) {
        moveValue = 0;
        outcome = 'draw';
      } else if (aborted) {
        moveValue = 0;
        outcome = 'unknown';
      } else {
        const reply = solve(currentCounts, nextRooms, 1);
        if (aborted) {
          moveValue = 0;
          outcome = 'unknown';
        } else {
          moveValue = (reply === 0 ? 0 : -reply) as 1 | 0 | -1;
          outcome = outcomeFromValue(moveValue);
        }
      }
      currentCounts[i] -= 1;
    }
    if (outcome !== 'unknown' && moveValue > rootBest) {
      rootBest = moveValue;
    }
    directions.push({ directionIndex: i, gain, nextRooms, available: true, outcome });
  }

  const allResolved = !aborted && directions.every((d) => !d.available || d.outcome !== 'unknown');
  const value: 1 | 0 | -1 | null = !hasAvailable ? 0 : allResolved ? rootBest : null;

  return {
    applicable: true,
    rooms,
    counts: currentCounts,
    value,
    solved: !hasAvailable || allResolved,
    directions,
  };
}
