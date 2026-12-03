import { describe, expect, it } from "vitest";

import {
  BOARD_MARKER_RULE,
  findBoardMarkers,
  maskBoardMarkers,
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
