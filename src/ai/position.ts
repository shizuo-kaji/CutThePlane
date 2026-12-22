import { candidateMoves, directionKey } from '../core/candidates';
import type { GameConfig, GameState, Line, Move, PlayerIndex } from '../core/types';
import { createLineFromPoints, lineKey } from '../geom/lines';
import { exactIntersection, exactToPoint, isExactPointInsideBox } from '../geom/intersections';
import { clipLineToBox, lineMatchesBoundary } from '../geom/clipping';

export interface SearchPosition {
  played: number[];
  counts: number[];
  rooms: number;
  turn: PlayerIndex;
  /** Undefined means play continues; null is a draw. */
  winner: PlayerIndex | null | undefined;
}

interface Candidate {
  move: Move;
  line: Line;
  direction: number;
  offset: number;
  shape: number;
}

interface Crossing { keyId: number; inside: boolean; distance: number }
export interface SearchMove {
  id: number;
  direction: number;
  gain: number;
  style: number;
  outcome: 'play' | 'win' | 'loss' | 'draw';
}
export interface PositionAnalysis {
  moves: SearchMove[];
  sensible: SearchMove[];
  /** An outcome known from all legal moves, not from the pruned search. */
  forced: PlayerIndex | null | undefined;
}

const clamp = (n: number) => Math.max(0, Math.min(1, n));

/** Shared geometry for one search. Descendants only change the selected line IDs. */
export class PositionModel {
  readonly candidates: Candidate[];
  readonly initial: SearchPosition;
  readonly capacities: number[];
  readonly config: GameConfig;
  private readonly dirCandidateCounts: number[];
  private readonly crossings = new Map<number, Crossing | null>();
  private readonly keyIds = new Map<string, number>();
  private allStamp = new Int32Array(256);
  private roomStamp = new Int32Array(256);
  private stampCounter = 0;

  constructor(game: GameState) {
    this.config = game.config;
    const { size, scoring, directions } = game.config;
    this.capacities = directions.map((d) => game.config.capacities?.[directionKey(d)] ?? Infinity);
    this.dirCandidateCounts = directions.map(() => 0);
    this.candidates = candidateMoves(game.config).flatMap((move) => {
      const line = createLineFromPoints(move.a, move.b);
      if (scoring === 'board' && lineMatchesBoundary(line, size)) return [];
      const norm = Math.hypot(line.direction.dx, line.direction.dy);
      const distance = Math.abs((-line.direction.dy + line.direction.dx) * size / 2 + line.c) / norm;
      const segment = clipLineToBox(line, size);
      const length = segment ? Math.hypot(segment.a.x - segment.b.x, segment.a.y - segment.b.y) / size : 0;
      const centrality = Math.exp(-Math.pow(distance / (size * 0.32), 2));
      const direction = directions.findIndex((d) => directionKey(d) === directionKey(line.direction));
      this.dirCandidateCounts[direction] += 1;
      return [{ move, line, direction,
        offset: line.c / norm, shape: 0.65 * centrality + 0.35 * clamp(length) }];
    });
    const ids = new Map(this.candidates.map((candidate, id) => [lineKey(candidate.line), id]));
    const played = game.lines.map((line) => {
      const id = ids.get(lineKey(line));
      if (id === undefined) throw new Error('Position contains a line outside the playable grid.');
      return id;
    });
    const counts = directions.map(() => 0);
    played.forEach((id) => counts[this.candidates[id].direction]++);
    this.initial = { played, counts, rooms: game.rooms, turn: game.turn,
      winner: game.status === 'finished' ? game.winner : undefined };
  }

  candidateCountForDirection(dirIndex: number): number {
    return this.dirCandidateCounts[dirIndex] ?? 0;
  }

  private getKeyId(key: string): number {
    let id = this.keyIds.get(key);
    if (id !== undefined) return id;
    id = this.keyIds.size;
    this.keyIds.set(key, id);
    if (id >= this.allStamp.length) {
      const nextSize = this.allStamp.length * 2;
      const nextAll = new Int32Array(nextSize);
      const nextRoom = new Int32Array(nextSize);
      nextAll.set(this.allStamp);
      nextRoom.set(this.roomStamp);
      this.allStamp = nextAll;
      this.roomStamp = nextRoom;
    }
    return id;
  }

