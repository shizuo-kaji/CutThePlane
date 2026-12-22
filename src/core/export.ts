import { collectMultipleIntersections } from './counting';
import type { GameState, Point } from './types';
import { clipLineToBox } from '../geom/clipping';
import { clipToViewport, roomPolygons, worldToCanvas } from '../ui/boardMath';
import type { Viewport } from '../ui/boardMath';
import { CANVAS_PALETTES } from '../ui/themePalette';
import type { ThemeMode } from './serialization';

export type ExportTheme = ThemeMode;

function fmt(n: number): string {
  return Number(n.toFixed(2)).toString();
}

function fmtScale(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '1';
  const rounded = Number(n.toPrecision(4));
  if (Math.abs(rounded) >= 1e-4) return rounded.toString();
  return rounded.toFixed(8).replace(/\.?0+$/, '');
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function exportToSvg(
  game: GameState,
  view: Viewport,
  options: { showRegions: boolean; showLabels: boolean; theme: ExportTheme; sizePx?: number },
): string {
  const px = options.sizePx ?? 640;
  const palette = CANVAS_PALETTES[options.theme];
  const { size, scoring } = game.config;
  const xy = (p: Point) => worldToCanvas(p, view, px);
  const clip = (line: GameState['lines'][number]) =>
    scoring === 'board' ? clipLineToBox(line, size) : clipToViewport(line, view);

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${px} ${px}">`,
    `<title>${escapeXml(`Cut the Plane — ${game.rooms} / ${game.config.targetRooms} rooms`)}</title>`,
    `<rect width="${px}" height="${px}" fill="${palette.background}" />`,
  ];

  if (options.showRegions) {
    const polyView = scoring === 'board' ? { minX: 0, minY: 0, size } : view;
    const polys = roomPolygons(game.lines, polyView);
    polys.forEach((poly, index) => {
      const pts = poly.map((p) => { const c = xy(p); return `${fmt(c.x)},${fmt(c.y)}`; }).join(' ');
      parts.push(`<polygon points="${pts}" fill="${palette.shades[index % palette.shades.length]}" />`);
    });
  }

  // Grid lines
  for (let n = 0; n <= size; n += 1) {
    const a = xy({ x: n, y: 0 });
    const b = xy({ x: n, y: size });
    const c = xy({ x: 0, y: n });
    const d = xy({ x: size, y: n });
    parts.push(`<line x1="${fmt(a.x)}" y1="${fmt(a.y)}" x2="${fmt(b.x)}" y2="${fmt(b.y)}" stroke="${palette.grid}" stroke-width="0.7" />`);
    parts.push(`<line x1="${fmt(c.x)}" y1="${fmt(c.y)}" x2="${fmt(d.x)}" y2="${fmt(d.y)}" stroke="${palette.grid}" stroke-width="0.7" />`);
  }

  // Board boundary
  const low = xy({ x: 0, y: 0 });
  const high = xy({ x: size, y: size });
  const dash = scoring === 'plane' ? ' stroke-dasharray="5 5"' : '';
  parts.push(`<rect x="${fmt(low.x)}" y="${fmt(high.y)}" width="${fmt(high.x - low.x)}" height="${fmt(low.y - high.y)}" fill="none" stroke="${palette.boundary}" stroke-width="1.4"${dash} />`);

  // Axes ticks
  const cell = px / view.size;
  const step = Math.max(1, Math.ceil(25 / cell));
  for (let n = 0; n <= size; n += step) {
    const xp = xy({ x: n, y: 0 });
    const yp = xy({ x: 0, y: n });
    parts.push(`<text x="${fmt(xp.x)}" y="${fmt(xp.y + 16)}" font-family="system-ui, sans-serif" font-size="10" fill="${palette.axisText}" text-anchor="middle">${n}</text>`);
    parts.push(`<text x="${fmt(yp.x - 10)}" y="${fmt(yp.y + 3)}" font-family="system-ui, sans-serif" font-size="10" fill="${palette.axisText}" text-anchor="end">${n}</text>`);
  }

  // Drawn lines
  game.lines.forEach((line, index) => {
    const segment = clip(line);
    if (!segment) return;
    const a = xy(segment.a);
    const b = xy(segment.b);
    const color = index % 2 === 0 ? palette.p1Color : palette.p2Color;
    parts.push(`<line x1="${fmt(a.x)}" y1="${fmt(a.y)}" x2="${fmt(b.x)}" y2="${fmt(b.y)}" stroke="${color}" stroke-width="2.2" stroke-linecap="round" />`);
    if (options.showLabels) {
      const lx = Math.max(14, Math.min(px - 14, a.x + (b.x - a.x) * 0.04));
      const ly = Math.max(14, Math.min(px - 14, a.y + (b.y - a.y) * 0.04));
      if (index % 2 === 0) {
        parts.push(`<circle cx="${fmt(lx)}" cy="${fmt(ly)}" r="10" fill="${palette.background}" stroke="${color}" stroke-width="1.4" />`);
      } else {
        parts.push(`<rect x="${fmt(lx - 9)}" y="${fmt(ly - 9)}" width="18" height="18" rx="4" fill="${palette.background}" stroke="${color}" stroke-width="1.4" />`);
      }
      parts.push(`<text x="${fmt(lx)}" y="${fmt(ly + 3.5)}" font-family="system-ui, sans-serif" font-size="11" font-weight="600" fill="${color}" text-anchor="middle">${index + 1}</text>`);
    }
  });

  // Multiple intersections (3+ lines)
  if (options.showLabels) {
    const multiples = collectMultipleIntersections(game.lines, size, scoring);
    for (const item of multiples) {
      const p = xy(item.point);
      parts.push(`<circle cx="${fmt(p.x)}" cy="${fmt(p.y)}" r="4" fill="${palette.tripleMarker}" stroke="${palette.background}" stroke-width="1.5" />`);
    }
  }

  parts.push('</svg>');
  return parts.join('\n');
}

