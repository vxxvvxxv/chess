/**
 * Registry of all 10 visual design themes (Default + 9 researched alternatives).
 * Every theme supports Light, Dark, and System color schemes via CSS tokens
 * under `html[data-design-theme="<id>"]` and provides a harmonized board palette.
 */

export const DESIGN_THEME_STORAGE_KEY = "chess-design-theme";
export const DEFAULT_DESIGN_THEME = "default";

export const DESIGN_THEME_GROUPS = Object.freeze([
  { id: "classic", labelKey: "theme.groupClassic" },
  { id: "minimal", labelKey: "theme.groupMinimal" },
  { id: "coaching", labelKey: "theme.groupCoaching" },
]);

export const DESIGN_THEMES = Object.freeze([
  {
    id: "default",
    code: "0",
    group: "classic",
    labelKey: "theme.preset.default",
    descKey: "theme.preset.defaultDesc",
    swatches: ["#FAFAFA", "#2D7A47", "#779952", "#171717"],
    board: { lightSquare: "#edeed1", darkSquare: "#779952" },
  },
  {
    id: "walnut-atelier",
    code: "1A",
    group: "classic",
    labelKey: "theme.preset.walnutAtelier",
    descKey: "theme.preset.walnutAtelierDesc",
    swatches: ["#F6F1E7", "#1F6E43", "#9A6B46", "#15120F"],
    board: { lightSquare: "#EAD9BE", darkSquare: "#9A6B46" },
  },
  {
    id: "swiss-forest",
    code: "1B",
    group: "classic",
    labelKey: "theme.preset.swissForest",
    descKey: "theme.preset.swissForestDesc",
    swatches: ["#F4F6F5", "#14532D", "#6F9556", "#101412"],
    board: { lightSquare: "#EEEED2", darkSquare: "#6F9556" },
  },
  {
    id: "gm-broadcast",
    code: "1C",
    group: "classic",
    labelKey: "theme.preset.gmBroadcast",
    descKey: "theme.preset.gmBroadcastDesc",
    swatches: ["#EFF3F8", "#1D4ED8", "#5E7C9E", "#0A0F1A"],
    board: { lightSquare: "#E6ECF2", darkSquare: "#5E7C9E" },
  },
  {
    id: "linear-precision",
    code: "2A",
    group: "minimal",
    labelKey: "theme.preset.linearPrecision",
    descKey: "theme.preset.linearPrecisionDesc",
    swatches: ["#FAFAFB", "#4F46E5", "#64748B", "#0B0C0F"],
    board: { lightSquare: "#ECEEF2", darkSquare: "#64748B" },
  },
  {
    id: "apple-porcelain",
    code: "2B",
    group: "minimal",
    labelKey: "theme.preset.applePorcelain",
    descKey: "theme.preset.applePorcelainDesc",
    swatches: ["#F3F6F8", "#0F766E", "#6B8F8A", "#0F1419"],
    board: { lightSquare: "#EEF3F4", darkSquare: "#6B8F8A" },
  },
  {
    id: "calm-paper",
    code: "2C",
    group: "minimal",
    labelKey: "theme.preset.calmPaper",
    descKey: "theme.preset.calmPaperDesc",
    swatches: ["#F7F6F3", "#355C4B", "#8E9B84", "#191919"],
    board: { lightSquare: "#EDE8DC", darkSquare: "#8E9B84" },
  },
  {
    id: "nordic-bento",
    code: "3A",
    group: "coaching",
    labelKey: "theme.preset.nordicBento",
    descKey: "theme.preset.nordicBentoDesc",
    swatches: ["#F3F6FA", "#0B6684", "#5C7C99", "#0B121C"],
    board: { lightSquare: "#E8EFF5", darkSquare: "#5C7C99" },
  },
  {
    id: "tactile-academy",
    code: "3B",
    group: "coaching",
    labelKey: "theme.preset.tactileAcademy",
    descKey: "theme.preset.tactileAcademyDesc",
    swatches: ["#F7F6F0", "#2E7D32", "#6E9B5E", "#121622"],
    board: { lightSquare: "#F0EBD8", darkSquare: "#6E9B5E" },
  },
  {
    id: "neo-bauhaus",
    code: "3C",
    group: "coaching",
    labelKey: "theme.preset.neoBauhaus",
    descKey: "theme.preset.neoBauhausDesc",
    swatches: ["#F4F2EC", "#B91C1C", "#525C6C", "#0D0F13"],
    board: { lightSquare: "#F2EFE6", darkSquare: "#525C6C" },
  },
]);

const THEME_MAP = new Map(DESIGN_THEMES.map((item) => [item.id, item]));

export const isValidDesignTheme = (id) =>
  typeof id === "string" && THEME_MAP.has(id);

export const normalizeDesignTheme = (id) =>
  isValidDesignTheme(id) ? id : DEFAULT_DESIGN_THEME;

export const getDesignTheme = (id) =>
  THEME_MAP.get(normalizeDesignTheme(id)) || DESIGN_THEMES[0];