  private crossing(a: number, b: number): Crossing | null {
    const id = Math.min(a, b) * this.candidates.length + Math.max(a, b);
    const cached = this.crossings.get(id);
    if (cached !== undefined) return cached;
    const first = this.candidates[a].line, second = this.candidates[b].line;
    const exact = exactIntersection(first, second);
    let hit: Crossing | null = null;
    if (exact !== null) {
      const size = this.config.size;
      const inside = isExactPointInsideBox(exact, size);
      let distance = 0;
      if (!inside) {
        const p = exactToPoint(exact);
        distance = Math.max(0, -p.x, -p.y, p.x - size, p.y - size) / size;
      }
      hit = { keyId: this.getKeyId(exact.key), inside, distance };
    }
    // Large custom boards must not turn the worker into an unbounded geometry cache.
    if (this.crossings.size < 120_000) this.crossings.set(id, hit);
    return hit;
  }

  private nextStamp(): number {
    this.stampCounter += 1;
    if (this.stampCounter >= 0x7fffffff) {
      this.allStamp.fill(0);
      this.roomStamp.fill(0);
      this.stampCounter = 1;
    }
    return this.stampCounter;
  }

  analyze(position: SearchPosition, checkBudget: () => void = () => {}): PositionAnalysis {
    if (position.winner !== undefined) return { moves: [], sensible: [], forced: position.winner };
    const used = new Set(position.played);
    const moves: SearchMove[] = [];
    const { size, scoring, allowTriplePoints, targetRooms, rule } = this.config;
    for (let id = 0; id < this.candidates.length; id++) {
      if (id % 32 === 0) checkBudget();
      const candidate = this.candidates[id];
      if (used.has(id) || position.counts[candidate.direction] >= this.capacities[candidate.direction]) continue;
      const stamp = this.nextStamp();
      let legal = true, spacing = size * 0.15, farthest = 0, roomHits = 0;
      for (const other of position.played) {
        const hit = this.crossing(id, other);
        if (!hit) {
          spacing = Math.min(spacing, Math.abs(candidate.offset - this.candidates[other].offset));
          continue;
        }
        if (!allowTriplePoints && this.allStamp[hit.keyId] === stamp) { legal = false; break; }
        this.allStamp[hit.keyId] = stamp;
        if ((scoring === 'plane' || hit.inside) && this.roomStamp[hit.keyId] !== stamp) {
          this.roomStamp[hit.keyId] = stamp;
          roomHits += 1;
        }
        if (hit.distance > farthest) farthest = hit.distance;
      }
      if (!legal) continue;
      const gain = 1 + roomHits;
      let outcome: SearchMove['outcome'] = 'play';
      if (position.rooms + gain >= targetRooms) outcome = rule === 'race' ? 'win' : 'loss';
      else if (this.capacities.every((cap, d) => position.counts[d] + Number(d === candidate.direction) >= cap)) outcome = 'draw';
      // Preferences apply among plausible moves, never before a known win/loss check.
      const style = clamp(0.7 * candidate.shape + 0.25 * clamp(spacing / (size * 0.15))
        + (position.counts[candidate.direction] === 0 ? 0.05 : 0) - Math.min(0.3, farthest * 0.08));
      moves.push({ id, direction: candidate.direction, gain, outcome, style });
    }
    const wins = moves.filter((move) => move.outcome === 'win');
    const safe = moves.filter((move) => move.outcome !== 'loss');
    const forced = !moves.length ? null : wins.length ? position.turn : !safe.length ? (1 - position.turn) as PlayerIndex
      : safe.every((move) => move.outcome === 'draw') ? null : undefined;
    return { moves, sensible: wins.length ? wins : safe.length ? safe : moves, forced };
  }

  advance(position: SearchPosition, move: SearchMove): SearchPosition {
    const counts = [...position.counts]; counts[move.direction]++;
    return { played: [...position.played, move.id], counts, rooms: position.rooms + move.gain,
      turn: (1 - position.turn) as PlayerIndex,
      winner: move.outcome === 'play' ? undefined : move.outcome === 'draw' ? null
        : move.outcome === 'win' ? position.turn : (1 - position.turn) as PlayerIndex };
  }
}
