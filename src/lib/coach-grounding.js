import { Chess } from "chess.js";

import { describePositionForAi } from "@/lib/board-annotations";
import { pvToSan } from "@/lib/chess-helpers";
import { detectPinsAndSkewers } from "@/lib/intelligence";
import { formatLine, formatMoveWithNumber } from "@/lib/move-notation";

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const PIECE_LABELS_EN = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};
const PIECE_LABELS_RU = {
  p: "пешку",
  n: "коня",
  b: "слона",
  r: "ладью",
  q: "ферзя",
  k: "короля",
};

const SQUARE_RE = /^[a-h][1-8]$/;
const VALID_TAGS = new Set(["best", "good", "alternative", "sharp", "trap"]);

const allSquaresOfColor = (game, color) => {
  const result = [];
  const board = game.board();
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const cell = board[r][c];
      if (!cell || cell.color !== color) continue;
      result.push({
        square: `${String.fromCharCode(97 + c)}${8 - r}`,
        type: cell.type,
        color: cell.color,
        value: PIECE_VALUES[cell.type] || 0,
      });
    }
  }
  return result;
};

/**
 * Format a Stockfish line evaluation from White's perspective ("+0.85", "-1.20", "#3", "#-2").
 */
export const formatLineEval = (line, fen) => {
  const isBlackToMove = String(fen || "").split(" ")[1] === "b";
  const sign = isBlackToMove ? -1 : 1;
  if (
    line?.isMate &&
    line.mateIn !== null &&
    line.mateIn !== undefined &&
    Number.isFinite(line.mateIn)
  ) {
    return `#${sign * line.mateIn}`;
  }
  if (
    line?.scoreCp !== null &&
    line?.scoreCp !== undefined &&
    Number.isFinite(line.scoreCp)
  ) {
    const value = (sign * line.scoreCp) / 100;
    return value >= 0 ? `+${value.toFixed(2)}` : value.toFixed(2);
  }
  return "?";
};

/**
 * Find enemy pieces directly attacked by the piece on `attackerSquare`,
 * regardless of whose turn it is in `game`.
 */
export const findDirectAttacksFrom = (game, attackerSquare, attackerColor) => {
  const enemyColor = attackerColor === "w" ? "b" : "w";
  const targets = [];
  for (const enemy of allSquaresOfColor(game, enemyColor)) {
    let attackers = [];
    try {
      attackers = game.attackers(enemy.square, attackerColor);
    } catch {
      attackers = [];
    }
    if (!attackers.includes(attackerSquare)) continue;
    let defenders = [];
    try {
      defenders = game.attackers(enemy.square, enemyColor);
    } catch {
      defenders = [];
    }
    targets.push({
      square: enemy.square,
      piece: enemy.type,
      value: enemy.value,
      undefended: defenders.length === 0,
    });
  }
  return targets.sort((a, b) => {
    if (b.value !== a.value) return b.value - a.value;
    return Number(b.undefended) - Number(a.undefended);
  });
};

const extractLineFacts = (fen, sanMoves, lineId, evalLabel) => {
  let game;
  try {
    game = new Chess(fen);
  } catch {
    return null;
  }

  const moves = [];
  const plies = [];

  for (const rawSan of sanMoves) {
    let move;
    try {
      move = game.move(rawSan);
    } catch {
      break;
    }
    if (!move) break;

    moves.push(move.san);
    const moverColor = move.color;
    const directAttacks = findDirectAttacksFrom(game, move.to, moverColor);
    const valuableTargets = directAttacks.filter((target) => target.value >= 3);
    const forkTargets = valuableTargets.length >= 2 ? valuableTargets : [];

    const { pins } = detectPinsAndSkewers(game, moverColor);
    const activePins = pins.filter((pin) => pin.attackerSquare === move.to);

    plies.push({
      ply: moves.length,
      san: move.san,
      numberedSan: formatMoveWithNumber(move.before, move.san),
      from: move.from,
      to: move.to,
      piece: move.piece,
      color: moverColor,
      captured: move.captured || null,
      isCheck: game.inCheck(),
      isCheckmate: game.isCheckmate(),
      fenBefore: move.before,
      fenAfter: game.fen(),
      attacks: directAttacks,
      forkTargets,
      pins: activePins,
    });
  }

  if (moves.length === 0) return null;

  return {
    lineId,
    evalLabel,
    moves,
    numberedLine: formatLine(fen, moves),
    plies,
  };
};

