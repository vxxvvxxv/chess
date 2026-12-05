/**
 * Post-game full analysis engine.
 *
 * analyzeFullGame(moveHistory, depth, onProgress)
 * → { moveSummary, evalHistory, white, black, criticalMoveIdx, blunders }
 */

import { Chess } from "chess.js";

import {
  classifyBlunder,
  detectGamePhase,
  GAME_PHASES,
} from "./blunder-classifier.js";
import { pvToSan } from "./chess-helpers.js";
import { makeBlunderId } from "./db.js";
import { isBrilliantMove } from "./move-badges.js";
import { detectOpening } from "./opening-stats.js";
import { OPENINGS } from "./openings.js";
import { getStockfishEngine } from "./stockfish.js";

// ─── Quality levels (mirror intelligence.js thresholds) ──────────────────────
export const BRILLIANT_QUALITY = {
  max: 15,
  label: "Brilliant",
  emoji: "💎",
  color: "cyan",
  score: 100,
};

export const QUALITY_LEVELS = [
  { max: 15, label: "Best", emoji: "⭐", color: "emerald", score: 100 },
  { max: 30, label: "Excellent", emoji: "✨", color: "emerald", score: 95 },
  { max: 70, label: "Good", emoji: "👍", color: "green", score: 85 },
  { max: 150, label: "Inaccuracy", emoji: "⚠️", color: "yellow", score: 65 },
  { max: 300, label: "Mistake", emoji: "❌", color: "orange", score: 35 },
  { max: Infinity, label: "Blunder", emoji: "💥", color: "red", score: 10 },
];

/**
 *
 */
export const classifyMove = (cpLost) => {
  for (const q of QUALITY_LEVELS) {
    if (cpLost <= q.max) return q;
  }
  return QUALITY_LEVELS[QUALITY_LEVELS.length - 1];
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Score from White's perspective in raw centipawns (or ±30000 for mate). */
const normalizeToWhite = (scoreCp, isMate, mateIn, fenTurn) => {
  if (isMate) {
    // mateIn > 0 means the side-to-move is giving mate
    const givingMate = mateIn > 0;
    if (fenTurn === "w") return givingMate ? 30000 : -30000;
    else return givingMate ? -30000 : 30000;
  }
  if (scoreCp === null) return null;
  return fenTurn === "w" ? scoreCp : -scoreCp;
};

/**
 *
 */
const uciBestToSan = (fen, uci) => {
  if (!uci || uci.length < 4) return null;
  try {
    const g = new Chess(fen);
    const mv = g.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci[4],
    });
    return mv?.san ?? null;
  } catch {
    return null;
  }
};

/**
 *
 */
const clampEval = (v) => {
  if (v === null || v === undefined || isNaN(v)) return 0;
  return Math.max(-10, Math.min(10, v));
};

/**
 *
 */
const countQualities = (moves) => {
  const counts = {
    Brilliant: 0,
    Best: 0,
    Excellent: 0,
    Good: 0,
    Inaccuracy: 0,
    Mistake: 0,
    Blunder: 0,
  };
  for (const m of moves) {
    if (counts[m.quality] !== undefined) counts[m.quality]++;
  }
  return counts;
};

/**
 * Lichess / Chess.com winning-chances curve: converts White-perspective
 * centipawns into White's expected winning percentage in [0, 100].
 */
