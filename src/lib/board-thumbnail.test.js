import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  CATALOGS,
  withCatalogFens,
} from "../../scripts/build-catalog-fens.mjs";

import {
  parseFenPlacement,
  quizThumbnailFen,
  tutorialThumbnailFen,
} from "./board-thumbnail";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

describe("parseFenPlacement", () => {
  it("reads all 32 pieces of the start position", () => {
    const pieces = parseFenPlacement(START);
    expect(pieces).toHaveLength(32);
    expect(pieces).toContainEqual({
      square: "a8",
      file: 0,
      rank: 7,
      piece: "bR",
    });
    expect(pieces).toContainEqual({
      square: "e1",
      file: 4,
      rank: 0,
      piece: "wK",
    });
  });

  it("handles empty-square digits", () => {
    expect(parseFenPlacement("8/8/8/3k4/8/8/8/4K3 w - - 0 1")).toEqual([
      { square: "d5", file: 3, rank: 4, piece: "bK" },
      { square: "e1", file: 4, rank: 0, piece: "wK" },
    ]);
  });

  it("returns nothing for malformed input", () => {
    expect(parseFenPlacement(null)).toEqual([]);
    expect(parseFenPlacement("8/8/8")).toEqual([]);
    expect(parseFenPlacement("9/8/8/8/8/8/8/8 w - - 0 1")).toEqual([]);
    expect(parseFenPlacement("x7/8/8/8/8/8/8/8 w - - 0 1")).toEqual([]);
  });
});

describe("thumbnail positions", () => {
  it("plays a lesson's steps and stops at an illegal one", () => {
    const fen = tutorialThumbnailFen({
      steps: [{ san: "e4" }, { san: "e5" }, { san: "Ke3" }, { san: "Nf3" }],
    });
    expect(fen).toBe(
      "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2",
    );
  });

  it("uses a quiz's own FEN", () => {
    expect(quizThumbnailFen({ fen: ` ${START} ` })).toBe(START);
    expect(quizThumbnailFen({})).toBeNull();
  });
});

describe("catalog indexes", () => {
  // Fails when lessons / quizzes changed without re-running
  // `node scripts/build-catalog-fens.mjs`.
  it.each(CATALOGS)("$dir/index.json has up-to-date fens", ({ dir, fenOf }) => {
    const base = path.resolve(process.cwd(), "public", dir);
    const text = readFileSync(path.join(base, "index.json"), "utf8");
    const expected = withCatalogFens(text, (file) =>
      fenOf(
        JSON.parse(readFileSync(path.join(base, path.basename(file)), "utf8")),
      ),
    );
    expect(text).toBe(expected);
    for (const item of JSON.parse(text).items) {
      expect(parseFenPlacement(item.fen).length).toBeGreaterThan(1);
    }
  });
});
