import { Chess } from "chess.js";
import { describe, expect, it, vi } from "vitest";

import { buildThreatCard } from "./intelligence";
import {
  createVariationPreview,
  selectProgrammaticArrows,
  stepVariationPreview,
} from "./variation-preview";

// buildThreatCard reads the coach language from localStorage.
const memoryStorage = new Map();
vi.stubGlobal("localStorage", {
  getItem: (key) => memoryStorage.get(key) ?? null,
  setItem: (key, value) => memoryStorage.set(key, String(value)),
  removeItem: (key) => memoryStorage.delete(key),
});

const play = (sans) => {
  const game = new Chess();
  for (const san of sans) game.move(san);
  return game;
};

describe("threat card board data", () => {
  // 1.d4 Nf6 2.c4 e6 3.Nc3 Bb4 — the bishop pins the knight c3 to the king e1.
  const sans = ["d4", "Nf6", "c4", "e6", "Nc3", "Bb4"];
  const game = play(sans);
  const card = buildThreatCard(game, "b", "b4", "Bb4", 0, sans);

  it("stores the positions before and after the opponent's move", () => {
    expect(card.fen).toBe(game.fen());
    expect(card.preFen).toBe(play(sans.slice(0, -1)).fen());
  });

  it("describes the pin with arrows attacker → pinned → king", () => {
    const pin = card.allThreats.find((threat) => threat.id === "pin");
    expect(pin.arrows).toEqual([
      { startSquare: "b4", endSquare: "c3", color: "#ef4444" },
      { startSquare: "c3", endSquare: "e1", color: "#f97316" },
    ]);
  });

  it("has no preFen when the move is not the game's last move", () => {
    const other = buildThreatCard(game, "b", "b4", "Nf6", 0, sans);
    expect(other.preFen).toBeNull();
  });

  it("previews the opponent's move with the threat arrows on top", () => {
    const pin = card.allThreats.find((threat) => threat.id === "pin");
    const preview = createVariationPreview({
      cardKey: "threat",
      kind: "threat",
      startFen: card.preFen,
      moves: [card.opponentMoveSan],
      step: 1,
      base: {},
      overlayArrows: pin.arrows,
    });
    const arrows = selectProgrammaticArrows({ variationPreview: preview });
    expect(arrows.map((a) => `${a.startSquare}-${a.endSquare}`)).toEqual([
      "f8-b4", // the opponent's move
      "b4-c3",
      "c3-e1",
    ]);
    // Stepping back to the position before the move hides the overlay.
    const before = stepVariationPreview(preview, -1);
    expect(selectProgrammaticArrows({ variationPreview: before })).toEqual([]);
  });
});
