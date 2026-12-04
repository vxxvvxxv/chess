import { Chess } from "chess.js";

/**
 * Board arrows for an engine analysis (MultiPV) result.
 *
 * - One arrow per top line for its first move, coloured by rank
 *   (① green, ② blue, ③ purple) — the same colours as the line markers in
 *   the "Position analysis" chat message.
 * - The opponent's best reply in the main line (translucent red), so the
 *   idea of the best move is visible right on the board.
 *
 * Pure function: never touches the real game; illegal/stale moves are skipped.
 */

export const ANALYSIS_LINE_COLORS = ["#22c55e", "#3b82f6", "#a855f7"];
export const ANALYSIS_LINE_MARKERS = ["🟢", "🔵", "🟣"];
export const ANALYSIS_REPLY_COLOR = "rgba(239, 68, 68, 0.75)";

const applyUci = (game, uci) => {
  if (typeof uci !== "string" || uci.length < 4) return null;
  try {
    return game.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci[4] || undefined,
    });
  } catch {
    return null;
  }
};

/**
 * @param {{ lines?: { pv?: string[] }[], pv?: string[] }} result  analyze() result
 * @param {string} fen  Position the analysis was run on
 * @param {{ maxLines?: number, includeReply?: boolean }} [options]
 * @returns {{ startSquare: string, endSquare: string, color: string }[]}
 */
export const buildAnalysisArrows = (
  result,
  fen,
  { maxLines = 3, includeReply = true } = {},
) => {
  let base;
  try {
    base = new Chess(fen);
  } catch {
    return [];
  }

  const lines =
    Array.isArray(result?.lines) && result.lines.length > 0
      ? result.lines
      : [{ pv: result?.pv || [] }];

  const arrows = [];
  const seen = new Set();
  const push = (move, color) => {
    const key = `${move.from}-${move.to}`;
    if (seen.has(key)) return;
    seen.add(key);
    arrows.push({ startSquare: move.from, endSquare: move.to, color });
  };

  lines.slice(0, maxLines).forEach((line, index) => {
    const game = new Chess(base.fen());
    const first = applyUci(game, line?.pv?.[0]);
    if (!first) return;
    push(first, ANALYSIS_LINE_COLORS[index] ?? ANALYSIS_LINE_COLORS.at(-1));

    if (index === 0 && includeReply) {
      const reply = applyUci(game, line.pv?.[1]);
      if (reply) push(reply, ANALYSIS_REPLY_COLOR);
    }
  });

  return arrows;
};
