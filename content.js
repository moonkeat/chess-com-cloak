(() => {
  'use strict';

  const CACHE_KEY = 'cc_cloak_settings_v1';
  const LEGACY_DAILY_GAMES_KEY = 'cc_cloak_daily_games';
  const DAILY_STATS_KEY = 'cc_cloak_daily_stats';

  const DEFAULT_SETTINGS = {
    enabled: true,
    hideName: true,
    hideRank: true,
    hideExtras: false,
    opponentOnly: false,
    antiTilt: true,
    hideChat: false,
    zenStats: true,
    puzzleGoalTarget: 5,
    dailyGoalTarget: 3,
    reviewGoalTarget: 1
  };

  const CLASS_MAP = {
    enabled: 'cc-cloak-enabled',
    hideName: 'cc-cloak-hide-name',
    hideRank: 'cc-cloak-hide-rank',
    hideExtras: 'cc-cloak-hide-extras',
    opponentOnly: 'cc-cloak-opponent-only',
    antiTilt: 'cc-cloak-anti-tilt',
    hideChat: 'cc-cloak-hide-chat',
    zenStats: 'cc-cloak-zen-stats'
  };

  let currentSettings = { ...DEFAULT_SETTINGS };
  let lastOriginalTitle = null;
  let updatingTitle = false;
  let titleObserver = null;
  let bodyObserver = null;
  let scanScheduled = false;

  // Game completion tracking state
  let lastTrackedPath = window.location.pathname;
  let sawActiveBoardWithoutModal = false;
  let modalCountedForCurrentGame = false;

  // Puzzle completion tracking state
  let sawActivePuzzleWithoutComplete = false;
  let puzzleCountedForCurrentState = false;
  let lastPuzzleId = null;

  // Serialized storage update queue to avoid overwriting concurrent updates
  let statsQueue = Promise.resolve();

  const MEMBER_HREF_RE = /\/(?:member|player)\/([^/?#]+)/i;
  const HANDLE_TEXT_RE = /^[A-Za-z0-9_-]{2,32}$/;
  const PAREN_RATING_RE = /^\(\s*\d{3,4}\??\s*\)$/;
  const STAT_RATING_RE = /^\d{3,4}\??$/;
  const PUZZLE_DELTA_RE = /^[+-]\d{1,3}$/;
  const LIVE_GAME_ID_RE = /^\/game\/(live|daily)\/(\d+)/i;
  const ANALYSIS_GAME_ID_RE = /^\/analysis\/game\/(live|daily)\/(\d+)/i;

  function getRouteName(pathname) {
    if (pathname.startsWith('/home')) return 'home';
    if (pathname.startsWith('/stats')) return 'stats';
    if (pathname.startsWith('/puzzles')) return 'puzzles';
    if (pathname.startsWith('/analysis')) return 'analysis';
    if (pathname.startsWith('/play') || pathname.startsWith('/game')) return 'play';
    return 'other';
  }

  function updateRouteAttr() {
    const root = document.documentElement;
    if (!root) return;
    const route = getRouteName(window.location.pathname);
    if (root.dataset.ccRoute !== route) {
      root.dataset.ccRoute = route;
    }
  }

  function getTodayKey() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function createEmptyDailyStats(today) {
    return {
      date: today,
      puzzlesCount: 0,
      countedPuzzleKeys: [],
      gamesCount: 0,
      countedGameIds: [],
      reviewsCount: 0,
      countedReviewKeys: []
    };
  }

  function recordDailyStat(kind, dedupeKey) {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;

    statsQueue = statsQueue.then(
      () =>
        new Promise((resolve) => {
          const today = getTodayKey();
          chrome.storage.local.get(
            {
              [DAILY_STATS_KEY]: null,
              [LEGACY_DAILY_GAMES_KEY]: null
            },
            (res) => {
              if (chrome.runtime && chrome.runtime.lastError) {
                resolve();
                return;
              }

              let stats = res[DAILY_STATS_KEY];
              if (!stats || stats.date !== today) {
                stats = createEmptyDailyStats(today);
                const legacy = res[LEGACY_DAILY_GAMES_KEY];
                if (legacy && legacy.date === today) {
                  stats.gamesCount = Number(legacy.count || 0);
                  stats.countedGameIds = Array.isArray(legacy.countedGameIds)
                    ? [...legacy.countedGameIds]
                    : [];
                }
              } else {
                stats = {
                  ...createEmptyDailyStats(today),
                  ...stats,
                  countedPuzzleKeys: Array.isArray(stats.countedPuzzleKeys) ? [...stats.countedPuzzleKeys] : [],
                  countedGameIds: Array.isArray(stats.countedGameIds) ? [...stats.countedGameIds] : [],
                  countedReviewKeys: Array.isArray(stats.countedReviewKeys) ? [...stats.countedReviewKeys] : []
                };
              }

              const fieldMap = {
                puzzle: { countKey: 'puzzlesCount', listKey: 'countedPuzzleKeys' },
                game: { countKey: 'gamesCount', listKey: 'countedGameIds' },
                review: { countKey: 'reviewsCount', listKey: 'countedReviewKeys' }
              };
              const target = fieldMap[kind];
              if (!target) {
                resolve();
                return;
              }

              if (dedupeKey && stats[target.listKey].includes(dedupeKey)) {
                resolve();
                return;
              }

              stats[target.countKey] = Number(stats[target.countKey] || 0) + 1;
              if (dedupeKey) {
                stats[target.listKey].push(dedupeKey);
                stats[target.listKey] = stats[target.listKey].slice(-60);
              }

              chrome.storage.local.set({ [DAILY_STATS_KEY]: stats }, () => resolve());
            }
          );
        })
    );
  }

  function isHumanGameRoute(pathname) {
    if (pathname.includes('/computer') || pathname.includes('/puzzles')) return false;
    return pathname.startsWith('/play/online') || LIVE_GAME_ID_RE.test(pathname);
  }

  function trackCompletedHumanGame() {
    const pathname = window.location.pathname;
    if (!isHumanGameRoute(pathname)) return;
    if (document.querySelector('[class*="bot-selection"], [data-cy*="computer"]')) return;

    const hasBoard = Boolean(
      document.querySelector('wc-chess-board, chess-board, .board-layout-chessboard, #board-layout-main')
    );
    const gameOverModal = document.querySelector(
      '.game-over-modal-content, .modal-game-over-component, [data-cy="game-over-modal"]'
    );

    if (hasBoard && !gameOverModal) {
      sawActiveBoardWithoutModal = true;
      modalCountedForCurrentGame = false;
      return;
    }

    if (gameOverModal && sawActiveBoardWithoutModal && !modalCountedForCurrentGame) {
      modalCountedForCurrentGame = true;
      const idMatch = pathname.match(LIVE_GAME_ID_RE);
      const gameIdKey = idMatch ? `${idMatch[1]}:${idMatch[2]}` : null;
      recordDailyStat('game', gameIdKey);
    }
  }

  function getCurrentPuzzleId() {
    const idEl = document.querySelector('[data-puzzle-id]');
    if (idEl) {
      const val = idEl.getAttribute('data-puzzle-id');
      if (val) return val;
    }
    const urlMatch = window.location.pathname.match(/^\/puzzles\/[^/]+\/(\d+)/i);
    if (urlMatch) return urlMatch[1];
    return null;
  }

  function trackPuzzleCompleted() {
    const pathname = window.location.pathname;
    if (!pathname.startsWith('/puzzles')) return;
    if (pathname.includes('/rush') || pathname.includes('/battle')) return;

    const puzzleId = getCurrentPuzzleId();
    if (puzzleId && puzzleId !== lastPuzzleId) {
      lastPuzzleId = puzzleId;
      sawActivePuzzleWithoutComplete = false;
      puzzleCountedForCurrentState = false;
    }

    const hasBoard = Boolean(
      document.querySelector('wc-chess-board, chess-board, .board-layout-chessboard, #board-layout-main')
    );
    if (!hasBoard) return;

    const completeEl = document.querySelector(
      '[data-cy="next-puzzle"], [class*="next-puzzle"], [class*="puzzle-status-solved"], [class*="puzzle-status-passed"], [class*="message-solved"], [class*="solved-banner"]'
    );

    if (!completeEl) {
      sawActivePuzzleWithoutComplete = true;
      puzzleCountedForCurrentState = false;
      return;
    }

    if (sawActivePuzzleWithoutComplete && !puzzleCountedForCurrentState) {
      puzzleCountedForCurrentState = true;
      const dedupeKey = puzzleId ? `puzzle:${puzzleId}` : null;
      recordDailyStat('puzzle', dedupeKey);
    }
  }

  function trackGameReviewed() {
    const pathname = window.location.pathname;
    const analysisMatch = pathname.match(ANALYSIS_GAME_ID_RE);
    if (analysisMatch) {
      recordDailyStat('review', `review:${analysisMatch[1]}:${analysisMatch[2]}`);
      return;
    }

    const gameMatch = pathname.match(LIVE_GAME_ID_RE);
    if (!gameMatch) return;

    const hasReviewSignal =
      window.location.search.includes('tab=review') ||
      Boolean(
        document.querySelector(
          '[class*="game-review-coach"], [class*="review-accuracy"], [class*="accuracy-score"], [class*="coach-speech"], [class*="review-report"]'
        )
      );

    if (hasReviewSignal) {
      recordDailyStat('review', `review:${gameMatch[1]}:${gameMatch[2]}`);
    }
  }

  function scanAndMaskDynamicElements() {
    scanScheduled = false;
    updateRouteAttr();

    const pathname = window.location.pathname;
    if (pathname !== lastTrackedPath) {
      lastTrackedPath = pathname;
      sawActiveBoardWithoutModal = false;
      modalCountedForCurrentGame = false;
      sawActivePuzzleWithoutComplete = false;
      puzzleCountedForCurrentState = false;
      lastPuzzleId = null;
    }

    if (!document.body) return;

    trackCompletedHumanGame();
    trackPuzzleCompleted();
    trackGameReviewed();

    if (!currentSettings.enabled) return;

    const route = getRouteName(pathname);

    if (!currentSettings.opponentOnly && currentSettings.hideName) {
      const memberLinks = document.body.querySelectorAll('a[href*="/member/"], a[href*="/player/"]');
      for (const link of memberLinks) {
        if (link.classList.contains('cc-cloak-masked-name')) continue;
        if (link.closest('nav, [role="navigation"]')) continue;
        if (link.querySelector('img, svg, picture, canvas')) continue;

        const href = link.getAttribute('href') || '';
        const match = href.match(MEMBER_HREF_RE);
        if (!match) continue;

        const slug = decodeURIComponent(match[1]).toLowerCase();
        const text = (link.textContent || '').trim();
        if (!text) continue;

        if (text.toLowerCase() === slug || HANDLE_TEXT_RE.test(text)) {
          link.classList.add('cc-cloak-masked-name');
        }
      }
    }

    if (!currentSettings.opponentOnly && currentSettings.hideRank) {
      const candidates = document.body.querySelectorAll(
        '[data-user-block-part="rating"], [class*="home"] span, [class*="home"] div, [class*="archived-games"] span, [class*="archived-games"] div, [class*="game"] span, [class*="game"] div, [class*="user"] span, [class*="user"] div, [class*="player"] span, [class*="player"] div'
      );
      for (const el of candidates) {
        if (el.classList.contains('cc-cloak-masked-rank')) continue;
        if (el.children.length > 0) continue;
        const text = (el.textContent || '').trim();
        if (PAREN_RATING_RE.test(text)) {
          el.classList.add('cc-cloak-masked-rank');
        }
      }

      const statCards = document.body.querySelectorAll('a[href*="/stats"], [class*="home"] [class*="stat"]');
      for (const card of statCards) {
        if (card.closest('nav, [role="navigation"]')) continue;
        if (card.children.length === 0 && !card.classList.contains('cc-cloak-masked-rank')) {
          const cardText = (card.textContent || '').trim();
          if (STAT_RATING_RE.test(cardText)) {
            card.classList.add('cc-cloak-masked-rank');
            continue;
          }
        }
        const leaves = card.querySelectorAll('span, div, p, strong, b');
        for (const el of leaves) {
          if (el.classList.contains('cc-cloak-masked-rank')) continue;
          if (el.children.length > 0) continue;
          const text = (el.textContent || '').trim();
          if (STAT_RATING_RE.test(text)) {
            el.classList.add('cc-cloak-masked-rank');
          }
        }
      }
    }

    if (route === 'puzzles' && (currentSettings.hideRank || currentSettings.zenStats)) {
      const puzzleNodes = document.body.querySelectorAll(
        '[class*="puzzle"] span, [class*="puzzle"] div, [class*="rated"] span, [class*="rated"] div, [class*="sidebar"] [class*="rating"]'
      );
      for (const el of puzzleNodes) {
        if (el.classList.contains('cc-cloak-puzzle-rank')) continue;
        if (el.children.length > 0) continue;
        const text = (el.textContent || '').trim();
        if (PAREN_RATING_RE.test(text) || PUZZLE_DELTA_RE.test(text)) {
          el.classList.add('cc-cloak-puzzle-rank');
        }
      }
    }

    if (currentSettings.zenStats && (route === 'home' || route === 'stats')) {
      const statBlocks = document.body.querySelectorAll(
        '[class*="home"] [class*="stat"], [class*="stats"] [class*="bar"], [class*="stats"] [class*="summary"]'
      );
      for (const block of statBlocks) {
        if (block.classList.contains('cc-cloak-zen-hide')) continue;
        if (block.closest('nav, [role="navigation"]')) continue;
        const text = block.textContent || '';
        if (/\bWon\b[\s\S]{0,40}\bLost\b/i.test(text) || /\d+\s*W\s*\/\s*\d+\s*D\s*\/\s*\d+\s*L/i.test(text)) {
          block.classList.add('cc-cloak-zen-hide');
        }
      }
    }
  }

  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    window.requestAnimationFrame(scanAndMaskDynamicElements);
  }

  function observeBody() {
    if (bodyObserver || !document.body) return;
    bodyObserver = new MutationObserver(() => {
      scheduleScan();
    });
    bodyObserver.observe(document.body, {
      childList: true,
      subtree: true
    });
    scheduleScan();
  }

  function loadCachedSettings() {
    try {
      const raw = window.localStorage.getItem(CACHE_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      const parsed = JSON.parse(raw);
      return {
        enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_SETTINGS.enabled,
        hideName: typeof parsed.hideName === 'boolean' ? parsed.hideName : DEFAULT_SETTINGS.hideName,
        hideRank: typeof parsed.hideRank === 'boolean' ? parsed.hideRank : DEFAULT_SETTINGS.hideRank,
        hideExtras: typeof parsed.hideExtras === 'boolean' ? parsed.hideExtras : DEFAULT_SETTINGS.hideExtras,
        opponentOnly: typeof parsed.opponentOnly === 'boolean' ? parsed.opponentOnly : DEFAULT_SETTINGS.opponentOnly,
        antiTilt: typeof parsed.antiTilt === 'boolean' ? parsed.antiTilt : DEFAULT_SETTINGS.antiTilt,
        hideChat: typeof parsed.hideChat === 'boolean' ? parsed.hideChat : DEFAULT_SETTINGS.hideChat,
        zenStats: typeof parsed.zenStats === 'boolean' ? parsed.zenStats : DEFAULT_SETTINGS.zenStats,
        puzzleGoalTarget: typeof parsed.puzzleGoalTarget === 'number' ? parsed.puzzleGoalTarget : DEFAULT_SETTINGS.puzzleGoalTarget,
        dailyGoalTarget: typeof parsed.dailyGoalTarget === 'number' ? parsed.dailyGoalTarget : DEFAULT_SETTINGS.dailyGoalTarget,
        reviewGoalTarget: typeof parsed.reviewGoalTarget === 'number' ? parsed.reviewGoalTarget : DEFAULT_SETTINGS.reviewGoalTarget
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveCachedSettings(settings) {
    try {
      window.localStorage.setItem(CACHE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota or privacy-mode errors
    }
  }

  function applyRootClasses(settings) {
    const root = document.documentElement;
    if (!root) return;

    updateRouteAttr();
    for (const [key, className] of Object.entries(CLASS_MAP)) {
      root.classList.toggle(className, Boolean(settings[key]));
    }
  }

  function shouldSanitizeTitle(settings) {
    return Boolean(settings.enabled && settings.hideName);
  }

  function sanitizeDocumentTitle() {
    if (updatingTitle) return;
    const current = document.title;
    if (!current) return;

    if (shouldSanitizeTitle(currentSettings)) {
      if (/\s+vs\.?\s+/i.test(current)) {
        lastOriginalTitle = current;
        updatingTitle = true;
        document.title = 'Chess Game - Chess.com';
        updatingTitle = false;
      }
    } else if (lastOriginalTitle && current === 'Chess Game - Chess.com') {
      updatingTitle = true;
      document.title = lastOriginalTitle;
      updatingTitle = false;
      lastOriginalTitle = null;
    }
  }

  function observeTitle() {
    if (titleObserver) return;
    const target = document.querySelector('title') || document.head;
    if (!target) return;

    titleObserver = new MutationObserver(() => {
      sanitizeDocumentTitle();
    });
    titleObserver.observe(target, {
      childList: true,
      subtree: true,
      characterData: true
    });
  }

  function applySettings(nextSettings) {
    currentSettings = { ...DEFAULT_SETTINGS, ...nextSettings };
    applyRootClasses(currentSettings);
    saveCachedSettings(currentSettings);
    sanitizeDocumentTitle();
    scheduleScan();
  }

  // 1. Apply cached settings synchronously at document_start to prevent flicker
  applySettings(loadCachedSettings());

  // 2. Sync authoritative settings from chrome.storage.sync
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
    chrome.storage.sync.get(DEFAULT_SETTINGS, (stored) => {
      if (chrome.runtime && chrome.runtime.lastError) return;
      applySettings(stored);
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'sync') return;
      const updated = { ...currentSettings };
      let changed = false;

      for (const key of Object.keys(DEFAULT_SETTINGS)) {
        if (Object.prototype.hasOwnProperty.call(changes, key)) {
          updated[key] = changes[key].newValue;
          changed = true;
        }
      }

      if (changed) {
        applySettings(updated);
      }
    });
  }

  // 3. Guard root classes & route attr if Chess.com replaces <html> className, and watch <title>
  const rootObserver = new MutationObserver(() => {
    const root = document.documentElement;
    if (!root) return;

    updateRouteAttr();
    for (const [key, className] of Object.entries(CLASS_MAP)) {
      const expected = Boolean(currentSettings[key]);
      if (root.classList.contains(className) !== expected) {
        root.classList.toggle(className, expected);
      }
    }

    if (!titleObserver && (document.querySelector('title') || document.head)) {
      observeTitle();
      sanitizeDocumentTitle();
    }
  });

  if (document.documentElement) {
    rootObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
      childList: true
    });
  }

  window.addEventListener('popstate', () => {
    updateRouteAttr();
    scheduleScan();
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      observeTitle();
      sanitizeDocumentTitle();
      observeBody();
    }, { once: true });
  } else {
    observeTitle();
    sanitizeDocumentTitle();
    observeBody();
  }
})();
