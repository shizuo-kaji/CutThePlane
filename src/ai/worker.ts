import type { GameState, Move } from '../core';
import { chooseMove } from './search';
import type { AiLevel } from './levels';

export interface AiRequest {
  id: number;
  game: GameState;
  level: AiLevel;
}

export interface AiResponse {
  id: number;
  move?: Move | null;
  error?: string;
}

self.onmessage = (event: MessageEvent<AiRequest>) => {
  const { id, game, level } = event.data;
  try {
    const response: AiResponse = { id, move: chooseMove(game, level)?.move ?? null };
    self.postMessage(response);
  } catch {
    const response: AiResponse = { id, error: 'The computer could not finish this turn. You can play it yourself.' };
    self.postMessage(response);
  }
};
