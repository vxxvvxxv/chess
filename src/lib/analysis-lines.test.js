import { describe, expect, it } from "vitest";

import { buildAnalysisLines } from "./chess-helpers";

const BLACK_TO_MOVE =
  "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

describe("buildAnalysisLines", () => {
  it("formats top lines with colour markers and White-perspective scores", () => {
    const rows = buildAnalysisLines(
      {
        lines: [
          { pv: ["c7c5", "g1f3"], scoreCp: 30, isMate: false },
          { pv: ["e7e5", "g1f3"], scoreCp: -20, isMate: false },
        ],
      },
      BLACK_TO_MOVE,
    );

    // Black to move: +30 for Black is -0.3 from White's point of view.
    expect(rows).toEqual(["🟢①  1... c5 2. Nf3  -0.3", "🔵②  1... e5 2. Nf3  +0.2"]);
  });

  it("shows mates with the winning side's sign and skips empty lines", () => {
    const rows = buildAnalysisLines(
      {
        lines: [
          { pv: ["e2e4"], isMate: true, mateIn: 3, scoreCp: null },
          { pv: [], scoreCp: 10 },
        ],
      },
      START_FEN,
    );
    expect(rows).toEqual(["🟢①  1. e4  #3"]);
  });
});
