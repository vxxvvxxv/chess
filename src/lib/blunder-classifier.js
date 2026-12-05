/**
 * Deterministic 0-token blunder & game-phase classifier.
 *
 * Uses chess.js + tactical detectors from intelligence.js to categorize
 * mistakes/blunders by game phase and tactical motif, and generate concise
 * Russian and English explanations without calling any LLM API.
 */

import { Chess } from "chess.js";

import { detectPinsAndSkewers } from "./intelligence.js";

export const GAME_PHASES = Object.freeze({
  OPENING: "opening",
  MIDDLEGAME: "middlegame",
  ENDGAME: "endgame",
});

export const BLUNDER_THEMES = Object.freeze({
  ALLOWED_MATE: "allowed_mate",
  MISSED_MATE: "missed_mate",
  BACK_RANK: "back_rank",
  FORK_ALLOWED: "fork_allowed",
  MISSED_FORK: "missed_fork",
  HANGING_PIECE: "hanging_piece",
  PIN_SKEWER: "pin_skewer",
  OPENING_MISTAKE: "opening_mistake",
  ENDGAME_BLUNDER: "endgame_blunder",
  MISSED_TACTIC: "missed_tactic",
  POSITIONAL_COLLAPSE: "positional_collapse",
});

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

const PIECE_NAMES_RU = {
  p: "пешку",
  n: "коня",
  b: "слона",
  r: "ладью",
  q: "ферзя",
  k: "короля",
};

const PIECE_NAMES_EN = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

/**
 * Determine game phase from board material and fullmove number.
 * @param {string} fen
 * @param {number} [moveNum]
 * @returns {"opening"|"middlegame"|"endgame"}
 */
export const detectGamePhase = (fen, moveNum = null) => {
  try {
    const game = new Chess(fen);
    const board = game.board();
    let nonPawnMaterial = 0;
    let queens = 0;
    for (const row of board) {
      for (const sq of row) {
        if (!sq || sq.type === "k" || sq.type === "p") continue;
        if (sq.type === "q") queens += 1;
        nonPawnMaterial += PIECE_VALUES[sq.type] || 0;
      }
    }
    const effectiveMoveNum =
      Number.isFinite(moveNum) && moveNum > 0
        ? moveNum
        : Number.parseInt(String(fen).split(/\s+/)[5] || "1", 10) || 1;

    // Endgame: no queens and low minor/major material, or very low total material
    if ((queens === 0 && nonPawnMaterial <= 20) || nonPawnMaterial <= 14) {
      return GAME_PHASES.ENDGAME;
    }
    if (effectiveMoveNum <= 12) {
      return GAME_PHASES.OPENING;
    }
    return GAME_PHASES.MIDDLEGAME;
  } catch {
    return GAME_PHASES.MIDDLEGAME;
  }
};

const findUndefendedAttacked = (game, victimColor) => {
  const attacker = victimColor === "w" ? "b" : "w";
  const board = game.board();
  const hanging = [];

  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const sq = board[r][c];
      if (!sq || sq.color !== victimColor || sq.type === "k") continue;
      const square = `${String.fromCharCode(97 + c)}${8 - r}`;
      const attacked =
        typeof game.isAttacked === "function"
          ? game.isAttacked(square, attacker)
          : false;
      if (!attacked) continue;
      const defended =
        typeof game.isAttacked === "function"
          ? game.isAttacked(square, victimColor)
          : false;
      if (!defended) {
        hanging.push({
          square,
          piece: sq.type,
          value: PIECE_VALUES[sq.type] || 0,
        });
      }
    }
  }
  return hanging.sort((a, b) => b.value - a.value);
};

const findKingSquare = (game, color) => {
  const board = game.board();
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const sq = board[r][c];
      if (sq && sq.color === color && sq.type === "k") {
        return `${String.fromCharCode(97 + c)}${8 - r}`;
      }
    }
  }
  return null;
};

