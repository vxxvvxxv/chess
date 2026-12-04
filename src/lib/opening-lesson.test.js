import { describe, expect, it } from "vitest";

import {
  hintBoardMarks,
  lessonStepLabel,
  lessonStepPrefix,
  moveReviewIndex,
  recentStepIndexes,
  replayLessonSteps,
  reviewIndexForStep,
  summarizeLessonHelp,
} from "@/lib/opening-lesson";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const caroKann = [
  { actor: "player", san: "e4" },
  { actor: "opponent", san: "c6" },
  { actor: "player", san: "d4" },
  { actor: "opponent", san: "d5" },
];

describe("opening lesson helpers", () => {
  it("numbers lesson steps like a move list", () => {
    expect(lessonStepPrefix(0)).toBe("1. ");
    expect(lessonStepPrefix(1)).toBe("1... ");
    expect(lessonStepPrefix(2)).toBe("2. ");
    expect(lessonStepLabel(caroKann, 3)).toBe("2... d5");
    expect(lessonStepLabel(caroKann, 9)).toBe("");
  });

  it("replays played steps into a position with the last move", () => {
    expect(replayLessonSteps(caroKann, 0)).toEqual({
      fen: START,
      lastMove: null,
      error: null,
    });

    const afterC6 = replayLessonSteps(caroKann, 2);
    expect(afterC6.fen).toBe(
      "rnbqkbnr/pp1ppppp/2p5/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2",
    );
    expect(afterC6.lastMove).toEqual({ from: "c7", to: "c6" });
    expect(afterC6.error).toBeNull();
  });

  it("stops before an illegal scripted move", () => {
    const result = replayLessonSteps(
      [
        { actor: "player", san: "e4" },
        { actor: "opponent", san: "Ke5" },
      ],
      2,
    );
    expect(result.lastMove).toEqual({ from: "e2", to: "e4" });
    expect(result.error).toMatch(/step 2/);
  });

  it("explains the learner's last move and the reply", () => {
    expect(recentStepIndexes(caroKann, 0)).toEqual([]);
    expect(recentStepIndexes(caroKann, 1)).toEqual([0]);
    expect(recentStepIndexes(caroKann, 2)).toEqual([0, 1]);
    expect(recentStepIndexes(caroKann, 4)).toEqual([2, 3]);

    const forBlack = [
      { actor: "opponent", san: "e4" },
      { actor: "player", san: "c6" },
    ];
    expect(recentStepIndexes(forBlack, 1)).toEqual([0]);
  });

  it("never reviews a step that has not been played", () => {
    // 3 played steps: live = after step 2, back shows step 1, then step 0.
    expect(moveReviewIndex(null, -1, 3)).toBe(1);
    expect(moveReviewIndex(1, -1, 3)).toBe(0);
    expect(moveReviewIndex(0, -1, 3)).toBe(0);
    // Forward up to the last played step returns to the live position.
    expect(moveReviewIndex(0, 1, 3)).toBe(1);
    expect(moveReviewIndex(1, 1, 3)).toBeNull();
    expect(moveReviewIndex(null, 1, 3)).toBeNull();
    // Nothing to go back to with one or no played step.
    expect(moveReviewIndex(null, -1, 1)).toBeNull();
    expect(moveReviewIndex(null, -1, 0)).toBeNull();
  });

  it("maps a clicked move to a review step or the live position", () => {
    expect(reviewIndexForStep(0, 3)).toBe(0);
    expect(reviewIndexForStep(1, 3)).toBe(1);
    // The last played move is the live position.
    expect(reviewIndexForStep(2, 3)).toBeNull();
    // Moves not played yet cannot be opened.
    expect(reviewIndexForStep(5, 3)).toBeNull();
  });

  it("builds graduated hint marks", () => {
    expect(hintBoardMarks(START, "e4", 1)).toEqual({
      squares: [],
      arrows: [],
    });
    expect(hintBoardMarks(START, "e4", 2)).toEqual({
      squares: ["e2"],
      arrows: [],
    });
    expect(hintBoardMarks(START, "Nf3", 3)).toEqual({
      squares: ["g1"],
      arrows: [{ startSquare: "g1", endSquare: "f3", color: "#22c55e" }],
    });
    expect(hintBoardMarks(START, "Ke5", 3)).toEqual({
      squares: [],
      arrows: [],
    });
  });

  it("counts the learner's moves made without help", () => {
    expect(summarizeLessonHelp(caroKann, {})).toEqual({ total: 2, clean: 2 });
    expect(
      summarizeLessonHelp(caroKann, { 2: { errors: 1, hints: 0 } }),
    ).toEqual({ total: 2, clean: 1 });
  });
});
