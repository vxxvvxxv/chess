import { Chess } from "chess.js";

import { prefixForMove } from "./move-notation.js";

/**
 * Pure helpers for the opening-lesson screen (training-opening-tutorial-panel):
 * replaying the scripted steps, numbering them, choosing which explanations
 * to show and building graduated hints. Lessons always start from the
 * standard initial position, so step i is White's move when i is even.
 */

export const HINT_LEVEL_MAX = 3;

/** Move-number prefix of lesson step `index`: "1. ", "1... ", "2. " … */
export const lessonStepPrefix = (index) =>
  Number.isInteger(index) && index >= 0
    ? prefixForMove(Math.floor(index / 2) + 1, index % 2 === 0 ? "w" : "b")
    : "";

/** "1. e4" / "1... c6" for lesson step `index`. */
export const lessonStepLabel = (steps, index) => {
  const step = Array.isArray(steps) ? steps[index] : null;
  return step ? `${lessonStepPrefix(index)}${step.san}` : "";
};

/**
 * Play the first `count` steps from the initial position.
 * Returns { fen, lastMove: { from, to } | null, error: string | null };
 * on an illegal scripted move the position stops before it.
 */
export const replayLessonSteps = (steps, count) => {
  const game = new Chess();
  const list = Array.isArray(steps) ? steps : [];
  const limit = Math.max(0, Math.min(Number(count) || 0, list.length));
  let lastMove = null;

  for (let index = 0; index < limit; index += 1) {
    let move = null;
    try {
      move = game.move(list[index].san);
    } catch {
      move = null;
    }
    if (!move) {
      return {
        fen: game.fen(),
        lastMove,
        error: `Illegal lesson move at step ${index + 1}: ${list[index].san}`,
      };
    }
    lastMove = { from: move.from, to: move.to };
  }

  return { fen: game.fen(), lastMove, error: null };
};

/**
 * Steps whose explanations belong to "what just happened" when the lesson
 * waits at `currentIndex`: from the learner's last move up to the step
 * before the current one (the learner's move and the opponent's reply).
 * Before the learner's first move it is everything played so far.
 */
export const recentStepIndexes = (steps, currentIndex) => {
  const list = Array.isArray(steps) ? steps : [];
  const end = Math.min(Number(currentIndex) || 0, list.length);
  if (end <= 0) return [];

  let start = 0;
  for (let index = end - 1; index >= 0; index -= 1) {
    if (list[index].actor === "player") {
      start = index;
      break;
    }
  }

  const indexes = [];
  for (let index = start; index < end; index += 1) indexes.push(index);
  return indexes;
};

/**
 * Review navigation: the step a user may look at after moving by `delta`
 * from `viewIndex` (null = the live position, which is the position after
 * the last played step, as in a move list). Only earlier played steps
 * (0 … playedCount-2) are review positions; reaching the last played step
 * or going past it returns to the live position (null). Steps that have
 * not been played can never be viewed.
 */
export const moveReviewIndex = (viewIndex, delta, playedCount) => {
  const played = Math.max(0, Number(playedCount) || 0);
  const lastPlayed = played - 1;
  if (lastPlayed <= 0) return null;
  const from =
    viewIndex === null || viewIndex === undefined ? lastPlayed : viewIndex;
  const next = Math.max(0, Math.min(from + delta, lastPlayed));
  return next >= lastPlayed ? null : next;
};

/** The step to view when its chip is clicked (null = live position). */
export const reviewIndexForStep = (index, playedCount) => {
  const played = Math.max(0, Number(playedCount) || 0);
  if (!Number.isInteger(index) || index < 0 || index >= played - 1) {
    return null;
  }
  return index;
};

/**
 * Board marks for a hint `level` on the expected move `san` from `fen`:
 *  1 — text only (no marks)
 *  2 — the piece to move is outlined
 *  3 — the move is drawn as an arrow
 */
export const hintBoardMarks = (fen, san, level) => {
  const empty = { squares: [], arrows: [] };
  if (!fen || !san || level < 2) return empty;

  let move = null;
  try {
    move = new Chess(fen).move(san);
  } catch {
    move = null;
  }
  if (!move) return empty;

  return {
    squares: [move.from],
    arrows:
      level >= 3
        ? [{ startSquare: move.from, endSquare: move.to, color: "#22c55e" }]
        : [],
  };
};

/**
 * Summary of how the learner's moves went: { total, clean } where a clean
 * move had no wrong attempt and no hint.
 */
export const summarizeLessonHelp = (steps, helpByStep) => {
  const list = Array.isArray(steps) ? steps : [];
  const help = helpByStep ?? {};
  let total = 0;
  let clean = 0;
  list.forEach((step, index) => {
    if (step.actor !== "player") return;
    total += 1;
    const entry = help[index];
    if (!entry || (!entry.errors && !entry.hints)) clean += 1;
  });
  return { total, clean };
};
