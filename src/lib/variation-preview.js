import { Chess } from "chess.js";

import { formatMoveWithNumber } from "@/lib/move-notation";

/**
 * Variation preview helpers.
 *
 * A variation preview shows an engine line (e.g. "better was" or the
 * opponent's punishment line) on the board without touching the real game.
 * Everything here is pure so it can be unit-tested and so the real
 * `gameRef` in App is never mutated.
 */

/** Arrow colours used for the last move of a previewed line. */
export const PREVIEW_ARROW_COLORS = {
  best: "#22c55e",
  punishment: "#ef4444",
  ai: "#3b82f6",
  explore: "#f59e0b",
  threat: "#eab308",
  engine: "#06b6d4",
};

/**
 * Clamp a step to [0, total].
 */
export const clampStep = (step, total) => {
  const n = Number.isFinite(step) ? Math.trunc(step) : total;
  return Math.min(Math.max(n, 0), total);
};

/**
 * Replay a list of SAN moves from a starting FEN.
 * Never throws: stops at the first move that cannot be applied and returns
 * everything applied so far.
 * @param {string}   startFen  FEN to start from
 * @param {string[]} sanMoves  SAN moves to replay in order
 * @returns {{ startFen: string|null, positions: {san:string, fen:string, from:string, to:string}[], failedAt: number|null }}
 *   `positions[i]` is the position after move i+1; `failedAt` is the index of
 *   the first move that could not be applied (or 0 when the start FEN is invalid).
 */
export const buildVariationPositions = (startFen, sanMoves) => {
  if (typeof startFen !== "string" || startFen.trim() === "") {
    return { startFen: null, positions: [], failedAt: 0 };
  }

  let game;
  try {
    game = new Chess(startFen);
  } catch {
    return { startFen: null, positions: [], failedAt: 0 };
  }

  const positions = [];
  const moves = Array.isArray(sanMoves) ? sanMoves : [];
  for (const [index, san] of moves.entries()) {
    let move = null;
    try {
      move = typeof san === "string" ? game.move(san) : null;
    } catch {
      move = null;
    }
    if (!move) {
      return { startFen, positions, failedAt: index };
    }
    positions.push({
      san: move.san,
      fen: game.fen(),
      from: move.from,
      to: move.to,
    });
  }

  return { startFen, positions, failedAt: null };
};

/**
 * Create a preview state object for one line of a move card.
 * @param {object}   options
 * @param {string}   options.cardKey   Identifier of the card the line belongs to
 * @param {"best"|"punishment"} options.kind  Which line of the card
 * @param {string}   options.startFen  FEN the line starts from
 * @param {string[]} options.moves     SAN moves of the line
 * @param {number}   options.step      Requested step (1 = after the first move)
 * @param {object}   options.base      Snapshot of the real game ({ fen, moveHistory, viewIndex, isLiveMode })
 * @returns {object|null} Preview state, or null when no move of the line applies
 */
export const createVariationPreview = ({
  cardKey,
  kind,
  startFen,
  moves,
  step,
  base,
  overlayArrows = null,
  overlaySquares = null,
  overlayStep = null,
}) => {
  const built = buildVariationPositions(startFen, moves);
  if (!built.startFen || built.positions.length === 0) return null;
  const clampedStep = clampStep(step, built.positions.length);
  return {
    cardKey,
    kind,
    startFen: built.startFen,
    positions: built.positions,
    failedAt: built.failedAt,
    step: clampedStep,
    base,
    // Step on which overlays apply (defaults to the line's last position when
    // omitted, keeping full backward compatibility with threat/speech overlays).
    overlayStep:
      overlayStep === null || overlayStep === undefined
        ? null
        : clampStep(overlayStep, built.positions.length),
    // Extra arrows (e.g. a pin's geometry or attack lines); dropped if some
    // move of the line could not be applied.
    overlayArrows:
      Array.isArray(overlayArrows) && built.failedAt === null
        ? overlayArrows
        : null,
    // Squares to outline on that position (e.g. the piece a link points to).
    overlaySquares:
      Array.isArray(overlaySquares) && built.failedAt === null
        ? overlaySquares
        : null,
  };
};

/**
 * Preview of a bare position (no moves yet), e.g. a position the AI coach
 * wants to demonstrate. Returns null for an invalid FEN.
 */
export const createPositionPreview = ({
  kind,
  startFen,
  base,
  cardKey = null,
  overlayArrows = null,
  overlaySquares = null,
}) => {
  const built = buildVariationPositions(startFen, []);
  if (!built.startFen) return null;
  return {
    cardKey,
    kind,
    startFen: built.startFen,
    positions: [],
    failedAt: null,
    step: 0,
    base,
    overlayArrows: Array.isArray(overlayArrows) ? overlayArrows : null,
    overlaySquares: Array.isArray(overlaySquares) ? overlaySquares : null,
  };
};

/**
 * Append one SAN move to the end of a preview's line and show it.
 * Returns the preview unchanged when the move is illegal there.
 */
