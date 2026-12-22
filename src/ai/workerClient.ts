import type { GameState, Move } from '../core';
import type { AiLevel } from './levels';
import type { AiResponse } from './worker';

let sharedWorker: Worker | null = null;
let nextRequestId = 1;

interface PendingRequest {
  id: number;
  resolve: (move: Move | null) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

let activeRequest: PendingRequest | null = null;

function disposeWorker() {
  if (sharedWorker) {
    sharedWorker.terminate();
    sharedWorker = null;
  }
}

function getWorker(): Worker {
  if (sharedWorker) return sharedWorker;
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (event: MessageEvent<AiResponse>) => {
    const pending = activeRequest;
    if (!pending || event.data.id !== pending.id) return;
    clearTimeout(pending.timer);
    activeRequest = null;
    if (event.data.error) pending.reject(new Error(event.data.error));
    else pending.resolve(event.data.move ?? null);
  };
  worker.onerror = () => {
    const pending = activeRequest;
    activeRequest = null;
    disposeWorker();
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(new Error('The computer could not finish this turn. You can play it yourself.'));
    }
  };
  sharedWorker = worker;
  return worker;
}

export function requestAiMove(
  game: GameState,
  level: AiLevel,
  timeoutMs = 10_000,
): { promise: Promise<Move | null>; cancel: () => void } {
  // Cancel any previous in-flight request by resetting the worker so old compute stops immediately.
  if (activeRequest) {
    clearTimeout(activeRequest.timer);
    activeRequest = null;
    disposeWorker();
  }

  const id = nextRequestId++;
  let cancelled = false;

  const promise = new Promise<Move | null>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = getWorker();
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Worker unavailable'));
      return;
    }

    const timer = setTimeout(() => {
      if (activeRequest?.id === id) {
        activeRequest = null;
        disposeWorker();
        reject(new Error('The computer could not finish this turn. You can play it yourself.'));
      }
    }, timeoutMs);

    activeRequest = { id, resolve, reject, timer };
    worker.postMessage({ id, game, level });
  });

  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    if (activeRequest?.id === id) {
      clearTimeout(activeRequest.timer);
      activeRequest = null;
      disposeWorker();
    }
  };

  return { promise, cancel };
}