export function exportToTikz(
  game: GameState,
  view: Viewport,
  options: { showLabels: boolean },
): string {
  const { size, scoring, rule, targetRooms, allowTriplePoints } = game.config;
  const clip = (line: GameState['lines'][number]) =>
    scoring === 'board' ? clipLineToBox(line, size) : clipToViewport(line, view);
  const scale = 8 / Math.max(1, view.size);

  const lines: string[] = [
    `% Cut the Plane — ${game.rooms} / ${targetRooms} rooms (${rule}, ${scoring}, triple=${allowTriplePoints ? 'on' : 'off'})`,
    `% Requires: \\usepackage{tikz}`,
    `\\begin{tikzpicture}[scale=${fmtScale(scale)}, line cap=round, line join=round]`,
    `  \\definecolor{ctpP1}{HTML}{C75B37}`,
    `  \\definecolor{ctpP2}{HTML}{3477A5}`,
    `  \\definecolor{ctpGrid}{HTML}{DFE3DA}`,
    `  \\definecolor{ctpBound}{HTML}{8A9480}`,
    `  \\draw[ctpGrid, very thin] (0,0) grid (${size},${size});`,
    `  \\draw[ctpBound, thick${scoring === 'plane' ? ', dashed' : ''}] (0,0) rectangle (${size},${size});`,
  ];

  game.lines.forEach((line, index) => {
    const segment = clip(line);
    if (!segment) return;
    const color = index % 2 === 0 ? 'ctpP1' : 'ctpP2';
    lines.push(
      `  \\draw[${color}, line width=1.1pt] (${fmt(segment.a.x)},${fmt(segment.a.y)}) -- (${fmt(segment.b.x)},${fmt(segment.b.y)});`,
    );
    if (options.showLabels) {
      const lx = segment.a.x + (segment.b.x - segment.a.x) * 0.05;
      const ly = segment.a.y + (segment.b.y - segment.a.y) * 0.05;
      const shape = index % 2 === 0 ? 'circle' : 'rectangle';
      lines.push(
        `  \\node[${shape}, draw=${color}, fill=white, inner sep=1.2pt, font=\\scriptsize] at (${fmt(lx)},${fmt(ly)}) {${index + 1}};`,
      );
    }
  });

  if (options.showLabels) {
    const multiples = collectMultipleIntersections(game.lines, size, scoring);
    for (const item of multiples) {
      lines.push(`  \\fill[black] (${fmt(item.point.x)},${fmt(item.point.y)}) circle (0.09);`);
    }
  }

  lines.push(`\\end{tikzpicture}`);
  return lines.join('\n');
}
