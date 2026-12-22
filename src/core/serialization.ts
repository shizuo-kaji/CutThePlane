import type { AiLevel } from '../ai/levels';
import { normalizeDirection } from '../geom/lines';
import { directionKey } from './candidates';
import { applyMove, createInitialState } from './state';
import type { Direction, GameConfig, Move } from './types';

export type Locale = 'en' | 'ja';
export type ThemeMode = 'light' | 'dark' | 'high-contrast';
export type AiSpeed = 'slow' | 'normal' | 'fast';

export const SESSION_STORAGE_KEY = 'cut-the-plane:session:v1';
export const SOLVED_PUZZLES_STORAGE_KEY = 'cut-the-plane:solved-puzzles:v1';

export interface PersistedSession {
  config: GameConfig;
  moves: Move[];
  cursor: number;
  aiPlayers: [boolean, boolean];
  aiLevels: [AiLevel, AiLevel];
  showMoveIndices: boolean;
  showRegions: boolean;
  showAnalysis: boolean;
  theme: ThemeMode;
  locale: Locale;
  aiSpeed: AiSpeed;
}

/**
 * Compact URL hash format:
 * #s=<size>&m=<target>&sc=<b|p>&r=<a|r>&tp=<0|1>&d=<dx,dy;...>[&cap=<c0,c1,...>][&mv=<x1,y1-x2,y2;...>]
 */
export function encodeGameToHash(config: GameConfig, moves: readonly Move[]): string {
  const parts: string[] = [
    `s=${config.size}`,
    `m=${config.targetRooms}`,
    `sc=${config.scoring === 'plane' ? 'p' : 'b'}`,
    `r=${config.rule === 'race' ? 'r' : 'a'}`,
    `tp=${config.allowTriplePoints ? '1' : '0'}`,
    `d=${config.directions.map(directionKey).join(';')}`,
  ];
  if (config.capacities) {
    const caps = config.directions.map((d) => {
      const cap = config.capacities?.[directionKey(d)];
      return cap === undefined ? '' : String(cap);
    });
    parts.push(`cap=${caps.join(',')}`);
  }
  if (moves.length > 0) {
    parts.push(`mv=${moves.map((mv) => `${mv.a.x},${mv.a.y}-${mv.b.x},${mv.b.y}`).join(';')}`);
  }
  return `#${parts.join('&')}`;
}

export function decodeGameFromHash(hash: string): { config: GameConfig; moves: Move[] } | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw) return null;
  try {
    const params = new URLSearchParams(raw);
    const s = params.get('s');
    const m = params.get('m');
    const sc = params.get('sc');
    const r = params.get('r');
    const tp = params.get('tp');
    const d = params.get('d');
    if (s === null || m === null || sc === null || r === null || tp === null || d === null) {
      return null;
    }
    const size = Number(s);
    const targetRooms = Number(m);
    if (sc !== 'b' && sc !== 'p') return null;
    if (r !== 'a' && r !== 'r') return null;
    if (tp !== '0' && tp !== '1') return null;

    const dirParts = d.split(';').filter(Boolean);
    if (!dirParts.length) return null;
    const directions: Direction[] = [];
    for (const part of dirParts) {
      if (!/^-?\d+,-?\d+$/.test(part)) return null;
      const [dx, dy] = part.split(',').map(Number);
      directions.push({ dx, dy });
    }

    let capacities: Record<string, number> | null = null;
    const capRaw = params.get('cap');
    if (capRaw !== null) {
      const capParts = capRaw.split(',');
      if (capParts.length !== directions.length) return null;
      capacities = {};
      for (let i = 0; i < directions.length; i += 1) {
        const piece = capParts[i];
        if (piece === '') continue;
        if (!/^\d+$/.test(piece)) return null;
        if (directions[i].dx === 0 && directions[i].dy === 0) return null;
        const norm = normalizeDirection(directions[i].dx, directions[i].dy);
        capacities[directionKey(norm)] = Number(piece);
      }
    }

    const config: GameConfig = {
      size,
      targetRooms,
      scoring: sc === 'p' ? 'plane' : 'board',
      rule: r === 'r' ? 'race' : 'avoidance',
      allowTriplePoints: tp === '1',
      directions,
      capacities,
    };

    let state = createInitialState(config);
    const moves: Move[] = [];
    const mvRaw = params.get('mv');
    if (mvRaw) {
      const moveParts = mvRaw.split(';').filter(Boolean);
      for (const part of moveParts) {
        const match = /^(\d+),(\d+)-(\d+),(\d+)$/.exec(part);
        if (!match) return null;
        const move: Move = {
          a: { x: Number(match[1]), y: Number(match[2]) },
          b: { x: Number(match[3]), y: Number(match[4]) },
        };
        const outcome = applyMove(state, move);
        if (outcome.error) return null;
        state = outcome.state;
        moves.push(move);
      }
    }

    return { config: state.config, moves };
  } catch {
    return null;
  }
}

