import { describe, expect, it } from "vitest";

import {
  DEFAULT_DESIGN_THEME,
  DESIGN_THEMES,
  getDesignTheme,
  isValidDesignTheme,
  normalizeDesignTheme,
} from "./design-themes";
import { TRANSLATIONS } from "./i18n";

describe("design-themes registry", () => {
  it("contains default plus all 9 design alternative themes with unique ids", () => {
    expect(DESIGN_THEMES).toHaveLength(10);
    const ids = new Set(DESIGN_THEMES.map((t) => t.id));
    expect(ids.size).toBe(10);
    expect(ids.has("default")).toBe(true);
    expect(ids.has("walnut-atelier")).toBe(true);
    expect(ids.has("swiss-forest")).toBe(true);
    expect(ids.has("gm-broadcast")).toBe(true);
    expect(ids.has("linear-precision")).toBe(true);
    expect(ids.has("apple-porcelain")).toBe(true);
    expect(ids.has("calm-paper")).toBe(true);
    expect(ids.has("nordic-bento")).toBe(true);
    expect(ids.has("tactile-academy")).toBe(true);
    expect(ids.has("neo-bauhaus")).toBe(true);
  });

  it("provides valid board square hex colors and i18n keys for every theme", () => {
    for (const theme of DESIGN_THEMES) {
      expect(theme.board.lightSquare).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(theme.board.darkSquare).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(theme.swatches).toHaveLength(4);
      expect(TRANSLATIONS.ru[theme.labelKey]).toBeTruthy();
      expect(TRANSLATIONS.en[theme.labelKey]).toBeTruthy();
      expect(TRANSLATIONS.ru[theme.descKey]).toBeTruthy();
      expect(TRANSLATIONS.en[theme.descKey]).toBeTruthy();
    }
  });

  it("normalizes unknown theme ids back to default", () => {
    expect(isValidDesignTheme("walnut-atelier")).toBe(true);
    expect(isValidDesignTheme("non-existent")).toBe(false);
    expect(normalizeDesignTheme("non-existent")).toBe(DEFAULT_DESIGN_THEME);
    expect(getDesignTheme("nordic-bento").board.darkSquare).toBe("#5C7C99");
  });
});
