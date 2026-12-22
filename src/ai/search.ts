import { applyMove } from '../core/state';
import { solveSimplePlane } from '../core/simplePlaneSolver';
import type { SimplePlaneAnalysis } from '../core/simplePlaneSolver';
import type { GameState, Move, PlayerIndex } from '../core/types';
import { AI_LEVELS } from './levels';
import type { AiLevel } from './levels';
import { PositionModel } from './position';
import type { PositionAnalysis, SearchMove, SearchPosition } from './position';

export interface AiDecision {
  move: Move;
  nextState: GameState;
  stats: { level: AiLevel; iterations: number; solved: boolean };
}
export interface SearchOptions { seed?: number; maxIterations?: number; timeMs?: number }
interface Edge { move: SearchMove; child?: Node; visits: number; total: number; known?: number }
interface Node { position: SearchPosition; analysis: PositionAnalysis; edges: Edge[]; visits: number }

const TIMEOUT = Symbol('search deadline');
const valueFor = (winner: PlayerIndex | null, player: PlayerIndex) => winner === null ? 0 : winner === player ? 1 : -1;

function randomGenerator(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value += 0x6D2B79F5;
    let n = Math.imul(value ^ value >>> 15, value | 1);
    n ^= n + Math.imul(n ^ n >>> 7, n | 61);
    return ((n ^ n >>> 14) >>> 0) / 4294967296;
  };
}

function weightedPick<T>(values: T[], weight: (value: T) => number, random: () => number): T {
  const weights = values.map(weight);
  const sum = weights.reduce((acc, w) => acc + w, 0);
  if (!(sum > 0)) return values[Math.floor(random() * values.length)];
  let cursor = random() * sum;
  for (let i = 0; i < values.length; i++) { cursor -= weights[i]; if (cursor <= 0) return values[i]; }
  return values[values.length - 1];
}

/** Keep different directions AND room increases, rather than the first few lines in grid order. */
function shortlist(moves: SearchMove[], width: number, random: () => number, dpBoost?: Map<number, number>): SearchMove[] {
  if (moves.length <= width) return [...moves].sort((a, b) => (b.style + (dpBoost?.get(b.direction) ?? 0)) - (a.style + (dpBoost?.get(a.direction) ?? 0)));
  const groups = new Map<string, { move: SearchMove; rank: number }[]>();
  for (const move of moves) {
    const key = `${move.direction}:${move.gain}:${move.outcome}`;
    if (!groups.has(key)) groups.set(key, []);
    const bias = move.style + (dpBoost?.get(move.direction) ?? 0);
    // Random priorities retain varied positions, with a soft preference for readable cuts.
    groups.get(key)!.push({ move, rank: -Math.log(Math.max(random(), 1e-9)) / Math.exp(3 * bias) });
  }
  const buckets = [...groups.values()].map((bucket) => bucket.sort((a, b) => a.rank - b.rank));
  // A shuffled round-robin prevents a direction or low increment from owning the search width.
  for (let i = buckets.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [buckets[i], buckets[j]] = [buckets[j], buckets[i]]; }
  const result: SearchMove[] = [];
  for (let round = 0; result.length < width; round++) {
    let added = false;
    for (const bucket of buckets) {
      if (bucket[round]) { result.push(bucket[round].move); added = true; }
      if (result.length === width) break;
    }
    if (!added) break;
  }
  return result;
}

/** Deduplicate moves with identical (direction, gain, outcome) for heuristic tactical search. */
function dedupeEquivalence(moves: SearchMove[], rule: 'avoidance' | 'race', perClass = 2): SearchMove[] {
  const buckets = new Map<string, SearchMove[]>();
  for (const move of moves) {
    const key = `${move.direction}:${move.gain}:${move.outcome}`;
    let list = buckets.get(key);
    if (!list) { list = []; buckets.set(key, list); }
    list.push(move);
  }
  const result: SearchMove[] = [];
  for (const list of buckets.values()) {
    list.sort((a, b) => b.style - a.style);
    for (let i = 0; i < Math.min(perClass, list.length); i++) result.push(list[i]);
  }
  result.sort((a, b) => rule === 'race' ? (b.gain - a.gain || b.style - a.style) : (a.gain - b.gain || b.style - a.style));
  return result;
}

