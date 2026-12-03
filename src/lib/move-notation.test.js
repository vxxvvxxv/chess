import { describe, expect, it } from "vitest";

import {
  formatLine,
  formatMoveWithNumber,
  moveNumberPrefix,
  numberMoves,
  prefixForMove,
} from "./move-notation";

const WHITE_11 =
  "r1bq1rk1/p1p2ppp/5n2/3pb1B1/8/2N5/PPP1BPPP/R2Q1RK1 w - - 0 11";
const BLACK_11 = "r1bq1rk1/p1p2ppp/5n2/3Nb1B1/8/8/PPP1BPPP/R2Q1RK1 b - - 0 11";

describe("move numbers like lichess / chess.com", () => {
  it("prefixes a single move by side", () => {
    expect(moveNumberPrefix(WHITE_11)).toBe("11. ");
    expect(moveNumberPrefix(BLACK_11)).toBe("11... ");
    expect(formatMoveWithNumber(BLACK_11, "Qxd5")).toBe("11... Qxd5");
    expect(formatMoveWithNumber("garbage", "Qxd5")).toBe("Qxd5");
    expect(prefixForMove(7, "b")).toBe("7... ");
    expect(prefixForMove(7, "w")).toBe("7. ");
    expect(prefixForMove(undefined, "w")).toBe("");
  });

  it("numbers lines: White moves and a first Black move only", () => {
    expect(formatLine(BLACK_11, ["Qxd5", "Bf3", "Qxd1", "Raxd1"])).toBe(
      "11... Qxd5 12. Bf3 Qxd1 13. Raxd1",
    );
    expect(formatLine(WHITE_11, ["Bxf6", "Qxf6", "Nxd5"])).toBe(
      "11. Bxf6 Qxf6 12. Nxd5",
    );
    expect(numberMoves(BLACK_11, ["Qxd5", "Bf3"])).toEqual([
      { san: "Qxd5", prefix: "11... " },
      { san: "Bf3", prefix: "12. " },
    ]);
    expect(numberMoves(undefined, ["e4"])).toEqual([{ san: "e4", prefix: "" }]);
    expect(formatLine(WHITE_11, [])).toBe("");
  });
});
