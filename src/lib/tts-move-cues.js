import { Chess } from "chess.js";

import {
  BOARD_MARKER_ARROW_COLOR,
  findBoardMarkers,
  resolveMarkerLine,
  maskBoardMarkers,
} from "@/lib/board-annotations";
import { computeStepVisuals } from "@/lib/board-attack-visuals";
import { linkMovesInText } from "@/lib/move-links";

// Seconds between moves when a {{line:…}} is played under the voice.
export const LINE_STEP_SECONDS = 1.1;

// The board-preview handler (App's handlePreviewVariation), registered by the
// chat panel so auto-speak from hooks can show moves without prop drilling.
let movePreviewHandler = null;

export const setMovePreviewHandler = (handler) => {
  movePreviewHandler = typeof handler === "function" ? handler : null;
  return () => {
    if (movePreviewHandler === handler) movePreviewHandler = null;
  };
};

export const getMovePreviewHandler = () => movePreviewHandler;

// ── Heuristics for replies without markers ──────────────────────────────────

const SQUARE_RE = /(?<![\p{L}\p{N}])([a-h][1-8])(?![\p{L}\p{N}])/gu;

// "слон", "слона", "слоном", "Bishop", … → chess.js piece type
const PIECE_WORDS = [
  [/(?:^|[^\p{L}])(слон\p{L}*|bishop\p{L}*)$/iu, "b"],
  [/(?:^|[^\p{L}])(кон[ьяюе]\p{L}*|knight\p{L}*)$/iu, "n"],
  [/(?:^|[^\p{L}])(ладь\p{L}*|rook\p{L}*)$/iu, "r"],
  [/(?:^|[^\p{L}])(ферз\p{L}*|queen\p{L}*)$/iu, "q"],
  [/(?:^|[^\p{L}])(корол\p{L}*|king\p{L}*)$/iu, "k"],
  [/(?:^|[^\p{L}])(пешк\p{L}*|pawn\p{L}*)$/iu, "p"],
];
const PIECE_WORD_RE =
  /(?<![\p{L}])(слон\p{L}*|кон[ьяюе]\p{L}*|ладь\p{L}*|ферз\p{L}*|корол\p{L}*|пешк\p{L}*|bishop\p{L}*|knight\p{L}*|rook\p{L}*|queen\p{L}*|king\p{L}*|pawn\p{L}*)/giu;
// "давит на f7", "атакует e5", "смотрит на h7", "pressures f7", …
const ATTACK_VERB_RE =
  /(давит|давл|атаку|напада|бь[её]т|смотрит|смотр[яе]|целит|нацел|метит|грозит|угрожа|контролиру|держит|направлен|pressur|attack|eye|target|aim|control|hit)/iu;
const SENTENCE_BREAK_RE = /[.!?\n](?=\s|$)/g;

const pieceTypeOf = (word) => {
  for (const [re, type] of PIECE_WORDS) if (re.test(word)) return type;
  return null;
};

const positionAfter = (startFen, moves) => {
  try {
    const game = new Chess(startFen);
    for (const san of moves) game.move(san);
    return game;
  } catch {
    return null;
  }
};

/**
 * "слон давит на f7" in the given position → arrow from the only bishop that
 * attacks f7 (or from an explicitly named square, "слон c4 давит на f7").
 */
const guessArrow = ({ game, sentenceBefore, target }) => {
  if (!game) return null;
  const pieceMatches = [...sentenceBefore.matchAll(PIECE_WORD_RE)];
  const piece = pieceMatches.at(-1);
  if (!piece) return null;
  const between = sentenceBefore.slice(piece.index + piece[0].length);
  if (between.length > 60 || !ATTACK_VERB_RE.test(between)) return null;
  const type = pieceTypeOf(piece[0]);
  if (!type) return null;

  const named = [...between.matchAll(SQUARE_RE)].map((match) => match[1]);
  const named0 = named.find((square) => game.get(square)?.type === type);
  let from = named0 || null;
  if (!from) {
    const attackers = [
      ...game.attackers(target, "w"),
      ...game.attackers(target, "b"),
    ].filter((square) => game.get(square)?.type === type);
    if (attackers.length !== 1) return null;
    [from] = attackers;
  }
  return from === target
    ? null
    : { startSquare: from, endSquare: target, color: BOARD_MARKER_ARROW_COLOR };
};

