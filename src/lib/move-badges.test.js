import { describe, expect, it } from "vitest";

import {
  buildMoveQualityMap,
  getMoveBadgeInfo,
  getSquareBadgePosition,
  isBrilliantMove,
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

    // Evaluated exploratory move in history ("Свой вариант") DOES show its badge!
    const explorePreview = {
      kind: "explore",
      step: 1,
      positions: [
        {
          san: "Ng5",
          to: "g5",
          evalInfo: { quality: "Blunder", cpLost: 420, bestSan: "d4" },
        },
      ],
    };
    expect(
      selectBoardMoveBadge({
        moveHistory: HISTORY,
        viewIndex: 2,
        moveQualities,
        isPreviewMode: true,
        variationPreview: explorePreview,
      }),
    ).toMatchObject({ symbol: "??", square: "g5", san: "Ng5" });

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

describe("isBrilliantMove (tactical & sacrificial filter)", () => {
  it("does NOT mark normal opening or quiet positional top-engine moves as Brilliant", () => {
    // 1. e4
    expect(
      isBrilliantMove({
        preFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        moveSan: "e4",
        cpLost: 0,
        scoreBefore: 30,
        scoreAfter: 30,
      }),
    ).toBe(false);

    // 7. Na3 in French Advance (strong positional move, not a sacrifice or tactic)
    expect(
      isBrilliantMove({
        preFen:
          "r1bqk2r/1p2nppp/p1n1p3/2ppP3/3P4/2PB1N2/PP3PPP/RNBQK2R w KQkq - 1 7",
        moveSan: "Na3",
        cpLost: 0,
        scoreBefore: 45,
        scoreAfter: 45,
      }),
    ).toBe(false);

    // Equal piece trade: Bxc6 (bishop takes knight, pawn recaptures)
    expect(
      isBrilliantMove({
        preFen:
          "r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 4",
        moveSan: "Bxc6",
        cpLost: 0,
        scoreBefore: 20,
        scoreAfter: 20,
      }),
    ).toBe(false);
  });

  it("awards Brilliant for a true piece sacrifice like the Greek Gift (Bxh7+)", () => {
    // Classic French Greek Gift: White plays 8. Bxh7+ sacrificing the bishop on h7
    const greekGiftPreFen =
      "rnbq1rk1/ppp2ppp/4pn2/3pP3/3P4/2NB1N2/PPP2PPP/R1BQK2R w KQ - 1 8";
    expect(
      isBrilliantMove({
        preFen: greekGiftPreFen,
        moveSan: "Bxh7+",
        cpLost: 0,
        scoreBefore: 120,
        scoreAfter: 240,
      }),
    ).toBe(true);

    // Same sacrifice when it's actually a blunder (cpLost = 180) must NOT be Brilliant
    expect(
      isBrilliantMove({
        preFen: greekGiftPreFen,
        moveSan: "Bxh7+",
        cpLost: 180,
        scoreBefore: 120,
        scoreAfter: -60,
      }),
    ).toBe(false);
  });

  it("awards Brilliant for an exchange/rook sacrifice on a pawn-defended square", () => {
    // Rook takes pawn on e6 defended by f7 pawn
    const rookSacFen =
      "r1bq1rk1/pp3ppp/2n1p3/3pP3/3P4/2N2N2/PP3PPP/R1BQR1K1 w - - 0 12";
    expect(
      isBrilliantMove({
        preFen: rookSacFen,
        moveSan: "Rxe6",
        cpLost: 5,
        scoreBefore: 80,
        scoreAfter: 210,
      }),
    ).toBe(false); // Rook on e1 cannot legally jump over e5 pawn

    // Open e-file: Rook on e1 takes pawn on e6 defended by f7 pawn
    const openEFileFen =
      "r1bq1rk1/pp3ppp/2n1p3/3p4/3P4/2N2N2/PP3PPP/R1BQR1K1 w - - 0 12";
    expect(
      isBrilliantMove({
        preFen: openEFileFen,
        moveSan: "Rxe6",
        cpLost: 4,
        scoreBefore: 90,
        scoreAfter: 220,
      }),
    ).toBe(true);
  });

  it("awards Brilliant for a decisive high-impact fork or deep forced mate (2–6 moves)", () => {
    // Royal fork: Knight jumps to c7 forking King on e8 and Rook on a8
    const forkFen =
      "r1bqk2r/pppp1ppp/2n2n2/1N2p3/4P3/8/PPPP1PPP/R1BQKB1R w KQkq - 0 6";
    expect(
      isBrilliantMove({
        preFen: forkFen,
        moveSan: "Nxc7+",
        cpLost: 0,
        scoreBefore: 250,
        scoreAfter: 350,
      }),
    ).toBe(true);

    // Forced mate in 3
    expect(
      isBrilliantMove({
        preFen:
          "r1bqk2r/pppp1ppp/2n2n2/1N2p3/4P3/8/PPPP1PPP/R1BQKB1R w KQkq - 0 6",
        moveSan: "Nd6+",
        cpLost: 0,
        isWinningMate: true,
        mateIn: 3,
      }),
    ).toBe(true);
  });
});
