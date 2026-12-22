import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import {
  applyMove,
  collectMultipleIntersections,
  describeAddedCrossings,
  directionKey,
  directionUsage,
  moveFromAnchor,
} from '../core';
import type { Move, Point } from '../core';
import { createLineFromPoints } from '../geom';
import { clipLineToBox } from '../geom/clipping';
import { useGameStore } from '../hooks/useGameStore';
import { useT } from '../i18n';
import {
  boardViewport,
  canvasToWorld,
  clamp,
  clipToViewport,
  countOffscreenIntersections,
  fitViewport,
  panViewport,
  roomPolygons,
  snapToLattice,
  worldToCanvas,
  zoomViewport,
} from './boardMath';
import type { Viewport } from './boardMath';
import { AiPlaybackBar } from './AiPlaybackBar';
import { AnalysisPanel } from './AnalysisPanel';
import { DirectionIcon } from './DirectionIcon';
import { directionLabel } from './directionLabel';
import { CANVAS_PALETTES } from './themePalette';

export function GameBoard() {
  const game = useGameStore((s) => s.game);
  const selected = useGameStore((s) => s.selected);
  const message = useGameStore((s) => s.message);
  const messageCode = useGameStore((s) => s.messageCode);
  const aiPlayers = useGameStore((s) => s.aiPlayers);
  const aiPaused = useGameStore((s) => s.aiPaused);
  const thinking = useGameStore((s) => s.aiThinking);
  const showLabels = useGameStore((s) => s.showMoveIndices);
  const showRegions = useGameStore((s) => s.showRegions);
  const showAnalysis = useGameStore((s) => s.showAnalysis);
  const theme = useGameStore((s) => s.theme);
  const handlePoint = useGameStore((s) => s.handlePoint);
  const playMove = useGameStore((s) => s.playMove);
  const clearSelection = useGameStore((s) => s.clearSelection);
  const undo = useGameStore((s) => s.undo);
  const redo = useGameStore((s) => s.redo);
  const setLabels = useGameStore((s) => s.setShowMoveIndices);
  const setRegions = useGameStore((s) => s.setShowRegions);
  const setAnalysis = useGameStore((s) => s.setShowAnalysis);
  const { t, tError, locale } = useT();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; button: number } | null>(null);
  const panDrag = useRef<{ x: number; y: number; startView: Viewport; pointerId: number } | null>(null);

  const [pixels, setPixels] = useState(600);
  const [hover, setHover] = useState<Point | null>(null);
  const [keyboardPoint, setKeyboardPoint] = useState<Point>({
    x: Math.floor(game.config.size / 2),
    y: Math.floor(game.config.size / 2),
  });
  const [direction, setDirection] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'fit' | 'board'>('fit');
  const [manualView, setManualView] = useState<Viewport | null>(null);
  const [panMode, setPanMode] = useState(false);
  const [keyboardActive, setKeyboardActive] = useState(false);
  const [pendingTouchMove, setPendingTouchMove] = useState<Move | null>(null);

  const { size, scoring } = game.config;
  const palette = CANVAS_PALETTES[theme];
  const interactive = game.status === 'playing' && !aiPlayers[game.turn];

  // Automatically clear selected direction mode when its capacity is exhausted.
  const rawActiveDirection = game.config.directions.find((d) => directionKey(d) === direction);
  const activeDirectionExhausted = rawActiveDirection
    ? directionUsage(game, rawActiveDirection) >= (game.config.capacities?.[directionKey(rawActiveDirection)] ?? Infinity)
    : false;
  const activeDirection = activeDirectionExhausted ? undefined : rawActiveDirection;

  useEffect(() => {
    if (activeDirectionExhausted) setDirection(null);
  }, [activeDirectionExhausted]);

  const cursor = hover ?? (keyboardActive ? keyboardPoint : null);

  const baseView = useMemo(
    () => (scoring === 'plane' && viewMode === 'fit' ? fitViewport(size, game.lines) : boardViewport(size)),
    [scoring, size, viewMode, game.lines],
  );
  const view = manualView ?? baseView;

  const polyView = useMemo<Viewport>(
    () => (scoring === 'board' ? { minX: 0, minY: 0, size } : view),
    [scoring, size, view],
  );
  const polygons = useMemo(
    () => (showRegions ? roomPolygons(game.lines, polyView) : []),
    [showRegions, game.lines, polyView],
  );

  // Memoize triple-point markers independently of cursor hover so pointer move stays cheap.
  const multiplePoints = useMemo(
    () => (showLabels ? collectMultipleIntersections(game.lines, size, scoring) : []),
    [showLabels, game.lines, size, scoring],
  );

  const offscreen = useMemo(
    () => (scoring === 'plane' ? countOffscreenIntersections(game.lines, view) : { total: 0, directions: [] }),
    [scoring, game.lines, view],
  );

  const move = useMemo<Move | null>(() => {
    if (!interactive) return null;
    if (pendingTouchMove) return pendingTouchMove;
    if (!cursor) return null;
    if (activeDirection) return moveFromAnchor(cursor, activeDirection, size);
    return selected && (selected.x !== cursor.x || selected.y !== cursor.y) ? { a: selected, b: cursor } : null;
  }, [interactive, pendingTouchMove, cursor, selected, activeDirection, size]);

  const preview = useMemo(() => (move ? applyMove(game, move, false) : null), [game, move]);
  const crossingInfo = useMemo(() => {
    if (!move || !preview || preview.error) return null;
    return describeAddedCrossings(game.config, game.lines, createLineFromPoints(move.a, move.b));
  }, [game.config, game.lines, move, preview]);

  const dangerous = !!preview && !preview.error && preview.state.winner !== null && preview.state.winner !== game.turn;
  const wins = !!preview && !preview.error && preview.state.winner === game.turn;
  const previewColor = preview?.error ? palette.previewError : dangerous ? palette.previewWarn : palette.previewOk;

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(([entry]) => setPixels(Math.max(200, Math.round(entry.contentRect.width))));
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setPendingTouchMove(null);
  }, [game, activeDirection]);

  // Attach native non-passive wheel listener so preventDefault() stops page scrolling.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      if (scoring !== 'plane' && !manualView) return;
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const anchor = canvasToWorld(
        { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height },
        view,
        1,
      );
      const factor = event.deltaY > 0 ? 1.15 : 1 / 1.15;
      setManualView(zoomViewport(view, factor, anchor, size));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [scoring, manualView, view, size]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(pixels * dpr);
    canvas.height = Math.round(pixels * dpr);
    ctx.scale(dpr, dpr);
    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, pixels, pixels);

    const xy = (p: Point) => worldToCanvas(p, view, pixels);
    const playerColors = [palette.p1Color, palette.p2Color];

    // Room shading
    for (const [index, polygon] of polygons.entries()) {
      ctx.beginPath();
      polygon.forEach((p, i) => {
        const c = xy(p);
        if (!i) ctx.moveTo(c.x, c.y);
        else ctx.lineTo(c.x, c.y);
      });
      ctx.closePath();
      ctx.fillStyle = palette.shades[index % palette.shades.length];
      ctx.fill();
    }

    const cell = pixels / view.size;
    // Grid lines (only inside original square)
    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = 0.7;
    for (let n = 0; n <= size; n += 1) {
      const a = xy({ x: n, y: 0 });
      const b = xy({ x: n, y: size });
      const c = xy({ x: 0, y: n });
      const d = xy({ x: size, y: n });
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.moveTo(c.x, c.y);
      ctx.lineTo(d.x, d.y);
      ctx.stroke();
    }

    if (cell >= 9) {
      ctx.fillStyle = palette.dot;
      for (let x = 0; x <= size; x += 1) {
        for (let y = 0; y <= size; y += 1) {
          const p = xy({ x, y });
          ctx.beginPath();
          ctx.arc(p.x, p.y, 1.25, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Original board boundary
    const low = xy({ x: 0, y: 0 });
    const high = xy({ x: size, y: size });
    ctx.strokeStyle = palette.boundary;
    ctx.lineWidth = 1.4;
    ctx.setLineDash(scoring === 'plane' ? [5, 5] : []);
    ctx.strokeRect(low.x, high.y, high.x - low.x, low.y - high.y);
    ctx.setLineDash([]);

    const drawLine = (segment: { a: Point; b: Point }, color: string, width: number, dashed = false) => {
      const a = xy(segment.a);
      const b = xy(segment.b);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dashed ? [7, 6] : []);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
    };

    const clip = (line: typeof game.lines[number]) =>
      scoring === 'board' ? clipLineToBox(line, size) : clipToViewport(line, view);

    // Committed lines & colorblind-safe markers (P1 circle, P2 rounded square)
    game.lines.forEach((line, index) => {
      const segment = clip(line);
      if (!segment) return;
      const color = playerColors[index % 2];
      if (index === game.lines.length - 1) {
        ctx.globalAlpha = 0.14;
        drawLine(segment, color, 9);
        ctx.globalAlpha = 1;
      }
      drawLine(segment, color, 2.2);
      if (showLabels) {
        const p = xy(segment.a);
        const end = xy(segment.b);
        const x = clamp(p.x + (end.x - p.x) * 0.04, 14, pixels - 14);
        const y = clamp(p.y + (end.y - p.y) * 0.04, 14, pixels - 14);
        ctx.fillStyle = palette.badgeFill;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.25;
        if (index % 2 === 0) {
          ctx.beginPath();
          ctx.arc(x, y, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') ctx.roundRect(x - 9, y - 9, 18, 18, 4);
          else ctx.rect(x - 9, y - 9, 18, 18);
          ctx.fill();
          ctx.stroke();
        }
        ctx.fillStyle = color;
        ctx.font = '600 10.5px system-ui';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(index + 1), x, y + 0.5);
      }
    });

    // Memoized triple+ intersection markers
    if (showLabels) {
      for (const { point } of multiplePoints) {
        const p = xy(point);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = palette.tripleMarker;
        ctx.fill();
        ctx.strokeStyle = palette.background;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // Preview line & live crossing highlights
    if (move) {
      const segment = clip(createLineFromPoints(move.a, move.b));
      if (segment) drawLine(segment, previewColor, 2.5, true);
      if (crossingInfo) {
        for (const c of crossingInfo.counted) {
          const p = xy(c.point);
          const isTriple = c.existingLines >= 2;
          const color = isTriple ? palette.tripleHighlight : palette.crossingHighlight;
          ctx.beginPath();
          ctx.arc(p.x, p.y, isTriple ? 8 : 5.5, 0, Math.PI * 2);
          ctx.fillStyle = `${color}28`;
          ctx.fill();
          ctx.strokeStyle = color;
          ctx.lineWidth = isTriple ? 2 : 1.6;
          ctx.stroke();
          if (isTriple) {
            ctx.beginPath();
            ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.fill();
          }
        }
        for (const c of crossingInfo.excluded) {
          const p = xy(c.point);
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
          ctx.strokeStyle = palette.crossingExcluded;
          ctx.lineWidth = 1.3;
          ctx.setLineDash([2, 2]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }

    const dot = (point: Point, color: string, r: number, square = false) => {
      const p = xy(point);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 5, 0, Math.PI * 2);
      ctx.fillStyle = `${color}24`;
      ctx.fill();
      ctx.fillStyle = color;
      ctx.strokeStyle = palette.background;
      ctx.lineWidth = 2;
      if (square) {
        ctx.beginPath();
        ctx.rect(p.x - r, p.y - r, r * 2, r * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    };

    const isSquare = game.turn === 1;
    if (selected && interactive) dot(selected, playerColors[game.turn], 5, isSquare);
    if (pendingTouchMove && interactive) {
      dot(pendingTouchMove.a, playerColors[game.turn], 5, isSquare);
      dot(pendingTouchMove.b, preview?.error ? palette.previewError : playerColors[game.turn], 4.5, isSquare);
    } else if (cursor && interactive) {
      dot(cursor, preview?.error ? palette.previewError : playerColors[game.turn], 4, isSquare);
    }

    // X and Y axis ticks
    ctx.font = '10px system-ui';
    ctx.fillStyle = palette.axisText;
    const step = Math.max(1, Math.ceil(26 / cell));
    ctx.textBaseline = 'top';
    ctx.textAlign = 'center';
    for (let n = 0; n <= size; n += step) {
      const px = xy({ x: n, y: 0 });
      ctx.fillText(String(n), px.x, px.y + 7);
    }
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    for (let n = 0; n <= size; n += step) {
      const py = xy({ x: 0, y: n });
      ctx.fillText(String(n), py.x - 7, py.y);
    }
  }, [
    game,
    size,
    scoring,
    pixels,
    view,
    polygons,
    multiplePoints,
    selected,
    pendingTouchMove,
    cursor,
    interactive,
    move,
    crossingInfo,
    previewColor,
    preview?.error,
    showLabels,
    palette,
  ]);

  const pointerPoint = (event: PointerEvent<HTMLCanvasElement>): Point | null => {
    const rect = event.currentTarget.getBoundingClientRect();
    const world = canvasToWorld(
      { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height },
      view,
      1,
    );
    const tolerance = Math.min(0.45, (view.size * 12) / pixels);
    if (world.x < -tolerance || world.x > size + tolerance || world.y < -tolerance || world.y > size + tolerance) {
      return null;
    }
    return snapToLattice(world.x, world.y, size);
  };

  const commitMove = (proposed: Move) => {
    playMove(proposed);
    setPendingTouchMove(null);
    if (useGameStore.getState().game !== game) {
      setHover(null);
      setKeyboardActive(false);
    }
  };

  const choose = (point: Point, isTouch = false) => {
    if (!interactive) return;
    if (isTouch) {
      if (activeDirection) {
        const proposed = moveFromAnchor(point, activeDirection, size);
        if (!proposed) return;
        if (pendingTouchMove && pendingTouchMove.a.x === proposed.a.x && pendingTouchMove.a.y === proposed.a.y && pendingTouchMove.b.x === proposed.b.x && pendingTouchMove.b.y === proposed.b.y) {
          commitMove(proposed);
        } else {
          setPendingTouchMove(proposed);
        }
        return;
      }
      if (!selected) {
        handlePoint(point);
        setPendingTouchMove(null);
        return;
      }
      if (selected.x === point.x && selected.y === point.y) {
        clearSelection();
        setPendingTouchMove(null);
        return;
      }
      if (pendingTouchMove && pendingTouchMove.b.x === point.x && pendingTouchMove.b.y === point.y) {
        commitMove(pendingTouchMove);
      } else {
        setPendingTouchMove({ a: selected, b: point });
      }
      return;
    }
    if (activeDirection) {
      const proposed = moveFromAnchor(point, activeDirection, size);
      if (proposed) commitMove(proposed);
    } else {
      handlePoint(point);
      if (useGameStore.getState().game !== game) {
        setHover(null);
        setKeyboardActive(false);
      }
    }
  };

  const keyDown = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      redo();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      clearSelection();
      setPendingTouchMove(null);
      setHover(null);
      setKeyboardActive(false);
      return;
    }
    if (event.key === '0') {
      event.preventDefault();
      setDirection(null);
      clearSelection();
      setPendingTouchMove(null);
      return;
    }
    if (/^[1-8]$/.test(event.key)) {
      const dir = game.config.directions[Number(event.key) - 1];
      if (dir) {
        const key = directionKey(dir);
        const cap = game.config.capacities?.[key] ?? Infinity;
        if (directionUsage(game, dir) < cap) {
          event.preventDefault();
          setDirection(key);
          clearSelection();
          setPendingTouchMove(null);
        }
      }
      return;
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      setKeyboardActive(true);
      setHover(null);
      setKeyboardPoint((p) => ({
        x: clamp(p.x + (event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0), 0, size),
        y: clamp(p.y + (event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0), 0, size),
      }));
    } else if ((event.key === 'Enter' || event.key === ' ') && !event.repeat) {
      event.preventDefault();
      setKeyboardActive(true);
      choose(keyboardPoint, false);
    }
  };

  let feedback = game.status === 'finished'
    ? t('feedback.finished')
    : thinking
      ? t('feedback.thinking')
      : !interactive
        ? aiPaused ? t('feedback.paused') : t('feedback.computerTurn')
        : selected
          ? t('feedback.selectSecond')
          : activeDirection
            ? t('feedback.selectDirectionAnchor')
            : t('feedback.selectFirst');

  if (preview?.error) {
    feedback = tError(preview.error);
  } else if (preview && crossingInfo) {
    const crossings = crossingInfo.counted.length;
    const delta = preview.state.rooms - game.rooms;
    const tripleCount = crossingInfo.counted.filter((c) => c.existingLines >= 2).length;
    feedback = t('feedback.formula', {
      crossings,
      plural: crossings === 1 ? '' : 's',
      delta,
      deltaPlural: delta === 1 ? '' : 's',
      total: preview.state.rooms,
    });
    if (tripleCount > 0) feedback += t('feedback.tripleNote', { count: tripleCount });
    if (crossingInfo.excluded.length > 0) feedback += t('feedback.excludedNote', { count: crossingInfo.excluded.length });
    if (wins) feedback += t('feedback.wins');
    else if (dangerous) feedback += t('feedback.loses');
    else if (preview.state.endReason === 'capacity') feedback += t('feedback.draws');
    if (pendingTouchMove) feedback += ` · ${t('feedback.touchConfirm')}`;
  } else if (messageCode) {
    feedback = t(`error.${messageCode}` as const);
  } else if (message) {
    feedback = message;
  } else if (interactive && activeDirection && cursor && !move) {
    feedback = t('feedback.directionNoAnchor');
  }

  const feedbackError = preview ? Boolean(preview.error) : Boolean(messageCode || message);
  const modeNote = manualView
    ? t('board.footnotePlaneCustom')
    : viewMode === 'fit'
      ? t('board.footnotePlaneFit')
      : t('board.footnotePlaneBoard');

  const zoomCenter = { x: view.minX + view.size / 2, y: view.minY + view.size / 2 };

  return (
    <section className="board-section" aria-label={t('board.sectionLabel')}>
      <div className="board-toolbar">
        <div className="board-title">
          <span className={`turn-dot player-${game.turn}${game.turn === 1 ? ' shape-square' : ''}`} />
          <strong>{scoring === 'plane' ? t('board.wholePlane') : t('board.playingField')}</strong>
          {cursor && interactive && (
            <span className="coord-chip">{t('board.coord', { x: cursor.x, y: cursor.y })}</span>
          )}
          {scoring === 'plane' && offscreen.total > 0 && (
            <button
              type="button"
              className="offscreen-badge"
              onClick={() => { setViewMode('fit'); setManualView(null); }}
              title={offscreen.directions.join(', ')}
            >
              {t('board.offscreen', { count: offscreen.total })}
            </button>
          )}
        </div>

        <div className="view-controls" aria-label={t('board.viewControls')}>
          {scoring === 'plane' ? (
            <>
              <button
                type="button"
                className={viewMode === 'board' && !manualView ? 'active' : ''}
                aria-pressed={viewMode === 'board' && !manualView}
                onClick={() => { setViewMode('board'); setManualView(null); setPanMode(false); }}
              >
                {t('board.viewBoard')}
              </button>
              <button
                type="button"
                className={viewMode === 'fit' && !manualView ? 'active' : ''}
                aria-pressed={viewMode === 'fit' && !manualView}
                onClick={() => { setViewMode('fit'); setManualView(null); setPanMode(false); }}
              >
                {t('board.viewFit')}
              </button>
              <button
                type="button"
                aria-label={t('board.zoomIn')}
                onClick={() => setManualView(zoomViewport(view, 1 / 1.25, zoomCenter, size))}
              >
                +
              </button>
              <button
                type="button"
                aria-label={t('board.zoomOut')}
                onClick={() => setManualView(zoomViewport(view, 1.25, zoomCenter, size))}
              >
                −
              </button>
              <button
                type="button"
                className={panMode ? 'active' : ''}
                aria-pressed={panMode}
                onClick={() => setPanMode((v) => !v)}
              >
                {t('board.panMode')}
              </button>
            </>
          ) : (
            <span>{t('board.gridLabel', { size })}</span>
          )}
        </div>
      </div>

      <div className="board-frame" ref={frameRef}>
        <canvas
          ref={canvasRef}
          className={`game-canvas${panMode ? ' pan-cursor' : ''}`}
          tabIndex={0}
          role="application"
          aria-label={t('board.ariaLabel', { rooms: game.rooms, player: game.turn + 1 })}
          aria-describedby="board-instructions board-feedback"
          onKeyDown={keyDown}
          onFocus={() => setKeyboardActive(true)}
          onBlur={() => setKeyboardActive(false)}
          onPointerMove={(e) => {
            if (panDrag.current && panDrag.current.pointerId === e.pointerId) {
              const rect = e.currentTarget.getBoundingClientRect();
              const dx = ((e.clientX - panDrag.current.x) / rect.width) * panDrag.current.startView.size;
              const dy = -((e.clientY - panDrag.current.y) / rect.height) * panDrag.current.startView.size;
              setManualView(panViewport(panDrag.current.startView, dx, dy));
              return;
            }
            if (e.pointerType !== 'touch') {
              setKeyboardActive(false);
              setHover(pointerPoint(e));
            }
          }}
          onPointerLeave={() => {
            setHover(null);
          }}
          onPointerDown={(e) => {
            if (scoring === 'plane' && (e.button === 1 || (panMode && e.button === 0))) {
              e.preventDefault();
              e.currentTarget.setPointerCapture?.(e.pointerId);
              panDrag.current = { x: e.clientX, y: e.clientY, startView: view, pointerId: e.pointerId };
              return;
            }
            if (e.button !== 0) return;
            press.current = { x: e.clientX, y: e.clientY, button: e.button };
            if (e.pointerType === 'mouse') e.currentTarget.focus({ preventScroll: true });
          }}
          onPointerCancel={(e) => {
            press.current = null;
            if (panDrag.current?.pointerId === e.pointerId) {
              e.currentTarget.releasePointerCapture?.(e.pointerId);
              panDrag.current = null;
            }
          }}
          onPointerUp={(e) => {
            if (panDrag.current?.pointerId === e.pointerId) {
              e.currentTarget.releasePointerCapture?.(e.pointerId);
              panDrag.current = null;
              return;
            }
            const start = press.current;
            press.current = null;
            if (!start || Math.hypot(start.x - e.clientX, start.y - e.clientY) > 12) return;
            const point = pointerPoint(e);
            if (point) {
              setKeyboardPoint(point);
              choose(point, e.pointerType === 'touch');
            }
            setHover(null);
            setKeyboardActive(false);
          }}
        />
      </div>

      <div
        id="board-feedback"
        className={`board-feedback${feedbackError ? ' error' : dangerous ? ' warning' : wins ? ' winning' : ''}`}
        role="status"
        aria-live="polite"
      >
        <span className={thinking ? 'thinking-dot' : ''} aria-hidden="true">
          {thinking ? '◌' : feedbackError ? '!' : wins ? '★' : '↗'}
        </span>
        <span className="feedback-body">{feedback}</span>
        <div className="board-feedback-actions">
          {pendingTouchMove && preview && !preview.error && (
            <button type="button" className="primary compact-btn" onClick={() => commitMove(pendingTouchMove)}>
              {t('board.confirmCut')}
            </button>
          )}
          {(selected || pendingTouchMove) && (
            <button
              type="button"
              className="text-button"
              onClick={() => { clearSelection(); setPendingTouchMove(null); }}
            >
              {t('board.cancel')}
            </button>
          )}
        </div>
      </div>

      <div className="drawing-tools">
        <span className="tool-label">{t('board.drawWith')}</span>
        <div className="direction-buttons" role="group" aria-label={t('board.drawingMethod')}>
          <button
            type="button"
            className={!activeDirection ? 'active' : ''}
            aria-pressed={!activeDirection}
            onClick={() => { setDirection(null); clearSelection(); setPendingTouchMove(null); }}
          >
            {t('board.twoPoints')}
          </button>
          {game.config.directions.map((d) => {
            const key = directionKey(d);
            const used = directionUsage(game, d);
            const cap = game.config.capacities?.[key] ?? Infinity;
            const label = directionLabel(d, locale);
            return (
              <button
                key={key}
                type="button"
                title={label}
                aria-label={t('board.drawDirection', { label })}
                aria-pressed={direction === key}
                disabled={used >= cap}
                className={direction === key ? 'active' : ''}
                onClick={() => { setDirection(key); clearSelection(); setPendingTouchMove(null); }}
              >
                <DirectionIcon direction={d} />
                {cap !== Infinity && <span className="dir-cap-badge">{used}/{cap}</span>}
              </button>
            );
          })}
        </div>
        <div className="display-options">
          <label>
            <input type="checkbox" checked={showRegions} onChange={(e) => setRegions(e.target.checked)} />
            {t('board.roomTint')}
          </label>
          <label>
            <input type="checkbox" checked={showLabels} onChange={(e) => setLabels(e.target.checked)} />
            {t('board.labels')}
          </label>
          <label>
            <input type="checkbox" checked={showAnalysis} onChange={(e) => setAnalysis(e.target.checked)} />
            {t('board.analysis')}
          </label>
        </div>
      </div>

      <AiPlaybackBar />
      <AnalysisPanel />

      <p className="board-footnote" id="board-instructions">
        {scoring === 'plane' ? t('board.footnotePlane', { modeNote }) : t('board.footnoteBoard')}
        <span>{t('board.shortcuts')}</span>
      </p>
      <span className="sr-only" aria-live="polite">
        {keyboardActive ? t('board.cursorAnnounce', { x: keyboardPoint.x, y: keyboardPoint.y }) : ''}
      </span>
    </section>
  );
}
