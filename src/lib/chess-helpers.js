import { Chess } from "chess.js";

import { ANALYSIS_LINE_MARKERS } from "@/lib/engine-arrows";
import { getLanguage } from "@/lib/i18n";
import { formatLine } from "@/lib/move-notation";

// ── PV: UCI moves → SAN list ──────────────────────────────────────────────────
export const pvToSan = (fen, pvUci) => {
  try {
    const g = new Chess(fen);
    const sans = [];
    for (const uci of (pvUci || []).slice(0, 6)) {
      const mv = g.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci[4],
      });
      if (!mv) break;
      sans.push(mv.san);
    }
    return sans;
  } catch {
    return [];
  }
};

// ── Format evaluation score ───────────────────────────────────────────────────
export const fmtScore = (scoreCp, isMate, mateIn, isWhiteToMove) => {
  const isRu = getLanguage() === "ru";
  if (isMate) {
    const wWins = mateIn > 0 === isWhiteToMove;
    return isRu
      ? `Мат в ${Math.abs(mateIn)} — ${wWins ? "выигрывают белые" : "выигрывают чёрные"}`
      : `Mate in ${Math.abs(mateIn)} — ${wWins ? "White" : "Black"} wins`;
  }
  if (scoreCp === null) return "—";
  const score = scoreCp / 100;
  const wScore = isWhiteToMove ? score : -score;
  const raw = wScore > 0 ? `+${wScore.toFixed(2)}` : wScore.toFixed(2);
  const abs = Math.abs(wScore);
  if (isRu) {
    const who = wScore >= 0 ? "у белых" : "у чёрных";
    const desc =
      abs < 0.25
        ? "равная позиция"
        : abs < 0.75
          ? `небольшой перевес ${who}`
          : abs < 2.0
            ? `перевес ${who}`
            : `большой перевес ${who}`;
    return `${raw} (${desc})`;
  }
  const who = wScore >= 0 ? "White" : "Black";
  const desc =
    abs < 0.25
      ? "equal"
      : abs < 0.75
        ? `slight ${who} edge`
        : abs < 2.0
          ? `${who} is better`
          : `${who} is clearly better`;
  return `${raw} (${desc})`;
};

// ── Top engine lines, one per text row ───────────────────────────────────────
/**
 * "🟢①  d4 d5 c4 e6  +0.3" rows for the top MultiPV lines. The marker colour
 * matches the line's arrow on the board; scores are from White's point of
 * view (like the eval bar): "+0.3" = White is better, "#3" / "#-3" = mate.
 */
export const buildAnalysisLines = (
  result,
  fen,
  { maxLines = 3, plies = 4 } = {},
) => {
  const lines = Array.isArray(result?.lines) ? result.lines : [];
  let isWhite = true;
  try {
    isWhite = new Chess(fen).turn() === "w";
  } catch {
    return [];
  }
  const nums = ["①", "②", "③", "④", "⑤"];
  return lines
    .slice(0, maxLines)
    .map((l, index) => {
      const san = pvToSan(fen, l.pv || []);
      if (san.length === 0) return null;
      const sign = isWhite ? 1 : -1;
      const sc = l.isMate
        ? `#${sign * l.mateIn}`
        : l.scoreCp !== null && l.scoreCp !== undefined
          ? (() => {
              const value = (sign * l.scoreCp) / 100;
              return value >= 0 ? `+${value.toFixed(1)}` : value.toFixed(1);
            })()
          : "";
      const marker = ANALYSIS_LINE_MARKERS[index] ?? "";
      // lichess / chess.com numbering: "1. e4 e5 2. Nf3", "11... Qxd5 12. Bf3"
      const moves = formatLine(fen, san.slice(0, plies));
      return `${marker}${nums[index]}  ${moves}  ${sc}`.trim();
    })
    .filter(Boolean);
};

// ── Hint messages and piece context ──────────────────────────────────────────
export const HINT_MESSAGES = [
  "There's a stronger move hiding in plain sight — look again!",
  "The engine sees something you might have missed. Think about piece activity.",
  "One precisely-placed move changes the dynamic significantly here.",
  "Look for moves that create more than one threat simultaneously.",
  "Ask yourself: which piece is the least active? It might need to move.",
  "Scan all forcing moves first: checks, captures, threats.",
  "Consider improving your worst-placed piece to its ideal square.",
  "A tempo-gaining move exists here. Can you find it?",
];