const summarizePlyFacts = (plyInfo) => {
  const tags = [];
  if (plyInfo.isCheckmate) tags.push("checkmate");
  else if (plyInfo.isCheck) tags.push("check");
  if (plyInfo.captured) {
    tags.push(`captures ${PIECE_LABELS_EN[plyInfo.captured] || plyInfo.captured} on ${plyInfo.to}`);
  }
  if (plyInfo.forkTargets.length >= 2) {
    tags.push(
      `forks ${plyInfo.forkTargets.map((target) => `${PIECE_LABELS_EN[target.piece]}@${target.square}`).join(" & ")}`,
    );
  } else if (plyInfo.attacks.length > 0) {
    const top = plyInfo.attacks
      .slice(0, 2)
      .map(
        (target) =>
          `${PIECE_LABELS_EN[target.piece]}@${target.square}${target.undefended ? " (undefended)" : ""}`,
      );
    tags.push(`attacks ${top.join(", ")}`);
  }
  if (plyInfo.pins.length > 0) {
    const pin = plyInfo.pins[0];
    tags.push(
      `pins ${PIECE_LABELS_EN[pin.pinnedPiece]}@${pin.pinnedSquare} to ${PIECE_LABELS_EN[pin.pinnedAgainst]}@${pin.pinnedAgainstSquare}`,
    );
  }
  return tags.length > 0
    ? `ply ${plyInfo.ply} (${plyInfo.numberedSan}): ${tags.join("; ")}`
    : null;
};

/**
 * Extract grounded Stockfish lines and deterministic chess.js tactical facts
 * for a position, ready to be passed into an AI coach prompt or validator.
 *
 * @param {string} fen
 * @param {Array<{ pv?: string[], sanMoves?: string[], scoreCp?: number|null, isMate?: boolean, mateIn?: number|null }>} stockfishLines
 * @param {{ maxLines?: number, maxPlies?: number }} [options]
 */
export const extractPositionFacts = (
  fen,
  stockfishLines = [],
  { maxLines = 3, maxPlies = 6 } = {},
) => {
  let validFen = null;
  let sideToMove = "White";
  try {
    const game = new Chess(fen);
    validFen = game.fen();
    sideToMove = game.turn() === "w" ? "White" : "Black";
  } catch {
    return { fen: null, sideToMove, lines: [], promptText: "", compactSummary: "" };
  }

  const rawLines = Array.isArray(stockfishLines) ? stockfishLines : [];
  const groundedLines = [];

  for (const rawLine of rawLines.slice(0, maxLines)) {
    const sanList = Array.isArray(rawLine?.sanMoves) && rawLine.sanMoves.length > 0
      ? rawLine.sanMoves.slice(0, maxPlies)
      : pvToSan(validFen, rawLine?.pv || []).slice(0, maxPlies);
    if (sanList.length === 0) continue;

    const evalLabel = formatLineEval(rawLine, validFen);
    const extracted = extractLineFacts(
      validFen,
      sanList,
      groundedLines.length,
      evalLabel,
    );
    if (extracted) groundedLines.push(extracted);
  }

  const lineBlocks = groundedLines.map((line) => {
    const factRows = line.plies
      .map(summarizePlyFacts)
      .filter(Boolean)
      .map((row) => `  - ${row}`);
    return [
      `lineId=${line.lineId} [eval ${line.evalLabel}]: ${line.numberedLine}`,
      ...factRows,
    ].join("\n");
  });

  const compactSummary = groundedLines
    .map(
      (line) =>
        `${line.lineId + 1}. ${line.numberedLine} [eval: ${line.evalLabel}]`,
    )
    .join("\n");

  const promptText = [
    `FEN: ${validFen}`,
    `Side to move: ${sideToMove}`,
    describePositionForAi(validFen),
    "",
    lineBlocks.length > 0
      ? `Stockfish top lines (ground truth — use these exact lineIds and moves):\n${lineBlocks.join("\n")}`
      : "No Stockfish lines available.",
  ]
    .filter((section) => section !== null && section !== undefined)
    .join("\n")
    .trim();

  return {
    fen: validFen,
    sideToMove,
    lines: groundedLines,
    promptText,
    compactSummary,
  };
};

