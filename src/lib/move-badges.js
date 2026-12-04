/**
 * Chess.com / Lichess-style move quality badges rendered on the destination
 * square of a move and next to moves in the move-history sidebar.
 */

export const MOVE_BADGE_MAP = Object.freeze({
  Brilliant: Object.freeze({
    quality: "Brilliant",
    symbol: "!!",
    bg: "#1baca6",
    text: "#ffffff",
    border: "rgba(255, 255, 255, 0.85)",
  }),
  Best: Object.freeze({
    quality: "Best",
    symbol: "★",
    bg: "#81b64c",
    text: "#ffffff",
    border: "rgba(255, 255, 255, 0.85)",
  }),
  Excellent: Object.freeze({
    quality: "Excellent",
    symbol: "!",
    bg: "#96bc4b",
    text: "#ffffff",
    border: "rgba(255, 255, 255, 0.85)",
  }),
  Good: Object.freeze({
    quality: "Good",
    symbol: "✓",
    bg: "#5c9e31",
    text: "#ffffff",
    border: "rgba(255, 255, 255, 0.85)",
  }),
  Inaccuracy: Object.freeze({
    quality: "Inaccuracy",
    symbol: "?!",
    bg: "#f7c631",
    text: "#1c1917",
    border: "rgba(255, 255, 255, 0.9)",
  }),
  Mistake: Object.freeze({
    quality: "Mistake",
    symbol: "?",
    bg: "#e6912c",
    text: "#ffffff",
    border: "rgba(255, 255, 255, 0.85)",
  }),
  Blunder: Object.freeze({
    quality: "Blunder",
    symbol: "??",
    bg: "#ca3431",
    text: "#ffffff",
    border: "rgba(255, 255, 255, 0.85)",
  }),
});

const SQUARE_PATTERN = /^[a-h][1-8]$/;

/**
 * Look up badge metadata for a quality label (case-insensitive).
 */
export const getMoveBadgeInfo = (quality) => {
  if (typeof quality !== "string" || !quality.trim()) return null;
  if (MOVE_BADGE_MAP[quality]) return MOVE_BADGE_MAP[quality];
  const normalized = quality.trim().toLowerCase();
  const matchKey = Object.keys(MOVE_BADGE_MAP).find(
    (k) => k.toLowerCase() === normalized,
  );
  return matchKey ? MOVE_BADGE_MAP[matchKey] : null;
};

/**
 * Build a map `{ [moveIndex]: qualityLabel }` for all analysed moves in
 * `moveHistory`, combining post-game `gameReport` (all moves) and live
 * `my-move-analysis` chat cards (player moves matched by `postFen`).
 */
export const buildMoveQualityMap = ({
  moveHistory = [],
  messages = [],
  gameReport = null,
} = {}) => {
  const map = {};
  if (!Array.isArray(moveHistory) || moveHistory.length === 0) return map;

  // 1. Post-game full report covers both White and Black moves by index.
  const summary = Array.isArray(gameReport?.moveSummary)
    ? gameReport.moveSummary
    : [];
  for (const [index, entry] of summary.entries()) {
    if (index < moveHistory.length && getMoveBadgeInfo(entry?.quality)) {
      map[index] = entry.quality;
    }
  }

  // 2. Live engine cards (`my-move-analysis`) match moveHistory by postFen.
  if (Array.isArray(messages) && messages.length > 0) {
    const indexByFen = new Map();
    for (const [index, move] of moveHistory.entries()) {
      if (move?.fen) indexByFen.set(move.fen, index);
    }
    for (const msg of messages) {
      if (msg?.type !== "my-move-analysis" || typeof msg.content !== "object") {
        continue;
      }
      const card = msg.content;
      if (!getMoveBadgeInfo(card?.quality)) continue;
      let matchedIndex =
        card.postFen && indexByFen.has(card.postFen)
          ? indexByFen.get(card.postFen)
          : -1;
      // Fallback: match by first 4 FEN fields + SAN in case clocks differed
      if (matchedIndex === -1 && card.postFen) {
        const prefix = card.postFen.split(/\s+/).slice(0, 4).join(" ");
        matchedIndex = moveHistory.findIndex(
          (m) =>
            m?.fen &&
            m.fen.split(/\s+/).slice(0, 4).join(" ") === prefix &&
            (!card.moveSan || m.san === card.moveSan),
        );
      }
      if (matchedIndex >= 0) {
        map[matchedIndex] = card.quality;
      }
    }
  }

  return map;
};

