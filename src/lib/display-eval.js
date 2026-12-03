/**
 * Evaluation of the position shown on the board.
 *
 * The eval bar must follow the board: while a variation is previewed (card
 * lines, AI / engine lines, own line, threat) or an old position is reviewed,
 * it shows that position's evaluation, not the real game's.
 */

/**
 * Stockfish scores are from the side to move; the eval bar wants White's
 * perspective: { cp, mate } (same convention as applyEvalScore).
 * @returns {{ cp: number|null, mate: number|null } | null}
 */
export const scoreToWhiteEval = (result, fen) => {
  if (!result || typeof fen !== "string") return null;
  const isBlackToMove = fen.split(" ")[1] === "b";
  if (result.isMate) {
    const mate =
      result.mateIn === null || result.mateIn === undefined
        ? null
        : isBlackToMove
          ? -result.mateIn
          : result.mateIn;
    return { cp: null, mate };
  }
  if (result.scoreCp === null || result.scoreCp === undefined) return null;
  return { cp: isBlackToMove ? -result.scoreCp : result.scoreCp, mate: null };
};

/**
 * A search reached the requested depth (a search preempted by a newer
 * request resolves early and must not be cached as the final answer).
 */
export const reachedDepth = (result, depth) =>
  (result?.lines?.[0]?.depth ?? 0) >= depth;

/** Small FIFO cache fen → eval, shared by all previews of a session. */
export const createEvalCache = (limit = 300) => {
  const map = new Map();
  return {
    has: (fen) => map.has(fen),
    get: (fen) => map.get(fen),
    set: (fen, value) => {
      if (map.has(fen)) map.delete(fen);
      map.set(fen, value);
      while (map.size > limit) map.delete(map.keys().next().value);
    },
    get size() {
      return map.size;
    },
  };
};
