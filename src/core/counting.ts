import type { GameConfig, Line, Point } from './types';
import { clipLineToBox, lineMatchesBoundary } from '../geom/clipping';
import type { Segment } from '../geom/segment';
import { pointOnSegment, segmentLength } from '../geom/segment';
import {
  exactIntersection,
  exactToPoint,
  intersectSegments,
  isExactPointInOrOnBox,
  isExactPointInsideBox,
} from '../geom/intersections';
import { lineKey } from '../geom/lines';

const EPS = 1e-9;

export interface CrossingDetail {
  key: string;
  point: Point;
  /** Number of already-drawn lines passing through this crossing. */
  existingLines: number;
  /** Whether the crossing lies strictly inside (0, size)^2. */
  inside: boolean;
}

export interface AddedCrossingsSummary {
  counted: CrossingDetail[];
  excluded: CrossingDetail[];
  delta: number;
}

export interface MultipleIntersection {
  key: string;
  point: Point;
  /** Number of distinct lines meeting at this point (>= 3). */
  multiplicity: number;
}

/** Describe every distinct crossing a candidate line makes with existing lines. */
export function describeAddedCrossings(
  config: Pick<GameConfig, 'size' | 'scoring'>,
  lines: Line[],
  line: Line,
): AddedCrossingsSummary {
  if (lines.some((other) => lineKey(other) === lineKey(line))) {
    return { counted: [], excluded: [], delta: 0 };
  }
  if (config.scoring === 'board' && lineMatchesBoundary(line, config.size)) {
    return { counted: [], excluded: [], delta: 0 };
  }
  const map = new Map<string, CrossingDetail>();
  for (const other of lines) {
    const hit = exactIntersection(line, other);
    if (!hit) continue;
    const existing = map.get(hit.key);
    if (existing) {
      existing.existingLines += 1;
      continue;
    }
    const inside = isExactPointInsideBox(hit, config.size);
    map.set(hit.key, {
      key: hit.key,
      point: exactToPoint(hit),
      existingLines: 1,
      inside,
    });
  }
  const counted: CrossingDetail[] = [];
  const excluded: CrossingDetail[] = [];
  for (const detail of map.values()) {
    if (config.scoring === 'plane' || detail.inside) counted.push(detail);
    else excluded.push(detail);
  }
  return { counted, excluded, delta: 1 + counted.length };
}

/** Collect all points where 3 or more lines intersect, using exact integer keys. */
export function collectMultipleIntersections(
  lines: Line[],
  size: number,
  scoring: 'board' | 'plane',
): MultipleIntersection[] {
  const hits = new Map<string, { point: Point; lineIndices: Set<number>; inBox: boolean }>();
  for (let i = 0; i < lines.length; i += 1) {
    for (let j = i + 1; j < lines.length; j += 1) {
      const hit = exactIntersection(lines[i], lines[j]);
      if (!hit) continue;
      let entry = hits.get(hit.key);
      if (!entry) {
        entry = {
          point: exactToPoint(hit),
          lineIndices: new Set<number>(),
          inBox: isExactPointInOrOnBox(hit, size),
        };
        hits.set(hit.key, entry);
      }
      entry.lineIndices.add(i);
      entry.lineIndices.add(j);
    }
  }
  const result: MultipleIntersection[] = [];
  for (const [key, entry] of hits) {
    if (entry.lineIndices.size >= 3 && (scoring === 'plane' || entry.inBox)) {
      result.push({ key, point: entry.point, multiplicity: entry.lineIndices.size });
    }
  }
  return result;
}

/** A new line adds one room plus one per distinct crossing in the scoring domain. */
export function addedRooms(config: Pick<GameConfig, 'size' | 'scoring'>, lines: Line[], line: Line): number {
  if (lines.some((other) => lineKey(other) === lineKey(line))) return 0;
  if (config.scoring === 'board' && lineMatchesBoundary(line, config.size)) return 0;
  const crossings = new Set<string>();
  for (const other of lines) {
    const hit = exactIntersection(line, other);
    if (!hit) continue;
    // Boundary crossings do not divide the new segment into additional pieces.
    if (config.scoring === 'board' && !isExactPointInsideBox(hit, config.size)) continue;
    crossings.add(hit.key);
  }
  return 1 + crossings.size;
}

export function countPlaneRooms(lines: Line[]): number {
  return lines.reduce((rooms, line, index) => rooms + addedRooms({ size: 0, scoring: 'plane' }, lines.slice(0, index), line), 1);
}

interface IndexedPoint {
  id: number;
  t: number;
}

class PointIndex {
  private readonly eps: number;
  private readonly points: { x: number; y: number }[] = [];

  constructor(eps = EPS) {
    this.eps = eps;
  }

