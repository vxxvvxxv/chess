import { Chess } from "chess.js";
import { describe, expect, it, vi } from "vitest";

import { buildMyMoveCard } from "./intelligence";
import {
  PREVIEW_ARROW_COLORS,
  appendMoveToPreview,
  createPositionPreview,
  explorePreviewMove,
  playBoardMove,
  USER_ARROW_BOARD_OPTIONS,
  buildVariationPositions,
  clampStep,
  createVariationPreview,
  getVariationArrow,
  getVariationFrame,
  isVariationPreviewCurrent,
  selectProgrammaticArrows,
  stepVariationPreview,
} from "./variation-preview";

// buildMyMoveCard reads the coach language from localStorage.
const memoryStorage = new Map();
vi.stubGlobal("localStorage", {
  getItem: (key) => memoryStorage.get(key) ?? null,
  setItem: (key, value) => memoryStorage.set(key, String(value)),
  removeItem: (key) => memoryStorage.delete(key),
});

const START = new Chess().fen();

// Italian Game after 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 — White to move.
const ITALIAN = (() => {
  const g = new Chess();
  for (const san of ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5"]) g.move(san);
  return g.fen();
})();

const fenAfter = (fen, sans) => {
  const g = new Chess(fen);
  for (const san of sans) g.move(san);
  return g.fen();
};

describe("buildVariationPositions", () => {
  it("returns one position per applied SAN move with from/to squares", () => {
    const result = buildVariationPositions(START, ["e4", "e5", "Nf3"]);
    expect(result.failedAt).toBeNull();
    expect(result.startFen).toBe(START);
    expect(result.positions.map((p) => p.san)).toEqual(["e4", "e5", "Nf3"]);
    expect(result.positions[0]).toMatchObject({ from: "e2", to: "e4" });
    expect(result.positions[2]).toMatchObject({ from: "g1", to: "f3" });
    expect(result.positions[2].fen).toBe(fenAfter(START, ["e4", "e5", "Nf3"]));
  });

  it("stops at the first illegal move and keeps what was applied", () => {
    const result = buildVariationPositions(START, ["e4", "e4", "Nf3"]);
    expect(result.failedAt).toBe(1);
    expect(result.positions).toHaveLength(1);
    expect(result.positions[0].fen).toBe(fenAfter(START, ["e4"]));
  });

  it("does not throw on garbage moves or an invalid start FEN", () => {
    expect(() =>
      buildVariationPositions(START, ["Zz9", null, 42]),
    ).not.toThrow();
    expect(buildVariationPositions(START, ["Zz9"])).toMatchObject({
      positions: [],
      failedAt: 0,
    });
    expect(buildVariationPositions("not a fen", ["e4"])).toEqual({
      startFen: null,
      positions: [],
      failedAt: 0,
    });
    expect(buildVariationPositions(undefined, ["e4"]).startFen).toBeNull();
    expect(buildVariationPositions(START, undefined)).toEqual({
      startFen: START,
      positions: [],
      failedAt: null,
    });
  });

  it("does not mutate anything shared — repeated calls give equal results", () => {
    const a = buildVariationPositions(ITALIAN, ["c3", "Nf6", "d4"]);
    const b = buildVariationPositions(ITALIAN, ["c3", "Nf6", "d4"]);
    expect(a).toEqual(b);
  });
});

describe("move card lines replay from the right position", () => {
  // Player (White) plays 4.d3 instead of the engine's 4.c3.
  const preResult = {
    bestMove: "c2c3",
    pv: ["c2c3", "g8f6", "d2d4", "e5d4", "c3d4"],
    scoreCp: 60,
    isMate: false,
  };
  const postResult = {
    bestMove: "g8f6",
    pv: ["g8f6", "b1c3", "d7d6", "c1g5", "h7h6"],
    scoreCp: 150, // from Black's side to move → White −1.50 → "Mistake"/"Blunder"-ish
    isMate: false,
  };
  const card = buildMyMoveCard(ITALIAN, "d3", preResult, postResult, 1200, 0);

  it("bestLine applies to preFen (before the player's move)", () => {
    expect(card.preFen).toBe(ITALIAN);
    expect(card.bestLine[0]).toBe("c3");
    const result = buildVariationPositions(card.preFen, card.bestLine);
    expect(result.failedAt).toBeNull();
    expect(result.positions).toHaveLength(card.bestLine.length);
  });

  it("punishmentLine applies to postFen (after the player's move)", () => {
    expect(card.postFen).toBe(fenAfter(ITALIAN, ["d3"]));
    const result = buildVariationPositions(card.postFen, card.punishmentLine);
    expect(result.failedAt).toBeNull();
    expect(result.positions.map((p) => p.san)).toEqual(card.punishmentLine);
  });

  it("the card's displayed best line equals [bestMove, ...line]", () => {
    expect(card.suggestion).not.toBeNull();
    expect([card.suggestion.bestMove, ...card.suggestion.line]).toEqual(
      card.bestLine,
    );
  });

  it("replaying the best line from the wrong FEN fails gracefully", () => {
    const wrong = buildVariationPositions(card.postFen, card.bestLine);
    expect(wrong.failedAt).toBe(0);
    expect(wrong.positions).toEqual([]);
  });
});

describe("variation preview state", () => {
  const base = {
    fen: START,
    moveHistory: [],
    viewIndex: null,
    isLiveMode: true,
  };
  const preview = createVariationPreview({
    cardKey: "k",
    kind: "punishment",
    startFen: START,
    moves: ["e4", "e5", "Nf3", "Nc6"],
    step: 2,
    base,
  });

  it("creates a preview at the requested step", () => {
    expect(preview.step).toBe(2);
    expect(getVariationFrame(preview)).toEqual({
      fen: fenAfter(START, ["e4", "e5"]),
      lastMove: { from: "e7", to: "e5" },
      step: 2,
      total: 4,
      san: "e5",
    });
  });

  it("returns null when nothing in the line applies", () => {
    expect(
      createVariationPreview({
        cardKey: "k",
        kind: "best",
        startFen: START,
        moves: ["Ke2"],
        step: 1,
        base,
      }),
    ).toBeNull();
  });

  it("clamps a requested step beyond the applied moves to the last one", () => {
    const partial = createVariationPreview({
      cardKey: "k",
      kind: "best",
      startFen: START,
      moves: ["e4", "e5", "Ke3"],
      step: 3,
      base,
    });
    expect(partial.positions).toHaveLength(2);
    expect(partial.failedAt).toBe(2);
    expect(partial.step).toBe(2);
  });

  it("steps within [0, total] and step 0 shows the start position", () => {
    expect(clampStep(-3, 4)).toBe(0);
    expect(clampStep(9, 4)).toBe(4);
    expect(clampStep(Number.NaN, 4)).toBe(4);
    let p = stepVariationPreview(preview, -1);
    expect(p.step).toBe(1);
    p = stepVariationPreview(p, -1);
    expect(getVariationFrame(p)).toMatchObject({
      fen: START,
      lastMove: null,
      step: 0,
    });
    expect(stepVariationPreview(p, -1)).toBe(p); // no-op at the start
    const end = stepVariationPreview(preview, 10);
    expect(end.step).toBe(4);
    expect(stepVariationPreview(end, 1)).toBe(end);
    expect(stepVariationPreview(null, 1)).toBeNull();
  });

  it("is only current while the real game is unchanged", () => {
    expect(isVariationPreviewCurrent(preview, base)).toBe(true);
    expect(
      isVariationPreviewCurrent(preview, { ...base, fen: "changed" }),
    ).toBe(false);
    // New game / undo replace the moveHistory array even if the FEN matches
    expect(
      isVariationPreviewCurrent(preview, { ...base, moveHistory: [] }),
    ).toBe(false);
    expect(isVariationPreviewCurrent(preview, { ...base, viewIndex: 0 })).toBe(
      false,
    );
    expect(
      isVariationPreviewCurrent(preview, { ...base, isLiveMode: false }),
    ).toBe(false);
    expect(isVariationPreviewCurrent(null, base)).toBe(false);
  });
});

describe("arrows: programmatic vs user-drawn", () => {
  const bestMoveArrows = [
    { startSquare: "e2", endSquare: "e4", color: "#22c55e" },
  ];
  const preview = createVariationPreview({
    cardKey: "k",
    kind: "punishment",
    startFen: START,
    moves: ["e4", "e5"],
    step: 2,
    base: {},
  });

  it("the preview arrow marks the last shown move in the line's colour", () => {
    expect(getVariationArrow(preview)).toEqual({
      startSquare: "e7",
      endSquare: "e5",
      color: PREVIEW_ARROW_COLORS.punishment,
    });
    expect(getVariationArrow({ ...preview, step: 0 })).toBeNull();
  });

  it("selects which programmatic arrows go to the board's arrows prop", () => {
    expect(
      selectProgrammaticArrows({
        trainingBoard: { isTrainingActive: false },
        variationPreview: null,
        bestMoveArrows,
      }),
    ).toBe(bestMoveArrows);
    expect(
      selectProgrammaticArrows({
        trainingBoard: { isTrainingActive: false },
        variationPreview: preview,
        bestMoveArrows,
      }),
    ).toEqual([getVariationArrow(preview)]);
    const trainingArrows = [{ startSquare: "a2", endSquare: "a4" }];
    expect(
      selectProgrammaticArrows({
        trainingBoard: { isTrainingActive: true, arrows: trainingArrows },
        variationPreview: preview,
        bestMoveArrows,
      }),
    ).toBe(trainingArrows);
  });

  it("user arrows are cleared by left click and by moves; programmatic ones are props", () => {
    expect(USER_ARROW_BOARD_OPTIONS).toEqual({
      allowDrawingArrows: true,
      clearArrowsOnClick: true,
      clearArrowsOnPositionChange: true,
    });
  });
});

describe("preview strings", () => {
  it("exist in RU and EN with interpolation", async () => {
    const { TRANSLATIONS, t } = await import("./i18n");
    const keys = Object.keys(TRANSLATIONS.ru).filter((k) =>
      k.startsWith("preview."),
    );
    expect(keys.length).toBeGreaterThanOrEqual(8);
    for (const key of keys) expect(TRANSLATIONS.en[key]).toBeTruthy();
    expect(
      t("preview.title", { line: "Лучше было", step: 2, total: 5 }, "ru"),
    ).toBe("Просмотр варианта: Лучше было, ход 2 из 5");
    expect(t("preview.exit", {}, "en")).toBe("Back to game");
  });
});

describe("AI coach demonstrations stay in the preview", () => {
  const base = {
    fen: START,
    moveHistory: [],
    viewIndex: null,
    isLiveMode: true,
  };
  // Position an AI might "demonstrate" — Black to move, unrelated to the game.
  const DEMO =
    "r1bqk2r/pppp1ppp/2n2n2/4P3/1b1N4/2N5/PPP2PPP/R1BQKB1R b KQkq - 0 6";

  it("a bare position preview shows the FEN without moves", () => {
    const preview = createPositionPreview({ kind: "ai", startFen: DEMO, base });
    expect(preview).toMatchObject({ kind: "ai", positions: [], step: 0 });
    expect(getVariationFrame(preview)).toMatchObject({
      fen: DEMO,
      lastMove: null,
      total: 0,
    });
    expect(
      createPositionPreview({ kind: "ai", startFen: "nonsense", base }),
    ).toBeNull();
  });

  it("demonstration moves are appended to the preview, illegal ones ignored", () => {
    let preview = createPositionPreview({ kind: "ai", startFen: START, base });
    preview = appendMoveToPreview(preview, "e4");
    preview = appendMoveToPreview(preview, "e5");
    expect(preview.positions.map((p) => p.san)).toEqual(["e4", "e5"]);
    expect(preview.step).toBe(2);
    expect(getVariationArrow(preview)).toMatchObject({
      startSquare: "e7",
      endSquare: "e5",
      color: PREVIEW_ARROW_COLORS.ai,
    });
    expect(appendMoveToPreview(preview, "Ke3")).toBe(preview);
    expect(appendMoveToPreview(null, "e4")).toBeNull();
  });

  it("preview works outside live mode as long as the game is unchanged", () => {
    const training = { ...base, isLiveMode: false };
    const preview = createPositionPreview({
      kind: "ai",
      startFen: DEMO,
      base: training,
    });
    expect(isVariationPreviewCurrent(preview, training)).toBe(true);
    expect(isVariationPreviewCurrent(preview, base)).toBe(false);
  });
});

describe("exploring other moves from an old position", () => {
  const base = { fen: "real", moveHistory: [], viewIndex: 1, isLiveMode: true };
  const AFTER_E4_E5 = fenAfter(START, ["e4", "e5"]);

  it("starts an own line from the reviewed position without touching it", () => {
    const preview = explorePreviewMove(
      null,
      { from: "g1", to: "f3" },
      { displayFen: AFTER_E4_E5, base },
    );
    expect(preview).toMatchObject({ kind: "explore", step: 1, base });
    expect(preview.startFen).toBe(AFTER_E4_E5);
    expect(getVariationFrame(preview)).toMatchObject({
      san: "Nf3",
      lastMove: { from: "g1", to: "f3" },
    });
    expect(
      explorePreviewMove(null, { from: "g1", to: "g3" }, { displayFen: START }),
    ).toBeNull();
  });

  it("continues, follows and branches a previewed line", () => {
    const line = createVariationPreview({
      cardKey: "card",
      kind: "best",
      startFen: START,
      moves: ["e4", "e5", "Nf3", "Nc6"],
      step: 1,
      base,
    });
    // Same as the line's next move → just step forward, line kept.
    const followed = explorePreviewMove(line, { from: "e7", to: "e5" });
    expect(followed).toMatchObject({ kind: "best", cardKey: "card", step: 2 });
    expect(followed.positions).toHaveLength(4);
    // Different move → branch: keep e4, drop the rest, append c5.
    const branched = explorePreviewMove(line, { from: "c7", to: "c5" });
    expect(branched).toMatchObject({ kind: "explore", cardKey: null, step: 2 });
    expect(branched.positions.map((p) => p.san)).toEqual(["e4", "c5"]);
    expect(branched.base).toBe(base);
    // Illegal move → null, nothing changes.
    expect(explorePreviewMove(line, { from: "e4", to: "e6" })).toBeNull();
  });

  it("auto-promotes a pawn reaching the last rank to a queen", () => {
    const fen = "8/P7/8/8/8/8/8/k6K w - - 0 1";
    expect(playBoardMove(fen, { from: "a7", to: "a8" })).toMatchObject({
      san: "a8=Q+",
    });
    expect(playBoardMove("garbage", { from: "a7", to: "a8" })).toBeNull();
  });
});

describe("numbered move label in the preview bar", () => {
  it("shows the real move number, with … for Black", async () => {
    const { getVariationMoveLabel } = await import("./variation-preview");
    const preview = createVariationPreview({
      cardKey: "k",
      kind: "best",
      startFen: START,
      moves: ["e4", "e5", "Nf3"],
      step: 2,
      base: {},
    });
    expect(getVariationMoveLabel(preview)).toBe("1... e5");
    expect(getVariationMoveLabel(stepVariationPreview(preview, 1))).toBe(
      "2. Nf3",
    );
    expect(getVariationMoveLabel(stepVariationPreview(preview, -2))).toBeNull();
  });
});

describe("overlayStep for mid-line walkthrough overlays", () => {
  it("shows overlayArrows and overlaySquares on the specified step and hides them on other steps", async () => {
    const { selectOverlaySquares } = await import("./variation-preview");
    const overlayArrow = {
      startSquare: "c4",
      endSquare: "f7",
      color: "rgba(239, 68, 68, 0.85)",
    };
    const preview = createVariationPreview({
      cardKey: "walk",
      kind: "best",
      startFen: START,
      moves: ["e4", "e5", "Nf3", "Nc6"],
      step: 1,
      overlayStep: 1,
      overlayArrows: [overlayArrow],
      overlaySquares: ["f7"],
      base: {},
    });

    expect(
      selectProgrammaticArrows({ variationPreview: preview }),
    ).toContainEqual(overlayArrow);
    expect(selectOverlaySquares(preview)).toEqual(["f7"]);

    const stepped = stepVariationPreview(preview, 1);
    expect(
      selectProgrammaticArrows({ variationPreview: stepped }),
    ).not.toContainEqual(overlayArrow);
    expect(selectOverlaySquares(stepped)).toEqual([]);
  });
});

describe("extendVariationPreview and explorePreviewSanMove", () => {
  const base = {
    fen: START,
    moveHistory: [],
    viewIndex: null,
    isLiveMode: true,
  };

  it("extends a preview line from its end and advances by 1 step", async () => {
    const { extendVariationPreview } = await import("./variation-preview");
    const preview = createVariationPreview({
      cardKey: "my-move-5",
      kind: "best",
      startFen: START,
      moves: ["e4", "e6", "d4", "d5", "e5"],
      step: 5,
      base,
    });
    const { preview: extended, addedCount } = extendVariationPreview(preview, [
      "c5",
      "c3",
      "Nc6",
      "Nf3",
    ]);
    expect(addedCount).toBe(4);
    expect(extended.positions.map((p) => p.san)).toEqual([
      "e4",
      "e6",
      "d4",
      "d5",
      "e5",
      "c5",
      "c3",
      "Nc6",
      "Nf3",
    ]);
    // Steps immediately to the first newly calculated move (5... c5)
    expect(extended.step).toBe(6);
    expect(getVariationFrame(extended).san).toBe("c5");
  });

  it("extends from a mid-line step by replacing the tail", async () => {
    const { extendVariationPreview } = await import("./variation-preview");
    const preview = createVariationPreview({
      cardKey: "c",
      kind: "best",
      startFen: START,
      moves: ["e4", "e5", "Nf3", "Nc6"],
      step: 2,
      base,
    });
    const { preview: extended, addedCount } = extendVariationPreview(preview, [
      "Nc3",
      "Nf6",
    ]);
    expect(addedCount).toBe(2);
    expect(extended.positions.map((p) => p.san)).toEqual([
      "e4",
      "e5",
      "Nc3",
      "Nf6",
    ]);
    expect(extended.step).toBe(3);
  });

  it("returns unchanged preview when continuation has no legal moves", async () => {
    const { extendVariationPreview } = await import("./variation-preview");
    const preview = createVariationPreview({
      cardKey: "c",
      kind: "best",
      startFen: START,
      moves: ["e4"],
      step: 1,
      base,
    });
    const { preview: same, addedCount } = extendVariationPreview(preview, [
      "Ke8",
    ]);
    expect(addedCount).toBe(0);
    expect(same).toBe(preview);
  });

  it("explores SAN moves from Opening Explorer including castling", async () => {
    const { explorePreviewSanMove } = await import("./variation-preview");
    const castleFen =
      "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4";
    const started = explorePreviewSanMove(null, "O-O", {
      displayFen: castleFen,
      base,
    });
    expect(started).toMatchObject({ kind: "explore", step: 1 });
    expect(getVariationFrame(started)).toMatchObject({
      san: "O-O",
      lastMove: { from: "e1", to: "g1" },
    });

    const continued = explorePreviewSanMove(started, "d6");
    expect(continued.positions.map((p) => p.san)).toEqual(["O-O", "d6"]);
    expect(continued.step).toBe(2);
    expect(explorePreviewSanMove(continued, "IllegalMove")).toBeNull();
  });
});