/**
 * Cues for `speakText(text, { cues })` that show on the board what the voice
 * is talking about, in reading order:
 *  - moves that the chat turns into links → the same preview as clicking them;
 *  - hidden AI markers {{arrow:c4-f7}} / {{mark:d5,e4}} → arrows / outlined
 *    squares on the position reached by the moves named so far;
 *  - without markers, a light heuristic: squares named in the text are
 *    outlined (accumulating within a sentence), and "слон давит на f7" draws
 *    an arrow from the only bishop attacking f7.
 * Speech uses its own `cardKey` ("#speech-…"): link buttons resolve lines from
 * the parsed markdown, which may number them differently.
 * @returns {{ offset: number, run: () => void }[]}
 */
export const buildMoveCues = ({
  text,
  fens,
  linkKey,
  kind = "ai",
  onPreviewVariation = movePreviewHandler,
}) => {
  if (
    typeof text !== "string" ||
    !Array.isArray(fens) ||
    fens.length === 0 ||
    typeof onPreviewVariation !== "function"
  ) {
    return [];
  }

  const masked = maskBoardMarkers(text);
  let resolved;
  try {
    resolved = linkMovesInText(masked, fens);
  } catch {
    return [];
  }
  const { lines, tokens } = resolved;
  const markers = findBoardMarkers(text);
  // A bare square ("поля d5 и e4") may be resolved as a pawn move that jumps
  // back in the line; unless it is numbered or continues the line it is a
  // square mention, not a move to show.
  const moveTokens = [];
  let lastLink = null;
  for (const token of tokens) {
    if (!token.link || !lines[token.link.lineId]) continue;
    const continuesLine =
      lastLink &&
      token.link.lineId === lastLink.lineId &&
      token.link.step === lastLink.step + 1;
    if (
      lastLink &&
      !continuesLine &&
      !token.numbered &&
      /^[a-h][1-8]$/.test(token.san)
    ) {
      continue;
    }
    moveTokens.push(token);
    lastLink = token.link;
  }
  const moveStarts = new Set(moveTokens.map((token) => token.start));

  const events = [
    ...moveTokens.map((token) => ({
      type: "move",
      offset: token.start,
      token,
    })),
    ...markers.map((marker) =>
      marker.line
        ? { type: "line", offset: marker.start, line: marker.line }
        : {
            type: "overlay",
            offset: marker.start,
            arrows: marker.arrows,
            squares: marker.squares,
          },
    ),
  ];
  // The AI marked things itself: trust it and skip the guessing.
  if (markers.length === 0) {
    for (const match of masked.matchAll(SQUARE_RE)) {
      if (moveStarts.has(match.index)) continue;
      events.push({ type: "square", offset: match.index, square: match[1] });
    }
  }
  events.sort((a, b) => a.offset - b.offset);

  const sentenceStarts = [0];
  for (const match of masked.matchAll(SENTENCE_BREAK_RE)) {
    sentenceStarts.push(match.index + 1);
  }
  const sentenceOf = (offset) => {
    let index = 0;
    while (
      index + 1 < sentenceStarts.length &&
      sentenceStarts[index + 1] <= offset
    )
      index += 1;
    return index;
  };

  // Board state the voice has reached: start position + moves named so far.
  let state = { startFen: fens[0], moves: [], step: 0 };
  let game = null;
  const currentGame = () => {
    game ??= positionAfter(state.startFen, state.moves);
    return game;
  };
  let sentenceIndex = -1;
  let sentenceSquares = [];
  let sentenceArrows = [];

  const overlayCue = (offset, arrows, squares) => {
    const shown = { ...state, arrows: [...arrows], squares: [...squares] };
    return {
      offset,
      run: () =>
        onPreviewVariation({
          cardKey: `${linkKey}#speech-overlay`,
          kind,
          startFen: shown.startFen,
          moves: shown.moves,
          step: shown.step,
          overlayArrows: shown.arrows,
          overlaySquares: shown.squares,
        }),
    };
  };

  const cues = [];
  let lineCount = 0;
  for (const event of events) {
    const sentence = sentenceOf(event.offset);
    if (sentence !== sentenceIndex) {
      sentenceIndex = sentence;
      sentenceSquares = [];
      sentenceArrows = [];
    }

    if (event.type === "move") {
      const { token } = event;
      const line = lines[token.link.lineId];
      state = {
        startFen: line.startFen,
        moves: line.moves.slice(0, token.link.step),
        step: token.link.step,
      };
      game = null;
      sentenceSquares = [];
      sentenceArrows = [];
      cues.push({
        offset: token.start,
        run: () => {
          const visuals = computeStepVisuals({
            startFen: line.startFen,
            moves: line.moves,
            ply: token.link.step,
            showAttacks: true,
            kind,
          });
          onPreviewVariation({
            cardKey: `${linkKey}#speech-${token.link.lineId}`,
            kind,
            startFen: line.startFen,
            moves: line.moves,
            step: token.link.step,
            ...(visuals.overlayArrows.length > 0 ||
            visuals.highlightSquares.length > 0
              ? {
                  overlayStep: token.link.step,
                  overlayArrows: visuals.overlayArrows,
                  overlaySquares: visuals.highlightSquares,
                }
              : {}),
          });
        },
      });
      continue;
    }

    if (event.type === "overlay") {
      cues.push(overlayCue(event.offset, event.arrows, event.squares));
      continue;
    }

    if (event.type === "line") {
      // A {{line:…}} the coach sent: play it move by move while the voice
      // explains it (same cardKey as its "▶" button in the chat).
      const resolved = resolveMarkerLine(event.line, fens);
      if (!resolved) continue;
      const cardKey = `${linkKey}#ai-line-${lineCount}`;
      lineCount += 1;
      resolved.moves.forEach((_, index) => {
        const step = index + 1;
        cues.push({
          offset: event.offset,
          delay: index * LINE_STEP_SECONDS,
          run: () => {
            const visuals = computeStepVisuals({
              startFen: resolved.startFen,
              moves: resolved.moves,
              ply: step,
              showAttacks: true,
              kind,
            });
            onPreviewVariation({
              cardKey,
              kind,
              startFen: resolved.startFen,
              moves: resolved.moves,
              step,
              ...(visuals.overlayArrows.length > 0 ||
              visuals.highlightSquares.length > 0
                ? {
                    overlayStep: step,
                    overlayArrows: visuals.overlayArrows,
                    overlaySquares: visuals.highlightSquares,
                  }
                : {}),
            });
          },
        });
      });
      state = {
        startFen: resolved.startFen,
        moves: resolved.moves,
        step: resolved.moves.length,
      };
      game = null;
      sentenceSquares = [];
      sentenceArrows = [];
      continue;
    }

    // Heuristic square mention.
    const sentenceBefore = masked.slice(sentenceStarts[sentence], event.offset);
    const arrow = guessArrow({
      game: currentGame(),
      sentenceBefore,
      target: event.square,
    });
    if (arrow) {
      sentenceArrows = [...sentenceArrows, arrow];
    } else if (!sentenceSquares.includes(event.square)) {
      sentenceSquares = [...sentenceSquares, event.square];
    } else {
      continue;
    }
    cues.push(overlayCue(event.offset, sentenceArrows, sentenceSquares));
  }
  return cues;
};
