import { describe, expect, it } from "vitest";

import {
  computeGameSummary,
  computeWeaknessProfile,
} from "./coach-analytics.js";
import { DAY_MS, SRS_STATUS } from "./srs.js";

describe("coach-analytics", () => {
  it("computes W/L/D, white/black splits, streaks, ELO trend, and phase accuracy", () => {
    const stats = [
      {
        id: "1",
        timestamp: 100,
        result: "loss",
        playerColor: "w",
        accuracy: 60,
        estimatedElo: 1000,
        phaseAccuracy: { opening: 70, middlegame: 55, endgame: null },
      },
      {
        id: "2",
        timestamp: 200,
        result: "win",
        playerColor: "b",
        accuracy: 80,
        estimatedElo: 1400,
        phaseAccuracy: { opening: 90, middlegame: 75, endgame: 82 },
      },
      {
        id: "3",
        timestamp: 300,
        result: "win",
        playerColor: "w",
        accuracy: 88,
        estimatedElo: 1600,
        phaseAccuracy: { opening: 80, middlegame: 90, endgame: 88 },
      },
    ];

    const summary = computeGameSummary(stats);
    expect(summary.total).toBe(3);
    expect(summary.wins).toBe(2);
    expect(summary.losses).toBe(1);
    expect(summary.draws).toBe(0);
    expect(summary.winRate).toBe(67);
    expect(summary.asWhite).toEqual({
      total: 2,
      wins: 1,
      losses: 1,
      draws: 0,
      winRate: 50,
    });
    expect(summary.asBlack.winRate).toBe(100);
    expect(summary.currentStreak).toEqual({ type: "win", count: 2 });
    expect(summary.bestWinStreak).toBe(2);
    expect(summary.avgAccuracy).toBe(76);
    expect(summary.latestElo).toBe(1600);
    expect(summary.eloDelta).toBe(600);
    expect(summary.phaseAccuracy).toEqual({
      opening: 80,
      middlegame: 73,
      endgame: 85,
    });
    expect(summary.eloHistory).toHaveLength(3);
  });

  it("computes weakness breakdown and due/mastered SRS counts", () => {
    const now = 1_700_000_000_000;
    const blunders = [
      {
        id: "a",
        primaryTheme: "hanging_piece",
        cpLost: 350,
        srs: { nextReviewAt: now - 1000, status: SRS_STATUS.NEW },
      },
      {
        id: "b",
        primaryTheme: "hanging_piece",
        cpLost: 450,
        srs: { nextReviewAt: now + 5 * DAY_MS, status: SRS_STATUS.REVIEW },
      },
      {
        id: "c",
        primaryTheme: "fork_allowed",
        cpLost: 300,
        srs: { nextReviewAt: now + 40 * DAY_MS, status: SRS_STATUS.MASTERED },
      },
    ];

    const profile = computeWeaknessProfile(blunders, now);
    expect(profile.total).toBe(3);
    expect(profile.dueCount).toBe(1);
    expect(profile.masteredCount).toBe(1);
    expect(profile.byTheme[0]).toEqual({
      theme: "hanging_piece",
      count: 2,
      dueCount: 1,
      avgCpLost: 400,
      pct: 67,
    });
    expect(profile.byTheme[1].theme).toBe("fork_allowed");
  });
});
