import { Chess } from "chess.js";

import { findDirectAttacksFrom } from "@/lib/coach-grounding";
import { detectPinsAndSkewers } from "@/lib/intelligence";

const SQUARE_RE = /^[a-h][1-8]$/;
const MAX_AUTO_ATTACK_ARROWS = 4;
const MAX_HIGHLIGHT_SQUARES = 5;

export const VISUAL_ARROW_COLORS = Object.freeze({
  best: "#22c55e",
  good: "#3b82f6",
  alternative: "#3b82f6",
  sharp: "#06b6d4",
  trap: "#ef4444",
  punishment: "#ef4444",
  attack: "rgba(239, 68, 68, 0.85)",
  tactic: "rgba(245, 158, 11, 0.85)",
  pressure: "rgba(249, 115, 22, 0.8)",
  aiHint: "rgba(168, 85, 247, 0.8)",
});

const validSquare = (value) => {
  if (typeof value !== "string") return null;
  const clean = value.trim().toLowerCase();
  return SQUARE_RE.test(clean) ? clean : null;
};

const normalizeArrowPair = (entry) => {
  if (Array.isArray(entry) && entry.length >= 2) {
    const startSquare = validSquare(entry[0]);
    const endSquare = validSquare(entry[1]);
    return startSquare && endSquare && startSquare !== endSquare
      ? { startSquare, endSquare }
      : null;
  }
  if (entry && typeof entry === "object") {
    const startSquare = validSquare(entry.startSquare || entry.from);
    const endSquare = validSquare(entry.endSquare || entry.to);
    return startSquare && endSquare && startSquare !== endSquare
      ? { startSquare, endSquare }
      : null;
  }
  return null;
};

/**
 * Deterministically compute board visuals (move arrow, attack/threat arrows,
 * and square highlights) for a given walkthrough step using chess.js.
 *
 * @param {object} options
 * @param {string} options.startFen
 * @param {string[]} [options.moves]
 * @param {number} [options.ply]
 * @param {string[]} [options.focusSquares]
 * @param {Array} [options.extraArrows]
 * @param {boolean} [options.showAttacks]
 * @param {string} [options.kind]
 */
