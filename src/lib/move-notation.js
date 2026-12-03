/**
 * Move numbers in standard notation, as on lichess / chess.com:
 *  - a White move: "11. Nxd5"
 *  - a Black move on its own: "11... Qxd5" (number + ellipsis)
 *  - in a line, only White moves and a first Black move get a number:
 *    "11... Qxd5 12. Bf3 Qxd1 13. Raxd1".
 */

const fenSide = (fen) => {
  const parts = typeof fen === "string" ? fen.trim().split(/\s+/) : [];
  const side = parts[1] === "b" ? "b" : parts[1] === "w" ? "w" : null;
  const number = Number(parts[5]);
  return side && Number.isInteger(number) && number > 0
    ? { side, number }
    : null;
};

/**
 * Number prefix of the move played from `fen`: "11. " (White) or "11... "
 * (Black). Empty string when the FEN is unknown.
 */
export const moveNumberPrefix = (fen) => {
  const info = fenSide(fen);
  if (!info) return "";
  return info.side === "w" ? `${info.number}. ` : `${info.number}... `;
};

/** "11. Nxd5" / "11... Qxd5" (just the SAN when the FEN is unknown). */
export const formatMoveWithNumber = (fen, san) =>
  `${moveNumberPrefix(fen)}${san ?? ""}`;

/** Prefix for a move given its full-move number and side ("w" | "b"). */
export const prefixForMove = (moveNumber, side) =>
  Number.isInteger(moveNumber) && moveNumber > 0
    ? side === "b"
      ? `${moveNumber}... `
      : `${moveNumber}. `
    : "";

/**
 * Number the moves of a line played from `startFen` (sequence style):
 * [{ san, prefix }] where prefix is "12. " for White moves, "11... " for a
 * first Black move and "" for other Black moves.
 */
export const numberMoves = (startFen, sans) => {
  const list = Array.isArray(sans) ? sans : [];
  const info = fenSide(startFen);
  if (!info) return list.map((san) => ({ san, prefix: "" }));
  let { side, number } = info;
  return list.map((san, index) => {
    const prefix =
      side === "w" ? `${number}. ` : index === 0 ? `${number}... ` : "";
    if (side === "b") number += 1;
    side = side === "w" ? "b" : "w";
    return { san, prefix };
  });
};

/** A whole line as text: "11... Qxd5 12. Bf3 Qxd1". */
export const formatLine = (startFen, sans) =>
  numberMoves(startFen, sans)
    .map(({ san, prefix }) => `${prefix}${san}`)
    .join(" ");
