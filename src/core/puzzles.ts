import type { AiLevel } from '../ai/levels';
import { DEFAULT_DIRECTIONS } from './state';
import type { GameConfig, GameState, Move, PlayerIndex } from './types';

export interface PuzzleSpec {
  id: string;
  titleKey: string;
  promptKey: string;
  hintKey: string;
  config: GameConfig;
  setupMoves: Move[];
  aiLevel: AiLevel;
  difficulty: 'intro' | 'tactical' | 'challenge';
  /** If true, achieving a draw also counts as solving the puzzle (e.g. capacity defense). */
  acceptDraw?: boolean;
}

/** Which player index moves first after setupMoves (and is therefore the human solver). */
export function puzzleHumanPlayer(spec: PuzzleSpec): PlayerIndex {
  return (spec.setupMoves.length % 2) as PlayerIndex;
}

/** Returns true iff the terminal state counts as solving the puzzle. */
export function isPuzzleSolved(spec: PuzzleSpec, state: GameState): boolean {
  if (state.status !== 'finished') return false;
  const human = puzzleHumanPlayer(spec);
  return state.winner === human || (Boolean(spec.acceptDraw) && state.winner === null);
}

const m = (ax: number, ay: number, bx: number, by: number): Move => ({
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
});

const ORTHOGONAL = [
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
];

