import {
  isValidAnalysisEngine,
  isValidPlayEngine,
} from "./engine-registry.js";

// v2: local Piper became the default engine (Edge is the online fallback).
// v3: default speech rate lowered from 1.05 to 0.95.
const TTS_SETTINGS_SCHEMA = 3;
const OLD_DEFAULT_RATE = 1.05;

export const DEFAULT_TTS_SETTINGS = {
  enabled: true,
  autoSpeak: true,
  engine: "piper", // "piper" (local/WASM) | "piper-wasm" (browser WASM) | "edge" (online) | "browser"
  voice: "ru-RU-DmitryNeural", // Edge voice
  piperVoice: "ru_RU-denis-medium",
  rate: 0.95,
  schema: TTS_SETTINGS_SCHEMA,
};

export const TTS_ENGINES = ["piper", "piper-wasm", "edge", "browser"];

// ── Stockfish 19 engine settings ─────────────────────────────────────────────
export const STOCKFISH_SETTINGS_KEY = "chess-stockfish-settings";
export const STOCKFISH_SETTINGS_CHANGED_EVENT =
  "chess-stockfish-settings-changed";
export const STOCKFISH_HASH_OPTIONS = [16, 32, 64, 128, 256];

export const DEFAULT_STOCKFISH_SETTINGS = Object.freeze({
  analysisEngine: "stockfish-lite", // "stockfish-lite" | "stockfish-full" | "lozza"
  playEngine: "stockfish-lite", // "stockfish-lite" | "stockfish-full" | "maia3" | "lozza" | "minimax"
  maiaElo: 1500, // 600..2600 — target human-style rating for Maia 3
  analysisDepth: 15, // 10..24 — live analysis / best move
  gameReviewDepth: 10, // 8..18 — post-game full review (EVO)
  multiPV: 3, // 1..5 — candidate lines
  hashMb: 32, // 16 | 32 | 64 | 128 | 256
  threads: 1, // 1 on single-threaded WASM (no COOP/COEP)
});

export const STOCKFISH_PRESETS = Object.freeze({
  fast: Object.freeze({
    analysisDepth: 12,
    gameReviewDepth: 9,
    multiPV: 2,
    hashMb: 16,
    threads: 1,
  }),
  balanced: DEFAULT_STOCKFISH_SETTINGS,
  deep: Object.freeze({
    analysisDepth: 20,
    gameReviewDepth: 14,
    multiPV: 4,
    hashMb: 128,
    threads: 1,
  }),
});

export const getHardwareCores = () => {
  if (typeof navigator === "undefined") return 1;
  const cores = Number(navigator.hardwareConcurrency);
  return Number.isFinite(cores) && cores >= 1 ? Math.round(cores) : 1;
};

/**
 * Multi-threaded Stockfish WASM requires SharedArrayBuffer (COOP/COEP headers)
 * AND a pthread-enabled binary. The app ships `stockfish-19-lite-single.wasm`
 * so it runs reliably on GitHub Pages without COOP/COEP — therefore max active
 * threads is 1 until a COOP/COEP multi-threaded worker is loaded.
 */
export const isStockfishMultiThreadSupported = () => false;

export const getMaxStockfishThreads = () =>
  isStockfishMultiThreadSupported() ? Math.min(8, getHardwareCores()) : 1;

const clampInt = (value, min, max, fallback) => {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
};

export const normalizeStockfishSettings = (raw = {}) => {
  const src = raw && typeof raw === "object" ? raw : {};
  const hashNum = Number(src.hashMb);
  const hashMb = STOCKFISH_HASH_OPTIONS.includes(hashNum)
    ? hashNum
    : DEFAULT_STOCKFISH_SETTINGS.hashMb;

  return {
    analysisEngine: isValidAnalysisEngine(src.analysisEngine)
      ? src.analysisEngine
      : DEFAULT_STOCKFISH_SETTINGS.analysisEngine,
    playEngine: isValidPlayEngine(src.playEngine)
      ? src.playEngine
      : DEFAULT_STOCKFISH_SETTINGS.playEngine,
    maiaElo: clampInt(src.maiaElo, 600, 2600, DEFAULT_STOCKFISH_SETTINGS.maiaElo),
    analysisDepth: clampInt(
      src.analysisDepth,
      10,
      24,
      DEFAULT_STOCKFISH_SETTINGS.analysisDepth,
    ),
    gameReviewDepth: clampInt(
      src.gameReviewDepth,
      8,
      18,
      DEFAULT_STOCKFISH_SETTINGS.gameReviewDepth,
    ),
    multiPV: clampInt(src.multiPV, 1, 5, DEFAULT_STOCKFISH_SETTINGS.multiPV),
    hashMb,
    threads: clampInt(
      src.threads,
      1,
      getMaxStockfishThreads(),
      DEFAULT_STOCKFISH_SETTINGS.threads,
    ),
  };
};