export const cpToWinPercent = (scoreWhiteCp) => {
  if (
    scoreWhiteCp === null ||
    scoreWhiteCp === undefined ||
    Number.isNaN(scoreWhiteCp)
  ) {
    return 50;
  }
  const clamped = Math.max(-10_000, Math.min(10_000, scoreWhiteCp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
};

/**
 * Official Lichess / Chess.com move accuracy formula applied to WIN% DROP
 * (`winDiff` in [0, 100]), NOT raw centipawns:
 * accuracy(winDiff) = 103.1668 × e^(−0.04354 × winDiff) − 3.1669
 * Clamped to [0, 100].
 */
export const moveAccuracyFromWinDiff = (winDiff) => {
  const diff = Math.max(0, Number(winDiff) || 0);
  return Math.max(
    0,
    Math.min(100, 103.1668 * Math.exp(-0.04354 * diff) - 3.1669),
  );
};

/**
 *
 */
const calcAccuracy = (moves) => {
  const valid = moves.filter((m) => m.winDiff !== null && m.winDiff !== undefined);
  if (!valid.length) return 100;
  const avg =
    valid.reduce((s, m) => s + moveAccuracyFromWinDiff(m.winDiff), 0) /
    valid.length;
  return Math.round(Math.max(0, Math.min(100, avg)));
};

const calcAcpl = (moves) => {
  const valid = moves.filter((m) => m.cpLost !== null);
  if (!valid.length) return 0;
  const sum = valid.reduce((s, m) => s + m.cpLost, 0);
  return Math.round(sum / valid.length);
};

export const calcPhaseAccuracy = (moves = []) => {
  const out = {
    [GAME_PHASES.OPENING]: null,
    [GAME_PHASES.MIDDLEGAME]: null,
    [GAME_PHASES.ENDGAME]: null,
  };
  for (const phase of Object.values(GAME_PHASES)) {
    const subset = moves.filter(
      (m) =>
        m.phase === phase && m.winDiff !== null && m.winDiff !== undefined,
    );
    if (subset.length > 0) {
      out[phase] = calcAccuracy(subset);
    }
  }
  return out;
};

// Piecewise accuracy (%) -> raw ELO anchors calibrated to Chess.com Game Rating.
const ACCURACY_ELO_ANCHORS = [
  [0, 200],
  [30, 300],
  [45, 500],
  [55, 700],
  [65, 950],
  [72, 1200],
  [78, 1450],
  [84, 1750],
  [90, 2100],
  [94, 2400],
  [97, 2650],
  [100, 2850],
];

const interpolateAccuracyElo = (accuracy) => {
  const a = Math.max(0, Math.min(100, Number(accuracy) || 0));
  for (let i = 1; i < ACCURACY_ELO_ANCHORS.length; i++) {
    const [a0, e0] = ACCURACY_ELO_ANCHORS[i - 1];
    const [a1, e1] = ACCURACY_ELO_ANCHORS[i];
    if (a <= a1) {
      const t = a1 === a0 ? 0 : (a - a0) / (a1 - a0);
      return e0 + (e1 - e0) * t;
    }
  }
  return 2850;
};

/**
 * Estimate Chess.com-style Game Rating (ELO) for one side from accuracy,
 * game outcome, errors, and move count (short games are dampened toward baseline).
 * Rounded to the nearest 50 and clamped to [200, 2900].
 *
 * @param {object} params
 * @param {number} params.accuracy      0–100 accuracy percentage
 * @param {number} [params.movesCount]  number of moves played by this side
 * @param {number} [params.blunders]    number of Blunder moves
 * @param {number} [params.mistakes]    number of Mistake moves
 * @param {"win"|"loss"|"draw"|null} [params.outcome]
 * @param {number} [params.baselineElo] anchor for very short games (default 1200)
 * @returns {number}
 */
export const estimateGameElo = ({
  accuracy = 70,
  movesCount = 20,
  blunders = 0,
  mistakes = 0,
  outcome = null,
  baselineElo = 1200,
} = {}) => {
  let raw = interpolateAccuracyElo(accuracy);

  if (outcome === "win") raw += 120;
  else if (outcome === "loss") raw -= 120;

  raw -= Math.min(240, Math.max(0, blunders) * 55);
  raw -= Math.min(90, Math.max(0, mistakes) * 15);

  // Dampen short games (< 14 player moves) toward baselineElo so 4 book moves
  // at 99% accuracy do not inflate to 2800 ELO.
  const weight = Math.max(0.25, Math.min(1, Math.max(0, movesCount) / 14));
  const blended = baselineElo * (1 - weight) + raw * weight;
  const clamped = Math.max(200, Math.min(2900, blended));
  return Math.round(clamped / 50) * 50;
};

const formatWhiteEvalLabel = (result, fenTurn) => {
  if (!result) return null;
  if (result.isMate && result.mateIn !== null && result.mateIn !== undefined) {
    const whiteSign =
      fenTurn === "w"
        ? result.mateIn > 0
          ? 1
          : -1
        : result.mateIn > 0
          ? -1
          : 1;
    const prefix = whiteSign > 0 ? "+M" : "−M";
    return `${prefix}${Math.abs(result.mateIn)}`;
  }
  if (result.scoreCp !== null && result.scoreCp !== undefined) {
    const whiteScore = (fenTurn === "w" ? result.scoreCp : -result.scoreCp) / 100;
    return whiteScore >= 0
      ? `+${whiteScore.toFixed(2)}`
      : `−${Math.abs(whiteScore).toFixed(2)}`;
  }
  return null;
};

// ─── Main export ─────────────────────────────────────────────────────────────

const STARTING_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

/**
 * Analyze every position in a completed game.
 * @param {Array<{san,fen,from,to}>} moveHistory list of moves with SAN, resulting FEN, and from/to squares
 * @param {number} [depth] Stockfish depth per position
 */
export const analyzeFullGame = async (
  moveHistory,
  depth = 10,
  onProgress = null,
  options = {},
) => {
  if (!moveHistory || moveHistory.length < 2) return null;
  const {
    result = null,
    baselineElo = 1200,
    playerColor = null,
  } = options || {};
  const opening = detectOpening(
    moveHistory.map((m) => m.san),
    OPENINGS,
  );

  const sf = getStockfishEngine();

  // Positions to analyze: starting FEN + FEN after each move
  const fens = [STARTING_FEN, ...moveHistory.map((m) => m.fen)];
  const total = fens.length;

  // Analyze each FEN sequentially (engine is single-threaded).
  // Clear Stockfish's hash table on the first position so repeated analyses
  // of the same game produce consistent, deterministic evaluations.
  const engineResults = [];
  for (let index = 0; index < fens.length; index++) {
    try {
      const r = await sf.analyze(fens[index], depth, 1, {
        clearHash: index === 0,
      });
      engineResults.push(r);
    } catch {
      engineResults.push(null);
    }
    if (onProgress) onProgress(index + 1, total);
  }

  // Build per-move summaries
  const moveSummary = [];
  const evalHistory = [];

  // Starting eval (from White's perspective)
  const [startResult] = engineResults; // prefer array destructuring
  const startScore = startResult
    ? clampEval(
        normalizeToWhite(
          startResult.scoreCp,
          startResult.isMate,
          startResult.mateIn,
          "w",
        ) / 100,
      )
    : 0;
  evalHistory.push({ moveIndex: 0, label: "Start", score: startScore });

  for (let index = 0; index < moveHistory.length; index++) {
    const { san, fen, from, to } = moveHistory[index];
    const side = index % 2 === 0 ? "w" : "b";
    const preFen = fens[index];
    const preTurn = side; // the player who just moved was side-to-move at preFen
    const postTurn = side === "w" ? "b" : "w";

    const preResult = engineResults[index];
    const postResult = engineResults[index + 1];

    // Score from White's perspective (in centipawns)
    const scoreBeforeWhiteCp = preResult
      ? normalizeToWhite(
          preResult.scoreCp,
          preResult.isMate,
          preResult.mateIn,
          preTurn,
        )
      : null;
    const scoreAfterWhiteCp = postResult
      ? normalizeToWhite(
          postResult.scoreCp,
          postResult.isMate,
          postResult.mateIn,
          postTurn,
        )
      : null;

    // cpLost & Win% drop from the player's perspective
    let cpLost = null;
    let winDiff = null;
    if (scoreBeforeWhiteCp !== null && scoreAfterWhiteCp !== null) {
      const delta =
        side === "w"
          ? scoreBeforeWhiteCp - scoreAfterWhiteCp // white wants positive
          : scoreAfterWhiteCp - scoreBeforeWhiteCp; // black wants negative (i.e. after > before is bad for black)
      cpLost = Math.min(1000, Math.max(0, delta));

      const winBeforeWhite = cpToWinPercent(scoreBeforeWhiteCp);
      const winAfterWhite = cpToWinPercent(scoreAfterWhiteCp);
      const winBefore = side === "w" ? winBeforeWhite : 100 - winBeforeWhite;
      const winAfter = side === "w" ? winAfterWhite : 100 - winAfterWhite;
      winDiff = Math.max(0, winBefore - winAfter);
    }

    const isWinningMate = Boolean(postResult?.isMate && postResult.mateIn < 0);
    const winningMateIn = isWinningMate ? Math.abs(postResult.mateIn) : null;
    const scoreBeforePlayer =
      scoreBeforeWhiteCp !== null
        ? side === "w"
          ? scoreBeforeWhiteCp
          : -scoreBeforeWhiteCp
        : null;
    const scoreAfterPlayer =
      scoreAfterWhiteCp !== null
        ? side === "w"
          ? scoreAfterWhiteCp
          : -scoreAfterWhiteCp
        : null;

    let quality = classifyMove(cpLost ?? 70); // default "Good" when unknown
    if (
      (quality.label === "Best" || isWinningMate) &&
      isBrilliantMove({
        preFen,
        moveSan: san,
        cpLost: cpLost ?? (isWinningMate ? 0 : null),
        scoreBefore: scoreBeforePlayer,
        scoreAfter: scoreAfterPlayer,
        isWinningMate,
        mateIn: winningMateIn,
      })
    ) {
      quality = BRILLIANT_QUALITY;
    }
    const bestUci = preResult?.bestMove || null;
    const bestSan = uciBestToSan(preFen, bestUci);
    const bestLine = pvToSan(preFen, (preResult?.pv || []).slice(0, 6));
    const punishmentUci = postResult?.pv?.[0] || postResult?.bestMove || null;
    const punishmentLine = pvToSan(fen, (postResult?.pv || []).slice(0, 6));
    const evalAfterStr = formatWhiteEvalLabel(postResult, postTurn);
    const moveNum = Math.floor(index / 2) + 1;
    const isError = quality.label === "Mistake" || quality.label === "Blunder";
    const phase = detectGamePhase(preFen, moveNum);

    const classification =
      isError && bestSan
        ? classifyBlunder({
            preFen,
            postFen: fen,
            san,
            bestSan,
            side,
            moveNum,
            cpLost,
            evalBeforeCp: scoreBeforeWhiteCp,
            evalAfterCp: scoreAfterWhiteCp,
            isMateBefore: Boolean(preResult?.isMate),
            mateInBefore: preResult?.mateIn ?? null,
            isMateAfter: Boolean(postResult?.isMate),
            mateInAfter: postResult?.mateIn ?? null,
            punishmentLine,
            bestLine,
          })
        : null;

    // Eval for graph: score after the move, from White's perspective
    const evalScore =
      scoreAfterWhiteCp !== null
        ? clampEval(scoreAfterWhiteCp / 100)
        : evalHistory[evalHistory.length - 1].score; // carry forward

    evalHistory.push({
      moveIndex: index + 1,
      label: `${moveNum}${side === "w" ? "." : "..."} ${san}`,
      score: evalScore,
      side,
    });

    moveSummary.push({
      id: makeBlunderId(preFen, san),
      san,
      fen, // FEN after the move
      postFen: fen,
      preFen, // FEN before the move
      from,
      to,
      side,
      moveNum, // 1-based full move number
      phase,
      quality: quality.label,
      qualityEmoji: quality.emoji,
      qualityColor: quality.color,
      cpLost,
      winDiff,
      evalBeforeCp: scoreBeforeWhiteCp,
      evalAfterCp: scoreAfterWhiteCp,
      evalAfter: evalAfterStr,
      bestSan,
      bestUci,
      bestLine,
      punishmentUci,
      punishmentLine,
      isError,
      primaryTheme: classification?.primaryTheme ?? null,
      tags: classification?.tags ?? [phase],
      shortReasonRu: classification?.shortReasonRu ?? null,
      shortReasonEn: classification?.shortReasonEn ?? null,
      eco: opening?.eco ?? null,
      openingName: opening?.name ?? null,
    });
  }

  // Per-side stats
  const whiteMoves = moveSummary.filter((m) => m.side === "w");
  const blackMoves = moveSummary.filter((m) => m.side === "b");

  const whiteAccuracy = calcAccuracy(whiteMoves);
  const blackAccuracy = calcAccuracy(blackMoves);
  const whiteAcpl = calcAcpl(whiteMoves);
  const blackAcpl = calcAcpl(blackMoves);
  const whiteCounts = countQualities(whiteMoves);
  const blackCounts = countQualities(blackMoves);
  const whitePhaseAccuracy = calcPhaseAccuracy(whiteMoves);
  const blackPhaseAccuracy = calcPhaseAccuracy(blackMoves);

  const whiteOutcome =
    result === "w" ? "win" : result === "b" ? "loss" : result === "d" ? "draw" : null;
  const blackOutcome =
    result === "b" ? "win" : result === "w" ? "loss" : result === "d" ? "draw" : null;

  const whiteEstimatedElo = estimateGameElo({
    accuracy: whiteAccuracy,
    movesCount: whiteMoves.length,
    blunders: whiteCounts.Blunder,
    mistakes: whiteCounts.Mistake,
    outcome: whiteOutcome,
    baselineElo,
  });
  const blackEstimatedElo = estimateGameElo({
    accuracy: blackAccuracy,
    movesCount: blackMoves.length,
    blunders: blackCounts.Blunder,
    mistakes: blackCounts.Mistake,
    outcome: blackOutcome,
    baselineElo,
  });

  // Critical moment: move with largest cpLost above 100cp threshold
  let criticalMoveIndex = -1;
  let maxCp = 100;
  for (let index = 0; index < moveSummary.length; index++) {
    if ((moveSummary[index].cpLost ?? 0) > maxCp) {
      maxCp = moveSummary[index].cpLost;
      criticalMoveIndex = index;
    }
  }

  // Blunder/mistake queue for review (only if has a known best move)
  const blunders = moveSummary.filter((m) => m.isError && m.bestSan);
  const normalizedPlayerColor =
    playerColor === "w" || playerColor === "white"
      ? "w"
      : playerColor === "b" || playerColor === "black"
        ? "b"
        : null;
  const playerBlunders = normalizedPlayerColor
    ? blunders.filter((m) => m.side === normalizedPlayerColor)
    : blunders;

  return {
    moveSummary,
    evalHistory,
    result,
    opening,
    analyzedMovesCount: moveHistory.length,
    white: {
      accuracy: whiteAccuracy,
      acpl: whiteAcpl,
      estimatedElo: whiteEstimatedElo,
      counts: whiteCounts,
      phaseAccuracy: whitePhaseAccuracy,
    },
    black: {
      accuracy: blackAccuracy,
      acpl: blackAcpl,
      estimatedElo: blackEstimatedElo,
      counts: blackCounts,
      phaseAccuracy: blackPhaseAccuracy,
    },
    criticalMoveIdx: criticalMoveIndex,
    blunders,
    playerBlunders,
  };
};