export const computeStepVisuals = ({
  startFen,
  moves = [],
  ply = 0,
  focusSquares = [],
  extraArrows = [],
  showAttacks = true,
  kind = "best",
} = {}) => {
  let game;
  try {
    game = new Chess(startFen);
  } catch {
    return {
      fen: null,
      lastMove: null,
      moveArrow: null,
      overlayArrows: [],
      allArrows: [],
      highlightSquares: [],
    };
  }

  const moveList = Array.isArray(moves) ? moves : [];
  const targetPly = Math.max(
    0,
    Math.min(moveList.length, Number.isFinite(ply) ? Math.trunc(ply) : 0),
  );

  let lastMove = null;
  for (let index = 0; index < targetPly; index += 1) {
    try {
      const played = game.move(moveList[index]);
      if (!played) break;
      lastMove = played;
    } catch {
      break;
    }
  }

  const moveColor = VISUAL_ARROW_COLORS[kind] || VISUAL_ARROW_COLORS.best;
  const moveArrow = lastMove
    ? { startSquare: lastMove.from, endSquare: lastMove.to, color: moveColor }
    : null;

  const seen = new Set();
  if (moveArrow) {
    seen.add(`${moveArrow.startSquare}-${moveArrow.endSquare}`);
  }

  const autoArrows = [];
  const pushAutoArrow = (startSquare, endSquare, color) => {
    if (autoArrows.length >= MAX_AUTO_ATTACK_ARROWS) return;
    if (!startSquare || !endSquare || startSquare === endSquare) return;
    const key = `${startSquare}-${endSquare}`;
    if (seen.has(key)) return;
    seen.add(key);
    autoArrows.push({ startSquare, endSquare, color });
  };

  const validFocus = [
    ...new Set((Array.isArray(focusSquares) ? focusSquares : []).map(validSquare).filter(Boolean)),
  ];
  const highlightSet = new Set(validFocus);

  if (showAttacks) {
    // 1. Direct attacks / checks / forks by the piece that just moved.
    if (lastMove) {
      const directAttacks = findDirectAttacksFrom(
        game,
        lastMove.to,
        lastMove.color,
      );
      const valuableTargets = directAttacks.filter((target) => target.value >= 3);
      const isFork = valuableTargets.length >= 2;

      for (const target of directAttacks) {
        // Highlight attacks on major/minor pieces, king, or undefended pawns.
        if (target.value < 3 && !target.undefended) continue;
        pushAutoArrow(
          lastMove.to,
          target.square,
          isFork && target.value >= 3
            ? VISUAL_ARROW_COLORS.tactic
            : VISUAL_ARROW_COLORS.attack,
        );
        if (highlightSet.size < MAX_HIGHLIGHT_SQUARES) {
          highlightSet.add(target.square);
        }
      }

      // 2. Pins / skewers created by the moved sliding piece.
      const { pins, skewers } = detectPinsAndSkewers(game, lastMove.color);
      for (const pin of pins) {
        if (pin.attackerSquare !== lastMove.to) continue;
        pushAutoArrow(
          pin.attackerSquare,
          pin.pinnedSquare,
          VISUAL_ARROW_COLORS.tactic,
        );
        pushAutoArrow(
          pin.pinnedSquare,
          pin.pinnedAgainstSquare,
          VISUAL_ARROW_COLORS.pressure,
        );
        if (highlightSet.size < MAX_HIGHLIGHT_SQUARES) {
          highlightSet.add(pin.pinnedSquare);
        }
      }
      for (const skewer of skewers) {
        if (skewer.attackerSquare !== lastMove.to) continue;
        pushAutoArrow(
          skewer.attackerSquare,
          skewer.skeweredSquare,
          VISUAL_ARROW_COLORS.tactic,
        );
        pushAutoArrow(
          skewer.skeweredSquare,
          skewer.collateralSquare,
          VISUAL_ARROW_COLORS.pressure,
        );
      }
    }

    // 3. Pressure arrows onto explicitly mentioned focusSquares (e.g. f7).
    const moverColor = lastMove ? lastMove.color : game.turn();
    for (const square of validFocus) {
      let attackers = [];
      try {
        attackers = game.attackers(square, moverColor);
      } catch {
        attackers = [];
      }
      // If the mover doesn't attack the focus square, check the other side
      // (e.g. explaining an enemy threat on e4).
      if (attackers.length === 0) {
        const other = moverColor === "w" ? "b" : "w";
        try {
          attackers = game.attackers(square, other);
        } catch {
          attackers = [];
        }
      }
      for (const from of attackers) {
        pushAutoArrow(from, square, VISUAL_ARROW_COLORS.pressure);
      }
    }
  }

  // 4. Optional strategic AI arrows (deduplicated against move + attack arrows).
  const aiArrows = [];
  for (const entry of Array.isArray(extraArrows) ? extraArrows : []) {
    const pair = normalizeArrowPair(entry);
    if (!pair) continue;
    const key = `${pair.startSquare}-${pair.endSquare}`;
    if (seen.has(key)) continue;
    seen.add(key);
    aiArrows.push({ ...pair, color: VISUAL_ARROW_COLORS.aiHint });
  }

  const overlayArrows = [...autoArrows, ...aiArrows];
  const allArrows = [...(moveArrow ? [moveArrow] : []), ...overlayArrows];

  return {
    fen: game.fen(),
    lastMove: lastMove ? { from: lastMove.from, to: lastMove.to, san: lastMove.san } : null,
    moveArrow,
    overlayArrows,
    allArrows,
    highlightSquares: [...highlightSet].slice(0, MAX_HIGHLIGHT_SQUARES),
  };
};