export function chooseMove(game: GameState, level: AiLevel = 'normal', options: SearchOptions = {}): AiDecision | null {
  if (game.status !== 'playing') return null;
  const settings = AI_LEVELS[level];
  const random = randomGenerator(options.seed ?? Math.floor(Math.random() * 0x100000000));
  const deadline = Date.now() + Math.max(0, options.timeMs ?? settings.timeMs);
  const checkBudget = () => { if (Date.now() >= deadline) throw TIMEOUT; };
  const model = new PositionModel(game);
  // The first scan is always complete: even a zero search budget must produce a legal, safe fallback.
  const rootAnalysis = model.analyze(model.initial);
  if (!rootAnalysis.moves.length) return null;
  let iterations = 0;
  const finish = (move: SearchMove, solved = false): AiDecision => {
    const proposed = model.candidates[move.id].move;
    const outcome = applyMove(game, proposed);
    if (outcome.error) throw new Error(`AI selected an illegal move: ${outcome.error.code}`);
    return { move: proposed, nextState: outcome.state, stats: { level, iterations, solved } };
  };
  const naturalPick = (moves: SearchMove[]) => weightedPick(moves, (m) => Math.exp(4 * m.style), random);
  if (rootAnalysis.forced !== undefined) return finish(naturalPick(rootAnalysis.sensible), true);
  const habitWeight = (move: SearchMove) => {
    const headroom = Math.max(1, game.config.targetRooms - game.rooms);
    const intent = game.config.rule === 'race' ? move.gain / headroom : -move.gain / headroom;
    return Math.exp(4 * move.style + 1.8 * intent);
  };
  if (level === 'easy') return finish(weightedPick(rootAnalysis.sensible, habitWeight, random));

  // Optional DP guidance for simple whole-plane arrangements (never overrides lattice legality).
  const isSimplePlane = game.config.scoring === 'plane' && !game.config.allowTriplePoints;
  let dpAnalysis: SimplePlaneAnalysis | null = null;
  const dpBoost = new Map<number, number>();
  const dpMemo = new Map<string, 1 | 0 | -1>();
  if (isSimplePlane && Date.now() < deadline) {
    dpAnalysis = solveSimplePlane(game.config, model.initial.counts, {
      maxStates: 25_000,
      maxDepth: 120,
      checkBudget,
      memo: dpMemo,
    });
    if (dpAnalysis.applicable && dpAnalysis.solved) {
      for (const dirEval of dpAnalysis.directions) {
        if (!dirEval.available) continue;
        if (dirEval.outcome === 'win') dpBoost.set(dirEval.directionIndex, 0.9);
        else if (dirEval.outcome === 'draw') dpBoost.set(dirEval.directionIndex, 0.25);
        else if (dirEval.outcome === 'loss') dpBoost.set(dirEval.directionIndex, -0.6);
      }
    }
  }

  const makeNode = (position: SearchPosition, analysis: PositionAnalysis): Node => ({
    position, analysis, visits: 0,
    edges: shortlist(analysis.sensible, settings.width, random, position === model.initial ? dpBoost : undefined).map((move) => ({ move, visits: 0, total: 0 })),
  });
  const root = makeNode(model.initial, rootAnalysis);
  const known = new Map<number, number>();

  // Solve small finite endgames exactly. Timeout never caches a partial answer as exact.
  if (level === 'hard' && rootAnalysis.sensible.length <= 14) {
    const exactDeadline = Math.min(deadline, Date.now() + Math.max(0, (deadline - Date.now()) * 0.5));
    const memo = new Map<string, number>();
    const solve = (position: SearchPosition): number => {
      if (Date.now() >= exactDeadline) throw TIMEOUT;
      if (position.winner !== undefined) return valueFor(position.winner, position.turn);
      const key = [...position.played].sort((a, b) => a - b).join(',');
      const cached = memo.get(key); if (cached !== undefined) return cached;
      const analysis = model.analyze(position, () => { if (Date.now() >= exactDeadline) throw TIMEOUT; });
      if (analysis.forced !== undefined) { const value = valueFor(analysis.forced, position.turn); memo.set(key, value); return value; }
      let best = -1;
      for (const move of analysis.sensible) {
        best = Math.max(best, -solve(model.advance(position, move)));
        if (best === 1) break;
      }
      memo.set(key, best); return best;
    };
    try {
      for (const move of rootAnalysis.sensible) known.set(move.id, -solve(model.advance(model.initial, move)));
      const best = Math.max(...known.values());
      return finish(naturalPick(rootAnalysis.sensible.filter((m) => known.get(m.id) === best)), true);
    } catch (error) { if (error !== TIMEOUT) throw error; }
    const wins = rootAnalysis.sensible.filter((m) => known.get(m.id) === 1);
    if (wins.length) return finish(naturalPick(wins), true);
  }

  // Bounded-depth alpha-beta endgame search for Hard when remaining room headroom is small.
  const headroom = game.config.targetRooms - game.rooms;
  if (level === 'hard' && headroom <= 8 && Date.now() < deadline) {
    const abDeadline = Math.min(deadline, Date.now() + Math.max(0, (deadline - Date.now()) * 0.4));
    const abMemo = new Map<string, { depth: number; value: number; flag: 'exact' | 'lower' | 'upper' }>();
    const checkAb = () => { if (Date.now() >= abDeadline) throw TIMEOUT; };
    const negamax = (position: SearchPosition, depth: number, alpha: number, beta: number): number => {
      checkAb();
      if (position.winner !== undefined) return valueFor(position.winner, position.turn);
      const analysis = model.analyze(position, checkAb);
      if (analysis.forced !== undefined) return valueFor(analysis.forced, position.turn);
      if (depth <= 0) return 0;
      const origAlpha = alpha;
      const key = `${[...position.played].sort((a, b) => a - b).join(',')}`;
      const cached = abMemo.get(key);
      if (cached && cached.depth >= depth) {
        if (cached.flag === 'exact') return cached.value;
        if (cached.flag === 'lower') alpha = Math.max(alpha, cached.value);
        else beta = Math.min(beta, cached.value);
        if (alpha >= beta) return cached.value;
      }
      const ordered = analysis.sensible.length > 14
        ? dedupeEquivalence(analysis.sensible, game.config.rule, 2)
        : [...analysis.sensible].sort((a, b) => game.config.rule === 'race' ? (b.gain - a.gain) : (a.gain - b.gain));
      let best = -Infinity;
      for (const move of ordered) {
        const val = -negamax(model.advance(position, move), depth - 1, -beta, -alpha);
        if (val > best) best = val;
        if (val > alpha) alpha = val;
        if (alpha >= beta) break;
      }
      const flag: 'exact' | 'lower' | 'upper' = best <= origAlpha ? 'upper' : best >= beta ? 'lower' : 'exact';
      abMemo.set(key, { depth, value: best, flag });
      return best;
    };
    const rootCandidates = dedupeEquivalence(rootAnalysis.sensible, game.config.rule, 2);
    const heuristicAb = new Map<number, number>();
    try {
      for (let d = 2; d <= 5; d++) {
        const passScores = new Map<number, number>();
        for (const move of rootCandidates) {
          passScores.set(move.id, -negamax(model.advance(model.initial, move), d - 1, -1, 1));
        }
        passScores.forEach((v, id) => heuristicAb.set(id, v));
      }
    } catch (error) { if (error !== TIMEOUT) throw error; }
    // Use heuristic AB scores as soft priors on matching root edges (never claim solved=true).
    if (heuristicAb.size > 0) {
      for (const edge of root.edges) {
        const val = heuristicAb.get(edge.move.id);
        if (val === 1) edge.total += 0.6;
        else if (val === -1) edge.total -= 0.6;
      }
    }
  }

  // Check every shortlisted reply before statistical search, so an obvious trap has a firm value.
  try {
    for (const edge of root.edges) {
      checkBudget();
      const position = model.advance(root.position, edge.move);
      const analysis = model.analyze(position, checkBudget);
      edge.child = makeNode(position, analysis);
      edge.known = known.get(edge.move.id);
      if (analysis.forced !== undefined) edge.known = valueFor(analysis.forced, game.turn);
    }
  } catch (error) { if (error !== TIMEOUT) throw error; }
  const immediateTactics = root.edges.filter((e) => e.known === 1);
  if (immediateTactics.length) return finish(naturalPick(immediateTactics.map((e) => e.move)), true);

  const horizonEval = (position: SearchPosition, analysis: PositionAnalysis): number => {
    if (isSimplePlane && dpAnalysis?.applicable) {
      const dp = solveSimplePlane(game.config, position.counts, {
        maxStates: 4_000,
        maxDepth: 60,
        checkBudget,
        memo: dpMemo,
      });
      if (dp.solved && dp.value !== null) {
        const sideSign = position.turn === game.turn ? 1 : -1;
        return 0.5 * sideSign * dp.value;
      }
    }
    const rem = Math.max(1, game.config.targetRooms - position.rooms);
    const avgGain = analysis.moves.length
      ? analysis.moves.reduce((sum, m) => sum + m.gain, 0) / analysis.moves.length
      : 1;
    // Mild parity/mobility estimate at unresolved horizon, strictly within [-0.2, 0.2].
    const estPlies = Math.round(rem / Math.max(1, avgGain));
    const sideSign = position.turn === game.turn ? 1 : -1;
    const parityBias = game.config.rule === 'race'
      ? (estPlies % 2 === 1 ? 0.12 : -0.12)
      : (estPlies % 2 === 0 ? 0.1 : -0.1);
    return sideSign * parityBias;
  };

  const rollout = (initial: SearchPosition): number => {
    let position = initial;
    for (let depth = 0; depth < settings.rolloutDepth; depth++) {
      checkBudget();
      const analysis = model.analyze(position, checkBudget);
      if (analysis.forced !== undefined) return valueFor(analysis.forced, game.turn);
      if (depth === settings.rolloutDepth - 1) return horizonEval(position, analysis);
      const rem = Math.max(1, game.config.targetRooms - position.rooms);
      const biasScale = rem <= 8 ? 1.1 : 0.45;
      // Both simulated players recognize immediate wins, avoid immediately losing cuts, and respect the rule.
      const move = weightedPick(analysis.sensible, (m) => {
        const ruleIntent = game.config.rule === 'race' ? m.gain / rem : -m.gain / rem;
        return Math.exp(1.5 * m.style + biasScale * ruleIntent);
      }, random);
      position = model.advance(position, move);
    }
    return 0; // Unresolved horizon, never reported as a proven draw.
  };
  const maxIterations = Math.max(0, options.maxIterations ?? settings.iterations);
  try {
    while (iterations < maxIterations) {
      checkBudget();
      let node = root;
      const path: { node: Node; edge: Edge }[] = [];
      let result: number;
      while (true) {
        checkBudget();
        if (node.analysis.forced !== undefined) { result = valueFor(node.analysis.forced, game.turn); break; }
        const sign = node.position.turn === game.turn ? 1 : -1;
        let selected = node.edges[0], best = -Infinity;
        for (const edge of node.edges) {
          const mean = edge.known ?? (edge.visits ? edge.total / edge.visits : 0);
          const exploration = 1.2 * Math.sqrt(Math.log(node.visits + 2) / (edge.visits + 1));
          const dpPrior = node === root ? (dpBoost.get(edge.move.direction) ?? 0) * 0.25 : 0;
          const prior = (0.15 + 0.15 * edge.move.style + dpPrior) / (edge.visits + 1);
          const score = sign * mean + exploration + prior + random() * 0.0001;
          if (score > best) { best = score; selected = edge; }
        }
        path.push({ node, edge: selected });
        if (selected.known !== undefined) { result = selected.known; break; }
        if (!selected.child) {
          const position = model.advance(node.position, selected.move);
          selected.child = makeNode(position, model.analyze(position, checkBudget));
          result = selected.child.analysis.forced !== undefined
            ? valueFor(selected.child.analysis.forced, game.turn) : rollout(position);
          break;
        }
        if (selected.visits === 0) { result = rollout(selected.child.position); break; }
        node = selected.child;
      }
      // An interrupted rollout does not count as a draw or change the root estimates.
      for (const entry of path) { entry.node.visits++; entry.edge.visits++; entry.edge.total += result; }
      iterations++;
    }
  } catch (error) { if (error !== TIMEOUT) throw error; }

  if (!root.edges.some((edge) => edge.visits > 0 || edge.known !== undefined)) {
    return finish(weightedPick(rootAnalysis.sensible, habitWeight, random));
  }
  // Unvisited alternatives remain uncertain, rather than losing to whichever edge was checked first.
  const assessed = root.edges;
  const score = (edge: Edge) => edge.known ?? (edge.visits ? edge.total / edge.visits : 0);
  const best = Math.max(...assessed.map(score));
  const plausible = assessed.filter((edge) => score(edge) >= best - settings.tolerance);
  return finish(weightedPick(plausible, (edge) =>
    Math.exp(3 * edge.move.style + (score(edge) - best) / Math.max(0.03, settings.tolerance)), random).move);
}