export const appendMoveToPreview = (preview, san) => {
  if (!preview) return preview;
  const sans = [...preview.positions.map((p) => p.san), san];
  const built = buildVariationPositions(preview.startFen, sans);
  if (built.failedAt !== null) return preview;
  return {
    ...preview,
    positions: built.positions,
    step: built.positions.length,
  };
};

/**
 * Extend a preview from its current step with newly calculated SAN moves
 * (e.g. Stockfish "+4 plies" continuation). Any moves after the current step
 * are replaced by the new continuation, and `step` advances by 1 so the user
 * immediately sees the first new continuation move on the board.
 *
 * @param {object|null} preview
 * @param {string[]} continuationSans  SAN moves starting from the current step's FEN
 * @returns {{ preview: object|null, addedCount: number }}
 */
export const extendVariationPreview = (preview, continuationSans) => {
  if (
    !preview ||
    !Array.isArray(continuationSans) ||
    continuationSans.length === 0
  ) {
    return { preview, addedCount: 0 };
  }
  const frame = getVariationFrame(preview);
  if (!frame?.fen) return { preview, addedCount: 0 };
  const built = buildVariationPositions(frame.fen, continuationSans);
  if (!built.startFen || built.positions.length === 0) {
    return { preview, addedCount: 0 };
  }
  const prefix = preview.positions.slice(0, frame.step);
  return {
    preview: {
      ...preview,
      positions: [...prefix, ...built.positions],
      failedAt: null,
      step: frame.step + 1,
      overlayArrows: null,
      overlaySquares: null,
      overlayStep: null,
    },
    addedCount: built.positions.length,
  };
};

/**
 * Play a SAN move on a FEN. Returns { san, fen, from, to } or null when illegal.
 */
export const playSanMove = (fen, san) => {
  if (typeof fen !== "string" || typeof san !== "string" || !san.trim()) {
    return null;
  }
  try {
    const game = new Chess(fen);
    const move = game.move(san.trim());
    return move
      ? { san: move.san, fen: game.fen(), from: move.from, to: move.to }
      : null;
  } catch {
    return null;
  }
};

/**
 * Play a SAN move (e.g. clicked in the Lichess Opening Explorer) inside the
 * preview without mutating the real game: starts a new preview if none is
 * active, steps forward if it matches the next move, or branches otherwise.
 */
export const explorePreviewSanMove = (
  preview,
  san,
  { displayFen, base } = {},
) => {
  if (!preview) {
    const played = playSanMove(displayFen, san);
    if (!played) return null;
    return {
      cardKey: null,
      kind: "explore",
      startFen: displayFen,
      positions: [played],
      failedAt: null,
      step: 1,
      base,
    };
  }

  const frame = getVariationFrame(preview);
  const played = playSanMove(frame.fen, san);
  if (!played) return null;

  const next = preview.positions[frame.step];
  if (next && next.fen === played.fen) {
    return { ...preview, step: frame.step + 1 };
  }

  return {
    ...preview,
    cardKey: null,
    kind: "explore",
    positions: [...preview.positions.slice(0, frame.step), played],
    failedAt: null,
    step: frame.step + 1,
    overlayArrows: null,
    overlaySquares: null,
    overlayStep: null,
  };
};

/**
 * Play a board move ({ from, to }) on a FEN. A pawn reaching the last rank
 * promotes to a queen. Returns { san, fen } or null when illegal.
 */
export const playBoardMove = (fen, { from, to, promotion } = {}) => {
  try {
    const game = new Chess(fen);
    const piece = game.get(from);
    const lastRank = piece?.color === "w" ? "8" : "1";
    const autoPromotion =
      piece?.type === "p" && to?.[1] === lastRank ? "q" : undefined;
    const move = game.move({ from, to, promotion: promotion || autoPromotion });
    return move
      ? { san: move.san, fen: game.fen(), from: move.from, to: move.to }
      : null;
  } catch {
    return null;
  }
};

/**
 * Exploration: the user moves a piece while looking at an old position (move
 * history review) or at a previewed line. The real game is never touched —
 * the move goes into a preview line ("own line"), like analysis on lichess:
 *  - no preview yet → start a new line from the displayed position;
 *  - the move equals the next move of the previewed line → just step forward;
 *  - otherwise → branch: keep the line up to the current step, drop the rest,
 *    append the move.
 * @param {object|null} preview      Active preview (or null)
 * @param {{from:string,to:string,promotion?:string}} move
 * @param {object} options
 * @param {string} options.displayFen  Position on the board when no preview is active
 * @param {object} options.base        Snapshot of the real game for a new preview
 * @returns {object|null} New preview state, or null when the move is illegal
 */