const HINT_MESSAGES_RU = [
  "В позиции есть более сильный ход — посмотрите внимательнее!",
  "Подумайте об активности ваших фигур: одна из них может занять гораздо лучшее поле.",
  "Один точный ход серьёзно улучшит динамику вашей позиции.",
  "Ищите ход, который создаёт сразу две угрозы сопернику.",
  "Спросите себя: какая ваша фигура сейчас самая пассивная?",
  "Сначала проверьте форсированные ходы: шахи, взятия и нападения.",
  "Попробуйте перевести наименее активную фигуру на ключевое поле.",
  "Здесь есть ход с выигрышем темпа — найдите его!",
];

export const HINT_PIECE_CONTEXTS = {
  p: [
    "A pawn push could open lines or gain space.",
    "Pawn moves often open diagonals for your pieces.",
  ],
  n: [
    "Your knight may have an outpost waiting for it.",
    "Knights love central squares — look for a strong jump.",
  ],
  b: [
    "A bishop diagonal may be more powerful than it looks.",
    "Your bishop wants to be active on an open diagonal.",
  ],
  r: [
    "Rooks belong on open files or the seventh rank.",
    "An active rook on an open file creates lasting pressure.",
  ],
  q: [
    "Look for where your queen creates multiple threats.",
    "Queen moves often combine attack with defence.",
  ],
  k: [
    "King safety matters — consider your king's position.",
    "In the endgame, your king is a powerful fighting piece.",
  ],
};

const HINT_PIECE_CONTEXTS_RU = {
  p: [
    "Продвижение пешки поможет вскрыть линии или захватить пространство.",
    "Ход пешкой часто открывает диагонали для ваших фигур.",
  ],
  n: [
    "Для коня есть сильный форпост — посмотрите на центральные поля.",
    "Конь наиболее силён в центре доски.",
  ],
  b: [
    "У слона открывается сильная диагональ — используйте её.",
    "Активизируйте слона, чтобы он давил на слабости соперника.",
  ],
  r: [
    "Ладьи любят открытые вертикали и 7-ю (2-ю) горизонталь.",
    "Перевод ладьи на открытую линию создаст серьёзное давление.",
  ],
  q: [
    "Поищите поле для ферзя, откуда он создаст двойную угрозу.",
    "Ферзь может одновременно усилить атаку и защитить слабость.",
  ],
  k: [
    "Подумайте о безопасности короля или уходе от связки/шаха.",
    "В эндшпиле король становится активной боевой фигурой.",
  ],
};

const PIECE_NAMES_EN = {
  p: "Pawn",
  n: "Knight",
  b: "Bishop",
  r: "Rook",
  q: "Queen",
  k: "King",
};

const PIECE_NAMES_RU = {
  p: "пешку",
  n: "коня",
  b: "слона",
  r: "ладью",
  q: "ферзя",
  k: "короля",
};

const TACTICAL_TAGS_EN = [
  "Controls key square",
  "Activates a piece",
  "Creates threats",
  "Improves harmony",
  "Gains space",
  "Opens a file",
  "Strengthens king safety",
  "Seizes the initiative",
];

const TACTICAL_TAGS_RU = [
  "Контроль ключевого поля",
  "Активизация фигуры",
  "Создание угроз",
  "Улучшение взаимодействия",
  "Захват пространства",
  "Вскрытие линии",
  "Безопасность короля",
  "Захват инициативы",
];

// ── Build best-move card ──────────────────────────────────────────────────────
export const buildBestMoveCard = (result, fen, messageSeed = 0) => {
  const isRu = getLanguage() === "ru";
  const { bestMove, scoreCp, isMate, mateIn, pv } = result;
  if (!bestMove) return null;
  const isWhite = new Chess(fen).turn() === "w";
  const san = pvToSan(fen, [bestMove]);
  const pvSan = pvToSan(fen, (pv || []).slice(0, 6));

  const wScore = isMate
    ? null
    : scoreCp !== null
      ? isWhite
        ? scoreCp / 100
        : -scoreCp / 100
      : null;
  const evalString = fmtScore(scoreCp, isMate, mateIn, isWhite);
  const tags = isRu ? TACTICAL_TAGS_RU : TACTICAL_TAGS_EN;
  const tacticalTag = tags[messageSeed % tags.length];

  return {
    type: "best-move-card",
    fen, // position the card is about (move numbers, clickable line)
    moveSan: san[0] || bestMove,
    evalStr: evalString,
    wScore,
    line: pvSan,
    tacticalTag,
  };
};