export const getStockfishSettings = () => {
  try {
    const raw = localStorage.getItem(STOCKFISH_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_STOCKFISH_SETTINGS };
    return normalizeStockfishSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_STOCKFISH_SETTINGS };
  }
};

export const saveStockfishSettings = (partial) => {
  const next = normalizeStockfishSettings({
    ...getStockfishSettings(),
    ...(partial || {}),
  });
  try {
    localStorage.setItem(STOCKFISH_SETTINGS_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new window.CustomEvent(STOCKFISH_SETTINGS_CHANGED_EVENT, {
        detail: next,
      }),
    );
  }
  return next;
};

/** Local Piper voices (download with `npm run tts:model`). */
export const PIPER_VOICES = [
  {
    id: "ru_RU-denis-medium",
    label: "Денис (Piper, русский, мужской)",
    lang: "ru",
  },
  {
    id: "ru_RU-dmitri-medium",
    label: "Дмитрий (Piper, русский, мужской)",
    lang: "ru",
  },
  {
    id: "en_US-lessac-medium",
    label: "Lessac (Piper, English, female)",
    lang: "en",
  },
];

export const EDGE_VOICES = [
  {
    id: "ru-RU-DmitryNeural",
    label: "Дмитрий (Русский, мужской)",
    lang: "ru",
  },
  {
    id: "ru-RU-SvetlanaNeural",
    label: "Светлана (Русский, женский)",
    lang: "ru",
  },
  {
    id: "en-US-AndrewNeural",
    label: "Andrew (English, male)",
    lang: "en",
  },
  {
    id: "en-US-AvaNeural",
    label: "Ava (English, female)",
    lang: "en",
  },
];

export const getProvider = () =>
  localStorage.getItem("chess-ai-provider") || "google";

export const getApiKey = () =>
  localStorage.getItem("chess-coach-api-key") || "";

export const getModel = () =>
  localStorage.getItem("chess-coach-model") || "gpt-4o-mini";

// Keys saved by the user in Settings (never the .env fallback).
export const getStoredGoogleApiKey = () =>
  localStorage.getItem("chess-google-api-key") || "";

export const getStoredClaudeApiKey = () =>
  localStorage.getItem("chess-claude-api-key") || "";

// `.env` keys are a dev-only convenience. `import.meta.env.DEV` is a build-time
// constant, so in a production build the whole ternary folds to "" and the key
// is never inlined into the public bundle (e.g. GitHub Pages). Keep the
// ternary inline — moving the env read into a helper argument would defeat it.
export const getGoogleApiKey = () =>
  getStoredGoogleApiKey() ||
  (import.meta.env.DEV ? import.meta.env.VITE_GOOGLE_AI_API_KEY || "" : "");

const DEPRECATED_GEMINI_MODELS = new Set([
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
]);

export const getGoogleModel = () => {
  const stored = localStorage.getItem("chess-google-model");
  if (!stored || DEPRECATED_GEMINI_MODELS.has(stored)) {
    return "gemini-3.5-flash-lite";
  }
  return stored;
};

export const getClaudeApiKey = () =>
  getStoredClaudeApiKey() ||
  (import.meta.env.DEV ? import.meta.env.VITE_ANTHROPIC_API_KEY || "" : "");

export const LICHESS_TOKEN_CHANGED_EVENT = "chess-lichess-token-changed";

export const getStoredLichessToken = () => {
  try {
    return localStorage.getItem("chess-lichess-token") || "";
  } catch {
    return "";
  }
};

export const getLichessToken = () =>
  getStoredLichessToken() ||
  (import.meta.env.DEV ? import.meta.env.VITE_LICHESS_TOKEN || "" : "");

export const saveLichessToken = (token) => {
  const clean = String(token || "").trim();
  try {
    if (clean) localStorage.setItem("chess-lichess-token", clean);
    else localStorage.removeItem("chess-lichess-token");
  } catch {
    // storage unavailable
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new window.CustomEvent(LICHESS_TOKEN_CHANGED_EVENT, { detail: clean }),
    );
  }
  return clean;
};