const normalizeSquare = (value) => {
  if (typeof value !== "string") return null;
  const clean = value.trim().toLowerCase();
  return SQUARE_RE.test(clean) ? clean : null;
};

const normalizeExtraArrow = (entry) => {
  if (Array.isArray(entry) && entry.length >= 2) {
    const from = normalizeSquare(entry[0]);
    const to = normalizeSquare(entry[1]);
    return from && to && from !== to ? [from, to] : null;
  }
  if (entry && typeof entry === "object") {
    const from = normalizeSquare(entry.from || entry.startSquare);
    const to = normalizeSquare(entry.to || entry.endSquare);
    return from && to && from !== to ? [from, to] : null;
  }
  if (typeof entry === "string") {
    const parts = entry.trim().toLowerCase().split(/\s*[-–>]{1,2}\s*/);
    if (parts.length === 2) {
      const from = normalizeSquare(parts[0]);
      const to = normalizeSquare(parts[1]);
      return from && to && from !== to ? [from, to] : null;
    }
  }
  return null;
};

const validateCustomMoves = (fen, rawMoves) => {
  if (!Array.isArray(rawMoves) || rawMoves.length === 0) return [];
  let game;
  try {
    game = new Chess(fen);
  } catch {
    return [];
  }
  const legal = [];
  for (const raw of rawMoves.slice(0, 8)) {
    if (typeof raw !== "string") break;
    const cleaned = raw.trim().replace(/^\d+\.{1,3}\s*/, "").replace(/[!?]+$/, "");
    if (!cleaned) continue;
    try {
      const move = game.move(cleaned);
      if (!move) break;
      legal.push(move.san);
    } catch {
      break;
    }
  }
  return legal;
};

const defaultStepSpeech = (plyInfo, isRu) => {
  if (!plyInfo) return isRu ? "Исходная позиция." : "Starting position.";
  const moveLabel = plyInfo.numberedSan || plyInfo.san;
  if (plyInfo.isCheckmate) {
    return isRu ? `Ход ${moveLabel} ставит мат.` : `${moveLabel} delivers checkmate.`;
  }
  if (plyInfo.forkTargets?.length >= 2) {
    const targets = plyInfo.forkTargets
      .map((t) => `${(isRu ? PIECE_LABELS_RU : PIECE_LABELS_EN)[t.piece] || t.piece} на ${t.square}`)
      .join(isRu ? " и " : " and ");
    return isRu
      ? `Ход ${moveLabel} создаёт вилку на ${targets}.`
      : `${moveLabel} forks ${targets}.`;
  }
  if (plyInfo.isCheck) {
    return isRu ? `Ход ${moveLabel} даёт шах.` : `${moveLabel} gives check.`;
  }
  if (plyInfo.captured) {
    return isRu
      ? `Ход ${moveLabel} забирает ${(PIECE_LABELS_RU[plyInfo.captured] || "фигуру")} на ${plyInfo.to}.`
      : `${moveLabel} captures on ${plyInfo.to}.`;
  }
  if (plyInfo.attacks?.length > 0) {
    const target = plyInfo.attacks[0];
    return isRu
      ? `Ход ${moveLabel} атакует ${PIECE_LABELS_RU[target.piece] || "фигуру"} на ${target.square}.`
      : `${moveLabel} attacks the ${PIECE_LABELS_EN[target.piece] || "piece"} on ${target.square}.`;
  }
  return isRu
    ? `Продолжение ${moveLabel} по расчёту Stockfish.`
    : `Stockfish continuation ${moveLabel}.`;
};

