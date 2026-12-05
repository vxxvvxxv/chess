import { describe, expect, it } from "vitest";

import {
  calcPhaseAccuracy,
  classifyMove,
  cpToWinPercent,
  estimateGameElo,
  moveAccuracyFromWinDiff,
} from "./analyzer";

describe("estimateGameElo", () => {
  it("scales monotonically with accuracy and rounds to nearest 50", () => {
    const low = estimateGameElo({ accuracy: 50, movesCount: 25, blunders: 2 });
    const mid = estimateGameElo({ accuracy: 78, movesCount: 25 });
    const high = estimateGameElo({ accuracy: 94, movesCount: 25 });

    expect(low).toBeLessThan(mid);
    expect(mid).toBeLessThan(high);
    expect(low % 50).toBe(0);
    expect(mid % 50).toBe(0);
    expect(high % 50).toBe(0);
    expect(mid).toBeGreaterThanOrEqual(1350);
    expect(mid).toBeLessThanOrEqual(1550);
    expect(high).toBeGreaterThanOrEqual(2300);
  });

  it("rewards wins, penalizes losses and blunders, and dampens short games", () => {
    const win = estimateGameElo({
      accuracy: 80,
      movesCount: 20,
      outcome: "win",
    });
    const loss = estimateGameElo({
      accuracy: 80,
      movesCount: 20,
      outcome: "loss",
    });
    expect(win).toBeGreaterThan(loss);

    const clean = estimateGameElo({ accuracy: 82, movesCount: 20, blunders: 0 });
    const blundered = estimateGameElo({
      accuracy: 82,
      movesCount: 20,
      blunders: 3,
    });
    expect(blundered).toBeLessThan(clean);

    // 4 book moves at 100% accuracy should NOT inflate to 2850 ELO
    const shortGame = estimateGameElo({
      accuracy: 100,
      movesCount: 4,
      baselineElo: 1200,
    });
    expect(shortGame).toBeLessThan(1900);
  });

  it("clamps extreme values within [200, 2900]", () => {
    expect(
      estimateGameElo({
        accuracy: 0,
        movesCount: 40,
        blunders: 10,
        mistakes: 10,
        outcome: "loss",
      }),
    ).toBe(200);
    expect(
      estimateGameElo({
        accuracy: 100,
        movesCount: 40,
        outcome: "win",
      }),
    ).toBeLessThanOrEqual(2900);
  });

  it("classifies cpLost thresholds cleanly", () => {
    expect(classifyMove(10).label).toBe("Best");
    expect(classifyMove(25).label).toBe("Excellent");
    expect(classifyMove(60).label).toBe("Good");
    expect(classifyMove(120).label).toBe("Inaccuracy");
    expect(classifyMove(250).label).toBe("Mistake");
    expect(classifyMove(500).label).toBe("Blunder");
  });

  it("computes Lichess/Chess.com Win% and accuracy realistically for centipawn drops", () => {
    expect(cpToWinPercent(0)).toBeCloseTo(50, 2);
    expect(cpToWinPercent(300)).toBeGreaterThan(70);
    expect(cpToWinPercent(-300)).toBeLessThan(30);
    expect(cpToWinPercent(30_000)).toBeCloseTo(100, 1);
    expect(cpToWinPercent(-30_000)).toBeCloseTo(0, 1);

    // 25 cp loss from equal position -> ~90% accuracy (NOT ~31% from raw-cp bug)
    const drop25 = cpToWinPercent(0) - cpToWinPercent(-25);
    expect(moveAccuracyFromWinDiff(drop25)).toBeGreaterThan(85);
    expect(moveAccuracyFromWinDiff(drop25)).toBeLessThan(95);

    // 50 cp loss from equal position -> ~81% accuracy
    const drop50 = cpToWinPercent(0) - cpToWinPercent(-50);
    expect(moveAccuracyFromWinDiff(drop50)).toBeGreaterThan(75);

    // 100 cp loss from equal position -> ~66% accuracy
    const drop100 = cpToWinPercent(0) - cpToWinPercent(-100);
    expect(moveAccuracyFromWinDiff(drop100)).toBeGreaterThan(60);
    expect(moveAccuracyFromWinDiff(drop100)).toBeLessThan(72);
  });

  it("calculates phaseAccuracy per game phase and returns null for unplayed phases", () => {
    const res = calcPhaseAccuracy([
      { phase: "opening", winDiff: 0 },
      { phase: "opening", winDiff: 1 },
      { phase: "middlegame", winDiff: 15 },
    ]);
    expect(res.opening).toBeGreaterThanOrEqual(95);
    expect(res.middlegame).toBeLessThan(60);
    expect(res.endgame).toBeNull();
  });
});
