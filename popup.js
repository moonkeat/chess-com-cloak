(() => {
  'use strict';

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

  const BOOLEAN_KEYS = [
    'enabled',
    'hideName',
    'hideRank',
    'hideExtras',
    'opponentOnly',
    'antiTilt',
    'hideChat',
    'zenStats'
  ];

  const controlsEl = document.getElementById('controls');
  const statusEl = document.getElementById('status');
  const resetBtn = document.getElementById('resetBtn');

  const routineStageEl = document.getElementById('routineStage');
  const puzzleCountText = document.getElementById('puzzleCountText');
  const puzzleFill = document.getElementById('puzzleFill');
  const puzzleDecBtn = document.getElementById('puzzleDecBtn');
  const puzzleIncBtn = document.getElementById('puzzleIncBtn');

  const goalCountText = document.getElementById('goalCountText');
  const goalFill = document.getElementById('goalFill');
  const goalDecBtn = document.getElementById('goalDecBtn');
  const goalIncBtn = document.getElementById('goalIncBtn');

  const reviewCountText = document.getElementById('reviewCountText');
  const reviewFill = document.getElementById('reviewFill');
  const reviewDecBtn = document.getElementById('reviewDecBtn');
  const reviewIncBtn = document.getElementById('reviewIncBtn');

  const goalHint = document.getElementById('goalHint');

  let currentSettings = { ...DEFAULT_SETTINGS };
  let dailyCounts = { puzzlesCount: 0, gamesCount: 0, reviewsCount: 0 };

  function getTodayKey() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function clampTarget(val, min, max, fallback) {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(min, Math.min(max, Math.round(num)));
  }

  function renderRoutine() {
    const pTarget = clampTarget(currentSettings.puzzleGoalTarget, 1, 20, DEFAULT_SETTINGS.puzzleGoalTarget);
    const gTarget = clampTarget(currentSettings.dailyGoalTarget, 1, 10, DEFAULT_SETTINGS.dailyGoalTarget);
    const rTarget = clampTarget(currentSettings.reviewGoalTarget, 1, 10, DEFAULT_SETTINGS.reviewGoalTarget);

    const pDone = dailyCounts.puzzlesCount;
    const gDone = dailyCounts.gamesCount;
    const rDone = dailyCounts.reviewsCount;

    puzzleCountText.textContent = `${pDone} / ${pTarget}`;
    puzzleFill.style.width = `${Math.min(100, Math.round((pDone / pTarget) * 100))}%`;

    goalCountText.textContent = `${gDone} / ${gTarget}`;
    goalFill.style.width = `${Math.min(100, Math.round((gDone / gTarget) * 100))}%`;

    reviewCountText.textContent = `${rDone} / ${rTarget}`;
    reviewFill.style.width = `${Math.min(100, Math.round((rDone / rTarget) * 100))}%`;

    if (pDone < pTarget) {
      const left = pTarget - pDone;
      routineStageEl.textContent = 'Step 1: Warm-Up';
      goalHint.textContent = `Solve ${left} more ${left === 1 ? 'puzzle' : 'puzzles'} to warm up your eyes.`;
    } else if (gDone < gTarget) {
      const left = gTarget - gDone;
      routineStageEl.textContent = 'Step 2: Play';
      goalHint.textContent = `Warmed up! Play ${left} more rating-free human ${left === 1 ? 'game' : 'games'}.`;
    } else if (rDone < rTarget) {
      const left = rTarget - rDone;
      routineStageEl.textContent = 'Step 3: Review';
      goalHint.textContent = `Great games! Review ${left} ${left === 1 ? 'game' : 'games'} to lock in lessons.`;
    } else {
      routineStageEl.textContent = 'Complete!';
      goalHint.textContent = 'Full routine complete — consistent reps beat rating anxiety.';
    }
  }

  function renderSettings(settings) {
    currentSettings = {
      ...DEFAULT_SETTINGS,
      ...settings,
      puzzleGoalTarget: clampTarget(settings.puzzleGoalTarget, 1, 20, DEFAULT_SETTINGS.puzzleGoalTarget),
      dailyGoalTarget: clampTarget(settings.dailyGoalTarget, 1, 10, DEFAULT_SETTINGS.dailyGoalTarget),
      reviewGoalTarget: clampTarget(settings.reviewGoalTarget, 1, 10, DEFAULT_SETTINGS.reviewGoalTarget)
    };

    for (const key of BOOLEAN_KEYS) {
      const input = document.getElementById(key);
      if (input) {
        input.checked = Boolean(currentSettings[key]);
      }
    }

    const active = Boolean(currentSettings.enabled);
    controlsEl.classList.toggle('disabled', !active);
    statusEl.textContent = active ? 'Active on chess.com' : 'Paused';
    statusEl.classList.toggle('active', active);
    renderRoutine();
  }

  function readFormSettings() {
    const settings = {
      puzzleGoalTarget: clampTarget(currentSettings.puzzleGoalTarget, 1, 20, DEFAULT_SETTINGS.puzzleGoalTarget),
      dailyGoalTarget: clampTarget(currentSettings.dailyGoalTarget, 1, 10, DEFAULT_SETTINGS.dailyGoalTarget),
      reviewGoalTarget: clampTarget(currentSettings.reviewGoalTarget, 1, 10, DEFAULT_SETTINGS.reviewGoalTarget)
    };
    for (const key of BOOLEAN_KEYS) {
      const input = document.getElementById(key);
      settings[key] = input ? input.checked : DEFAULT_SETTINGS[key];
    }
    return settings;
  }

  function saveSettings(settings) {
    renderSettings(settings);
    chrome.storage.sync.set(currentSettings);
  }

  function extractDailyCounts(stats, legacy, today) {
    if (stats && stats.date === today) {
      return {
        puzzlesCount: Number(stats.puzzlesCount || 0),
        gamesCount: Number(stats.gamesCount || 0),
        reviewsCount: Number(stats.reviewsCount || 0)
      };
    }
    return {
      puzzlesCount: 0,
      gamesCount: legacy && legacy.date === today ? Number(legacy.count || 0) : 0,
      reviewsCount: 0
    };
  }

  function loadDailyStats() {
    const today = getTodayKey();
    chrome.storage.local.get(
      { [DAILY_STATS_KEY]: null, [LEGACY_DAILY_GAMES_KEY]: null },
      (res) => {
        dailyCounts = extractDailyCounts(res[DAILY_STATS_KEY], res[LEGACY_DAILY_GAMES_KEY], today);
        renderRoutine();
      }
    );
  }

  document.addEventListener('DOMContentLoaded', () => {
    chrome.storage.sync.get(DEFAULT_SETTINGS, (stored) => {
      renderSettings({ ...DEFAULT_SETTINGS, ...stored });
      loadDailyStats();
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && changes[DAILY_STATS_KEY]) {
        const today = getTodayKey();
        dailyCounts = extractDailyCounts(changes[DAILY_STATS_KEY].newValue, null, today);
        renderRoutine();
      }
    });

    for (const key of BOOLEAN_KEYS) {
      const input = document.getElementById(key);
      if (input) {
        input.addEventListener('change', () => {
          saveSettings(readFormSettings());
        });
      }
    }

    puzzleDecBtn.addEventListener('click', () => {
      saveSettings({
        ...currentSettings,
        puzzleGoalTarget: clampTarget(currentSettings.puzzleGoalTarget - 1, 1, 20, DEFAULT_SETTINGS.puzzleGoalTarget)
      });
    });

    puzzleIncBtn.addEventListener('click', () => {
      saveSettings({
        ...currentSettings,
        puzzleGoalTarget: clampTarget(currentSettings.puzzleGoalTarget + 1, 1, 20, DEFAULT_SETTINGS.puzzleGoalTarget)
      });
    });

    goalDecBtn.addEventListener('click', () => {
      saveSettings({
        ...currentSettings,
        dailyGoalTarget: clampTarget(currentSettings.dailyGoalTarget - 1, 1, 10, DEFAULT_SETTINGS.dailyGoalTarget)
      });
    });

    goalIncBtn.addEventListener('click', () => {
      saveSettings({
        ...currentSettings,
        dailyGoalTarget: clampTarget(currentSettings.dailyGoalTarget + 1, 1, 10, DEFAULT_SETTINGS.dailyGoalTarget)
      });
    });

    reviewDecBtn.addEventListener('click', () => {
      saveSettings({
        ...currentSettings,
        reviewGoalTarget: clampTarget(currentSettings.reviewGoalTarget - 1, 1, 10, DEFAULT_SETTINGS.reviewGoalTarget)
      });
    });

    reviewIncBtn.addEventListener('click', () => {
      saveSettings({
        ...currentSettings,
        reviewGoalTarget: clampTarget(currentSettings.reviewGoalTarget + 1, 1, 10, DEFAULT_SETTINGS.reviewGoalTarget)
      });
    });

    resetBtn.addEventListener('click', () => {
      saveSettings({ ...DEFAULT_SETTINGS });
    });
  });
})();