/**
 * Deterministic fallback walkthrough built directly from Stockfish lines when
 * the AI returns invalid/empty JSON.
 */
export const buildFallbackWalkthrough = (
  fen,
  groundedLines = [],
  language = "ru",
) => {
  const isRu = language === "ru";
  const variants = (groundedLines || []).slice(0, 3).map((line, index) => {
    const steps = (line.plies || []).slice(0, 4).map((plyInfo) => ({
      ply: plyInfo.ply,
      say: defaultStepSpeech(plyInfo, isRu),
      focusSquares: plyInfo.attacks?.slice(0, 2).map((a) => a.square) || [],
      extraArrows: [],
      showAttacks: true,
    }));

    return {
      id: `variant-${index}`,
      title:
        index === 0
          ? isRu
            ? "Главная линия Stockfish"
            : "Stockfish top line"
          : isRu
            ? `Альтернатива ${index}`
            : `Alternative ${index}`,
      tag: index === 0 ? "best" : "alternative",
      lineId: line.lineId,
      evalLabel: line.evalLabel || "",
      moves: [...line.moves],
      steps,
    };
  });

  const best = variants[0];
  const summary = best
    ? isRu
      ? `Лучший ход по Stockfish — ${formatMoveWithNumber(fen, best.moves[0])} (оценка ${best.evalLabel || "?"}).`
      : `Stockfish prefers ${formatMoveWithNumber(fen, best.moves[0])} (eval ${best.evalLabel || "?"}).`
    : isRu
      ? "Не удалось построить варианты для текущей позиции."
      : "Could not build variations for the current position.";

  return {
    fen,
    summary,
    variants,
    isFallback: true,
  };
};

/**
 * Parse and strictly validate a structured walkthrough JSON payload from any
 * AI provider against the live FEN and Stockfish grounded lines.
 */
