import { useMemo, useState } from 'react';
import { encodeGameToHash, exportToSvg, exportToTikz } from '../core';
import { useGameStore } from '../hooks/useGameStore';
import { useT } from '../i18n';
import { boardViewport, fitViewport } from './boardMath';
import { Modal } from './Modal';

function downloadText(content: string, filename: string, mime: string) {
  if (typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function ExportModal({ open, onClose }: { open: boolean; onClose(): void }) {
  const game = useGameStore((s) => s.game);
  const moves = useGameStore((s) => s.moves);
  const cursor = useGameStore((s) => s.cursor);
  const showRegions = useGameStore((s) => s.showRegions);
  const showLabels = useGameStore((s) => s.showMoveIndices);
  const theme = useGameStore((s) => s.theme);
  const { t } = useT();
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedTikz, setCopiedTikz] = useState(false);

  const view = useMemo(
    () => (game.config.scoring === 'plane' ? fitViewport(game.config.size, game.lines) : boardViewport(game.config.size)),
    [game.config.scoring, game.config.size, game.lines],
  );

  const shareUrl = useMemo(() => {
    const hash = encodeGameToHash(game.config, moves.slice(0, cursor));
    if (typeof window === 'undefined') return hash;
    return `${window.location.origin}${window.location.pathname}${window.location.search}${hash}`;
  }, [game.config, moves, cursor]);

  const tikz = useMemo(
    () => exportToTikz(game, view, { showLabels }),
    [game, view, showLabels],
  );

  const copyText = async (text: string, mark: (value: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      mark(true);
      setTimeout(() => mark(false), 1800);
    } catch {
      // Fallback: ignore if clipboard API unavailable.
    }
  };

  const handleDownloadSvg = () => {
    const svg = exportToSvg(game, view, { showRegions, showLabels, theme, sizePx: 720 });
    downloadText(svg, `cut-the-plane-${game.moveNumber}m.svg`, 'image/svg+xml;charset=utf-8');
  };

  const handleDownloadPng = () => {
    if (typeof document === 'undefined') return;
    const canvas = document.querySelector<HTMLCanvasElement>('.game-canvas');
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `cut-the-plane-${game.moveNumber}m.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <Modal open={open} title={t('export.title')} onClose={onClose}>
      <div className="modal-body">
        <div className="export-section">
          <h3>{t('export.shareHeading')}</h3>
          <p className="field-note">{t('export.shareDesc')}</p>
          <div className="export-row">
            <input className="export-url" readOnly value={shareUrl} onFocus={(e) => e.currentTarget.select()} aria-label={t('export.shareHeading')} />
            <button type="button" className="primary compact-btn" onClick={() => copyText(shareUrl, setCopiedLink)}>
              {copiedLink ? t('export.copied') : t('export.copyLink')}
            </button>
          </div>
        </div>

        <div className="export-section">
          <h3>{t('export.graphicsHeading')}</h3>
          <div className="export-row">
            <button type="button" className="secondary compact-btn" onClick={handleDownloadSvg}>
              {t('export.downloadSvg')}
            </button>
            <button type="button" className="secondary compact-btn" onClick={handleDownloadPng}>
              {t('export.downloadPng')}
            </button>
          </div>
        </div>

        <div className="export-section">
          <h3>{t('export.tikzHeading')}</h3>
          <textarea className="tikz-preview" readOnly value={tikz} aria-label={t('export.tikzHeading')} />
          <div className="export-row">
            <button type="button" className="secondary compact-btn" onClick={() => copyText(tikz, setCopiedTikz)}>
              {copiedTikz ? t('export.copied') : t('export.copyTikz')}
            </button>
            <button type="button" className="secondary compact-btn" onClick={() => downloadText(tikz, `cut-the-plane-${game.moveNumber}m.tex`, 'text/plain;charset=utf-8')}>
              {t('export.downloadTikz')}
            </button>
          </div>
        </div>
      </div>
      <footer className="modal-footer">
        <button type="button" className="secondary" onClick={onClose}>{t('export.close')}</button>
      </footer>
    </Modal>
  );
}