export const getClaudeModel = () =>
  localStorage.getItem("chess-claude-model") || "claude-sonnet-4-6";

export const getActiveApiKey = () => {
  const provider = getProvider();
  if (provider === "google") return getGoogleApiKey();
  if (provider === "claude") return getClaudeApiKey();
  return getApiKey();
};

export const getElo = () =>
  Number.parseInt(localStorage.getItem("chess-coach-elo") || "1000", 10);

export const getCoachLanguage = () =>
  localStorage.getItem("chess-coach-language") || "ru";

export const getAutoExplainBlunders = () => {
  const raw = localStorage.getItem("chess-auto-explain-blunders");
  return raw === null ? true : raw === "true";
};

// ── Engine arrows on the board (analysis / best move / blunder arrows) ──────
export const ENGINE_ARROWS_CHANGED_EVENT = "chess-engine-arrows-changed";

export const getShowEngineArrows = () => {
  try {
    const raw = localStorage.getItem("chess-show-engine-arrows");
    return raw === null ? true : raw === "true";
  } catch {
    return true;
  }
};

export const saveShowEngineArrows = (enabled) => {
  const next = Boolean(enabled);
  try {
    localStorage.setItem("chess-show-engine-arrows", String(next));
  } catch {
    // storage unavailable — the toggle still works for this session
  }
  window.dispatchEvent(
    new window.CustomEvent(ENGINE_ARROWS_CHANGED_EVENT, { detail: next }),
  );
  return next;
};

// ── Continuous analysis mode (the "Анализ" button) ──────────────────────────
export const getAutoAnalysis = () => {
  try {
    return localStorage.getItem("chess-auto-analysis") === "true";
  } catch {
    return false;
  }
};

export const saveAutoAnalysis = (enabled) => {
  const next = Boolean(enabled);
  try {
    localStorage.setItem("chess-auto-analysis", String(next));
  } catch {
    // storage unavailable — the mode still works for this session
  }
  return next;
};

export const getTtsSettings = () => {
  try {
    const raw = localStorage.getItem("chess-tts-settings");
    if (!raw) return { ...DEFAULT_TTS_SETTINGS };
    const parsed = JSON.parse(raw);
    const settings = {
      ...DEFAULT_TTS_SETTINGS,
      ...parsed,
      rate: Math.max(
        0.5,
        Math.min(1.5, Number(parsed.rate) || DEFAULT_TTS_SETTINGS.rate),
      ),
    };
    const schema = parsed.schema || 1;
    // Settings saved before Piper existed always contain engine "edge" (the
    // old default): move them to the local engine once.
    if (schema < 2 && settings.engine === "edge") settings.engine = "piper";
    // The old default rate was a bit fast; keep any rate the user picked.
    if (schema < 3 && Number(parsed.rate) === OLD_DEFAULT_RATE) {
      settings.rate = DEFAULT_TTS_SETTINGS.rate;
    }
    settings.schema = TTS_SETTINGS_SCHEMA;
    if (!TTS_ENGINES.includes(settings.engine)) settings.engine = "piper";
    if (!PIPER_VOICES.some((voice) => voice.id === settings.piperVoice)) {
      settings.piperVoice = DEFAULT_TTS_SETTINGS.piperVoice;
    }
    return settings;
  } catch {
    return { ...DEFAULT_TTS_SETTINGS };
  }
};

const voiceLang = (voices, id) => voices.find((voice) => voice.id === id)?.lang;

/** Language ("ru" | "en") of the voice the given engine speaks with. */
export const getTtsVoiceLang = (settings) =>
  settings.engine === "piper" || settings.engine === "piper-wasm"
    ? voiceLang(PIPER_VOICES, settings.piperVoice)
    : voiceLang(EDGE_VOICES, settings.voice);

/** Edge and Piper voices for `lang`, keeping the current ones when they match. */
export const alignTtsVoicesToLanguage = (settings, lang) => {
  const pick = (voices, current) =>
    voiceLang(voices, current) === lang
      ? current
      : voices.find((voice) => voice.lang === lang)?.id || current;
  return {
    voice: pick(EDGE_VOICES, settings.voice),
    piperVoice: pick(PIPER_VOICES, settings.piperVoice),
  };
};

export const saveTtsSettings = (partial) => {
  const next = {
    ...getTtsSettings(),
    ...partial,
  };
  localStorage.setItem("chess-tts-settings", JSON.stringify(next));
  window.dispatchEvent(
    new window.CustomEvent("chess-tts-settings-changed", { detail: next }),
  );
  return next;
};
