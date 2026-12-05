import { useState, useEffect, useCallback, useMemo } from "react";

import {
  DEFAULT_DESIGN_THEME,
  DESIGN_THEME_STORAGE_KEY,
  getDesignTheme,
  normalizeDesignTheme,
} from "@/lib/design-themes";

export const THEME_STORAGE_KEY = "chess-theme";
export { DESIGN_THEME_STORAGE_KEY };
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

const readStoredDesignTheme = () => {
  try {
    return normalizeDesignTheme(localStorage.getItem(DESIGN_THEME_STORAGE_KEY));
  } catch {
    /* storage unavailable */
  }
  return DEFAULT_DESIGN_THEME;
};

const applyDocumentTheme = (mode, isDark, designTheme) => {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.classList.toggle("dark", isDark);
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute("content", mode === "system" ? "light dark" : mode);
  }
  const normalized = normalizeDesignTheme(designTheme);
  if (normalized === DEFAULT_DESIGN_THEME) {
    root.removeAttribute("data-design-theme");
  } else {
    root.setAttribute("data-design-theme", normalized);
  }
  const preset = getDesignTheme(normalized);
  root.style.setProperty("--board-light", preset.board.lightSquare);
  root.style.setProperty("--board-dark", preset.board.darkSquare);
};

/**
 * Manages tri-state theme mode ("system" | "light" | "dark") AND
 * visual design theme preset (default + 9 researched alternatives).
 * - Persists mode under "chess-theme" and preset under "chess-design-theme"
 * - Listens to OS `(prefers-color-scheme: dark)` changes and cross-tab `storage` events
 * - Keeps `<html class="dark">`, `data-design-theme`, `--board-*`, and `<meta name="color-scheme">` in sync
 */
const useDarkMode = () => {
  const [themeMode, setThemeModeState] = useState(readStoredThemeMode);
  const [designTheme, setDesignThemeState] = useState(readStoredDesignTheme);
  const [systemPrefersDark, setSystemPrefersDark] = useState(getSystemPrefersDark);

  const isDarkMode =
    themeMode === "dark" || (themeMode === "system" && systemPrefersDark);
  const activeDesignTheme = useMemo(
    () => getDesignTheme(designTheme),
    [designTheme],
  );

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
      } else if (event.key === DESIGN_THEME_STORAGE_KEY) {
        setDesignThemeState(readStoredDesignTheme());
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Apply DOM class + data-design-theme + board CSS vars + <meta name="color-scheme">
  useEffect(() => {
    applyDocumentTheme(themeMode, isDarkMode, designTheme);
  }, [themeMode, isDarkMode, designTheme]);

  const setThemeMode = useCallback((nextMode) => {
    const resolved = VALID_MODES.has(nextMode) ? nextMode : "system";
    setThemeModeState(resolved);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, resolved);
      localStorage.removeItem(LEGACY_DARK_KEY);
    } catch {
      /* storage unavailable */
    }
  }, []);

  const setDesignTheme = useCallback((nextPreset) => {
    const resolved = normalizeDesignTheme(nextPreset);
    setDesignThemeState(resolved);
    try {
      if (resolved === DEFAULT_DESIGN_THEME) {
        localStorage.removeItem(DESIGN_THEME_STORAGE_KEY);
      } else {
        localStorage.setItem(DESIGN_THEME_STORAGE_KEY, resolved);
      }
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
    designTheme,
    setDesignTheme,
    activeDesignTheme,
    isDarkMode,
    systemPrefersDark,
    toggleDarkMode,
  };
};

export default useDarkMode;