const isBackRankVulnerability = (postGame, playerColor, punishmentFirstSan) => {
  const kingSq = findKingSquare(postGame, playerColor);
  if (!kingSq) return false;
  const backRank = playerColor === "w" ? "1" : "8";
  if (kingSq[1] !== backRank) return false;

  if (punishmentFirstSan) {
    const clean = punishmentFirstSan.replace(/[+#!?]/g, "");
    const endsOnBackRank = clean.endsWith(backRank);
    const isHeavy = clean.startsWith("R") || clean.startsWith("Q");
    if (endsOnBackRank && isHeavy && (punishmentFirstSan.includes("+") || punishmentFirstSan.includes("#"))) {
      return true;
    }
  }
  return false;
};

const KNIGHT_OFFSETS = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1],
];
const KING_OFFSETS = [
  [-1, -1], [-1, 0], [-1, 1], [0, -1],
  [0, 1], [1, -1], [1, 0], [1, 1],
];
const ROOK_DIRS = [[0, 1], [0, -1], [1, 0], [-1, 0]];
const BISHOP_DIRS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const QUEEN_DIRS = [...ROOK_DIRS, ...BISHOP_DIRS];

/**
 * Turn-independent fork detector: returns valuable enemy targets attacked by
 * the piece on `square` (works even when the move just gave check and switched turns).
 */
const detectForkFromSquare = (game, attackerColor, square) => {
  if (!square) return null;
  const piece = game.get(square);
  if (!piece || piece.color !== attackerColor) return null;
  const victimColor = attackerColor === "w" ? "b" : "w";
  const board = game.board();
  const c0 = square.charCodeAt(0) - 97;
  const r0 = 8 - Number(square[1]);
  const attacked = [];

  const checkSq = (r, c) => {
    if (r < 0 || r >= 8 || c < 0 || c >= 8) return false;
    const sq = board[r][c];
    if (sq) {
      if (sq.color === victimColor) {
        const val = sq.type === "k" ? 100 : PIECE_VALUES[sq.type] || 0;
        if (val >= 3) {
          attacked.push({
            square: `${String.fromCharCode(97 + c)}${8 - r}`,
            piece: sq.type,
            value: val,
          });
        }
      }
      return true; // occupied stops ray
    }
    return false;
  };

  if (piece.type === "n") {
    for (const [dr, dc] of KNIGHT_OFFSETS) checkSq(r0 + dr, c0 + dc);
  } else if (piece.type === "k") {
    for (const [dr, dc] of KING_OFFSETS) checkSq(r0 + dr, c0 + dc);
  } else if (piece.type === "p") {
    const dr = attackerColor === "w" ? -1 : 1;
    checkSq(r0 + dr, c0 - 1);
    checkSq(r0 + dr, c0 + 1);
  } else {
    const dirs =
      piece.type === "r"
        ? ROOK_DIRS
        : piece.type === "b"
          ? BISHOP_DIRS
          : QUEEN_DIRS;
    for (const [dr, dc] of dirs) {
      let r = r0 + dr;
      let c = c0 + dc;
      while (r >= 0 && r < 8 && c >= 0 && c < 8) {
        if (checkSq(r, c)) break;
        r += dr;
        c += dc;
      }
    }
  }

  if (attacked.length >= 2) {
    return { forkingPiece: piece.type, forkingSquare: square, targets: attacked };
  }
  return null;
};

const tryPlaySan = (fen, san) => {
  if (!fen || !san) return null;
  try {
    const g = new Chess(fen);
    const move = g.move(san);
    if (!move) return null;
    return { game: g, move };
  } catch {
    return null;
  }
};

/**
 * Deterministically classify a player's mistake or blunder into a tactical theme
 * and produce short RU/EN coaching explanations (0 AI tokens).
 */
