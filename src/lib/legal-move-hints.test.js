import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";

import { getLegalMovesForSquare } from "./chess-helpers";

const toTargets = (game, square) =>
  getLegalMovesForSquare(game, square)
    .map((m) => m.to)
    .sort();

describe("getLegalMovesForSquare (all piece types)", () => {
  it("returns empty array for undefined, invalid, empty, or opponent squares", () => {
    const game = new Chess();
    expect(getLegalMovesForSquare(game, undefined)).toEqual([]);
    expect(getLegalMovesForSquare(game, null)).toEqual([]);
    expect(getLegalMovesForSquare(game, "")).toEqual([]);
    expect(getLegalMovesForSquare(game, "e4")).toEqual([]); // empty square
    expect(getLegalMovesForSquare(game, "e7")).toEqual([]); // black pawn on white's turn
  });

  it("Bishop moves ONLY along diagonals (never ranks/files or other pieces' moves)", () => {
    // Open center: White bishop on d4, White queen on a1, White rook on h1, kings on e1/e8
    const game = new Chess("4k3/8/8/8/3B4/8/8/Q3K2R w - - 0 1");
    const targets = toTargets(game, "d4");
    expect(targets).toEqual(
      ["a7", "b2", "b6", "c3", "c5", "e3", "e5", "f2", "f6", "g1", "g7", "h8"].sort(),
    );
    // Must NOT include vertical/horizontal squares from d4
    expect(targets).not.toContain("d5");
    expect(targets).not.toContain("d3");
    expect(targets).not.toContain("e4");
    expect(targets).not.toContain("c4");
  });

  it("Rook moves ONLY along ranks and files", () => {
    const game = new Chess("4k3/8/8/8/3R4/8/8/4K3 w - - 0 1");
    const targets = toTargets(game, "d4");
    expect(targets).toEqual(
      [
        "a4", "b4", "c4", "e4", "f4", "g4", "h4",
        "d1", "d2", "d3", "d5", "d6", "d7", "d8",
      ].sort(),
    );
    expect(targets).not.toContain("e5");
    expect(targets).not.toContain("c3");
  });

  it("Knight moves ONLY in L-shapes", () => {
    const game = new Chess("4k3/8/8/8/3N4/8/8/4K3 w - - 0 1");
    expect(toTargets(game, "d4")).toEqual(
      ["b3", "b5", "c2", "c6", "e2", "e6", "f3", "f5"].sort(),
    );
  });

  it("Queen moves along diagonals, ranks, and files", () => {
    const game = new Chess("4k3/8/8/8/3Q4/8/8/4K3 w - - 0 1");
    const targets = toTargets(game, "d4");
    expect(targets).toHaveLength(27);
    expect(targets).toContain("d8");
    expect(targets).toContain("h4");
    expect(targets).toContain("h8");
    expect(targets).toContain("a1");
    expect(targets).not.toContain("e6"); // knight square
  });

  it("Pawn moves forward 1/2 squares and captures diagonally (including en passant)", () => {
    const game = new Chess();
    expect(toTargets(game, "e2")).toEqual(["e3", "e4"]);
    expect(toTargets(game, "c1")).toEqual([]); // blocked bishop on starting square

    // En passant capture
    const epGame = new Chess("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1");
    expect(toTargets(epGame, "e5")).toEqual(["d6", "e6"]);
  });

  it("King moves 1 square safely and castles when legal", () => {
    const game = new Chess("4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1");
    expect(toTargets(game, "e1")).toEqual(
      ["c1", "d1", "d2", "e2", "f1", "f2", "g1"].sort(),
    );
  });

  it("respects absolute pins (pinned bishop cannot leave pin line)", () => {
    // White king e1, White bishop e2, Black rook e8 -> bishop is pinned on e-file, cannot move diagonally
    const game = new Chess("4r1k1/8/8/8/8/8/4B3/4K3 w - - 0 1");
    expect(toTargets(game, "e2")).toEqual([]);
  });
});