export const normalizeWalkthroughPayload = (
  raw,
  { fen, groundedLines = [], language = "ru" } = {},
) => {
  const isRu = language === "ru";
  let parsed = raw;
  if (typeof raw === "string") {
    const cleaned = raw
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      return buildFallbackWalkthrough(fen, groundedLines, language);
    }
  }

  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.variants)) {
    return buildFallbackWalkthrough(fen, groundedLines, language);
  }

  const lineMap = new Map(
    (groundedLines || []).map((line) => [line.lineId, line]),
  );

  const variants = [];
  for (const [index, candidate] of parsed.variants.slice(0, 4).entries()) {
    if (!candidate || typeof candidate !== "object") continue;

    const matchedLine =
      Number.isInteger(candidate.lineId) && lineMap.has(candidate.lineId)
        ? lineMap.get(candidate.lineId)
        : null;

    const moves = matchedLine
      ? [...matchedLine.moves]
      : validateCustomMoves(fen, candidate.customMoves || candidate.moves);

    if (moves.length === 0) continue;

    const tag = VALID_TAGS.has(candidate.tag)
      ? candidate.tag
      : index === 0
        ? "best"
        : "alternative";

    const rawSteps = Array.isArray(candidate.steps) ? candidate.steps : [];
    const seenPlies = new Set();
    const steps = [];

    for (const rawStep of rawSteps) {
      if (!rawStep || typeof rawStep !== "object") continue;
      const rawPly = Number(rawStep.ply);
      const ply = Number.isFinite(rawPly)
        ? Math.max(0, Math.min(moves.length, Math.trunc(rawPly)))
        : Math.min(moves.length, steps.length + 1);
      if (seenPlies.has(ply) && steps.length > 0) continue;
      seenPlies.add(ply);

      const say = typeof rawStep.say === "string" ? rawStep.say.trim() : "";
      const plyInfo = matchedLine?.plies?.[ply - 1] || null;
      const finalSay = say || defaultStepSpeech(plyInfo, isRu);

      const focusSquares = Array.isArray(rawStep.focusSquares)
        ? [...new Set(rawStep.focusSquares.map(normalizeSquare).filter(Boolean))].slice(0, 5)
        : [];
      const extraArrows = Array.isArray(rawStep.extraArrows)
        ? rawStep.extraArrows.map(normalizeExtraArrow).filter(Boolean).slice(0, 4)
        : [];

      steps.push({
        ply,
        say: finalSay,
        focusSquares,
        extraArrows,
        showAttacks: rawStep.showAttacks !== false,
      });
    }

    if (steps.length === 0) {
      const fallbackLine = matchedLine || extractLineFacts(fen, moves, index, "");
      for (const plyInfo of (fallbackLine?.plies || []).slice(0, 4)) {
        steps.push({
          ply: plyInfo.ply,
          say: defaultStepSpeech(plyInfo, isRu),
          focusSquares: [],
          extraArrows: [],
          showAttacks: true,
        });
      }
    }

    if (steps.length === 0) continue;

    const title =
      typeof candidate.title === "string" && candidate.title.trim()
        ? candidate.title.trim()
        : index === 0
          ? isRu
            ? "Лучший вариант"
            : "Best line"
          : isRu
            ? `Вариант ${index + 1}`
            : `Option ${index + 1}`;

    variants.push({
      id: `variant-${variants.length}`,
      title,
      tag,
      lineId: matchedLine ? matchedLine.lineId : null,
      evalLabel:
        matchedLine?.evalLabel ||
        (typeof candidate.evalLabel === "string" ? candidate.evalLabel : ""),
      moves,
      steps,
    });
  }

  if (variants.length === 0) {
    return buildFallbackWalkthrough(fen, groundedLines, language);
  }

  const summary =
    typeof parsed.summary === "string" && parsed.summary.trim()
      ? parsed.summary.trim()
      : isRu
        ? `Разбор вариантов от Stockfish и ИИ-тренера.`
        : `Stockfish-grounded variation walkthrough.`;

  return {
    fen,
    summary,
    variants,
    isFallback: false,
  };
};

// ── Shared JSON Schema & Prompt for AI Walkthroughs ─────────────────────────

export const WALKTHROUGH_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    summary: {
      type: "string",
      description:
        "1-2 concise sentences summarizing the current position and key tension, written for voice narration.",
    },
    variants: {
      type: "array",
      description:
        "2 to 3 concrete variations grounded in the provided Stockfish lineIds.",
      items: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Short label for this variation (e.g. Главный ход).",
          },
          tag: {
            type: "string",
            enum: ["best", "good", "alternative", "sharp", "trap"],
          },
          lineId: {
            type: "integer",
            description:
              "Exact Stockfish lineId (0, 1, or 2) from the prompt ground truth.",
          },
          steps: {
            type: "array",
            description:
              "Ordered step-by-step narration frames for this variation (1 to 4 steps).",
            items: {
              type: "object",
              properties: {
                ply: {
                  type: "integer",
                  description:
                    "1-based half-move index inside the Stockfish line (1 = first move, 2 = reply, etc.).",
                },
                say: {
                  type: "string",
                  description:
                    "Natural 1-2 sentence explanation read aloud while this move is shown on the board. Keep moves in English SAN.",
                },
                focusSquares: {
                  type: "array",
                  items: { type: "string" },
                  description:
                    "0 to 3 key squares (e.g. f7, d5) to highlight and show attack pressure onto.",
                },
                extraArrows: {
                  type: "array",
                  items: {
                    type: "array",
                    items: { type: "string" },
                  },
                  description:
                    "Optional strategic arrows as [from, to] pairs (e.g. [['b1','c3']]). Do not duplicate the move itself.",
                },
                showAttacks: {
                  type: "boolean",
                  description:
                    "Whether to auto-draw chess.js attack/threat arrows on this step (default true).",
                },
              },
              required: ["ply", "say"],
            },
          },
        },
        required: ["title", "tag", "lineId", "steps"],
      },
    },
  },
  required: ["summary", "variants"],
};

