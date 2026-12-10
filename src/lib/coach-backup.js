/**
 * Full Coach Backup Export & Import (JSON).
 *
 * Exports/imports:
 * - Manually saved games (IndexedDB `chess-games-db` -> `games`, excluding rolling autosave)
 * - Game history & W/L/D analytics (`gameStats`)
 * - Personal Blunder Vault & SRS progress (`blunders`)
 * - Training progress (`chess-progress-db` -> `progress`)
 * - Opening statistics (`localStorage["chess-opening-stats"]`)
 * - Non-secret user preferences (ELO, language, arrows, TTS — STRICTLY NO API KEYS!)
 */

import {
  clearAllBlunders,
  clearAllGameStats,
  clearManualGames,
  listBlunders,
  listGames,
  listGameStats,
  putBlunderRaw,
  putGameRecord,
  saveGameStat,
} from "./db.js";
import {
  DEFAULT_DESIGN_THEME,
  DESIGN_THEME_STORAGE_KEY,
  isValidDesignTheme,
  normalizeDesignTheme,
} from "./design-themes.js";
import { getLanguage, setLanguage } from "./i18n.js";
import { clearProgress, getAllProgress, putProgressRaw } from "./progress.js";
import {
  getAutoAnalysis,
  getAutoExplainBlunders,
  getCoachLanguage,
  getElo,
  getShowEngineArrows,
  getStockfishSettings,
  getTtsSettings,
  saveAutoAnalysis,
  saveShowEngineArrows,
  saveStockfishSettings,
  saveTtsSettings,
} from "./settings.js";

export const BACKUP_SCHEMA = "chess-king-backup";
export const BACKUP_VERSION = 1;

const OPENING_STATS_KEY = "chess-opening-stats";
const SECRET_KEY_PATTERN = /api.?key|secret|token|password|credential/i;
const MAX_ARRAY_ITEMS = 20_000;

/** Recursively strip any property whose name resembles an API key or secret. */
const stripSecrets = (value) => {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (value && typeof value === "object") {
    const clean = {};
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEY_PATTERN.test(k)) continue;
      clean[k] = stripSecrets(v);
    }
    return clean;
  }
  return value;
};

