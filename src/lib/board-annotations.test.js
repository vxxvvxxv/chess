import { describe, expect, it } from "vitest";

import {
  BOARD_MARKER_RULE,
  describePositionForAi,
  findBoardMarkers,
  maskBoardMarkers,
  parseLineText,
  renderLineMarkers,
  resolveMarkerLine,
  stripBoardMarkers,
} from "./board-annotations";

const TEXT =
  "Слон давит на f7 {{arrow:c4-f7}}, а пешки d5 и e4 {{mark:d5, e4}} мешают. {{arrows: d1-h5,c4->f7}}";

describe("board markers", () => {
  it("finds arrows and squares with offsets", () => {
    const markers = findBoardMarkers(TEXT);
    expect(markers).toHaveLength(3);
    expect(markers[0].arrows).toEqual([
      expect.objectContaining({ startSquare: "c4", endSquare: "f7" }),
    ]);
    expect(markers[1].squares).toEqual(["d5", "e4"]);
    expect(markers[2].arrows.map((a) => a.startSquare + a.endSquare)).toEqual([
      "d1h5",
      "c4f7",
    ]);
    expect(TEXT.slice(markers[0].start, markers[0].end)).toBe(
      " {{arrow:c4-f7}}",
    );
  });

  it("strips markers for display and masks them keeping offsets", () => {
    expect(stripBoardMarkers(TEXT)).toBe(
      "Слон давит на f7, а пешки d5 и e4 мешают.",
    );
    const masked = maskBoardMarkers(TEXT);
    expect(masked).toHaveLength(TEXT.length);
    expect(masked).not.toContain("c4");
    expect(stripBoardMarkers("без маркеров")).toBe("без маркеров");
  });

  it("ignores malformed markers and documents the syntax for the AI", () => {
    expect(findBoardMarkers("{{arrow:z9-f7}} {{mark:}}")).toEqual([]);
    expect(BOARD_MARKER_RULE).toContain("{{arrow:c4-f7}}");
    expect(BOARD_MARKER_RULE).toContain("{{mark:d5,e4}}");
  });
});

describe("line markers", () => {
  // 1.e4 c5 2.Nc3 Nc6 3.Nf3 e5 4.Nd5 d6 5.c3 Nf6 6.Bc4 h6 — White to move.
  const GAME =
    "r1bqkb1r/pp3pp1/2np1n1p/2pNp3/2B1P3/2P2N2/PP1P1PPP/R1BQK2R w KQkq - 0 7";

  it("parses SAN with move numbers and annotations", () => {
    expect(parseLineText("7. d4 cxd4 8.cxd4 Nxd5! 9. exd5")).toEqual({
      sans: ["d4", "cxd4", "cxd4", "Nxd5", "exd5"],
      firstNumber: 7,
      firstSide: "w",
    });
    expect(parseLineText("12... Qxd5 0-0").firstSide).toBe("b");
    expect(parseLineText("12... Qxd5 0-0").sans).toEqual(["Qxd5", "O-O"]);
  });

  it("keeps only the legal moves and drops impossible lines", () => {
    expect(
      resolveMarkerLine(parseLineText("7. d4 cxd4 8. cxd4 Nxd5"), [GAME]),
    ).toEqual({
      startFen: GAME,
      moves: ["d4", "cxd4", "cxd4", "Nxd5"],
      complete: true,
    });
    // 7.Nxf7 is impossible here (no knight reaches f7).
    expect(resolveMarkerLine(parseLineText("7. Nxf7 Kxf7"), [GAME])).toBe(null);
    expect(
      resolveMarkerLine(parseLineText("7. d4 Qxh1"), [GAME]),
    ).toMatchObject({ moves: ["d4"], complete: false });
  });

  it("renders line markers as ▶ links for the chat and drops the rest", () => {
    const { text, lines } = renderLineMarkers(
      "Вот {{line:7. d4 cxd4}} план, а {{line:7. Nxf7}} нет {{mark:d5}}.",
      [GAME],
    );
    expect(text).toBe("Вот [▶ 7. d4 cxd4](#ai-line-0) план, а нет.");
    expect(lines).toHaveLength(1);
    expect(stripBoardMarkers("a {{line:7. d4}} b")).toBe("a b");
  });

  it("spells out pieces and legal moves for the AI prompt", () => {
    const facts = describePositionForAi(GAME);
    expect(facts).toContain("White pieces: Ke1 Qd1");
    expect(facts).toContain("Nd5");
    expect(facts).toMatch(/Legal moves for White: .*Nxf6\+/);
    expect(facts).not.toContain("Nxf7");
  });
});