  add(x: number, y: number): number {
    for (let i = 0; i < this.points.length; i += 1) {
      const p = this.points[i];
      if (Math.hypot(p.x - x, p.y - y) < this.eps) {
        return i;
      }
    }
    this.points.push({ x, y });
    return this.points.length - 1;
  }

  get(id: number) {
    return this.points[id];
  }

  toArray() {
    return this.points.slice();
  }

  get size() {
    return this.points.length;
  }
}

function makeBoundarySegments(size: number): Segment[] {
  return [
    { a: { x: 0, y: 0 }, b: { x: size, y: 0 } },
    { a: { x: size, y: 0 }, b: { x: size, y: size } },
    { a: { x: size, y: size }, b: { x: 0, y: size } },
    { a: { x: 0, y: size }, b: { x: 0, y: 0 } },
  ];
}

function collectSegments(lines: Line[], size: number): Segment[] {
  const result: Segment[] = [];
  for (const line of lines) {
    const segment = clipLineToBox(line, size);
    if (segment) {
      result.push(segment);
    }
  }
  return result;
}

function buildEdges(segments: Segment[], points: PointIndex) {
  const edgeKeys = new Set<string>();
  const adjacency = new Map<number, Set<number>>();

  for (const segment of segments) {
    const length = segmentLength(segment);
    if (length < EPS) {
      continue;
    }
    const indexed: IndexedPoint[] = [];
    for (let id = 0; id < points.size; id += 1) {
      const p = points.get(id);
      if (!pointOnSegment(p, segment, EPS)) {
        continue;
      }
      const t = paramAlongSegment(segment, p);
      indexed.push({ id, t });
    }
    indexed.sort((a, b) => a.t - b.t);
    for (let i = 0; i < indexed.length - 1; i += 1) {
      const a = indexed[i];
      const b = indexed[i + 1];
      if (Math.abs(a.t - b.t) < EPS) {
        continue;
      }
      addEdge(edgeKeys, adjacency, a.id, b.id);
    }
  }

  return { edgeKeys, adjacency };
}

function addEdge(
  edgeKeys: Set<string>,
  adjacency: Map<number, Set<number>>,
  u: number,
  v: number,
) {
  if (u === v) {
    return;
  }
  const [a, b] = u < v ? [u, v] : [v, u];
  const key = `${a}|${b}`;
  if (edgeKeys.has(key)) {
    return;
  }
  edgeKeys.add(key);
  if (!adjacency.has(a)) {
    adjacency.set(a, new Set());
  }
  if (!adjacency.has(b)) {
    adjacency.set(b, new Set());
  }
  adjacency.get(a)!.add(b);
  adjacency.get(b)!.add(a);
}

function paramAlongSegment(segment: Segment, point: { x: number; y: number }): number {
  const dx = segment.b.x - segment.a.x;
  const dy = segment.b.y - segment.a.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    const denom = dx || (dy === 0 ? 1 : dy);
    return denom === 0 ? 0 : (point.x - segment.a.x) / denom;
  }
  const denom = dy || (dx === 0 ? 1 : dx);
  return denom === 0 ? 0 : (point.y - segment.a.y) / denom;
}

function countComponents(adjacency: Map<number, Set<number>>): number {
  const visited = new Set<number>();
  let components = 0;
  for (const node of adjacency.keys()) {
    if (visited.has(node)) {
      continue;
    }
    components += 1;
    const queue: number[] = [node];
    visited.add(node);
    while (queue.length > 0) {
      const current = queue.pop()!;
      const neighbors = adjacency.get(current);
      if (!neighbors) {
        continue;
      }
      for (const next of neighbors) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
  }
  if (components === 0) {
    // The graph might only contain isolated vertices (corners).
    return adjacency.size > 0 ? adjacency.size : 1;
  }
  return components;
}

export function countRooms(size: number, lines: Line[]): number {
  if (size <= 0) {
    return 0;
  }
  const boundarySegments = makeBoundarySegments(size);
  const lineSegments = collectSegments(lines, size);
  const allSegments = [...boundarySegments, ...lineSegments];

  const points = new PointIndex();

  for (const segment of allSegments) {
    points.add(segment.a.x, segment.a.y);
    points.add(segment.b.x, segment.b.y);
  }

  for (let i = 0; i < lineSegments.length; i += 1) {
    for (let j = i + 1; j < lineSegments.length; j += 1) {
      const hit = intersectSegments(lineSegments[i], lineSegments[j]);
      if (hit) {
        points.add(hit.x, hit.y);
      }
    }
  }

  const { edgeKeys, adjacency } = buildEdges(allSegments, points);

  const edgeCount = edgeKeys.size;
  const vertexCount = points.size;
  const componentCount = countComponents(adjacency);
  const rooms = edgeCount - vertexCount + componentCount;
  return Math.max(rooms, 1);
}