export const PUZZLES: PuzzleSpec[] = [
  {
    id: 'avoid-trap',
    titleKey: 'puzzle.avoidTrap.title',
    promptKey: 'puzzle.avoidTrap.prompt',
    hintKey: 'puzzle.avoidTrap.hint',
    difficulty: 'intro',
    aiLevel: 'hard',
    config: {
      size: 5,
      directions: ORTHOGONAL,
      targetRooms: 7,
      scoring: 'board',
      rule: 'avoidance',
      allowTriplePoints: true,
      capacities: null,
    },
    // Size 5 has 4 interior horizontals (y = 1..4). Setup uses y = 2, 4 (3 rooms).
    // Playing H (y=1 or 3) -> 4 rooms; opponent plays the last H -> 5 rooms;
    // then only verticals remain (+5 -> 10 >= 7), so H LOSES by force!
    // Playing any V -> +3 -> 6 rooms; opponent has NO safe move (any H +2 -> 8, any V +3 -> 9), so V WINS!
    setupMoves: [m(0, 2, 5, 2), m(0, 4, 5, 4)],
  },
  {
    id: 'triple-rescue',
    titleKey: 'puzzle.tripleRescue.title',
    promptKey: 'puzzle.tripleRescue.prompt',
    hintKey: 'puzzle.tripleRescue.hint',
    difficulty: 'tactical',
    aiLevel: 'hard',
    config: {
      size: 6,
      directions: DEFAULT_DIRECTIONS,
      targetRooms: 10,
      scoring: 'plane',
      rule: 'avoidance',
      allowTriplePoints: true,
      capacities: { '1,0': 2, '0,1': 1 },
    },
    // Whole-plane scoring with H and V capacities already exhausted by setup H(3), V(3), H(1) (6 rooms).
    // Only diagonals remain. Human is Player 2 (index 1).
    // A generic diagonal meets all 3 lines -> +4 -> 10 (LOSES immediately!).
    // A diagonal through (3,3) or (3,1) shares an existing crossing -> +3 -> 9 (SAFE, and every reply reaches >= 10, so WINS!).
    setupMoves: [m(0, 3, 6, 3), m(3, 0, 3, 6), m(0, 1, 6, 1)],
  },
  {
    id: 'offboard-sprint',
    titleKey: 'puzzle.offboardSprint.title',
    promptKey: 'puzzle.offboardSprint.prompt',
    hintKey: 'puzzle.offboardSprint.hint',
    difficulty: 'tactical',
    aiLevel: 'hard',
    config: {
      size: 6,
      directions: [
        { dx: 1, dy: 1 },
        { dx: 2, dy: 1 },
        { dx: 1, dy: 2 },
      ],
      targetRooms: 7,
      scoring: 'plane',
      rule: 'race',
      allowTriplePoints: true,
      capacities: null,
    },
    // y = x (0,0 -> 6,6) and 2y - x = 8 (0,4 -> 2,5) intersect at (8,8) off-board -> 4 rooms in whole plane.
    // Adding x - 2y = -8? No, a (1,2) line NOT passing through (8,8) hits both existing lines -> +3 -> 7 rooms (wins!).
    // Passing through (8,8) e.g. (4,0 -> 5,2) hits only (8,8) -> +2 -> 6 rooms (misses the win!).
    // Wait: (4,0 -> 5,2) is 2x - y = 8 -> at (8,8): 16 - 8 = 8! YES! It creates a triple point at (8,8)!
    // So passing through (8,8) gives only +2 (6 rooms), while avoiding (8,8) gives +3 (7 rooms) and wins immediately!
    setupMoves: [m(0, 0, 6, 6), m(0, 4, 2, 5)],
  },
  {
    id: 'capacity-draw',
    titleKey: 'puzzle.capacityDraw.title',
    promptKey: 'puzzle.capacityDraw.prompt',
    hintKey: 'puzzle.capacityDraw.hint',
    difficulty: 'intro',
    aiLevel: 'hard',
    acceptDraw: true,
    config: {
      size: 5,
      directions: [...ORTHOGONAL, { dx: 1, dy: 1 }],
      targetRooms: 7,
      scoring: 'plane',
      rule: 'avoidance',
      allowTriplePoints: true,
      capacities: { '1,0': 1, '0,1': 1, '1,1': 1 },
    },
    // Vertical at x=2 (2 rooms), Diagonal (0,0->5,5) (4 rooms).
    // Remaining capacity: only 1 horizontal line!
    // Through (2,2) hits 1 crossing -> +2 -> 6 rooms -> capacity exhausted -> DRAW!
    // Any other horizontal line hits 2 crossings -> +3 -> 7 rooms -> LOSS!
    setupMoves: [m(2, 0, 2, 5), m(0, 0, 5, 5)],
  },
  {
    id: 'simple-endgame',
    titleKey: 'puzzle.simpleEndgame.title',
    promptKey: 'puzzle.simpleEndgame.prompt',
    hintKey: 'puzzle.simpleEndgame.hint',
    difficulty: 'challenge',
    aiLevel: 'hard',
    config: {
      size: 6,
      directions: DEFAULT_DIRECTIONS,
      targetRooms: 14,
      scoring: 'plane',
      rule: 'avoidance',
      allowTriplePoints: false,
      capacities: null,
    },
    // Simple plane formula: R = 1 + sum m_i + sum_{i<j} m_i m_j.
    // With H:1, V:1, D+:1, D-:0 -> m=(1,1,1,0) -> R = 1 + 3 + (1+1+1) = 7 rooms.
    // Let's choose m=(2,1,0,0) -> R = 1 + 3 + 2 = 6 rooms.
    // H(1), H(5), V(2) -> 6 rooms.
    // Wait: if P1 plays H -> m=(3,1,0,0) -> R=8 -> P2 plays D+ -> m=(3,1,1,0) -> R=1+5+(3+3+1)=12!
    // Then P1 has no safe move: H adds +3 (15>=14), V adds +5 (17), D+ adds +5 (17), D- adds +6 (18)!
    // Better check with m=(1,1,0,0) -> 4 rooms, or m=(2,1,1,0) -> 1+4+(2+2+1)=10 rooms:
    // At m=(2,1,1,0) -> 10 rooms, target=14:
    //   H adds 1 + 2 = 3 -> 13 rooms! (P2 loses because any move adds >= 4? Wait: H adds 1+2=3 -> 16, V adds 5, D+ adds 5, D- adds 6!)
    //   V adds 1 + 3 = 4 -> 14 rooms (LOSES!)
    //   D+ adds 1 + 3 = 4 -> 14 rooms (LOSES!)
    //   D- adds 1 + 4 = 5 -> 15 rooms (LOSES!)
    // So with target=14, H is the UNIQUE winning direction!
    // Just make sure the 3 setup lines (2 H, 1 V, 1 D+) have no triple point.
    setupMoves: [m(0, 1, 6, 1), m(0, 5, 6, 5), m(2, 0, 2, 6), m(0, 0, 6, 6)],
  },
];