export const buildWalkthroughPrompt = ({
  factsPromptText,
  userQuestion = "",
  elo = 1000,
  language = "ru",
}) => {
  const isRu = language === "ru";
  const langRule = isRu
    ? "Write summary, variant titles, and every step's `say` in clear, lively Russian suitable for voice narration (use Russian chess terms like вилка, связка, темп, рокировка, инициатива). Keep any SAN notation inside `say` in English SAN (e.g. Nf3, Bxe5+, O-O). Avoid markdown formatting, tables, FEN strings, or centipawn jargon."
    : "Write summary, variant titles, and every step's `say` in clear, lively English suitable for voice narration. Avoid markdown tables or raw FEN.";

  return [
    `You are a Grandmaster chess coach guiding a student (~${elo} ELO) with a synchronized board-and-voice walkthrough.`,
    langRule,
    "",
    "Ground truth position and Stockfish lines (NEVER invent illegal moves; reference exact `lineId` values):",
    factsPromptText,
    userQuestion ? `\nStudent's question: ${userQuestion}` : "",
    "",
    "Instructions:",
    "- Produce 2 to 3 variants matching the Stockfish lineIds (always include lineId=0 as tag 'best').",
    "- For each variant, break down the first 2 to 4 half-moves into `steps` with increasing `ply` (1, 2, 3...).",
    "- Each step's `say` will be spoken aloud while the board displays that exact move + deterministic attack lines from chess.js, so explain WHY that move matters right now.",
    "- Set `focusSquares` to key target squares (e.g. ['f7']) so chess.js can draw real pressure arrows onto them.",
    "- Return ONLY valid JSON matching the requested schema.",
  ]
    .filter((line) => line !== null && line !== undefined)
    .join("\n");
};

// ── Intent routing: detect when a chat message asks for move/position help ──

const NON_WALKTHROUGH_INTENT_RE =
  /(?:\b(?:summary|summarize|summarise|recap|catch me up|flip\s+(?:the\s+)?board|set\s+(?:up\s+)?(?:a\s+)?position|load\s+fen)\b|(?:^|\s)(?:итог|резюме|кратко|переверни\s+доск|поставь\s+позиц|загрузи\s+fen)|^\s*(?:что\s+такое|как\s+ход(?:ит|ят)\s+\S+|объясни\s+правил|расскажи\s+про\s+правил|кто\s+придумал|what\s+is\s+(?:a|an|the)\s+|how\s+does\s+.+\s+move))/iu;

