import { describe, expect, it } from "vitest";

import {
  ANALYSIS_LINE_COLORS,
  ANALYSIS_REPLY_COLOR,
  buildAnalysisArrows,
} from "./engine-arrows";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

describe("buildAnalysisArrows", () => {
  it("draws the first move of each top line plus the reply in the main line", () => {
    const arrows = buildAnalysisArrows(
      {
        lines: [
          { pv: ["e2e4", "e7e5", "g1f3"] },
          { pv: ["d2d4", "d7d5"] },
          { pv: ["g1f3", "g8f6"] },
        ],
      },
      START_FEN,
    );

    expect(arrows).toEqual([
      { startSquare: "e2", endSquare: "e4", color: ANALYSIS_LINE_COLORS[0] },
      { startSquare: "e7", endSquare: "e5", color: ANALYSIS_REPLY_COLOR },
      { startSquare: "d2", endSquare: "d4", color: ANALYSIS_LINE_COLORS[1] },
      { startSquare: "g1", endSquare: "f3", color: ANALYSIS_LINE_COLORS[2] },
    ]);
  });

  it("skips illegal or stale moves and duplicate arrows", () => {
    const arrows = buildAnalysisArrows(
      {
        lines: [
          { pv: ["e2e4", "e2e4"] }, // reply is illegal
          { pv: ["e2e4"] }, // duplicate of line 1
          { pv: ["a1a8"] }, // illegal
        ],
      },
      START_FEN,
    );

    expect(arrows).toEqual([
      { startSquare: "e2", endSquare: "e4", color: ANALYSIS_LINE_COLORS[0] },
    ]);
  });

  it("falls back to the main pv and can omit the reply", () => {
    expect(
      buildAnalysisArrows({ pv: ["e2e4", "e7e5"] }, START_FEN, {
        includeReply: false,
      }),
    ).toEqual([
      { startSquare: "e2", endSquare: "e4", color: ANALYSIS_LINE_COLORS[0] },
    ]);
  });

  it("returns no arrows for an invalid FEN or empty result", () => {
    expect(buildAnalysisArrows({ lines: [] }, "not a fen")).toEqual([]);
    expect(buildAnalysisArrows(null, START_FEN)).toEqual([]);
  });
});
