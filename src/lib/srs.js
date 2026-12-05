/**
 * SM-2 Spaced Repetition System (SRS) for the Personal Blunder Vault.
 *
 * Schedules blunder cards over expanding intervals:
 *   1 day -> 3 days -> 7 days -> 14 days -> 30+ days (mastered)
 *
 * Pure, deterministic, zero external dependencies.
 */

export const DAY_MS = 24 * 60 * 60 * 1000;

export const SRS_STATUS = {
  NEW: "new",
  LEARNING: "learning",
  REVIEW: "review",
  MASTERED: "mastered",
};

const FIXED_INTERVALS = [1, 3, 7, 14];
const MIN_EASE = 1.3;
const DEFAULT_EASE = 2.5;
const MASTERED_INTERVAL_DAYS = 30;
const MASTERED_MIN_REPS = 4;

/**
 * Create initial SRS metadata for a newly discovered blunder.
 * Newly ingested blunders are due immediately so the user can drill them right away.
 */
export const createInitialSrs = (now = Date.now()) => ({
  reps: 0,
  intervalDays: 0,
  ease: DEFAULT_EASE,
  nextReviewAt: now,
  lastReviewedAt: null,
  lapses: 0,
  status: SRS_STATUS.NEW,
});

/**
 * Convert a drill attempt outcome into an SM-2 quality grade q in [1..5].
 *
 * @param {object} params
 * @param {boolean} params.solved         Whether the user found the best move or strong alternative
 * @param {number}  [params.attempts=1]   1-based attempt number when solved
 * @param {boolean} [params.usedHint=false] Whether a hint was requested before solving
 * @param {boolean} [params.isAlternative=false] Whether a strong engine alternative was played instead of #1
 * @param {boolean} [params.revealedAnswer=false] Whether the user skipped / revealed the answer
 * @returns {number} SM-2 quality score (1..5)
 */
export const computeSolveQuality = ({
  solved = false,
  attempts = 1,
  usedHint = false,
  isAlternative = false,
  revealedAnswer = false,
} = {}) => {
  if (!solved || revealedAnswer) return 1;
  if (usedHint) return 3;
  if (attempts <= 1 && !isAlternative) return 5;
  if (attempts <= 2) return 4;
  return 3;
};

/**
 * Apply one SM-2 review step and return the updated SRS state.
 *
 * @param {object|null|undefined} currentSrs
 * @param {number} quality  1..5
 * @param {number} [now]    epoch ms
 */
export const reviewSrsCard = (currentSrs, quality, now = Date.now()) => {
  const prev = {
    ...createInitialSrs(now),
    ...(currentSrs || {}),
  };
  const q = Math.max(0, Math.min(5, Math.round(Number(quality) || 0)));

  let reps = Number(prev.reps) || 0;
  let intervalDays = Number(prev.intervalDays) || 0;
  let ease = Number(prev.ease) || DEFAULT_EASE;
  let lapses = Number(prev.lapses) || 0;

  if (q < 3) {
    reps = 0;
    lapses += 1;
    intervalDays = 1;
    ease = Math.max(MIN_EASE, Number((ease - 0.2).toFixed(2)));
  } else {
    if (reps < FIXED_INTERVALS.length) {
      intervalDays = FIXED_INTERVALS[reps];
    } else {
      intervalDays = Math.max(
        14,
        Math.round((intervalDays || 14) * ease),
      );
    }
    reps += 1;
    const nextEase = ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
    ease = Math.max(MIN_EASE, Number(nextEase.toFixed(2)));
  }

  let status = SRS_STATUS.LEARNING;
  if (q >= 3) {
    if (
      intervalDays >= MASTERED_INTERVAL_DAYS &&
      reps >= MASTERED_MIN_REPS
    ) {
      status = SRS_STATUS.MASTERED;
    } else if (reps >= 2) {
      status = SRS_STATUS.REVIEW;
    }
  }

  return {
    reps,
    intervalDays,
    ease,
    lapses,
    status,
    lastReviewedAt: now,
    nextReviewAt: now + intervalDays * DAY_MS,
  };
};

/**
 * Check whether a blunder card is due for review at `now`.
 */
export const isDueForReview = (card, now = Date.now()) => {
  if (!card) return false;
  const srs = card.srs;
  if (!srs) return true;
  if (srs.status === SRS_STATUS.MASTERED) {
    return (srs.nextReviewAt ?? Infinity) <= now;
  }
  return (srs.nextReviewAt ?? 0) <= now;
};

/**
 * Sort cards for a training session: overdue / highest-severity blunders first.
 */
export const sortBlundersForReview = (cards = [], now = Date.now()) => {
  return [...cards].sort((a, b) => {
    const aDue = isDueForReview(a, now) ? 0 : 1;
    const bDue = isDueForReview(b, now) ? 0 : 1;
    if (aDue !== bDue) return aDue - bDue;
    const aNext = a.srs?.nextReviewAt ?? 0;
    const bNext = b.srs?.nextReviewAt ?? 0;
    if (aNext !== bNext) return aNext - bNext;
    return (b.cpLost ?? 0) - (a.cpLost ?? 0);
  });
};