// ── Build hint card (vague, no exact move revealed) ───────────────────────────
export const buildHintCard = (result, fen, messageSeed = 0) => {
  const isRu = getLanguage() === "ru";
  const { bestMove, scoreCp, isMate, mateIn } = result;
  const isWhite = new Chess(fen).turn() === "w";
  const evalString = fmtScore(scoreCp, isMate, mateIn, isWhite);

  const wScore = isMate
    ? null
    : scoreCp !== null
      ? isWhite
        ? scoreCp / 100
        : -scoreCp / 100
      : null;

  let pieceType = null;
  let fromSquare = null;
  let pieceContext = "";

  if (bestMove) {
    try {
      const g = new Chess(fen);
      const mv = g.move({
        from: bestMove.slice(0, 2),
        to: bestMove.slice(2, 4),
        promotion: bestMove[4],
      });
      if (mv) {
        pieceType = mv.piece;
        fromSquare = mv.from;
        const map = isRu ? HINT_PIECE_CONTEXTS_RU : HINT_PIECE_CONTEXTS;
        const contextArray = map[mv.piece] || [];
        pieceContext = contextArray[messageSeed % contextArray.length] || "";
      }
    } catch {
      /* ignore */
    }
  }

  const messages = isRu ? HINT_MESSAGES_RU : HINT_MESSAGES;
  const generalMessage = messages[messageSeed % messages.length];
  const pieceNames = isRu ? PIECE_NAMES_RU : PIECE_NAMES_EN;

  return {
    type: "hint-card",
    pieceType,
    pieceName: pieceType ? pieceNames[pieceType] : null,
    fromSquare,
    pieceContext,
    generalMsg: generalMessage,
    evalStr: evalString,
    wScore,
  };
};

// ── Build live analysis message (after each move) ─────────────────────────────
export const buildLiveAnalysisMessage = (result, fen, lastMoveSan) => {
  const isRu = getLanguage() === "ru";
  const { scoreCp, isMate, mateIn, pv } = result;
  const isWhite = new Chess(fen).turn() === "w";
  const scoreString = fmtScore(scoreCp, isMate, mateIn, isWhite);
  const pvSan = pvToSan(fen, (pv || []).slice(0, 4));
  let out = isRu
    ? `⚙ После хода ${lastMoveSan}\n\nОценка: ${scoreString}`
    : `⚙ After ${lastMoveSan}\n\nEvaluation: ${scoreString}`;
  if (pvSan.length > 0) {
    out += isRu
      ? `\nЛучшее продолжение: ${formatLine(fen, pvSan)}`
      : `\nBest continuation: ${formatLine(fen, pvSan)}`;
  }
  return out;
};

// ── Compute legal target squares strictly for one piece on a square ──────────
export const getLegalMovesForSquare = (game, square) => {
  if (!game || typeof square !== "string" || !/^[a-h][1-8]$/.test(square)) {
    return [];
  }
  const piece = game.get(square);
  if (!piece || piece.color !== game.turn()) {
    return [];
  }
  return game.moves({ square, verbose: true });
};

// ── Migrate old move history format (string[]) to new ({ san, fen, from, to }[]) ──
export const migrateMoveHistory = (moves) => {
  if (!moves || moves.length === 0) return [];
  if (typeof moves[0] !== "string") return moves;
  const g = new Chess();
  return moves.map((san) => {
    try {
      const move = g.move(san);
      if (!move) return { san, fen: g.fen(), from: null, to: null };
      return { san: move.san, fen: g.fen(), from: move.from, to: move.to };
    } catch {
      return { san, fen: g.fen(), from: null, to: null };
    }
  });
};
