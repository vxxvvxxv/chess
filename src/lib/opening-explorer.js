/**
 * Lichess Opening Explorer API client (0 AI tokens, free & open REST API).
 *
 * Supports two databases:
 *  - "masters"  (https://explorer.lichess.ovh/masters) — OTB master games (2200+)
 *  - "lichess"  (https://explorer.lichess.ovh/lichess) — Lichess rapid/classical/blitz games (1600–2200)
 *
 * Responses are cached in memory by normalized transposition key (first 4 FEN
 * fields) so stepping back and forth through a variation is instant.
 */

import { getLichessToken } from "./settings.js";

export const EXPLORER_SOURCES = Object.freeze({
  MASTERS: "masters",
  LICHESS: "lichess",
});

const MASTERS_ENDPOINT = "https://explorer.lichess.ovh/masters";
const LICHESS_ENDPOINT = "https://explorer.lichess.ovh/lichess";
const MAX_CACHE_ENTRIES = 200;
const LICHESS_GAME_ID_PATTERN = /^[A-Za-z0-9_-]{6,16}$/;

const sanitizeInlineText = (value, maxLength = 120) =>
  String(value || "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);

const _cache = new Map();

/**
 * First 4 fields of a FEN (piece placement, active color, castling, en passant)
 * identify a position independently of move clocks, matching Lichess transpositions.
 */
export const getExplorerCacheKey = (fen, source = EXPLORER_SOURCES.MASTERS) => {
  if (typeof fen !== "string" || !fen.trim()) return "";
  const positionPart = fen.trim().split(/\s+/).slice(0, 4).join(" ");
  return `${source}|${positionPart}`;
};

/**
 * Build the Lichess Opening Explorer request URL.
 */
export const buildExplorerUrl = (
  fen,
  source = EXPLORER_SOURCES.MASTERS,
  { moves = 6, topGames = 3 } = {},
) => {
  const params = new URLSearchParams({
    fen: String(fen || "").trim(),
    moves: String(moves),
    topGames: String(topGames),
  });
  if (source === EXPLORER_SOURCES.LICHESS) {
    params.set("speeds", "rapid,classical,blitz");
    params.set("ratings", "1600,1800,2000,2200");
    params.set("recentGames", String(topGames));
    return `${LICHESS_ENDPOINT}?${params.toString()}`;
  }
  return `${MASTERS_ENDPOINT}?${params.toString()}`;
};

/**
 * Round white / draw / black percentages so they sum cleanly to 100.
 */
export const computeOutcomePercentages = (white, draws, black) => {
  const w = Math.max(0, Number(white) || 0);
  const d = Math.max(0, Number(draws) || 0);
  const b = Math.max(0, Number(black) || 0);
  const total = w + d + b;
  if (total === 0) {
    return { total: 0, whitePct: 0, drawPct: 0, blackPct: 0 };
  }
  const whitePct = Math.min(100, Math.round((w / total) * 100));
  const blackPct = Math.min(100 - whitePct, Math.round((b / total) * 100));
  const drawPct = Math.max(0, 100 - whitePct - blackPct);
  return { total, whitePct, drawPct, blackPct };
};

/**
 * Format compact game counts ("85", "1.4k", "2.3M").
 */
export const formatCompactCount = (count) => {
  const n = Math.max(0, Number(count) || 0);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
};

/**
 * Normalize raw Lichess Explorer JSON into a compact, UI-ready structure.
 */
export const normalizeExplorerResponse = (
  raw,
  source = EXPLORER_SOURCES.MASTERS,
) => {
  if (!raw || typeof raw !== "object") {
    return {
      source,
      totalGames: 0,
      opening: null,
      moves: [],
      topGames: [],
    };
  }

  const rootStats = computeOutcomePercentages(raw.white, raw.draws, raw.black);
  const opening =
    raw.opening && (raw.opening.name || raw.opening.eco)
      ? {
          eco: sanitizeInlineText(raw.opening.eco, 12),
          name: sanitizeInlineText(raw.opening.name, 120),
        }
      : null;

  const moves = (Array.isArray(raw.moves) ? raw.moves : [])
    .filter((m) => m && typeof m.san === "string" && m.san.trim())
    .map((m) => {
      const stats = computeOutcomePercentages(m.white, m.draws, m.black);
      const sharePct =
        rootStats.total > 0
          ? Math.round((stats.total / rootStats.total) * 100)
          : 0;
      return {
        uci: String(m.uci || ""),
        san: m.san.trim(),
        white: Number(m.white) || 0,
        draws: Number(m.draws) || 0,
        black: Number(m.black) || 0,
        total: stats.total,
        sharePct,
        whitePct: stats.whitePct,
        drawPct: stats.drawPct,
        blackPct: stats.blackPct,
        averageRating: Number.isFinite(m.averageRating)
          ? Math.round(m.averageRating)
          : null,
      };
    });

  const rawGames =
    Array.isArray(raw.topGames) && raw.topGames.length > 0
      ? raw.topGames
      : Array.isArray(raw.recentGames)
        ? raw.recentGames
        : [];

  const topGames = rawGames
    .filter(
      (g) =>
        g &&
        typeof g.id === "string" &&
        LICHESS_GAME_ID_PATTERN.test(g.id.trim()),
    )
    .slice(0, 3)
    .map((g) => {
      const id = g.id.trim();
      return {
        id,
        whiteName: sanitizeInlineText(g.white?.name, 60) || "?",
        whiteRating: Number.isFinite(g.white?.rating) ? g.white.rating : null,
        blackName: sanitizeInlineText(g.black?.name, 60) || "?",
        blackRating: Number.isFinite(g.black?.rating) ? g.black.rating : null,
        year: g.year ?? null,
        winner: g.winner || "draw",
        url: `https://lichess.org/${encodeURIComponent(id)}`,
      };
    });

  return {
    source,
    totalGames: rootStats.total,
    opening,
    moves,
    topGames,
  };
};

const writeCache = (key, value) => {
  if (!key) return;
  if (_cache.has(key)) _cache.delete(key);
  _cache.set(key, value);
  if (_cache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = _cache.keys().next().value;
    _cache.delete(oldestKey);
  }
};

export const getCachedOpeningExplorer = (
  fen,
  source = EXPLORER_SOURCES.MASTERS,
) => {
  const key = getExplorerCacheKey(fen, source);
  return key ? (_cache.get(key) ?? null) : null;
};

export const clearOpeningExplorerCache = () => {
  _cache.clear();
};

/**
 * Fetch opening statistics & top games from Lichess Opening Explorer.
 * Throws an Error with `.code` ("auth_required" | "rate_limited" | "http_error" | "network" | "aborted").
 */
export const fetchOpeningExplorer = async (
  fen,
  {
    source = EXPLORER_SOURCES.MASTERS,
    moves = 6,
    topGames = 3,
    signal,
    fetchImpl = fetch,
    timeoutMs = 6000,
    token = getLichessToken(),
  } = {},
) => {
  const key = getExplorerCacheKey(fen, source);
  if (!key) {
    return normalizeExplorerResponse(null, source);
  }

  const cached = _cache.get(key);
  if (cached) return cached;

  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      const error = new Error("Aborted");
      error.code = "aborted";
      throw error;
    }
    signal.addEventListener("abort", onParentAbort, { once: true });
  }
  const timerId =
    timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const url = buildExplorerUrl(fen, source, { moves, topGames });
    const cleanToken = String(token || "").trim();
    const headers = { Accept: "application/json" };
    if (cleanToken) {
      headers.Authorization = `Bearer ${cleanToken}`;
    }
    const response = await fetchImpl(url, {
      method: "GET",
      headers,
      signal: controller.signal,
    });

    if (response.status === 401 || response.status === 403) {
      const error = new Error("Lichess Explorer requires a personal API token");
      error.code = "auth_required";
      error.status = response.status;
      throw error;
    }
    if (response.status === 429) {
      const error = new Error("Lichess Explorer rate limit reached");
      error.code = "rate_limited";
      throw error;
    }
    if (!response.ok) {
      const error = new Error(`Lichess Explorer HTTP ${response.status}`);
      error.code = "http_error";
      error.status = response.status;
      throw error;
    }

    const raw = await response.json();
    const normalized = normalizeExplorerResponse(raw, source);
    writeCache(key, normalized);
    return normalized;
  } catch (error) {
    if (error?.name === "AbortError") {
      const abortError = new Error("Explorer request aborted");
      abortError.code = signal?.aborted ? "aborted" : "network";
      throw abortError;
    }
    if (!error?.code) {
      error.code = "network";
    }
    throw error;
  } finally {
    if (timerId) clearTimeout(timerId);
    if (signal) signal.removeEventListener("abort", onParentAbort);
  }
};

