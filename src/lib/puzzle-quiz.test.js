import { readdirSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  isExpectedMove,
  numberedSolution,
  quizHintMarks,
  solutionArrows,
  solutionToSan,
  solutionToUci,
  uciToSan,
} from "@/lib/puzzle-quiz";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const FOOLS_MATE_FEN =
  "rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq g3 0 2";

describe("puzzle quiz helpers", () => {
  it("converts a UCI move to SAN", () => {
    expect(uciToSan(START, "e2e4")).toBe("e4");
    expect(uciToSan(FOOLS_MATE_FEN, "d8h4")).toBe("Qh4#");
    expect(uciToSan(START, "e2e5")).toBe("");
    expect(uciToSan(START, "nonsense")).toBe("");
    expect(uciToSan("", "e2e4")).toBe("");
  });

  it("converts a promotion with its piece", () => {
    const fen = "8/4P2k/8/8/8/8/8/7K w - - 0 1";
    expect(uciToSan(fen, "e7e8q")).toBe("e8=Q");
    expect(uciToSan(fen, "e7e8n")).toBe("e8=N");
  });

  it("converts a whole line and stops at an illegal move", () => {
    expect(solutionToSan(START, ["e2e4", "e7e5", "g1f3"])).toEqual([
      "e4",
      "e5",
      "Nf3",
    ]);
    expect(solutionToSan(START, ["e2e4", "e7e4", "g1f3"])).toEqual(["e4"]);
    expect(solutionToSan("broken", ["e2e4"])).toEqual([]);
    expect(solutionToSan(START, null)).toEqual([]);
  });

  it("accepts SAN entries and normalises the line to UCI", () => {
    expect(solutionToSan(START, ["e4", "e7e5", "Nf3"])).toEqual([
      "e4",
      "e5",
      "Nf3",
    ]);
    expect(solutionToUci(START, ["e4", "e7e5", "Nf3"])).toEqual([
      "e2e4",
      "e7e5",
      "g1f3",
    ]);
    expect(
      solutionToUci("8/4P2k/8/8/8/8/8/7K w - - 0 1", ["e8=Q"]),
    ).toEqual(["e7e8q"]);
    expect(solutionToUci(START, ["Nf6"])).toEqual([]);
  });

  it("numbers the line from the puzzle's start position", () => {
    expect(numberedSolution(START, ["e2e4", "e7e5", "g1f3"])).toEqual([
      { san: "e4", prefix: "1. " },
      { san: "e5", prefix: "" },
      { san: "Nf3", prefix: "2. " },
    ]);
    // Black to move: the first move gets "N...", later White moves "N+1."
    expect(numberedSolution(FOOLS_MATE_FEN, ["d8h4"])).toEqual([
      { san: "Qh4#", prefix: "2... " },
    ]);
  });

  it("builds graduated hint marks for the expected move", () => {
    expect(quizHintMarks(START, "g1f3", 1)).toEqual({
      squares: [],
      arrows: [],
    });
    expect(quizHintMarks(START, "g1f3", 2)).toEqual({
      squares: ["g1"],
      arrows: [],
    });
    const marks = quizHintMarks(START, "g1f3", 3);
    expect(marks.squares).toEqual(["g1"]);
    expect(marks.arrows).toHaveLength(1);
    expect(marks.arrows[0]).toMatchObject({
      startSquare: "g1",
      endSquare: "f3",
    });
    expect(quizHintMarks(START, undefined, 3)).toEqual({
      squares: [],
      arrows: [],
    });
  });

  it("matches the expected move by squares", () => {
    expect(isExpectedMove("e2e4", "e2", "e4")).toBe(true);
    expect(isExpectedMove("e7e8q", "e7", "e8")).toBe(true);
    expect(isExpectedMove("e2e4", "e2", "e3")).toBe(false);
    expect(isExpectedMove(undefined, "e2", "e4")).toBe(false);
  });

  it("draws the rest of the solution, alternating colours", () => {
    const arrows = solutionArrows(["e2e4", "e7e5", "g1f3"], 1);
    expect(arrows).toHaveLength(2);
    expect(arrows[0]).toMatchObject({ startSquare: "e7", endSquare: "e5" });
    expect(arrows[0].color).not.toBe(arrows[1].color);
    expect(solutionArrows(null)).toEqual([]);
  });

  it("every shipped quiz solution is a legal line", () => {
    const dir = `${process.cwd()}/public/quiz`;
    const files = readdirSync(dir).filter(
      (name) => name.endsWith(".json") && name !== "index.json",
    );
    expect(files.length).toBeGreaterThan(0);
    for (const name of files) {
      const quiz = JSON.parse(readFileSync(`${dir}/${name}`, "utf8"));
      expect(solutionToSan(quiz.fen, quiz.solution), name).toHaveLength(
        quiz.solution.length,
      );
    }
  });
});
