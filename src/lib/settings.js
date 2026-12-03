export const DEFAULT_TTS_SETTINGS = {
  enabled: true,
  autoSpeak: true,
  engine: "edge", // "edge" | "browser"
  voice: "ru-RU-DmitryNeural",
  rate: 1.05,
};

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

export const getGoogleModel = () =>
  localStorage.getItem("chess-google-model") || "gemini-2.5-flash";

export const getClaudeApiKey = () =>
  getStoredClaudeApiKey() ||
  (import.meta.env.DEV ? import.meta.env.VITE_ANTHROPIC_API_KEY || "" : "");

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

export const getTtsSettings = () => {
  try {
    const raw = localStorage.getItem("chess-tts-settings");
    if (!raw) return { ...DEFAULT_TTS_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_TTS_SETTINGS,
      ...parsed,
      rate: Math.max(0.75, Math.min(1.5, Number(parsed.rate) || 1.05)),
    };
  } catch {
    return { ...DEFAULT_TTS_SETTINGS };
  }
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
