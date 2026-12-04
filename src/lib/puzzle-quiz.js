import { Chess } from "chess.js";

import { numberMoves } from "./move-notation.js";
import { hintBoardMarks } from "./opening-lesson.js";

/**
 * Pure helpers for the tactical puzzle screen (training-puzzle-quiz-panel).
 * A puzzle is a start FEN plus a solution line in UCI ("e2e4", "e7e8q");
 * even indexes are the learner's moves, odd ones the opponent's replies.
 */

const parseUci = (uci) =>
  typeof uci === "string" && /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(uci.trim())
    ? {
        from: uci.slice(0, 2).toLowerCase(),
        to: uci.slice(2, 4).toLowerCase(),
        promotion: uci[4]?.toLowerCase(),
      }
    : null;

/** Play one solution entry — UCI ("e2e4", "e7e8q") or SAN ("Nf3") — or null. */
const playEntry = (game, entry) => {
  const parsed = parseUci(entry);
  try {
    if (parsed) return game.move(parsed) ?? null;
    return typeof entry === "string" && entry.trim()
      ? (game.move(entry.trim()) ?? null)
      : null;
  } catch {
    return null;
  }
};

const resolveLine = (fen, solution) => {
  const list = Array.isArray(solution) ? solution : [];
  let game;
  try {
    game = new Chess(fen);
  } catch {
    return [];
  }

  const moves = [];
  for (const entry of list) {
    const move = playEntry(game, entry);
    if (!move) break;
    moves.push(move);
  }
  return moves;
};

/** SAN of the UCI move played from `fen`, or "" when it is not legal there. */
export const uciToSan = (fen, uci) => {
  if (!fen || !parseUci(uci)) return "";
  try {
    return playEntry(new Chess(fen), uci)?.san ?? "";
  } catch {
    return "";
  }
};

/**
 * The whole solution line in SAN. Entries may be UCI or SAN. Stops before
 * the first illegal move (a broken puzzle must not crash the screen).
 */
export const solutionToSan = (fen, solution) =>
  resolveLine(fen, solution).map((move) => move.san);

/**
 * The solution line as canonical UCI ("e2e4", "e7e8q"), converting SAN
 * entries. Stops before the first illegal move.
 */
export const solutionToUci = (fen, solution) =>
  resolveLine(fen, solution).map(
    (move) => `${move.from}${move.to}${move.promotion ?? ""}`,
  );

/** The solution as [{ san, prefix }] with move numbers ("1. Qh7+", "Kxh7"). */
export const numberedSolution = (fen, solution) =>
  numberMoves(fen, solutionToSan(fen, solution));

/** Graduated hint marks for the expected UCI move (see `hintBoardMarks`). */
export const quizHintMarks = (fen, uci, level) =>
  hintBoardMarks(fen, uciToSan(fen, uci), level);

/** True when the played `from`→`to` is the expected UCI move. */
export const isExpectedMove = (uci, from, to) => {
  const parsed = parseUci(uci);
  return Boolean(parsed) && parsed.from === from && parsed.to === to;
};

/** Arrows for the rest of the solution from `fromStep` (green: you, red: they). */
export const solutionArrows = (solution, fromStep = 0) =>
  (Array.isArray(solution) ? solution : [])
    .slice(fromStep)
    .map((uci, index) => ({ uci, index }))
    .filter(({ uci }) => parseUci(uci))
    .map(({ uci, index }) => ({
      startSquare: uci.slice(0, 2),
      endSquare: uci.slice(2, 4),
      color: (fromStep + index) % 2 === 0 ? "#22c55e" : "#ef4444",
    }));
