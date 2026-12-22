import type { ThemeMode } from '../core/serialization';

export interface CanvasPalette {
  background: string;
  grid: string;
  dot: string;
  boundary: string;
  shades: string[];
  p1Color: string;
  p2Color: string;
  previewOk: string;
  previewWarn: string;
  previewError: string;
  crossingHighlight: string;
  tripleHighlight: string;
  crossingExcluded: string;
  tripleMarker: string;
  axisText: string;
  badgeFill: string;
}

export const CANVAS_PALETTES: Record<ThemeMode, CanvasPalette> = {
  light: {
    background: '#fcfbf6',
    grid: '#dfe3da',
    dot: '#c3c9bc',
    boundary: '#a8b09e',
    shades: ['#eef3e9', '#f6f0dd', '#eaf1f4', '#f4eae3', '#f5f4ee'],
    p1Color: '#c75b37',
    p2Color: '#3477a5',
    previewOk: '#28765c',
    previewWarn: '#b27918',
    previewError: '#b74735',
    crossingHighlight: '#28765c',
    tripleHighlight: '#d48814',
    crossingExcluded: '#8e9686',
    tripleMarker: '#263d32',
    axisText: '#7c8879',
    badgeFill: '#fcfbf6',
  },
  dark: {
    background: '#171d1a',
    grid: '#28332d',
    dot: '#3f5046',
    boundary: '#6c8274',
    shades: ['#1d2621', '#23281e', '#1c2529', '#27201d', '#202421'],
    p1Color: '#e87e58',
    p2Color: '#66aad6',
    previewOk: '#52b788',
    previewWarn: '#eab347',
    previewError: '#eb6c5a',
    crossingHighlight: '#52b788',
    tripleHighlight: '#f2b84b',
    crossingExcluded: '#6f7e75',
    tripleMarker: '#eef3ed',
    axisText: '#92a398',
    badgeFill: '#171d1a',
  },
  'high-contrast': {
    background: '#ffffff',
    grid: '#c8c8c8',
    dot: '#555555',
    boundary: '#000000',
    shades: ['#f5f7f0', '#fff9e6', '#edf5fa', '#fdf0ec', '#f3f3f3'],
    p1Color: '#b82500',
    p2Color: '#00489e',
    previewOk: '#006b3c',
    previewWarn: '#8a5200',
    previewError: '#b00020',
    crossingHighlight: '#006b3c',
    tripleHighlight: '#a65e00',
    crossingExcluded: '#595959',
    tripleMarker: '#000000',
    axisText: '#1a1a1a',
    badgeFill: '#ffffff',
  },
};
