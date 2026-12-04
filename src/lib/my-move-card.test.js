import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildMyMoveCard } from "./intelligence";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const AFTER_A4_FEN =
  "rnbqkbnr/pppppppp/8/8/P7/8/1PPPPPPP/RNBQKBNR b KQkq - 0 1";

const createStorage = () => {
  const values = new Map();
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
};

describe("buildMyMoveCard", () => {
  beforeEach(() => {
    const storage = createStorage();
    storage.setItem("chess-coach-language", "en");
    vi.stubGlobal("localStorage", storage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const preResult = {
    bestMove: "e2e4",
    scoreCp: 40,
    isMate: false,
    mateIn: null,
    pv: ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5", "a7a6", "b5a4"],
  };
  const postResult = {
    bestMove: "e7e5",
    scoreCp: 30,
    isMate: false,
    mateIn: null,
    pv: ["e7e5", "e2e4", "g8f6", "b1c3", "f8c5", "g1f3", "d7d6"],
  };

  it("returns 6-ply best and punishment lines plus UCI fields", () => {
    const card = buildMyMoveCard(
      START_FEN,
      "a4",
      preResult,
      postResult,
      1200,
      0,
      AFTER_A4_FEN,
    );

    expect(card.preFen).toBe(START_FEN);
    expect(card.postFen).toBe(AFTER_A4_FEN);
    expect(card.bestLine).toEqual(["e4", "e5", "Nf3", "Nc6", "Bb5", "a6"]);
    expect(card.punishmentLine).toEqual([
      "e5",
      "e4",
      "Nf6",
      "Nc3",
      "Bc5",
      "Nf3",
    ]);
    expect(card.bestMoveUci).toBe("e2e4");
    expect(card.punishmentMoveUci).toBe("e7e5");
  });

  it("derives postFen from the move when the caller does not pass it", () => {
    const card = buildMyMoveCard(START_FEN, "a4", preResult, postResult);
    expect(card.postFen).toBe(AFTER_A4_FEN);
    expect(card.punishmentLine[0]).toBe("e5");
  });

  it("leaves the punishment line empty when the move cannot be replayed", () => {
    const card = buildMyMoveCard(START_FEN, "Qh5", preResult, postResult);
    expect(card.postFen).toBeNull();
    expect(card.punishmentLine).toEqual([]);
  });

  it("rates ordinary top-engine moves as Best and tactical sacrifices as Brilliant", () => {
    // Ordinary top-engine move (7. Na3) -> Best (not Brilliant)
    const frenchPreFen =
      "r1bqk2r/1p2nppp/p1n1p3/2ppP3/3P4/2PB1N2/PP3PPP/RNBQK2R w KQkq - 1 7";
    const ordinaryCard = buildMyMoveCard(
      frenchPreFen,
      "Na3",
      { bestMove: "b1a3", scoreCp: 45, isMate: false, mateIn: null, pv: ["b1a3"] },
      { bestMove: "c5d4", scoreCp: -45, isMate: false, mateIn: null, pv: ["c5d4"] },
    );
    expect(ordinaryCard.quality).toBe("Best");

    // Greek Gift sacrifice (8. Bxh7+) -> Brilliant
    const greekGiftFen =
      "rnbq1rk1/ppp2ppp/4pn2/3pP3/3P4/2NB1N2/PPP2PPP/R1BQK2R w KQ - 1 8";
    const sacCard = buildMyMoveCard(
      greekGiftFen,
      "Bxh7+",
      { bestMove: "d3h7", scoreCp: 220, isMate: false, mateIn: null, pv: ["d3h7"] },
      { bestMove: "g8h7", scoreCp: -220, isMate: false, mateIn: null, pv: ["g8h7"] },
    );
    expect(sacCard.quality).toBe("Brilliant");
  });
});