/**
 * Format compact Lichess Masters statistics for inclusion in an AI prompt.
 * Returns empty string if no data or zero games in database.
 */
export const formatExplorerContextForAi = (data, language = "ru") => {
  if (!data || data.totalGames <= 0) return "";
  const isRu = language === "ru";
  const parts = [];

  if (data.opening?.name) {
    const label = data.opening.eco
      ? `${data.opening.eco} ${data.opening.name}`
      : data.opening.name;
    parts.push(
      isRu
        ? `Дебют по базе Lichess Masters: ${label} (${data.totalGames} партий).`
        : `Opening (Lichess Masters): ${label} (${data.totalGames} games).`,
    );
  }

  if (data.moves?.length > 0) {
    const topMoves = data.moves
      .slice(0, 4)
      .map((m) =>
        isRu
          ? `${m.san} (${m.total} партий: +${m.whitePct}% / =${m.drawPct}% / −${m.blackPct}%)`
          : `${m.san} (${m.total} games: W ${m.whitePct}% / D ${m.drawPct}% / B ${m.blackPct}%)`,
      )
      .join(", ");
    parts.push(
      isRu
        ? `Популярные продолжения мастеров здесь: ${topMoves}.`
        : `Popular master continuations here: ${topMoves}.`,
    );
  }

  return parts.join("\n");
};
