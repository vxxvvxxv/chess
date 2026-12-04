import { describe, expect, it } from "vitest";

import {
  computeStepVisuals,
  VISUAL_ARROW_COLORS,
} from "@/lib/board-attack-visuals";

const ITALIAN_FEN =
  "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4";
const FORK_FEN = "r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1";
const PIN_FEN = "r1bqkbnr/ppp2ppp/2np4/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R w KQkq - 0 4";

describe("board-attack-visuals", () => {
  it("draws fork attack arrows and highlights targets after Nc7+", () => {
    const visuals = computeStepVisuals({
      startFen: FORK_FEN,
      moves: ["Nc7+", "Kd8", "Nxa8"],
      ply: 1,
      kind: "best",
    });

    expect(visuals.moveArrow).toEqual({
      startSquare: "d5",
      endSquare: "c7",
      color: VISUAL_ARROW_COLORS.best,
    });
    expect(visuals.overlayArrows).toEqual(
      expect.arrayContaining([
        {
          startSquare: "c7",
          endSquare: "e8",
          color: VISUAL_ARROW_COLORS.tactic,
        },
        {
          startSquare: "c7",
          endSquare: "a8",
          color: VISUAL_ARROW_COLORS.tactic,
        },
      ]),
    );
    expect(visuals.highlightSquares).toEqual(
      expect.arrayContaining(["e8", "a8"]),
    );
  });

  it("draws pin geometry after Bb5", () => {
    const visuals = computeStepVisuals({
      startFen: PIN_FEN,
      moves: ["Bb5", "a6"],
      ply: 1,
      kind: "best",
    });

    expect(visuals.overlayArrows).toEqual(
      expect.arrayContaining([
        {
          startSquare: "b5",
          endSquare: "c6",
          color: VISUAL_ARROW_COLORS.attack,
        },
        {
          startSquare: "c6",
          endSquare: "e8",
          color: VISUAL_ARROW_COLORS.pressure,
        },
      ]),
    );
    expect(visuals.highlightSquares).toContain("c6");
  });

  it("draws chess.js pressure arrows onto focusSquares (e.g. f7 after Ng5)", () => {
    const visuals = computeStepVisuals({
      startFen: ITALIAN_FEN,
      moves: ["Ng5", "d5"],
      ply: 1,
      focusSquares: ["f7"],
    });

    const pairs = visuals.overlayArrows.map(
      (a) => `${a.startSquare}-${a.endSquare}`,
    );
    expect(pairs).toContain("c4-f7");
    expect(pairs).toContain("g5-f7");
    expect(visuals.highlightSquares).toContain("f7");
  });

  it("deduplicates AI extraArrows against move and attack arrows and respects showAttacks=false", () => {
    const withAttacks = computeStepVisuals({
      startFen: ITALIAN_FEN,
      moves: ["Ng5"],
      ply: 1,
      focusSquares: ["f7"],
      extraArrows: [
        ["f3", "g5"], // duplicate of move arrow
        ["c4", "f7"], // duplicate of pressure arrow
        ["b1", "c3"], // unique strategic arrow
      ],
      showAttacks: true,
    });

    const keys = withAttacks.allArrows.map(
      (a) => `${a.startSquare}-${a.endSquare}`,
    );
    expect(new Set(keys).size).toBe(keys.length);
    expect(withAttacks.overlayArrows).toEqual(
      expect.arrayContaining([
        {
          startSquare: "b1",
          endSquare: "c3",
          color: VISUAL_ARROW_COLORS.aiHint,
        },
      ]),
    );

    const noAttacks = computeStepVisuals({
      startFen: ITALIAN_FEN,
      moves: ["Ng5"],
      ply: 1,
      focusSquares: ["f7"],
      extraArrows: [["b1", "c3"]],
      showAttacks: false,
    });
    expect(noAttacks.overlayArrows).toEqual([
      { startSquare: "b1", endSquare: "c3", color: VISUAL_ARROW_COLORS.aiHint },
    ]);
  });

  it("handles invalid FEN and garbage squares safely", () => {
    const invalid = computeStepVisuals({
      startFen: "invalid-fen",
      moves: ["e4"],
      ply: 1,
      focusSquares: ["z9"],
      extraArrows: [["a1", "a1"]],
    });
    expect(invalid.fen).toBeNull();
    expect(invalid.overlayArrows).toEqual([]);
    expect(invalid.highlightSquares).toEqual([]);
  });
});