const readOpeningStatsRaw = () => {
  try {
    const raw = localStorage.getItem(OPENING_STATS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : {};
  } catch {
    return {};
  }
};

const writeOpeningStatsRaw = (map) => {
  try {
    localStorage.setItem(OPENING_STATS_KEY, JSON.stringify(map || {}));
  } catch {
    /* storage unavailable */
  }
};

/**
 * Collect a complete portable JSON snapshot of the user's chess coach data.
 * Never includes AI provider API keys.
 */
export const exportCoachBackup = async () => {
  const [games, gameStats, blunders, progress] = await Promise.all([
    listGames().catch(() => []),
    listGameStats().catch(() => []),
    listBlunders().catch(() => []),
    getAllProgress().catch(() => []),
  ]);

  const openingStats = readOpeningStatsRaw();

  let storedThemeMode = "system";
  let storedDesignTheme = DEFAULT_DESIGN_THEME;
  try {
    const rawMode = localStorage.getItem("chess-theme");
    if (rawMode === "light" || rawMode === "dark" || rawMode === "system") {
      storedThemeMode = rawMode;
    }
    storedDesignTheme = normalizeDesignTheme(
      localStorage.getItem(DESIGN_THEME_STORAGE_KEY),
    );
  } catch {
    /* storage unavailable */
  }

  const preferences = stripSecrets({
    elo: getElo(),
    language: getLanguage(),
    coachLanguage: getCoachLanguage(),
    showEngineArrows: getShowEngineArrows(),
    autoAnalysis: getAutoAnalysis(),
    autoExplainBlunders: getAutoExplainBlunders(),
    tts: getTtsSettings(),
    stockfish: getStockfishSettings(),
    themeMode: storedThemeMode,
    designTheme: storedDesignTheme,
  });

  return {
    schema: BACKUP_SCHEMA,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    data: {
      games: stripSecrets(games),
      gameStats: stripSecrets(gameStats),
      blunders: stripSecrets(blunders),
      progress: stripSecrets(progress),
      openingStats: stripSecrets(openingStats),
      preferences,
    },
  };
};

/**
 * Validate an untrusted parsed backup object before importing.
 * @returns {{ ok: true, backup: object } | { ok: false, error: string }}
 */
export const validateCoachBackup = (raw) => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Invalid JSON root: expected an object." };
  }
  if (raw.schema !== BACKUP_SCHEMA) {
    return {
      ok: false,
      error: `Unsupported backup schema: expected "${BACKUP_SCHEMA}".`,
    };
  }
  if (!Number.isInteger(raw.version) || raw.version < 1 || raw.version > BACKUP_VERSION) {
    return {
      ok: false,
      error: `Unsupported backup version: ${String(raw.version)}.`,
    };
  }
  if (!raw.data || typeof raw.data !== "object" || Array.isArray(raw.data)) {
    return { ok: false, error: "Missing or invalid backup data section." };
  }

  const {
    games = [],
    gameStats = [],
    blunders = [],
    progress = [],
    openingStats = {},
    preferences = null,
  } = raw.data;

  for (const [label, arr] of [
    ["games", games],
    ["gameStats", gameStats],
    ["blunders", blunders],
    ["progress", progress],
  ]) {
    if (!Array.isArray(arr)) {
      return { ok: false, error: `Invalid "${label}": expected an array.` };
    }
    if (arr.length > MAX_ARRAY_ITEMS) {
      return { ok: false, error: `"${label}" exceeds maximum allowed size.` };
    }
  }

  if (
    openingStats !== null &&
    (typeof openingStats !== "object" || Array.isArray(openingStats))
  ) {
    return { ok: false, error: 'Invalid "openingStats": expected an object map.' };
  }

  if (
    preferences !== null &&
    (typeof preferences !== "object" || Array.isArray(preferences))
  ) {
    return { ok: false, error: 'Invalid "preferences": expected an object.' };
  }

  return {
    ok: true,
    backup: {
      schema: raw.schema,
      version: raw.version,
      exportedAt: typeof raw.exportedAt === "string" ? raw.exportedAt : null,
      data: {
        games: games.filter((g) => g && typeof g === "object" && typeof g.id === "string"),
        gameStats: gameStats.filter((s) => s && typeof s === "object" && typeof s.id === "string"),
        blunders: blunders.filter(
          (b) =>
            b &&
            typeof b === "object" &&
            typeof b.id === "string" &&
            typeof b.preFen === "string",
        ),
        progress: progress.filter((p) => p && typeof p === "object" && typeof p.id === "string"),
        openingStats: openingStats || {},
        preferences: preferences ? stripSecrets(preferences) : null,
      },
    },
  };
};

/**
 * Import a validated backup into IndexedDB + localStorage.
 * @param {object} payload
 * @param {{ mode?: "merge"|"replace" }} [options]
 */
