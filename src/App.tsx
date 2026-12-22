import { useEffect, useRef, useState } from 'react';
import './App.css';
import { requestAiMove } from './ai/workerClient';
import { decodeGameFromHash, loadSession, PUZZLES, saveSession } from './core';
import type { GameState, ThemeMode } from './core';
import { useGameStore } from './hooks/useGameStore';
import { useT } from './i18n';
import type { TranslationKey } from './i18n';
import { Controls } from './ui/Controls';
import { ExportModal } from './ui/ExportModal';
import { GameBoard } from './ui/GameBoard';
import { GameOverModal } from './ui/GameOverModal';
import { HelpModal } from './ui/HelpModal';
import { Hud } from './ui/Hud';
import { PuzzleModal } from './ui/PuzzleModal';

const THEME_ORDER: ThemeMode[] = ['light', 'dark', 'high-contrast'];
const SPEED_DELAY_MS = { slow: 1100, normal: 450, fast: 120 } as const;

function App() {
  const [menu, setMenu] = useState<'help' | 'settings' | 'puzzles' | 'export' | null>(null);
  const [dismissedResult, setDismissedResult] = useState<GameState | null>(null);
  const [showHint, setShowHint] = useState(false);
  const hydratedRef = useRef(false);

  const game = useGameStore((s) => s.game);
  const history = useGameStore((s) => s.history);
  const moves = useGameStore((s) => s.moves);
  const cursor = useGameStore((s) => s.cursor);
  const round = useGameStore((s) => s.round);
  const ai1 = useGameStore((s) => s.aiPlayers[0]);
  const ai2 = useGameStore((s) => s.aiPlayers[1]);
  const aiLevels = useGameStore((s) => s.aiLevels);
  const aiRevision = useGameStore((s) => s.aiRevision);
  const aiPaused = useGameStore((s) => s.aiPaused);
  const aiSpeed = useGameStore((s) => s.aiSpeed);
  const aiStepToken = useGameStore((s) => s.aiStepToken);
  const showMoveIndices = useGameStore((s) => s.showMoveIndices);
  const showRegions = useGameStore((s) => s.showRegions);
  const showAnalysis = useGameStore((s) => s.showAnalysis);
  const theme = useGameStore((s) => s.theme);
  const locale = useGameStore((s) => s.locale);
  const activePuzzleId = useGameStore((s) => s.activePuzzleId);
  const start = useGameStore((s) => s.startNewGame);
  const startPuzzle = useGameStore((s) => s.startPuzzle);
  const exitPuzzle = useGameStore((s) => s.exitPuzzle);
  const setLocale = useGameStore((s) => s.setLocale);
  const setTheme = useGameStore((s) => s.setTheme);
  const { t } = useT();

  // Hydrate once on mount: URL hash takes precedence over localStorage.
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    const store = useGameStore.getState();
    const session = loadSession();
    if (session) {
      store.applySessionPreferences({
        showMoveIndices: session.showMoveIndices,
        showRegions: session.showRegions,
        showAnalysis: session.showAnalysis,
        theme: session.theme,
        locale: session.locale,
        aiSpeed: session.aiSpeed,
      });
    }
    if (typeof window !== 'undefined' && window.location.hash) {
      const decoded = decodeGameFromHash(window.location.hash);
      if (decoded) {
        store.loadPosition(decoded.config, decoded.moves, [false, false], session?.aiLevels);
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        return;
      }
    }
    if (session) {
      store.loadPosition(session.config, session.moves, session.aiPlayers, session.aiLevels, session.cursor);
    }
  }, []);

  // Support pasting another shared link into the same tab.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHashChange = () => {
      if (!window.location.hash) return;
      const decoded = decodeGameFromHash(window.location.hash);
      if (!decoded) return;
      useGameStore.getState().loadPosition(decoded.config, decoded.moves, [false, false]);
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Apply theme & document lang attribute.
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = theme;
      document.documentElement.lang = locale;
    }
  }, [theme, locale]);

  // Persist current session to localStorage (update only preferences during a puzzle).
  useEffect(() => {
    if (!hydratedRef.current) return;
    if (activePuzzleId) {
      const existing = loadSession();
      if (existing) {
        saveSession({
          ...existing,
          showMoveIndices,
          showRegions,
          showAnalysis,
          theme,
          locale,
          aiSpeed,
        });
      }
      return;
    }
    const rootConfig = history[0]?.config ?? game.config;
    saveSession({
      config: rootConfig,
      moves,
      cursor,
      aiPlayers: [ai1, ai2],
      aiLevels,
      showMoveIndices,
      showRegions,
      showAnalysis,
      theme,
      locale,
      aiSpeed,
    });
  }, [history, game.config, moves, cursor, ai1, ai2, aiLevels, showMoveIndices, showRegions, showAnalysis, theme, locale, aiSpeed, activePuzzleId]);

  useEffect(() => {
    setShowHint(false);
  }, [activePuzzleId]);

  // Persistent AI worker lifecycle with pause/resume/step/speed support.
  const consumedStepTokenRef = useRef(aiStepToken);
  useEffect(() => {
    const store = useGameStore.getState();
    const isStepping = aiStepToken !== consumedStepTokenRef.current;

    const isAiTurn = game.status === 'playing' && (game.turn === 0 ? ai1 : ai2);
    if (menu || !isAiTurn || (aiPaused && !isStepping)) {
      store.setThinking(false);
      return;
    }

    let active = true;
    let cancelRequest: (() => void) | undefined;
    store.setThinking(true);
    const delay = isStepping ? 0 : SPEED_DELAY_MS[aiSpeed];

    const timer = setTimeout(() => {
      const req = requestAiMove(game, store.aiLevels[game.turn], 10_000);
      cancelRequest = req.cancel;
      req.promise.then(
        (move) => {
          if (!active) return;
          consumedStepTokenRef.current = aiStepToken;
          store.acceptAiMove(game, move, aiRevision);
        },
        (err) => {
          if (!active) return;
          consumedStepTokenRef.current = aiStepToken;
          const msg = err instanceof Error ? err.message : 'The computer could not finish this turn. You can play it yourself.';
          store.failAi(game, msg, aiRevision, 'aiFailed');
        },
      );
    }, delay);

    return () => {
      active = false;
      clearTimeout(timer);
      cancelRequest?.();
    };
  }, [game, ai1, ai2, aiRevision, menu, aiPaused, aiSpeed, aiStepToken]);

  const activePuzzle = activePuzzleId ? PUZZLES.find((p) => p.id === activePuzzleId) : null;
  const resultOpen = game.status === 'finished' && dismissedResult !== game && menu === null;

  const cycleTheme = () => {
    const idx = THEME_ORDER.indexOf(theme);
    setTheme(THEME_ORDER[(idx + 1) % THEME_ORDER.length]);
  };

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
          <span>
            Cut the Plane<span className="brand-period">.</span>
            <small>{t('brand.subtitle')}</small>
          </span>
        </div>
        <nav aria-label={t('nav.mainMenu')}>
          <div className="header-utility">
            <button
              type="button"
              className="icon-chip"
              onClick={() => setMenu('puzzles')}
            >
              {t('nav.puzzles')}
            </button>
            <button
              type="button"
              className="icon-chip"
              onClick={() => setMenu('export')}
            >
              {t('nav.share')}
            </button>
            <button
              type="button"
              className="icon-chip"
              onClick={cycleTheme}
              title={t('nav.theme')}
              aria-label={`${t('nav.theme')}: ${t(`theme.${theme}` as const)}`}
            >
              {theme === 'light' ? '☀' : theme === 'dark' ? '☾' : '◐'} {t(`theme.${theme}` as const)}
            </button>
            <button
              type="button"
              className="icon-chip"
              onClick={() => setLocale(locale === 'en' ? 'ja' : 'en')}
              title={t('nav.language')}
              aria-label={t('nav.language')}
            >
              {locale === 'en' ? 'JA' : 'EN'}
            </button>
          </div>
          <button type="button" className="text-button help-button" onClick={() => setMenu('help')}>
            <span className="help-label">{t('nav.help')}</span>
            <span className="help-circle">?</span>
          </button>
          <button type="button" className="primary" onClick={() => setMenu('settings')}>
            {t('nav.newGame')} <span aria-hidden="true">↗</span>
          </button>
        </nav>
      </header>

      <main>
        <div className="page-heading">
          <div>
            <span className="eyebrow">{t('hero.eyebrow')}</span>
            <h1>{t('hero.title')}</h1>
          </div>
          <span className="local-badge"><span />{t('hero.localBadge')}</span>
        </div>

        {activePuzzle && (
          <div className="puzzle-banner" role="region" aria-label={t('puzzle.bannerLabel')}>
            <div className="puzzle-banner-text">
              <div className="puzzle-banner-title">
                <span className="mode-pill">{t('puzzle.bannerLabel')}</span>
                <span>{t(activePuzzle.titleKey as TranslationKey)}</span>
              </div>
              <p>{t(activePuzzle.promptKey as TranslationKey)}</p>
              {showHint && <p className="puzzle-banner-hint">{t(activePuzzle.hintKey as TranslationKey)}</p>}
            </div>
            <div className="puzzle-banner-actions">
              <button type="button" className="secondary compact-btn" onClick={() => setShowHint((v) => !v)}>
                {showHint ? t('puzzle.hideHint') : t('puzzle.showHint')}
              </button>
              <button type="button" className="text-button" onClick={() => exitPuzzle()}>
                {t('puzzle.exit')}
              </button>
            </div>
          </div>
        )}

        <div className="app-main">
          <GameBoard key={round} />
          <Hud onSettings={() => setMenu('settings')} />
        </div>
      </main>

      <footer className="app-footer">
        <span>{t('footer.tagline')}</span>
        <a href="https://github.com/shizuo-kaji/CutThePlane" target="_blank" rel="noreferrer">{t('footer.about')}</a>
      </footer>

      <HelpModal open={menu === 'help'} onClose={() => setMenu(null)} />
      {menu === 'settings' && <Controls onClose={() => setMenu(null)} />}
      <PuzzleModal open={menu === 'puzzles'} onClose={() => setMenu(null)} />
      {menu === 'export' && <ExportModal open onClose={() => setMenu(null)} />}
      <GameOverModal
        open={resultOpen}
        game={game}
        onClose={() => setDismissedResult(game)}
        onRestart={() => (activePuzzle ? startPuzzle(activePuzzle.id) : start())}
        onSettings={() => { setDismissedResult(game); setMenu('settings'); }}
        onPuzzles={() => { setDismissedResult(game); setMenu('puzzles'); }}
      />
    </div>
  );
}

export default App;