export function saveSession(session: PersistedSession): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore quota/privacy-mode storage errors.
  }
}

function isValidTheme(value: unknown): value is ThemeMode {
  return value === 'light' || value === 'dark' || value === 'high-contrast';
}

function isValidLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'ja';
}

function isValidAiSpeed(value: unknown): value is AiSpeed {
  return value === 'slow' || value === 'normal' || value === 'fast';
}

function isValidAiLevel(value: unknown): value is AiLevel {
  return value === 'easy' || value === 'normal' || value === 'hard';
}

export function loadSession(): PersistedSession | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedSession>;
    if (!parsed || typeof parsed !== 'object' || !parsed.config || !Array.isArray(parsed.moves)) {
      return null;
    }
    let state = createInitialState(parsed.config);
    const validMoves: Move[] = [];
    for (const move of parsed.moves) {
      if (
        !move ||
        typeof move !== 'object' ||
        !move.a ||
        !move.b ||
        !Number.isInteger(move.a.x) ||
        !Number.isInteger(move.a.y) ||
        !Number.isInteger(move.b.x) ||
        !Number.isInteger(move.b.y)
      ) {
        return null;
      }
      const outcome = applyMove(state, move);
      if (outcome.error) return null;
      state = outcome.state;
      validMoves.push(move);
    }
    const cursor =
      typeof parsed.cursor === 'number' && Number.isInteger(parsed.cursor)
        ? Math.max(0, Math.min(validMoves.length, parsed.cursor))
        : validMoves.length;
    const aiPlayers: [boolean, boolean] =
      Array.isArray(parsed.aiPlayers) && parsed.aiPlayers.length === 2
        ? [Boolean(parsed.aiPlayers[0]), Boolean(parsed.aiPlayers[1])]
        : [false, false];
    const aiLevels: [AiLevel, AiLevel] =
      Array.isArray(parsed.aiLevels) &&
      parsed.aiLevels.length === 2 &&
      isValidAiLevel(parsed.aiLevels[0]) &&
      isValidAiLevel(parsed.aiLevels[1])
        ? [parsed.aiLevels[0], parsed.aiLevels[1]]
        : ['normal', 'normal'];

    return {
      config: state.config,
      moves: validMoves,
      cursor,
      aiPlayers,
      aiLevels,
      showMoveIndices: typeof parsed.showMoveIndices === 'boolean' ? parsed.showMoveIndices : true,
      showRegions: typeof parsed.showRegions === 'boolean' ? parsed.showRegions : true,
      showAnalysis: typeof parsed.showAnalysis === 'boolean' ? parsed.showAnalysis : false,
      theme: isValidTheme(parsed.theme) ? parsed.theme : 'light',
      locale: isValidLocale(parsed.locale) ? parsed.locale : 'en',
      aiSpeed: isValidAiSpeed(parsed.aiSpeed) ? parsed.aiSpeed : 'normal',
    };
  } catch {
    return null;
  }
}

export function clearSession(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function loadSolvedPuzzles(): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SOLVED_PUZZLES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function markPuzzleSolved(puzzleId: string): string[] {
  const current = loadSolvedPuzzles();
  if (current.includes(puzzleId)) return current;
  const next = [...current, puzzleId];
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(SOLVED_PUZZLES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors.
    }
  }
  return next;
}