export const explorePreviewMove = (
  preview,
  move,
  { displayFen, base } = {},
) => {
  if (!preview) {
    const played = playBoardMove(displayFen, move);
    if (!played) return null;
    return {
      cardKey: null,
      kind: "explore",
      startFen: displayFen,
      positions: [played],
      failedAt: null,
      step: 1,
      base,
    };
  }

  const frame = getVariationFrame(preview);
  const played = playBoardMove(frame.fen, move);
  if (!played) return null;

  const next = preview.positions[frame.step];
  if (next && next.fen === played.fen) {
    return { ...preview, step: frame.step + 1 };
  }

  return {
    ...preview,
    cardKey: null,
    kind: "explore",
    positions: [...preview.positions.slice(0, frame.step), played],
    failedAt: null,
    step: frame.step + 1,
    overlayArrows: null, // the explained position no longer matches
    overlaySquares: null,
  };
};

/**
 * Return a preview with its step moved by `delta` (clamped).
 */
export const stepVariationPreview = (preview, delta) => {
  if (!preview) return preview;
  const next = clampStep(preview.step + delta, preview.positions.length);
  return next === preview.step ? preview : { ...preview, step: next };
};

/**
 * Board data for the current step of a preview.
 * @returns {{ fen: string, lastMove: {from:string,to:string}|null, step: number, total: number, san: string|null }|null}
 */
export const getVariationFrame = (preview) => {
  if (!preview) return null;
  const total = preview.positions.length;
  const step = clampStep(preview.step, total);
  if (step === 0) {
    return { fen: preview.startFen, lastMove: null, step, total, san: null };
  }
  const position = preview.positions[step - 1];
  return {
    fen: position.fen,
    lastMove: { from: position.from, to: position.to },
    step,
    total,
    san: position.san,
  };
};

/**
 * The shown move with its real number, lichess style ("6... cxd5",
 * "7. Bd3"), or null at the line's starting position.
 */
export const getVariationMoveLabel = (preview) => {
  const frame = getVariationFrame(preview);
  if (!frame?.san) return null;
  const fenBefore =
    frame.step === 1
      ? preview.startFen
      : preview.positions[frame.step - 2]?.fen;
  return formatMoveWithNumber(fenBefore, frame.san);
};

/**
 * A preview is only shown while the real game is exactly as it was when the
 * preview started. Any new move, undo, new game, review navigation or leaving
 * live mode invalidates it, so the board falls back to the real game.
 */
export const isVariationPreviewCurrent = (preview, current) => {
  if (!preview?.base || !current) return false;
  return (
    preview.base.fen === current.fen &&
    preview.base.moveHistory === current.moveHistory &&
    preview.base.viewIndex === current.viewIndex &&
    preview.base.isLiveMode === current.isLiveMode
  );
};

/**
 * Arrow highlighting the last move shown by the preview.
 */
export const getVariationArrow = (preview) => {
  const frame = getVariationFrame(preview);
  if (!frame?.lastMove) return null;
  return {
    startSquare: frame.lastMove.from,
    endSquare: frame.lastMove.to,
    color: PREVIEW_ARROW_COLORS[preview.kind] || PREVIEW_ARROW_COLORS.best,
  };
};

/**
 * Programmatic arrows passed to the board's `arrows` prop.
 * These are owned by app state and are never erased by a left click; the
 * user's right-click arrows live inside react-chessboard (`internalArrows`)
 * and are cleared by it (see USER_ARROW_BOARD_OPTIONS).
 */
export const selectProgrammaticArrows = ({
  trainingBoard,
  variationPreview,
  bestMoveArrows,
}) => {
  if (trainingBoard?.isTrainingActive) return trainingBoard.arrows || [];
  if (variationPreview) {
    const arrow = getVariationArrow(variationPreview);
    const total = variationPreview.positions.length;
    const targetOverlayStep =
      variationPreview.overlayStep === null ||
      variationPreview.overlayStep === undefined
        ? total
        : variationPreview.overlayStep;
    const atOverlayStep =
      clampStep(variationPreview.step, total) === targetOverlayStep;
    const overlay =
      atOverlayStep && Array.isArray(variationPreview.overlayArrows)
        ? variationPreview.overlayArrows
        : [];
    return [...(arrow ? [arrow] : []), ...overlay];
  }
  return bestMoveArrows || [];
};

/**
 * Squares to outline on the board for a preview: shown on `overlayStep`
 * (or the line's last position when `overlayStep` is not set).
 */
export const selectOverlaySquares = (variationPreview) => {
  if (!variationPreview || !Array.isArray(variationPreview.overlaySquares)) {
    return [];
  }
  const total = variationPreview.positions.length;
  const targetOverlayStep =
    variationPreview.overlayStep === null ||
    variationPreview.overlayStep === undefined
      ? total
      : variationPreview.overlayStep;
  return clampStep(variationPreview.step, total) === targetOverlayStep
    ? variationPreview.overlaySquares
    : [];
};

/**
 * react-chessboard v5 options for user-drawn (right-click) arrows:
 * a left mouse-down on any square — which also starts a piece drag — clears
 * them, and so does any position change (a move). Arrows passed through the
 * `arrows` prop are not affected.
 */
export const USER_ARROW_BOARD_OPTIONS = Object.freeze({
  allowDrawingArrows: true,
  clearArrowsOnClick: true,
  clearArrowsOnPositionChange: true,
});
