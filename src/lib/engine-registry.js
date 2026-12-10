/**
 * Catalog of all supported browser chess engines across two roles:
 *   - `analysis`: Eval Bar, Live Analysis, Best Move, EVO Game Review, AI Coach grounding
 *   - `play`:     Opponent move generation in games & sparring
 */

export const ENGINE_CATALOG = Object.freeze([
  {
    id: "stockfish-lite",
    roles: ["analysis", "play"],
    builtin: true,
    sizeLabel: "1.8 MB",
    eloLabel: "~3350 ELO",
    nameKey: "engine.catalog.sfLite.name",
    taglineKey: "engine.catalog.sfLite.tagline",
    descKey: "engine.catalog.sfLite.desc",
  },
  {
    id: "stockfish-full",
    roles: ["analysis", "play"],
    builtin: false,
    sizeLabel: "95 MB",
    eloLabel: "~3600+ ELO",
    nameKey: "engine.catalog.sfFull.name",
    taglineKey: "engine.catalog.sfFull.tagline",
    descKey: "engine.catalog.sfFull.desc",
  },
  {
    id: "lozza",
    roles: ["analysis", "play"],
    builtin: true,
    sizeLabel: "0.7 MB",
    eloLabel: "~2400 ELO",
    nameKey: "engine.catalog.lozza.name",
    taglineKey: "engine.catalog.lozza.tagline",
    descKey: "engine.catalog.lozza.desc",
  },
  {
    id: "maia3",
    roles: ["play"],
    builtin: false,
    sizeLabel: "22 MB",
    eloLabel: "600–2600 ELO",
    nameKey: "engine.catalog.maia3.name",
    taglineKey: "engine.catalog.maia3.tagline",
    descKey: "engine.catalog.maia3.desc",
  },
  {
    id: "minimax",
    roles: ["play"],
    builtin: true,
    sizeLabel: "5 KB",
    eloLabel: "~1400 ELO",
    nameKey: "engine.catalog.minimax.name",
    taglineKey: "engine.catalog.minimax.tagline",
    descKey: "engine.catalog.minimax.desc",
  },
]);

const ENGINE_MAP = new Map(ENGINE_CATALOG.map((item) => [item.id, item]));

export const ANALYSIS_ENGINES = Object.freeze(
  ENGINE_CATALOG.filter((e) => e.roles.includes("analysis")),
);

export const PLAY_ENGINES = Object.freeze(
  ENGINE_CATALOG.filter((e) => e.roles.includes("play")),
);

export const ANALYSIS_ENGINE_IDS = Object.freeze(
  ANALYSIS_ENGINES.map((e) => e.id),
);

export const PLAY_ENGINE_IDS = Object.freeze(PLAY_ENGINES.map((e) => e.id));

export const isValidAnalysisEngine = (id) => ANALYSIS_ENGINE_IDS.includes(id);

export const isValidPlayEngine = (id) => PLAY_ENGINE_IDS.includes(id);

export const getEngineMeta = (id) =>
  ENGINE_MAP.get(id) || ENGINE_CATALOG[0];
