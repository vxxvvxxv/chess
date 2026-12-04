import { Chess } from "chess.js";

/**
 * Chess.com / Lichess-style move quality badges rendered on the destination
 * square of a move and next to moves in the move-history sidebar.
 */

const PIECE_VALUES = Object.freeze({
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
});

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

const listSquares = () => {
  const squares = [];
  for (let r = 1; r <= 8; r++) {
    for (let f = 0; f < 8; f++) {
      squares.push(`${String.fromCharCode(97 + f)}${r}`);
    }
  }
  return squares;
};
const ALL_SQUARES = listSquares();

/**
 * Find valuable (>= 3 pts) pieces of `side` that `opponent` attacks profitably
 * (either undefended or attacked by a lower-value piece).
 */
const findProfitablyAttackedSquares = (game, side) => {
  const opponent = side === "w" ? "b" : "w";
  const result = new Set();
  for (const sq of ALL_SQUARES) {
    const piece = game.get(sq);
    if (!piece || piece.color !== side || piece.type === "p" || piece.type === "k") {
      continue;
    }
    const pieceVal = PIECE_VALUES[piece.type] || 0;
    const attackers = game.attackers(sq, opponent);
    if (attackers.length === 0) continue;
    const defenders = game.attackers(sq, side);
    const minAttackerVal = Math.min(
      ...attackers.map((aSq) => PIECE_VALUES[game.get(aSq)?.type] || 100),
    );
    if (defenders.length === 0 || minAttackerVal < pieceVal) {
      result.add(sq);
    }
  }
  return result;
};

/**
 * Determine whether a top-engine move (`cpLost <= 15` or forced winning mate)
 * genuinely qualifies as Brilliant (`!!`) — reserved for real piece sacrifices,
 * deep forced mates (2–6 moves), or high-impact tactical forks — so ordinary
 * accurate moves receive `Best` (`★`) instead.
 */
export const isBrilliantMove = ({
  preFen,
  moveSan,
  cpLost = null,
  scoreBefore = null,
  scoreAfter = null,
  isWinningMate = false,
  mateIn = null,
} = {}) => {
  if (typeof preFen !== "string" || typeof moveSan !== "string") return false;

  // Never award !! on opening moves 1–3.
  const fullMoveNumber = Number(preFen.trim().split(/\s+/)[5]) || 1;
  if (fullMoveNumber < 4) return false;

  // Must be engine-accurate.
  const isTopAccuracy = (cpLost !== null && cpLost <= 15) || isWinningMate;
  if (!isTopAccuracy) return false;

  // Player must not be losing after the move, and not trivially up a queen already.
  if (!isWinningMate && scoreAfter !== null && scoreAfter < -50) return false;
  if (!isWinningMate && scoreBefore !== null && scoreBefore >= 800) return false;

  let preGame;
  let postGame;
  let move;
  try {
    preGame = new Chess(preFen);
    postGame = new Chess(preFen);
    move = postGame.move(moveSan);
  } catch {
    return false;
  }
  if (!move) return false;

  const moverColor = move.color;
  const opponentColor = moverColor === "w" ? "b" : "w";
  const movedPieceValue = PIECE_VALUES[move.piece] || 0;
  const capturedValue = move.captured ? PIECE_VALUES[move.captured] || 0 : 0;

  // 1. Direct piece sacrifice: N/B/R/Q moves to a square where opponent can
  //    legally capture it for a net material gain (undefended or by lesser piece),
  //    without simply trading for equal/higher material.
  if (movedPieceValue >= 3 && capturedValue < movedPieceValue) {
    const legalCapturesOnTo = postGame
      .moves({ verbose: true })
      .filter((m) => m.to === move.to);

    if (legalCapturesOnTo.length > 0) {
      const defenders = postGame.attackers(move.to, moverColor);
      const minAttackerVal = Math.min(
        ...legalCapturesOnTo.map((m) => PIECE_VALUES[m.piece] || 100),
      );
      if (defenders.length === 0 || minAttackerVal < movedPieceValue) {
        return true;
      }
    }
  }

  // 2. Quiet / counter-attack sacrifice: leaves another valuable piece newly
  //    en prise (not already hanging before the move) while keeping an advantage.
  if (isWinningMate || (scoreAfter !== null && scoreAfter >= 50)) {
    const beforeAttacked = findProfitablyAttackedSquares(preGame, moverColor);
    const afterAttacked = findProfitablyAttackedSquares(postGame, moverColor);
    for (const sq of afterAttacked) {
      if (sq === move.to) continue;
      if (!beforeAttacked.has(sq)) {
        const legalTake = postGame
          .moves({ verbose: true })
          .some((m) => m.to === sq);
        if (legalTake) return true;
      }
    }
  }

  // 3. Deep forced mate (2–6 moves, excluding trivial mate-in-1).
  if (
    isWinningMate &&
    Number.isFinite(mateIn) &&
    mateIn >= 2 &&
    mateIn <= 6
  ) {
    return true;
  }

  // 4. High-impact tactical fork (e.g. Royal fork, King+Rook, Queen+Rook/Minor)
  //    with decisive evaluation.
  if (
    (cpLost !== null && cpLost <= 10) &&
    scoreAfter !== null &&
    scoreAfter >= 200
  ) {
    const forkedTargets = [];
    for (const sq of ALL_SQUARES) {
      const target = postGame.get(sq);
      if (!target || target.color !== opponentColor || target.type === "p") {
        continue;
      }
      if (postGame.attackers(sq, moverColor).includes(move.to)) {
        forkedTargets.push(PIECE_VALUES[target.type] || 0);
      }
    }
    const totalTargetVal = forkedTargets.reduce((sum, v) => sum + v, 0);
    if (forkedTargets.length >= 2 && totalTargetVal >= 8) {
      return true;
    }
  }

  return false;
};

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
 * Extract a badge for an evaluated exploratory move ("Свой вариант" played
 * while browsing move history), or null if not yet evaluated.
 */
export const selectExploreMoveBadge = (variationPreview) => {
  if (!variationPreview || variationPreview.kind !== "explore") return null;
  const step = variationPreview.step;
  if (!Number.isFinite(step) || step <= 0) return null;
  const pos = variationPreview.positions?.[step - 1];
  if (!pos?.evalInfo?.quality || !SQUARE_PATTERN.test(pos.to || "")) {
    return null;
  }
  const badge = getMoveBadgeInfo(pos.evalInfo.quality);
  if (!badge) return null;
  return {
    ...badge,
    square: pos.to,
    san: pos.san,
    evalInfo: pos.evalInfo,
  };
};

/**
 * Determine which single badge (if any) should be drawn on the board right now.
 *
 * - During variation preview: shows the badge only for evaluated "explore"
 *   moves (played by the user from move history); hidden for engine/AI lines.
 * - Hidden during training lessons.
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
  variationPreview = null,
  isTrainingActive = false,
} = {}) => {
  if (isTrainingActive) return null;
  if (isPreviewMode || variationPreview) {
    return selectExploreMoveBadge(variationPreview);
  }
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
  const size = Math.round(Math.max(22, Math.min(34, squareSize * 0.42)));
  const fontSize = Math.round(Math.max(13, Math.min(20, size * 0.64)));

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
