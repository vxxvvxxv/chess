import { describe, expect, it } from "vitest";

import {
  buildMoveQualityMap,
  getMoveBadgeInfo,
  getSquareBadgePosition,
  selectBoardMoveBadge,
} from "./move-badges";

const HISTORY = [
  { san: "e4", fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", from: "e2", to: "e4" },
  { san: "e6", fen: "rnbqkbnr/pppp1ppp/4p3/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", from: "e7", to: "e6" },
  { san: "Nf3", fen: "rnbqkbnr/pppp1ppp/4p3/8/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2", from: "g1", to: "f3" },
  { san: "d5", fen: "rnbqkbnr/ppp2ppp/4p3/3p4/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3", from: "d7", to: "d5" },
];

describe("move-badges", () => {
  it("maps all supported move qualities to Chess.com/Lichess symbols", () => {
    expect(getMoveBadgeInfo("Brilliant")).toMatchObject({ symbol: "!!" });
    expect(getMoveBadgeInfo("excellent")).toMatchObject({ symbol: "!" });
    expect(getMoveBadgeInfo("Good")).toMatchObject({ symbol: "✓" });
    expect(getMoveBadgeInfo("Inaccuracy")).toMatchObject({ symbol: "?!" });
    expect(getMoveBadgeInfo("Mistake")).toMatchObject({ symbol: "?" });
    expect(getMoveBadgeInfo("Blunder")).toMatchObject({ symbol: "??" });
    expect(getMoveBadgeInfo("unknown")).toBeNull();
  });

  it("builds move quality map from both live analysis cards and post-game report", () => {
    const map = buildMoveQualityMap({
      moveHistory: HISTORY,
      gameReport: {
        moveSummary: [
          { quality: "Brilliant" },
          { quality: "Good" },
          { quality: "Inaccuracy" },
          { quality: "Blunder" },
        ],
      },
      messages: [
        {
          type: "my-move-analysis",
          content: {
            postFen: HISTORY[2].fen,
            moveSan: "Nf3",
            quality: "Excellent",
          },
        },
      ],
    });
    expect(map).toEqual({
      0: "Brilliant",
      1: "Good",
      2: "Excellent",
      3: "Blunder",
    });
  });

  it("keeps player's live badge visible after opponent replies on another square", () => {
    const moveQualities = { 2: "Mistake" };
    // Live mode, opponent just played 2... d5 (index 3), player played 2. Nf3 (index 2)
    const badge = selectBoardMoveBadge({
      moveHistory: HISTORY,
      viewIndex: null,
      moveQualities,
    });
    expect(badge).toMatchObject({
      symbol: "?",
      square: "f3",
      moveIndex: 2,
      san: "Nf3",
    });

    // If opponent captures directly on f3, do not show player's old badge on opponent's piece
    const capturedHistory = [
      ...HISTORY.slice(0, 3),
      { san: "Bxf3", fen: "dummy", from: "c6", to: "f3" },
    ];
    expect(
      selectBoardMoveBadge({
        moveHistory: capturedHistory,
        viewIndex: null,
        moveQualities,
      }),
    ).toBeNull();
  });

  it("shows exact reviewed move badge and hides during preview or training", () => {
    const moveQualities = { 0: "Brilliant", 2: "Blunder" };
    expect(
      selectBoardMoveBadge({
        moveHistory: HISTORY,
        viewIndex: 0,
        moveQualities,
      }),
    ).toMatchObject({ symbol: "!!", square: "e4" });

    expect(
      selectBoardMoveBadge({
        moveHistory: HISTORY,
        viewIndex: 1,
        moveQualities,
      }),
    ).toBeNull();

    expect(
      selectBoardMoveBadge({
        moveHistory: HISTORY,
        viewIndex: 2,
        moveQualities,
        isPreviewMode: true,
      }),
    ).toBeNull();

    expect(
      selectBoardMoveBadge({
        moveHistory: HISTORY,
        viewIndex: 2,
        moveQualities,
        isTrainingActive: true,
      }),
    ).toBeNull();
  });

  it("computes board badge positions for white/black orientations and clamps edges", () => {
    const h8White = getSquareBadgePosition("h8", "white", 480);
    expect(h8White).not.toBeNull();
    expect(h8White.top).toBeGreaterThanOrEqual(2);
    expect(h8White.left + h8White.size).toBeLessThanOrEqual(478);

    const a1White = getSquareBadgePosition("a1", "white", 480);
    const a1Black = getSquareBadgePosition("a1", "black", 480);
    // Flipping the board puts a1 in the top-right corner instead of bottom-left
    expect(a1Black.left).toBeGreaterThan(a1White.left);
    expect(a1Black.top).toBeLessThan(a1White.top);

    expect(getSquareBadgePosition("z9", "white", 480)).toBeNull();
  });
});
