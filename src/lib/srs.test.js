import { describe, expect, it } from "vitest";

import {
  computeSolveQuality,
  createInitialSrs,
  DAY_MS,
  isDueForReview,
  reviewSrsCard,
  sortBlundersForReview,
  SRS_STATUS,
} from "./srs.js";

describe("srs SM-2 engine", () => {
  it("creates an immediately-due initial SRS record", () => {
    const now = 1_700_000_000_000;
    const srs = createInitialSrs(now);
    expect(srs.status).toBe(SRS_STATUS.NEW);
    expect(srs.reps).toBe(0);
    expect(srs.nextReviewAt).toBe(now);
    expect(isDueForReview({ srs }, now)).toBe(true);
  });

  it("maps drill outcomes to SM-2 quality scores", () => {
    expect(computeSolveQuality({ solved: true, attempts: 1 })).toBe(5);
    expect(
      computeSolveQuality({ solved: true, attempts: 1, isAlternative: true }),
    ).toBe(4);
    expect(computeSolveQuality({ solved: true, attempts: 2 })).toBe(4);
    expect(computeSolveQuality({ solved: true, attempts: 3 })).toBe(3);
    expect(
      computeSolveQuality({ solved: true, attempts: 1, usedHint: true }),
    ).toBe(3);
    expect(computeSolveQuality({ solved: false })).toBe(1);
    expect(
      computeSolveQuality({ solved: true, revealedAnswer: true }),
    ).toBe(1);
  });

  it("expands intervals 1 -> 3 -> 7 -> 14 -> 30+ and marks mastered", () => {
    let now = 1_700_000_000_000;
    let srs = createInitialSrs(now);

    srs = reviewSrsCard(srs, 5, now);
    expect(srs.intervalDays).toBe(1);
    expect(srs.reps).toBe(1);
    expect(srs.status).toBe(SRS_STATUS.LEARNING);

    now += DAY_MS;
    srs = reviewSrsCard(srs, 5, now);
    expect(srs.intervalDays).toBe(3);
    expect(srs.reps).toBe(2);
    expect(srs.status).toBe(SRS_STATUS.REVIEW);

    now += 3 * DAY_MS;
    srs = reviewSrsCard(srs, 5, now);
    expect(srs.intervalDays).toBe(7);

    now += 7 * DAY_MS;
    srs = reviewSrsCard(srs, 5, now);
    expect(srs.intervalDays).toBe(14);

    now += 14 * DAY_MS;
    srs = reviewSrsCard(srs, 5, now);
    expect(srs.intervalDays).toBeGreaterThanOrEqual(30);
    expect(srs.status).toBe(SRS_STATUS.MASTERED);
  });

  it("resets repetitions and increments lapses on failure", () => {
    const now = 1_700_000_000_000;
    let srs = reviewSrsCard(createInitialSrs(now), 5, now);
    srs = reviewSrsCard(srs, 5, now + DAY_MS);
    expect(srs.reps).toBe(2);

    const failed = reviewSrsCard(srs, 1, now + 4 * DAY_MS);
    expect(failed.reps).toBe(0);
    expect(failed.lapses).toBe(1);
    expect(failed.intervalDays).toBe(1);
    expect(failed.status).toBe(SRS_STATUS.LEARNING);
    expect(failed.ease).toBeGreaterThanOrEqual(1.3);
  });

  it("sorts due cards ahead of future cards", () => {
    const now = 1_700_000_000_000;
    const future = {
      id: "future",
      cpLost: 500,
      srs: { nextReviewAt: now + 5 * DAY_MS, status: SRS_STATUS.REVIEW },
    };
    const dueNow = {
      id: "due",
      cpLost: 200,
      srs: { nextReviewAt: now - 1000, status: SRS_STATUS.NEW },
    };
    const sorted = sortBlundersForReview([future, dueNow], now);
    expect(sorted.map((c) => c.id)).toEqual(["due", "future"]);
  });
});
