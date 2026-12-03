// Static board pictures for list cards (lessons, quizzes).
//
// Pure helpers without path aliases: also used by
// scripts/build-catalog-fens.mjs, which stores a `fen` per catalog item so
// the lists can draw positions without loading every lesson file.
import { Chess } from "chess.js";

const FILES = "abcdefgh";

/**
 * Pieces of a FEN's placement field.
 * @returns {{ square: string, file: number, rank: number, piece: string }[]}
 *   file 0–7 = a–h, rank 0–7 = 1–8, piece like "wP" / "bK".
 *   Empty array for a missing or malformed placement.
 */
export const parseFenPlacement = (fen) => {
  if (typeof fen !== "string") return [];
  const rows = fen.trim().split(/\s+/)[0]?.split("/") ?? [];
  if (rows.length !== 8) return [];
  const pieces = [];
  for (const [rowIndex, row] of rows.entries()) {
    const rank = 7 - rowIndex;
    let file = 0;
    for (const char of row) {
      if (/[1-8]/.test(char)) {
        file += Number(char);
      } else if (/[pnbrqk]/i.test(char)) {
        if (file > 7) return [];
        const color = char === char.toUpperCase() ? "w" : "b";
        pieces.push({
          square: `${FILES[file]}${rank + 1}`,
          file,
          rank,
          piece: `${color}${char.toUpperCase()}`,
        });
        file += 1;
      } else {
        return [];
      }
    }
    if (file !== 8) return [];
  }
  return pieces;
};

/**
 * Picture position of an opening lesson: the board after all its steps
 * (the structure the lesson builds). Stops at the first illegal SAN.
 */
export const tutorialThumbnailFen = (tutorial) => {
  const game = new Chess();
  for (const step of tutorial?.steps ?? []) {
    try {
      game.move(step.san);
    } catch {
      break;
    }
  }
  return game.fen();
};

/** Picture position of a quiz: its starting position. */
export const quizThumbnailFen = (quiz) =>
  typeof quiz?.fen === "string" && quiz.fen.trim() ? quiz.fen.trim() : null;