export const importCoachBackup = async (payload, { mode = "merge" } = {}) => {
  const checked = validateCoachBackup(payload);
  if (!checked.ok) {
    return { ok: false, error: checked.error };
  }

  const { data } = checked.backup;
  const isReplace = mode === "replace";

  if (isReplace) {
    await Promise.all([
      clearManualGames(),
      clearAllGameStats(),
      clearAllBlunders(),
      clearProgress(),
    ]);
  }

  // 1. Saved games
  const existingGames = isReplace
    ? new Map()
    : new Map((await listGames()).map((g) => [g.id, g]));
  let gamesImported = 0;
  for (const game of data.games) {
    const prev = existingGames.get(game.id);
    if (!prev || (game.timestamp || 0) >= (prev.timestamp || 0)) {
      await putGameRecord(stripSecrets(game));
      gamesImported += 1;
    }
  }

  // 2. Game history & stats
  const existingStats = isReplace
    ? new Map()
    : new Map((await listGameStats()).map((s) => [s.id, s]));
  let statsImported = 0;
  for (const stat of data.gameStats) {
    const prev = existingStats.get(stat.id);
    if (!prev || (stat.updatedAt || stat.timestamp || 0) >= (prev.updatedAt || prev.timestamp || 0)) {
      await saveGameStat(stripSecrets(stat));
      statsImported += 1;
    }
  }

  // 3. Blunder Vault + SRS
  const existingBlunders = isReplace
    ? new Map()
    : new Map((await listBlunders()).map((b) => [b.id, b]));
  let blundersImported = 0;
  for (const blunder of data.blunders) {
    const prev = existingBlunders.get(blunder.id);
    const incomingTs =
      blunder.updatedAt || blunder.srs?.lastReviewedAt || blunder.lastSeenAt || 0;
    const prevTs =
      prev?.updatedAt || prev?.srs?.lastReviewedAt || prev?.lastSeenAt || 0;
    if (!prev || incomingTs >= prevTs) {
      await putBlunderRaw(stripSecrets(blunder));
      blundersImported += 1;
    }
  }

  // 4. Training progress
  const existingProgress = isReplace
    ? new Map()
    : new Map((await getAllProgress()).map((p) => [p.id, p]));
  let progressImported = 0;
  for (const item of data.progress) {
    const prev = existingProgress.get(item.id);
    if (!prev || (item.solved && !prev.solved) || (item.solvedAt || 0) >= (prev.solvedAt || 0)) {
      await putProgressRaw(stripSecrets(item));
      progressImported += 1;
    }
  }

  // 5. Opening stats
  let openingsImported = 0;
  const currentOpenings = isReplace ? {} : readOpeningStatsRaw();
  for (const [key, entry] of Object.entries(data.openingStats || {})) {
    if (!entry || typeof entry !== "object") continue;
    const prev = currentOpenings[key];
    if (!prev || isReplace || (entry.lastPlayed || 0) >= (prev.lastPlayed || 0)) {
      currentOpenings[key] = {
        eco: String(entry.eco || key),
        name: String(entry.name || key),
        wins: Math.max(0, Number(entry.wins) || 0),
        losses: Math.max(0, Number(entry.losses) || 0),
        draws: Math.max(0, Number(entry.draws) || 0),
        lastPlayed: Number(entry.lastPlayed) || Date.now(),
      };
      openingsImported += 1;
    }
  }
  writeOpeningStatsRaw(currentOpenings);

  // 6. Non-secret preferences (never touch API keys)
  if (data.preferences) {
    const prefs = data.preferences;
    try {
      if (Number.isFinite(Number(prefs.elo)) && Number(prefs.elo) >= 200 && Number(prefs.elo) <= 3200) {
        localStorage.setItem("chess-coach-elo", String(Math.round(Number(prefs.elo))));
      }
      if (prefs.language === "ru" || prefs.language === "en") {
        setLanguage(prefs.language);
      }
      if (prefs.coachLanguage === "ru" || prefs.coachLanguage === "en") {
        localStorage.setItem("chess-coach-language", prefs.coachLanguage);
      }
      if (typeof prefs.showEngineArrows === "boolean") {
        saveShowEngineArrows(prefs.showEngineArrows);
      }
      if (typeof prefs.autoAnalysis === "boolean") {
        saveAutoAnalysis(prefs.autoAnalysis);
      }
      if (typeof prefs.autoExplainBlunders === "boolean") {
        localStorage.setItem(
          "chess-auto-explain-blunders",
          String(prefs.autoExplainBlunders),
        );
      }
      if (prefs.tts && typeof prefs.tts === "object") {
        saveTtsSettings(stripSecrets(prefs.tts));
      }
      if (prefs.stockfish && typeof prefs.stockfish === "object") {
        saveStockfishSettings(prefs.stockfish);
      }
      if (
        prefs.themeMode === "system" ||
        prefs.themeMode === "light" ||
        prefs.themeMode === "dark"
      ) {
        localStorage.setItem("chess-theme", prefs.themeMode);
      }
      if (isValidDesignTheme(prefs.designTheme)) {
        if (prefs.designTheme === DEFAULT_DESIGN_THEME) {
          localStorage.removeItem(DESIGN_THEME_STORAGE_KEY);
          if (typeof document !== "undefined") {
            document.documentElement.removeAttribute("data-design-theme");
          }
        } else {
          localStorage.setItem(DESIGN_THEME_STORAGE_KEY, prefs.designTheme);
          if (typeof document !== "undefined") {
            document.documentElement.setAttribute(
              "data-design-theme",
              prefs.designTheme,
            );
          }
        }
      }
    } catch {
      /* ignore storage errors */
    }
  }

  return {
    ok: true,
    mode: isReplace ? "replace" : "merge",
    counts: {
      games: gamesImported,
      gameStats: statsImported,
      blunders: blundersImported,
      progress: progressImported,
      openings: openingsImported,
    },
  };
};

/** Trigger a browser file download for a backup JSON object. */
export const downloadCoachBackup = (backup) => {
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `chess-king-backup-${dateStamp}.json`;
  const json = JSON.stringify(backup, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
};

/** Parse raw JSON text safely into a backup payload. */
export const parseBackupJsonText = (text) => {
  try {
    const parsed = JSON.parse(String(text || ""));
    return validateCoachBackup(parsed);
  } catch {
    return { ok: false, error: "File is not valid JSON." };
  }
};