const WALKTHROUGH_INTENT_RE =
  /(?:что\s+(?:мне\s+)?(?:лучше\s+)?(?:делать|сыграть|пойти|сходить)|куда\s+(?:мне\s+)?(?:лучше\s+)?(?:по|с)?ход(?:ить|им)|куда\s+(?:мне\s+)?(?:лучше\s+)?пойти|как\s+(?:мне\s+)?(?:лучше\s+)?(?:по|с)?ход(?:ить|им)|как\s+(?:мне\s+)?(?:лучше\s+)?(?:сыграть|играть|ответить|отвечать|защитить|защищаться|атаковать|продолжить|продолжать)|а\s+если\s+(?:бы\s+)?(?:я\s+)?(?:пош[её]л|пойд[уё]|пойти|сыгра|сход|взять|побить|уйти|отступить)|что\s+(?:будет|было\s+бы|случится),?\s+если|помоги|помощь|подскажи|подсказк|посоветуй|какой\s+(?:тут\s+|здесь\s+|сейчас\s+)?(?:лучший\s+)?ход|какие\s+(?:тут\s+|здесь\s+|сейчас\s+)?(?:есть\s+)?(?:вариант|ход|продолжен|иде[ий])|лучший\s+ход|разбери\s+(?:позиц|вариант|ходы)|проанализируй\s+(?:позиц|вариант)?|какой\s+(?:тут\s+|здесь\s+)?план|\b(?:what\s+(?:should|can|do)\s+i\s+(?:do|play|move)|what\s+to\s+do|what\s+(?:if|happens\s+if|would\s+happen\s+if)|what'?s\s+(?:next|the\s+best\s+move|the\s+plan)|best\s+move|next\s+move|candidate\s+moves?|show\s+(?:me\s+)?(?:the\s+)?(?:best\s+|top\s+)?(?:lines|variations|options|moves)|suggest\s+(?:a\s+|the\s+)?(?:best\s+|top\s+)?(?:move|moves|lines|variations)|how\s+(?:should|can|do)\s+i\s+(?:play|respond|defend|attack|continue)|analyze\s+(?:this\s+)?position|give\s+(?:me\s+)?a\s+hint|help\s+me|^help\b|^hint\b))/iu;

/**
 * Returns true when a user's free-form chat message is asking for help, next
 * move ideas, candidate variations, what-if move evaluation, or a plan in the
 * current position — so the app can answer with a Stockfish-grounded
 * interactive WalkthroughCard instead of plain text.
 */
export const shouldRouteToWalkthrough = (rawText) => {
  if (typeof rawText !== "string") return false;
  const text = rawText.trim();
  if (!text || text.length > 260) return false;
  if (NON_WALKTHROUGH_INTENT_RE.test(text)) return false;
  return WALKTHROUGH_INTENT_RE.test(text);
};

// ── Validated board session for AI tool calls (set_board_position / make_move)

/**
 * Stateful chess.js validator for AI tool loops so illegal moves (like Qb7
 * through pawns) are rejected back to the model instead of corrupting the chat.
 */
export const createValidatedBoardSession = (initialFen) => {
  let game = null;
  try {
    game = new Chess(initialFen);
  } catch {
    game = new Chess();
  }

  return {
    getFen: () => game.fen(),
    applySetPosition: (fen) => {
      if (typeof fen !== "string" || !fen.trim()) {
        return { ok: false, error: "Empty FEN string." };
      }
      try {
        const next = new Chess(fen.trim());
        game = next;
        return { ok: true, fen: game.fen() };
      } catch {
        return { ok: false, error: `Invalid FEN string: "${fen}".` };
      }
    },
    applyMakeMove: (san) => {
      if (typeof san !== "string" || !san.trim()) {
        return { ok: false, error: "Empty SAN move." };
      }
      const cleaned = san
        .trim()
        .replace(/^\d+\.{1,3}\s*/, "")
        .replace(/[!?]+$/, "")
        .replace(/^0-0(-0)?/, "O-O$1");
      const fenBefore = game.fen();
      const probe = new Chess(fenBefore);
      try {
        const moved = probe.move(cleaned);
        if (!moved) {
          return {
            ok: false,
            error: `Illegal move "${san}" in this position. Legal moves: ${game.moves().join(" ")}.`,
          };
        }
        game = probe;
        return {
          ok: true,
          san: moved.san,
          from: moved.from,
          to: moved.to,
          fenBefore,
          fenAfter: game.fen(),
        };
      } catch {
        return {
          ok: false,
          error: `Illegal move "${san}" in this position. Legal moves: ${game.moves().join(" ")}.`,
        };
      }
    },
  };
};

// ── What-if move extraction ("А если бы я пошёл конём на g5?") ───────────────

const WHAT_IF_PREFIX_RE =
  /(?:а\s+если|что\s+(?:будет|было\s+бы|случится),?\s+если|если\s+(?:я\s+)?(?:пош[её]л|пойд|сыгра|сход|взять|побить)|what\s+(?:if|happens\s+if|would\s+happen\s+if))/iu;

const WHAT_IF_PIECE_MAP = [
  [/(?:кон[ьяюеё]|конем|knight)/iu, "n"],
  [/(?:слон|bishop)/iu, "b"],
  [/(?:ладь|rook)/iu, "r"],
  [/(?:ферз|queen)/iu, "q"],
  [/(?:корол|king)/iu, "k"],
  [/(?:пешк|pawn)/iu, "p"],
];

const SAN_TOKEN_RE =
  /(?<![\p{L}\p{N}])(O-O-O|O-O|0-0-0|0-0|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?|[a-h]x[a-h][1-8](?:=[QRBN])?[+#]?|[a-h][1-8](?:=[QRBN])?[+#]?)(?![\p{L}\p{N}])/gu;

/**
 * Extract a concrete legal move asked about in a "what-if" question
 * (e.g. "А если бы я пошёл конём на g5?" → { san: "Ng5", uci: "f3g5", fenAfter }).
 */
export const extractWhatIfMove = (rawText, fen) => {
  if (typeof rawText !== "string" || typeof fen !== "string") return null;
  if (!WHAT_IF_PREFIX_RE.test(rawText)) return null;

  let game;
  try {
    game = new Chess(fen);
  } catch {
    return null;
  }

  const legalVerbose = game.moves({ verbose: true });
  const toResult = (move) => {
    const next = new Chess(fen);
    const applied = next.move({
      from: move.from,
      to: move.to,
      promotion: move.promotion,
    });
    return {
      san: applied.san,
      uci: `${applied.from}${applied.to}${applied.promotion || ""}`,
      from: applied.from,
      to: applied.to,
      fenAfter: next.fen(),
    };
  };

  // 1. Check explicit Russian/English piece + square ("конём на g5", "слон b5").
  let mentionedPiece = null;
  for (const [re, pieceType] of WHAT_IF_PIECE_MAP) {
    if (re.test(rawText)) {
      mentionedPiece = pieceType;
      break;
    }
  }

  // 2. Check explicit SAN tokens (prefer piece/castling/capture SANs first).
  const tokens = [...rawText.matchAll(SAN_TOKEN_RE)].map((m) =>
    m[1].replace(/^0-0(-0)?/, "O-O$1"),
  );
  for (const token of tokens) {
    if (/^[a-h][1-8]$/.test(token)) continue; // handle bare squares below
    const probe = new Chess(fen);
    try {
      const moved = probe.move(token);
      if (moved) return toResult(moved);
    } catch {
      // not legal directly
    }
  }

  // 3. Match castling described in words ("рокировку").
  if (/длинн\p{L}*\s+рокировк|queenside\s+castl/iu.test(rawText)) {
    const castle = legalVerbose.find((m) => m.san === "O-O-O");
    if (castle) return toResult(castle);
  }
  if (/рокировк|castl/iu.test(rawText)) {
    const castle = legalVerbose.find(
      (m) => m.san === "O-O" || m.san === "O-O-O",
    );
    if (castle) return toResult(castle);
  }

  // 4. Match bare target square ("на g5") filtered by mentioned piece type.
  const squares = tokens.filter((t) => /^[a-h][1-8]$/.test(t));
  for (const square of squares) {
    const candidates = legalVerbose.filter(
      (m) => m.to === square && (!mentionedPiece || m.piece === mentionedPiece),
    );
    if (candidates.length === 1) return toResult(candidates[0]);
    if (candidates.length > 1 && mentionedPiece) return toResult(candidates[0]);
  }

  return null;
};