export const classifyBlunder = ({
  preFen,
  postFen = null,
  san,
  bestSan = null,
  side = null,
  moveNum = 1,
  cpLost = 0,
  evalBeforeCp = null,
  evalAfterCp = null,
  isMateBefore = false,
  mateInBefore = null,
  isMateAfter = false,
  mateInAfter = null,
  punishmentLine = [],
  bestLine = [],
} = {}) => {
  const phase = detectGamePhase(preFen, moveNum);
  const tags = [phase];

  let resolvedSide = side;
  let postGame = null;
  let playedMoveObj = null;

  try {
    const preGame = new Chess(preFen);
    if (!resolvedSide) resolvedSide = preGame.turn();
    if (postFen) {
      postGame = new Chess(postFen);
    } else if (san) {
      const played = tryPlaySan(preFen, san);
      if (played) {
        postGame = played.game;
        playedMoveObj = played.move;
      }
    }
  } catch {
    return {
      primaryTheme: BLUNDER_THEMES.POSITIONAL_COLLAPSE,
      tags,
      phase,
      shortReasonRu: bestSan
        ? `Ход ${san || "?"} ухудшил позицию. Сильнее было ${bestSan}.`
        : "Позиционная ошибка.",
      shortReasonEn: bestSan
        ? `${san || "This move"} worsened the position. ${bestSan} was stronger.`
        : "Positional mistake.",
    };
  }

  const opponent = resolvedSide === "w" ? "b" : "w";
  const punishFirst = Array.isArray(punishmentLine) ? punishmentLine[0] : null;
  const bestFirst = bestSan || (Array.isArray(bestLine) ? bestLine[0] : null);
  const cpLostNum = Number(cpLost) || 0;

  // 1. Allowed forced mate (postResult from opponent's turn has mateIn > 0 -> opponent delivers mate)
  const opponentMatesNow =
    (isMateAfter && Number(mateInAfter) > 0) ||
    (evalAfterCp !== null &&
      ((resolvedSide === "w" && evalAfterCp <= -20000) ||
        (resolvedSide === "b" && evalAfterCp >= 20000)));
  const alreadyGettingMated =
    (isMateBefore && Number(mateInBefore) < 0) ||
    (evalBeforeCp !== null &&
      ((resolvedSide === "w" && evalBeforeCp <= -20000) ||
        (resolvedSide === "b" && evalBeforeCp >= 20000)));

  if (opponentMatesNow && !alreadyGettingMated) {
    const isBackRank =
      postGame && isBackRankVulnerability(postGame, resolvedSide, punishFirst);
    const primaryTheme = isBackRank
      ? BLUNDER_THEMES.BACK_RANK
      : BLUNDER_THEMES.ALLOWED_MATE;
    tags.push(primaryTheme);
    const mateN = Number(mateInAfter) > 0 ? Math.abs(mateInAfter) : null;
    return {
      primaryTheme,
      tags,
      phase,
      shortReasonRu: isBackRank
        ? `Слабость последней горизонтали: после ${san} соперник форсирует мат${punishFirst ? ` ходом ${punishFirst}` : ""}. Нужно было ${bestFirst || "защитить последнюю горизонталь"}.`
        : `Вы зевнули форсированный мат${mateN ? ` в ${mateN}` : ""}${punishFirst ? ` (${punishFirst})` : ""}. Спасало ${bestFirst || "другое продолжение"}.`,
      shortReasonEn: isBackRank
        ? `Back-rank weakness: ${san} allows mate${punishFirst ? ` starting with ${punishFirst}` : ""}. Play ${bestFirst || "to defend the back rank"}.`
        : `You allowed a forced mate${mateN ? ` in ${mateN}` : ""}${punishFirst ? ` (${punishFirst})` : ""}. ${bestFirst || "A defensive move"} kept you in the game.`,
    };
  }

  // 2. Missed forced mate (preResult from player's turn had mateIn > 0)
  const hadWinningMate =
    (isMateBefore && Number(mateInBefore) > 0) ||
    (evalBeforeCp !== null &&
      ((resolvedSide === "w" && evalBeforeCp >= 20000) ||
        (resolvedSide === "b" && evalBeforeCp <= -20000)));
  const stillHasMate =
    (isMateAfter && Number(mateInAfter) < 0) ||
    (evalAfterCp !== null &&
      ((resolvedSide === "w" && evalAfterCp >= 20000) ||
        (resolvedSide === "b" && evalAfterCp <= -20000)));

  if (hadWinningMate && !stillHasMate) {
    tags.push(BLUNDER_THEMES.MISSED_MATE);
    const mateN = Number(mateInBefore) > 0 ? Math.abs(mateInBefore) : null;
    return {
      primaryTheme: BLUNDER_THEMES.MISSED_MATE,
      tags,
      phase,
      shortReasonRu: `Упущен форсированный мат${mateN ? ` в ${mateN}` : ""}! Выигрывало ${bestFirst || "матующее продолжение"}.`,
      shortReasonEn: `Missed forced mate${mateN ? ` in ${mateN}` : ""}! ${bestFirst || "The mating sequence"} won immediately.`,
    };
  }

  // 3. Back-rank strike (even if it wins a rook/queen instead of mate)
  if (postGame && isBackRankVulnerability(postGame, resolvedSide, punishFirst)) {
    tags.push(BLUNDER_THEMES.BACK_RANK);
    return {
      primaryTheme: BLUNDER_THEMES.BACK_RANK,
      tags,
      phase,
      shortReasonRu: `Опасная слабость последней горизонтали: ход ${punishFirst} врывается с шахом. Лучше было ${bestFirst || "укрепить короля"}.`,
      shortReasonEn: `Back-rank vulnerability: ${punishFirst} invades with check. ${bestFirst || "Securing the king"} was stronger.`,
    };
  }

  // 4. Opponent's punishment creates a fork
  const afterPunish = postGame && punishFirst ? tryPlaySan(postGame.fen(), punishFirst) : null;
  if (afterPunish) {
    const oppFork = detectForkFromSquare(afterPunish.game, opponent, afterPunish.move.to);
    if (oppFork) {
      tags.push(BLUNDER_THEMES.FORK_ALLOWED);
      const targets = oppFork.targets.map((t) => t.square).join(" и ");
      const targetsEn = oppFork.targets.map((t) => t.square).join(" and ");
      return {
        primaryTheme: BLUNDER_THEMES.FORK_ALLOWED,
        tags,
        phase,
        shortReasonRu: `Вы попали под двойной удар (вилку): после ${punishFirst} под боем одновременно поля ${targets}. Лучше было ${bestFirst || "предупредить вилку"}.`,
        shortReasonEn: `You walked into a fork: ${punishFirst} attacks ${targetsEn} simultaneously. ${bestFirst || "Preventing the fork"} was better.`,
      };
    }
  }

  // 5. Player missed a winning fork with bestSan
  const afterBest = bestFirst ? tryPlaySan(preFen, bestFirst) : null;
  if (afterBest) {
    const playerFork = detectForkFromSquare(afterBest.game, resolvedSide, afterBest.move.to);
    if (playerFork && cpLostNum >= 150) {
      tags.push(BLUNDER_THEMES.MISSED_FORK);
      const targets = playerFork.targets.map((t) => t.square).join(" и ");
      const targetsEn = playerFork.targets.map((t) => t.square).join(" and ");
      return {
        primaryTheme: BLUNDER_THEMES.MISSED_FORK,
        tags,
        phase,
        shortReasonRu: `Упущена тактическая вилка! Ход ${bestFirst} одновременно атаковал ${targets}.`,
        shortReasonEn: `Missed fork! ${bestFirst} attacked ${targetsEn} at the same time.`,
      };
    }
  }

  // 6. Hanging piece (either left undefended & attacked, or punishment immediately captures a piece)
  if (postGame) {
    const hanging = findUndefendedAttacked(postGame, resolvedSide);
    const notableHanging = hanging.find((h) => h.value >= 3) || hanging[0];
    if (notableHanging && (notableHanging.value >= 3 || cpLostNum >= 150)) {
      tags.push(BLUNDER_THEMES.HANGING_PIECE);
      const pRu = PIECE_NAMES_RU[notableHanging.piece] || "фигуру";
      const pEn = PIECE_NAMES_EN[notableHanging.piece] || "piece";
      return {
        primaryTheme: BLUNDER_THEMES.HANGING_PIECE,
        tags,
        phase,
        shortReasonRu: `Вы оставили без защиты ${pRu} на ${notableHanging.square}${punishFirst ? ` — соперник наказывает ходом ${punishFirst}` : ""}. Лучше было ${bestFirst || "защитить фигуру"}.`,
        shortReasonEn: `You left your ${pEn} on ${notableHanging.square} undefended${punishFirst ? ` — punished by ${punishFirst}` : ""}. ${bestFirst || "Defending it"} was stronger.`,
      };
    }
    if (afterPunish?.move?.captured) {
      const capVal = PIECE_VALUES[afterPunish.move.captured] || 0;
      const moverVal = PIECE_VALUES[afterPunish.move.piece] || 0;
      if (capVal >= 3 && (capVal >= moverVal || cpLostNum >= 180)) {
        tags.push(BLUNDER_THEMES.HANGING_PIECE);
        const pRu = PIECE_NAMES_RU[afterPunish.move.captured] || "фигуру";
        const pEn = PIECE_NAMES_EN[afterPunish.move.captured] || "piece";
        return {
          primaryTheme: BLUNDER_THEMES.HANGING_PIECE,
          tags,
          phase,
          shortReasonRu: `Потеря материала: после ${san} соперник забирает ${pRu} ходом ${punishFirst}. Сильнее было ${bestFirst || "сохранить фигуру"}.`,
          shortReasonEn: `Material loss: ${san} allows ${punishFirst}, winning your ${pEn}. ${bestFirst || "Saving the piece"} was stronger.`,
        };
      }
    }
  }

  // 7. Pin or Skewer allowed in punishment
  if (afterPunish) {
    const { pins, skewers } = detectPinsAndSkewers(afterPunish.game, opponent);
    const newPin = pins.find((p) => p.attackerSquare === afterPunish.move.to);
    const newSkewer = skewers.find(
      (s) => s.attackerSquare === afterPunish.move.to,
    );
    if (newPin || newSkewer) {
      tags.push(BLUNDER_THEMES.PIN_SKEWER);
      return {
        primaryTheme: BLUNDER_THEMES.PIN_SKEWER,
        tags,
        phase,
        shortReasonRu: newSkewer
          ? `Вы попали под линейный удар (рентген) после ${punishFirst}. Лучше было ${bestFirst || "уйти с опасной линии"}.`
          : `После ${punishFirst} ваша фигура на ${newPin.pinnedSquare} попадает под связку. Сильнее было ${bestFirst || "избежать связки"}.`,
        shortReasonEn: newSkewer
          ? `You allowed a skewer with ${punishFirst}. ${bestFirst || "Stepping off the line"} was better.`
          : `${punishFirst} pins your piece on ${newPin.pinnedSquare}. ${bestFirst || "Avoiding the pin"} was stronger.`,
      };
    }
  }

  // 8. Phase-specific mistakes (Opening / Endgame)
  if (phase === GAME_PHASES.OPENING && cpLostNum < 300) {
    tags.push(BLUNDER_THEMES.OPENING_MISTAKE);
    return {
      primaryTheme: BLUNDER_THEMES.OPENING_MISTAKE,
      tags,
      phase,
      shortReasonRu: `Дебютная ошибка на ${moveNum}-м ходу: ${san} уступает инициативу${punishFirst ? ` (ответ ${punishFirst})` : ""}. По теории/движку точнее ${bestFirst || "развитие фигур"}.`,
      shortReasonEn: `Opening mistake on move ${moveNum}: ${san} concedes the initiative${punishFirst ? ` (${punishFirst})` : ""}. ${bestFirst || "Principled development"} was stronger.`,
    };
  }

  if (phase === GAME_PHASES.ENDGAME) {
    tags.push(BLUNDER_THEMES.ENDGAME_BLUNDER);
    return {
      primaryTheme: BLUNDER_THEMES.ENDGAME_BLUNDER,
      tags,
      phase,
      shortReasonRu: `Эндшпильная ошибка: в окончании каждый темп решает. Вместо ${san} точнее было ${bestFirst || "активизировать короля/фигуры"}.`,
      shortReasonEn: `Endgame inaccuracy: precision is critical here. Instead of ${san}, ${bestFirst || "more active play"} kept the balance.`,
    };
  }

  // 9. Missed tactical shot (best move was a sharp capture/check winning big eval)
  const bestIsTactical =
    afterBest &&
    (Boolean(afterBest.move.captured) ||
      afterBest.move.san.includes("+") ||
      afterBest.move.san.includes("#"));
  if (bestIsTactical && cpLostNum >= 180) {
    tags.push(BLUNDER_THEMES.MISSED_TACTIC);
    return {
      primaryTheme: BLUNDER_THEMES.MISSED_TACTIC,
      tags,
      phase,
      shortReasonRu: `Упущенная тактика! Форсированный ход ${bestFirst} приносил серьёзный перевес${playedMoveObj ? `, а ${san} выпустил шанс` : ""}.`,
      shortReasonEn: `Missed tactic! The forcing move ${bestFirst} gained a decisive edge.`,
    };
  }

  // 10. Default positional / calculation collapse
  tags.push(BLUNDER_THEMES.POSITIONAL_COLLAPSE);
  return {
    primaryTheme: BLUNDER_THEMES.POSITIONAL_COLLAPSE,
    tags,
    phase,
    shortReasonRu: `Позиционная ошибка (−${(cpLostNum / 100).toFixed(1)} пеш.): после ${san}${punishFirst ? ` соперник усиливает позицию ходом ${punishFirst}` : ""}. Точнее было ${bestFirst || "другое продолжение"}.`,
    shortReasonEn: `Positional mistake (−${(cpLostNum / 100).toFixed(1)} pawns): ${san}${punishFirst ? ` allows ${punishFirst}` : ""}. ${bestFirst || "Another continuation"} was stronger.`,
  };
};
