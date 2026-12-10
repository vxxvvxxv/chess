// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import useDarkMode, {
  DESIGN_THEME_STORAGE_KEY,
  THEME_STORAGE_KEY,
} from "./use-dark-mode";

const createFakeStorage = () => {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(String(k), String(v)),
    removeItem: (k) => map.delete(String(k)),
    clear: () => map.clear(),
  };
};

describe("useDarkMode (system / light / dark)", () => {
  let mediaMatches = false;
  let listeners = [];

  beforeEach(() => {
    mediaMatches = false;
    listeners = [];
    vi.stubGlobal("localStorage", createFakeStorage());
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        get matches() {
          return mediaMatches;
        },
        addEventListener: (_event, cb) => listeners.push(cb),
        removeEventListener: (_event, cb) => {
          listeners = listeners.filter((l) => l !== cb);
        },
      })),
    );
    document.documentElement.className = "";
    document.head.innerHTML = '<meta name="color-scheme" content="light dark">';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to system mode and follows OS prefers-color-scheme changes", () => {
    mediaMatches = false;
    const { result } = renderHook(() => useDarkMode());
    expect(result.current.themeMode).toBe("system");
    expect(result.current.isDarkMode).toBe(false);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(
      document.querySelector('meta[name="color-scheme"]')?.getAttribute("content"),
    ).toBe("light dark");

    // OS switches to dark
    act(() => {
      mediaMatches = true;
      for (const cb of listeners) cb({ matches: true });
    });
    expect(result.current.isDarkMode).toBe(true);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("pins explicit light or dark mode and updates color-scheme meta", () => {
    mediaMatches = true;
    const { result } = renderHook(() => useDarkMode());

    act(() => result.current.setThemeMode("light"));
    expect(result.current.themeMode).toBe("light");
    expect(result.current.isDarkMode).toBe(false);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(
      document.querySelector('meta[name="color-scheme"]')?.getAttribute("content"),
    ).toBe("light");

    act(() => result.current.setThemeMode("dark"));
    expect(result.current.themeMode).toBe("dark");
    expect(result.current.isDarkMode).toBe(true);
    expect(
      document.querySelector('meta[name="color-scheme"]')?.getAttribute("content"),
    ).toBe("dark");

    act(() => result.current.setThemeMode("system"));
    expect(result.current.themeMode).toBe("system");
    expect(result.current.isDarkMode).toBe(true);
    expect(
      document.querySelector('meta[name="color-scheme"]')?.getAttribute("content"),
    ).toBe("light dark");
  });

  it("migrates legacy chess-dark-mode boolean preference", () => {
    localStorage.setItem("chess-dark-mode", "false");
    const { result } = renderHook(() => useDarkMode());
    expect(result.current.themeMode).toBe("light");
    expect(result.current.isDarkMode).toBe(false);
  });

  it("applies and persists visual design themes with board palette CSS vars", () => {
    const { result } = renderHook(() => useDarkMode());
    expect(result.current.designTheme).toBe("default");
    expect(document.documentElement.getAttribute("data-design-theme")).toBeNull();

    act(() => result.current.setDesignTheme("walnut-atelier"));
    expect(result.current.designTheme).toBe("walnut-atelier");
    expect(result.current.activeDesignTheme.id).toBe("walnut-atelier");
    expect(document.documentElement.getAttribute("data-design-theme")).toBe(
      "walnut-atelier",
    );
    expect(localStorage.getItem(DESIGN_THEME_STORAGE_KEY)).toBe("walnut-atelier");
    expect(document.documentElement.style.getPropertyValue("--board-dark")).toBe(
      "#9A6B46",
    );

    // Invalid id falls back to default
    act(() => result.current.setDesignTheme("non-existent-theme"));
    expect(result.current.designTheme).toBe("default");
    expect(document.documentElement.getAttribute("data-design-theme")).toBeNull();
    expect(localStorage.getItem(DESIGN_THEME_STORAGE_KEY)).toBeNull();
  });
});
