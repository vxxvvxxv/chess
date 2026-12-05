/**
 * Pure analytics aggregations for the Real Chess Coach Dashboard.
 *
 * Computes W/L/D splits (total / White / Black), streaks, ELO trend,
 * phase accuracy averages, and tactical weakness radar from `gameStats` & `blunders`.
 */

import { isDueForReview, SRS_STATUS } from "./srs.js";

const buildSideBucket = (games) => {
  let wins = 0;
  let losses = 0;
  let draws = 0;
  for (const g of games) {
    if (g.result === "win") wins += 1;
    else if (g.result === "loss") losses += 1;
    else if (g.result === "draw") draws += 1;
  }
  const total = wins + losses + draws;
  const winRate = total > 0 ? Math.round((wins / total) * 100) : 0;
  return { total, wins, losses, draws, winRate };
};

/**
 * Aggregate W/L/D statistics, ELO trend, streaks, and phase accuracy
 * across all recorded games in `gameStats`.
 */
export const computeGameSummary = (gameStats = []) => {
  const decided = gameStats.filter(
    (g) => g.result === "win" || g.result === "loss" || g.result === "draw",
  );
  // Sort newest-first for streaks
  const newestFirst = [...decided].sort(
    (a, b) => (b.timestamp || 0) - (a.timestamp || 0),
  );
  const overall = buildSideBucket(decided);
  const asWhite = buildSideBucket(
    decided.filter((g) => g.playerColor === "w" || g.playerColor === "white"),
  );
  const asBlack = buildSideBucket(
    decided.filter((g) => g.playerColor === "b" || g.playerColor === "black"),
  );

  // Current streak (newest first)
  let currentStreak = { type: null, count: 0 };
  if (newestFirst.length > 0) {
    const firstType = newestFirst[0].result;
    let count = 0;
    for (const g of newestFirst) {
      if (g.result === firstType) count += 1;
      else break;
    }
    currentStreak = { type: firstType, count };
  }

  // Best win streak (chronological)
  const oldestFirst = [...newestFirst].reverse();
  let bestWinStreak = 0;
  let run = 0;
  for (const g of oldestFirst) {
    if (g.result === "win") {
      run += 1;
      if (run > bestWinStreak) bestWinStreak = run;
    } else {
      run = 0;
    }
  }

  // Accuracy & ELO across all analyzed games (including analyzed unfinished games)
  const analyzed = [...gameStats]
    .filter((g) => Number.isFinite(g.accuracy) || Number.isFinite(g.estimatedElo))
    .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

  const accValues = analyzed
    .map((g) => g.accuracy)
    .filter((v) => Number.isFinite(v));
  const avgAccuracy =
    accValues.length > 0
      ? Math.round(accValues.reduce((s, v) => s + v, 0) / accValues.length)
      : null;

  const eloEntries = analyzed.filter((g) => Number.isFinite(g.estimatedElo));
  const avgElo =
    eloEntries.length > 0
      ? Math.round(
          eloEntries.reduce((s, g) => s + g.estimatedElo, 0) / eloEntries.length,
        )
      : null;
  const latestElo =
    eloEntries.length > 0 ? eloEntries[eloEntries.length - 1].estimatedElo : null;

  let eloDelta = null;
  if (eloEntries.length >= 2) {
    const recent = eloEntries.slice(-5);
    const previous = eloEntries.slice(-10, -5);
    if (previous.length > 0) {
      const rAvg =
        recent.reduce((s, g) => s + g.estimatedElo, 0) / recent.length;
      const pAvg =
        previous.reduce((s, g) => s + g.estimatedElo, 0) / previous.length;
      eloDelta = Math.round(rAvg - pAvg);
    } else {
      eloDelta =
        eloEntries[eloEntries.length - 1].estimatedElo -
        eloEntries[0].estimatedElo;
    }
  }

  // Phase accuracy averages
  const phaseSums = {
    opening: { sum: 0, count: 0 },
    middlegame: { sum: 0, count: 0 },
    endgame: { sum: 0, count: 0 },
  };
  for (const g of analyzed) {
    const pa = g.phaseAccuracy;
    if (!pa || typeof pa !== "object") continue;
    for (const key of ["opening", "middlegame", "endgame"]) {
      if (Number.isFinite(pa[key])) {
        phaseSums[key].sum += pa[key];
        phaseSums[key].count += 1;
      }
    }
  }
  const phaseAccuracy = {
    opening:
      phaseSums.opening.count > 0
        ? Math.round(phaseSums.opening.sum / phaseSums.opening.count)
        : null,
    middlegame:
      phaseSums.middlegame.count > 0
        ? Math.round(phaseSums.middlegame.sum / phaseSums.middlegame.count)
        : null,
    endgame:
      phaseSums.endgame.count > 0
        ? Math.round(phaseSums.endgame.sum / phaseSums.endgame.count)
        : null,
  };

  const eloHistory = eloEntries.slice(-30).map((g) => ({
    id: g.id,
    timestamp: g.timestamp,
    estimatedElo: g.estimatedElo,
    accuracy: g.accuracy ?? null,
    result: g.result ?? null,
  }));

  return {
    ...overall,
    totalRecorded: gameStats.length,
    asWhite,
    asBlack,
    currentStreak,
    bestWinStreak,
    avgAccuracy,
    avgElo,
    latestElo,
    eloDelta,
    phaseAccuracy,
    eloHistory,
  };
};

/**
 * Aggregate tactical weaknesses & SRS queue counts from the Blunder Vault.
 */
export const computeWeaknessProfile = (blunders = [], now = Date.now()) => {
  const total = blunders.length;
  let dueCount = 0;
  let masteredCount = 0;
  let learningCount = 0;
  const themeMap = new Map();

  for (const card of blunders) {
    const due = isDueForReview(card, now);
    if (due) dueCount += 1;
    if (card.srs?.status === SRS_STATUS.MASTERED) masteredCount += 1;
    else learningCount += 1;

    const theme = card.primaryTheme || "positional_collapse";
    if (!themeMap.has(theme)) {
      themeMap.set(theme, { theme, count: 0, dueCount: 0, cpSum: 0 });
    }
    const bucket = themeMap.get(theme);
    bucket.count += 1;
    if (due) bucket.dueCount += 1;
    bucket.cpSum += Number(card.cpLost) || 0;
  }

  const byTheme = [...themeMap.values()]
    .map((entry) => ({
      theme: entry.theme,
      count: entry.count,
      dueCount: entry.dueCount,
      avgCpLost: entry.count > 0 ? Math.round(entry.cpSum / entry.count) : 0,
      pct: total > 0 ? Math.round((entry.count / total) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  return {
    total,
    dueCount,
    masteredCount,
    learningCount,
    byTheme,
  };
};