/**
 * Determine which single badge (if any) should be drawn on the board right now.
 *
 * - Hidden during variation preview or training lessons.
 * - During move-history review (`viewIndex !== null`), shows the badge for the
 *   exact reviewed move.
 * - In live play, shows the badge for the latest move if rated; if the opponent
 *   just replied and wasn't rated, keeps the player's immediately preceding move
 *   badge visible as long as the opponent didn't capture onto that same square.
 */
export const selectBoardMoveBadge = ({
  moveHistory = [],
  viewIndex = null,
  moveQualities = {},
  fallbackQuality = null,
  isPreviewMode = false,
  isTrainingActive = false,
} = {}) => {
  if (isPreviewMode || isTrainingActive) return null;
  if (!Array.isArray(moveHistory) || moveHistory.length === 0) return null;

  if (viewIndex !== null) {
    if (viewIndex < 0 || viewIndex >= moveHistory.length) return null;
    const move = moveHistory[viewIndex];
    const badge = getMoveBadgeInfo(moveQualities[viewIndex]);
    if (!badge || !SQUARE_PATTERN.test(move?.to || "")) return null;
    return { ...badge, square: move.to, moveIndex: viewIndex, san: move.san };
  }

  const lastIndex = moveHistory.length - 1;
  const lastMove = moveHistory[lastIndex];
  const lastBadge = getMoveBadgeInfo(
    moveQualities[lastIndex] ?? fallbackQuality,
  );
  if (lastBadge && SQUARE_PATTERN.test(lastMove?.to || "")) {
    return {
      ...lastBadge,
      square: lastMove.to,
      moveIndex: lastIndex,
      san: lastMove.san,
    };
  }

  // Opponent just replied: keep the player's previous move badge visible
  // unless the opponent captured directly on that square.
  const prevIndex = lastIndex - 1;
  if (prevIndex >= 0) {
    const prevMove = moveHistory[prevIndex];
    const prevBadge = getMoveBadgeInfo(moveQualities[prevIndex]);
    if (
      prevBadge &&
      SQUARE_PATTERN.test(prevMove?.to || "") &&
      prevMove.to !== lastMove?.to
    ) {
      return {
        ...prevBadge,
        square: prevMove.to,
        moveIndex: prevIndex,
        san: prevMove.san,
      };
    }
  }

  return null;
};

/**
 * Compute pixel coordinates for a circular move-quality badge placed on the
 * top-right corner of `square`, clamped safely inside the board bounds.
 */
export const getSquareBadgePosition = (
  square,
  orientation = "white",
  boardWidth = 400,
) => {
  if (!SQUARE_PATTERN.test(square || "") || !Number.isFinite(boardWidth) || boardWidth <= 0) {
    return null;
  }
  const fileIndex = square.charCodeAt(0) - 97; // a=0 .. h=7
  const rankIndex = Number(square[1]) - 1; // 1=0 .. 8=7
  const col = orientation === "black" ? 7 - fileIndex : fileIndex;
  const row = orientation === "black" ? rankIndex : 7 - rankIndex;

  const squareSize = boardWidth / 8;
  const size = Math.round(Math.max(18, Math.min(28, squareSize * 0.36)));
  const fontSize = Math.round(Math.max(10, Math.min(14, size * 0.54)));

  const rawLeft = (col + 1) * squareSize - size * 0.68;
  const rawTop = row * squareSize - size * 0.32;
  const padding = 2;

  return {
    left: Math.round(Math.min(Math.max(rawLeft, padding), boardWidth - size - padding)),
    top: Math.round(Math.min(Math.max(rawTop, padding), boardWidth - size - padding)),
    size,
    fontSize,
  };
};
