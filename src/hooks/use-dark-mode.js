import { useState, useEffect, useCallback } from "react";

export const THEME_STORAGE_KEY = "chess-theme";
const LEGACY_DARK_KEY = "chess-dark-mode";
const VALID_MODES = new Set(["system", "light", "dark"]);

const getSystemPrefersDark = () => {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
};

const readStoredThemeMode = () => {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (VALID_MODES.has(stored)) return stored;
    const legacy = localStorage.getItem(LEGACY_DARK_KEY);
    if (legacy === "false") return "light";
    if (legacy === "true") return "dark";
  } catch {
    /* storage unavailable */
  }
  return "system";
};

const applyDocumentTheme = (mode, isDark) => {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", isDark);
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute("content", mode === "system" ? "light dark" : mode);
  }
};

/**
 * Manages tri-state theme mode: "system" | "light" | "dark".
 * - Persists choice under "chess-theme" (removing legacy "chess-dark-mode" on change)
 * - Listens to OS `(prefers-color-scheme: dark)` changes and cross-tab `storage` events
 * - Keeps both `<html class="dark">` and `<meta name="color-scheme">` in sync
 */
const useDarkMode = () => {
  const [themeMode, setThemeModeState] = useState(readStoredThemeMode);
  const [systemPrefersDark, setSystemPrefersDark] = useState(getSystemPrefersDark);

  const isDarkMode =
    themeMode === "dark" || (themeMode === "system" && systemPrefersDark);

  // Sync OS color-scheme changes dynamically
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (event) => setSystemPrefersDark(Boolean(event.matches));
    setSystemPrefersDark(Boolean(media.matches));
    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    }
    if (typeof media.addListener === "function") {
      media.addListener(onChange);
      return () => media.removeListener(onChange);
    }
    return undefined;
  }, []);

  // Sync across tabs when localStorage changes
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const onStorage = (event) => {
      if (event.key === THEME_STORAGE_KEY || event.key === LEGACY_DARK_KEY) {
        setThemeModeState(readStoredThemeMode());
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Apply DOM class + <meta name="color-scheme">
  useEffect(() => {
    applyDocumentTheme(themeMode, isDarkMode);
  }, [themeMode, isDarkMode]);

  const setThemeMode = useCallback((nextMode) => {
    const resolved = VALID_MODES.has(nextMode) ? nextMode : "system";
    setThemeModeState(resolved);
    try {
      if (resolved === "system") {
        localStorage.setItem(THEME_STORAGE_KEY, "system");
      } else {
        localStorage.setItem(THEME_STORAGE_KEY, resolved);
      }
      localStorage.removeItem(LEGACY_DARK_KEY);
    } catch {
      /* storage unavailable */
    }
  }, []);

  // Backwards-compatible cycle: system -> light -> dark -> system
  const toggleDarkMode = useCallback(() => {
    setThemeMode(
      themeMode === "system"
        ? "light"
        : themeMode === "light"
          ? "dark"
          : "system",
    );
  }, [themeMode, setThemeMode]);

  return {
    themeMode,
    setThemeMode,
    isDarkMode,
    systemPrefersDark,
    toggleDarkMode,
  };
};

export default useDarkMode;
