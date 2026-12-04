import { Chess } from "chess.js";

import { formatLine } from "@/lib/move-notation";

/**
 * Find chess moves (SAN) inside free text — e.g. an AI coach reply — and
 * resolve them into playable lines, so each move can become a link that
 * previews the line on the board.
 *
 * Only moves that are actually legal are linked:
 *  - consecutive moves in the text are chained into one line
 *    ("Bxe2 … Qxe2 … e6" → one line from the position after the player's move);
 *  - a move that does not continue the current line starts a new line from one
 *    of the candidate positions (e.g. the position before / after the move
 *    being explained);
 *  - bare squares like "e2" or "g5" are ambiguous in prose ("the bishop on
 *    e2"), so a plain pawn push only starts a line when it looks like a move:
 *    it is highlighted (**e4**, *e4*, `e4`), follows a move number ("1. e4",
 *    "5...e5"), or is directly followed by a move that continues from it
 *    ("e4 e5"). Otherwise it is linked only when it continues a line within
 *    a short distance.
 */

// SAN: castling | piece move | pawn move/capture/promotion, optional +/# and
// !/? annotations. Russian piece letters (Кр К С Л Ф) and captures written as
// "х" (Cyrillic) or ":" are accepted too and normalised to English SAN.
const MOVE_RE =
  /(?<![\p{L}\p{N}])(O-O-O|O-O|0-0-0|0-0|(?:Кр|[KQRBNКСЛФ])[a-h]?[1-8]?[xх:]?[a-h][1-8]|[a-h](?:[xх:][a-h])?[1-8](?:=?[QRBNФЛСК])?)([+#])?(?:[!?]{1,2})?(?![\p{L}\p{N}])/gu;

const RU_PIECES = { Кр: "K", К: "N", С: "B", Л: "R", Ф: "Q" };

const normalizeSan = (raw) => {
  if (/^0-0(-0)?$/.test(raw)) return raw.replaceAll("0", "O");
  let san = raw.replace(/^(Кр|[КСЛФ])/, (piece) => RU_PIECES[piece]);
  san = san.replace(/[х:]/g, "x");
  return san.replace(/=?([ФЛСК])$/, (_, piece) => `=${RU_PIECES[piece]}`);
};

const PLAIN_PAWN_PUSH = /^[a-h][1-8](?:=?[QRBN])?$/;
// "12.", "12. ", "12...", "12…" right before a move.
const MOVE_NUMBER_BEFORE = /(\d+)\s*(\.\.\.|…|\.)\s*$/;
// A bare square after a piece name or a preposition is a square, not a move:
// "слон g5", "коня f6", "на d5", "с f3", "bishop on e2".
const SQUARE_NOUN_BEFORE =
  /(?:^|[\s(«"])(?:слон\p{L}*|кон[ьяюеи]\p{L}*|ферз\p{L}*|ладь\p{L}*|ладей|корол\p{L}*|пешк\p{L}*|пешек|пол[еяю]|клетк\p{L}*|диагонал\p{L}*|на|с|со|из|от|до|под|над|за|в|во|bishop|knight|queen|rook|king|pawn|on|square|from|to|at)\s+$/iu;
const BLACK_WORD = /(?<!\p{L})(?:ч[её]рн\p{L}*|black)/giu;
const WHITE_WORD = /(?<!\p{L})(?:бел\p{L}*|white)/giu;

/** Max characters between two moves for a bare pawn push to continue a line. */
export const PAWN_CHAIN_MAX_GAP = 80;
/** Beyond this distance a move prefers to start a new line from a candidate. */
export const LINE_BREAK_GAP = 200;
const HINT_WINDOW = 60;
/** A repeated move further than this from the previous one is a re-mention. */
const REPEAT_MIN_GAP = 12;
const bareSan = (san) => san.replace(/[+#!?]/g, "");

const lastSideWord = (text) => {
  let best = null;
  for (const [re, side] of [
    [BLACK_WORD, "b"],
    [WHITE_WORD, "w"],
  ]) {
    for (const match of text.matchAll(re)) {
      if (!best || match.index > best.index)
        best = { index: match.index, side };
    }
  }
  return best?.side ?? null;
};

const firstSideWord = (text) => {
  let best = null;
  for (const [re, side] of [
    [BLACK_WORD, "b"],
    [WHITE_WORD, "w"],
  ]) {
    for (const match of text.matchAll(re)) {
      if (!best || match.index < best.index)
        best = { index: match.index, side };
    }
  }
  return best?.side ?? null;
};

/**
 * Find move-like tokens in text.
 *  - `moveNumber` / `side`: from a move number right before the move
 *    ("11...Qxd5" → 11, "b"; "12.Bf3" → 12, "w"); `numbered` = has one;
 *  - `sideHint`: "w"/"b" from words like «чёрные»/«белые» before the move in
 *    the same line, or right after a dash ("Qxd5 — чёрный ферзь бьёт…");
 *  - `squareNoun`: a bare square right after a piece name or preposition.
 * @returns {object[]}
 */
export const findMoveTokens = (text) => {
  if (typeof text !== "string" || text === "") return [];
  const tokens = [];
  let previousEnd = 0;
  for (const match of text.matchAll(MOVE_RE)) {
    const start = match.index;
    const end = start + match[0].length;
    const san = normalizeSan(match[1]);
    const lineStart = text.lastIndexOf("\n", start - 1) + 1;
    const nextNewline = text.indexOf("\n", end);
    const lineEnd = nextNewline === -1 ? text.length : nextNewline;

    const number = MOVE_NUMBER_BEFORE.exec(
      text.slice(Math.max(lineStart, start - 12), start),
    );
    const before = text.slice(
      Math.max(lineStart, previousEnd, start - HINT_WINDOW),
      start,
    );
    const after = text.slice(end, Math.min(lineEnd, end + HINT_WINDOW));
    // "Bf3 — белые …": a description right after a dash wins over words
    // before the move (which may belong to the previous move's description).
    const sideHint =
      (/^\s*[—–-]/.test(after) ? firstSideWord(after) : null) ??
      lastSideWord(before);

    tokens.push({
      text: match[0],
      san,
      start,
      end,
      numbered: Boolean(number),
      moveNumber: number ? Number(number[1]) : null,
      side: number ? (number[2] === "." ? "w" : "b") : null,
      sideHint,
      squareNoun:
        PLAIN_PAWN_PUSH.test(san) &&
        SQUARE_NOUN_BEFORE.test(
          text.slice(Math.max(lineStart, start - 24), start),
        ),
    });
    previousEnd = end;
  }
  return tokens;
};

const tryMove = (fen, san) => {
  try {
    const game = new Chess(fen);
    const move = game.move(san);
    return move ? { san: move.san, fen: game.fen() } : null;
  } catch {
    return null;
  }
};

const uniqueFens = (fens) => {
  const seen = new Set();
  const out = [];
  for (const fen of fens || []) {
    if (typeof fen !== "string" || fen.trim() === "" || seen.has(fen)) continue;
    try {
      new Chess(fen);
    } catch {
      continue;
    }
    seen.add(fen);
    out.push(fen);
  }
  return out;
};

const sideToMove = (fen) => fen.split(" ")[1];
const fullMoveNumber = (fen) => Number(fen.split(" ")[5]);

/**
 * A position inside one of the `lines` (the current line first, then the
 * newest) with the token's move number and side where its move is legal.
 * `sameMove`: the line already plays that move there (link to `step`).
 * @returns {{ fen: string, moved: object, lineId: number, step: number, sameMove: boolean }|null}
 */
const findBranchPosition = (lines, current, token) => {
  const order = [
    ...(current ? [current.lineId] : []),
    ...lines.map((_, index) => lines.length - 1 - index),
  ].filter((id, index, all) => all.indexOf(id) === index);
  for (const lineId of order) {
    const line = lines[lineId];
    let game;
    try {
      game = new Chess(line.startFen);
    } catch {
      continue;
    }
    for (const [index, san] of line.moves.entries()) {
      const fen = game.fen();
      if (
        sideToMove(fen) === token.side &&
        fullMoveNumber(fen) === token.moveNumber
      ) {
        const moved = tryMove(fen, token.san);
        if (moved) {
          return {
            fen,
            moved,
            lineId,
            step: index + 1,
            sameMove: moved.san === san,
          };
        }
      }
      try {
        game.move(san);
      } catch {
        break;
      }
    }
  }
  return null;
};

/**
 * Resolve tokens (in reading order, with offsets in one shared coordinate
 * space) into lines. For each move, in order of preference:
 *  1. a move number ("11...Qxd5") picks the position with that move number
 *     and side to move — the current line or a candidate;
 *  2. otherwise the side («чёрные»/«белые» hint, or the number's side) must
 *     match the side to move; the current line is continued when close
 *     enough, else a new line starts from the first matching candidate;
 *  3. bare squares used as nouns are never linked; other bare pawn pushes
 *     only start a line when highlighted, numbered or followed by a move
 *     that continues from them.
 * @param {object[]} tokens  From findMoveTokens (+ optional `marked`)
 * @param {string[]} candidateFens  Positions a new line may start from, in priority order
 * @returns {{ lines: { startFen: string, moves: string[] }[], links: ({ lineId: number, step: number }|null)[] }}
 */
export const resolveMoveTokens = (tokens, candidateFens) => {
  const fens = uniqueFens(candidateFens);
  const lines = [];
  const links = [];
  let current = null; // { lineId, fen, lastEnd }

  const extend = (token, moved) => {
    const line = lines[current.lineId];
    line.moves.push(moved.san);
    current = { ...current, fen: moved.fen, lastEnd: token.end };
    links.push({ lineId: current.lineId, step: line.moves.length });
  };
  const startAt = (token, fen, moved) => {
    lines.push({ startFen: fen, moves: [moved.san] });
    current = { lineId: lines.length - 1, fen: moved.fen, lastEnd: token.end };
    links.push({ lineId: current.lineId, step: 1 });
  };

  const list = tokens || [];
  for (const [index, token] of list.entries()) {
    const isPlain = PLAIN_PAWN_PUSH.test(token.san);
    if (isPlain && token.squareNoun && !token.marked && !token.numbered) {
      links.push(null);
      continue;
    }
    const gap = current ? token.start - current.lastEnd : Infinity;
    const continuation =
      current && (!isPlain || gap <= PAWN_CHAIN_MAX_GAP || token.numbered)
        ? tryMove(current.fen, token.san)
        : null;
    const starts = fens
      .map((fen) => ({ fen, moved: tryMove(fen, token.san) }))
      .filter((option) => option.moved);

    // 0. The same move mentioned again ("почему **Nxd5** … После Nxd5 …")
    //    links to that move; written right next to each other it is a real
    //    sequence ("Nxd5 Nxd5 exd5") and is chained below.
    if (current && !token.numbered && gap > REPEAT_MIN_GAP) {
      const line = lines[current.lineId];
      const repeated = line.moves.findIndex(
        (move) => bareSan(move) === bareSan(token.san),
      );
      if (repeated !== -1) {
        links.push({ lineId: current.lineId, step: repeated + 1 });
        current = { ...current, lastEnd: token.end };
        continue;
      }
    }

    // 1. Exact move number + side.
    if (token.moveNumber) {
      const exact = (fen) =>
        sideToMove(fen) === token.side &&
        fullMoveNumber(fen) === token.moveNumber;
      if (continuation && exact(current.fen)) {
        extend(token, continuation);
        continue;
      }
      const start = starts.find((option) => exact(option.fen));
      if (start) {
        startAt(token, start.fen, start.moved);
        continue;
      }
      // An alternative inside a line already named ("После 8... exd4 чёрные
      // могут сыграть 8... Nxd5!"): branch from that earlier position.
      const branch = findBranchPosition(lines, current, token);
      if (branch?.sameMove) {
        // The move the line already has there: link to that step.
        links.push({ lineId: branch.lineId, step: branch.step });
        current = {
          lineId: branch.lineId,
          fen: branch.moved.fen,
          lastEnd: token.end,
        };
        continue;
      }
      if (branch) {
        // Keep the moves leading to the branch, so the preview can step
        // back through them.
        const prefix = lines[branch.lineId].moves.slice(0, branch.step - 1);
        lines.push({
          startFen: lines[branch.lineId].startFen,
          moves: [...prefix, branch.moved.san],
        });
        current = {
          lineId: lines.length - 1,
          fen: branch.moved.fen,
          lastEnd: token.end,
        };
        links.push({ lineId: current.lineId, step: prefix.length + 1 });
        continue;
      }
    }

    // 2. Side filter (from the number or from «чёрные»/«белые»).
    const side = token.side ?? token.sideHint;
    const sideOk = (fen) => !side || sideToMove(fen) === side;
    const canContinue = Boolean(continuation) && sideOk(current.fen);
    const matchingStarts = starts.filter((option) => sideOk(option.fen));

    if (isPlain) {
      if (canContinue) {
        extend(token, continuation);
        continue;
      }
      const looksLikeMove = token.marked || token.numbered;
      const next = list[index + 1];
      const followedByMove =
        next && next.start - token.end <= PAWN_CHAIN_MAX_GAP ? next : null;
      const start = looksLikeMove
        ? matchingStarts[0]
        : followedByMove &&
          matchingStarts.find((option) =>
            tryMove(option.moved.fen, followedByMove.san),
          );
      if (start) startAt(token, start.fen, start.moved);
      else links.push(null);
      continue;
    }

    if (canContinue && gap <= LINE_BREAK_GAP) {
      extend(token, continuation);
    } else if (matchingStarts[0]) {
      startAt(token, matchingStarts[0].fen, matchingStarts[0].moved);
    } else if (canContinue) {
      extend(token, continuation);
    } else {
      links.push(null);
    }
  }

  return { lines, links };
};

/**
 * Write a SAN line with move numbers from its start position, lichess style:
 * "11... Qxd5 12. Bf3 Qxd1" (Black starts) or "11. Bxf6 Qxf6 12. Nxd5".
 * Used in AI prompts so the model can quote moves unambiguously.
 */
export const formatNumberedLine = (startFen, sans) =>
  formatLine(startFen, sans);

/**
 * Convenience: find and resolve moves in a single string.
 * @returns {{ lines: object[], tokens: { text: string, san: string, start: number, end: number, link: object|null }[] }}
 */
export const linkMovesInText = (text, candidateFens) => {
  const tokens = findMoveTokens(text);
  const { lines, links } = resolveMoveTokens(tokens, candidateFens);
  return {
    lines,
    tokens: tokens.map((token, index) => ({ ...token, link: links[index] })),
  };
};

/**
 * Like linkMovesInText, but every text line is resolved on its own, so lines
 * never chain into each other — for engine output where each line is a
 * separate variation from the same position ("① Nf3 Nf6 …", "② Nc3 …").
 * @returns {{ text: string, lines: object[], tokens: object[] }[]}
 */
export const linkMovesByLine = (text, candidateFens) =>
  String(text ?? "")
    .split("\n")
    .map((line) => ({ text: line, ...linkMovesInText(line, candidateFens) }));

export const MOVE_LINK_PREFIX = "#move-link-";

/**
 * remark plugin factory: turns legal moves in text nodes into link nodes with
 * an href `#move-link-<line>-<step>`. The resolved lines are written into
 * `registry.lines` so the link renderer can open the right line.
 * Text inside code blocks, existing links and HTML is left alone.
 */
export const remarkMoveLinks =
  ({ fens, registry }) =>
  () =>
  (tree) => {
    const segments = []; // { parent, index, node, offset, block }
    let offset = 0;
    let blockCounter = 0;
    const BLOCKS = new Set(["paragraph", "heading", "listItem", "tableCell"]);
    const walk = (node, block) => {
      if (!node?.children) return;
      node.children.forEach((child, index) => {
        if (child.type === "text" || child.type === "inlineCode") {
          segments.push({ parent: node, index, node: child, offset, block });
          offset += child.value.length + 1;
        } else if (BLOCKS.has(child.type)) {
          blockCounter += 1;
          walk(child, blockCounter);
        } else if (
          child.type !== "link" &&
          child.type !== "linkReference" &&
          child.type !== "code" &&
          child.type !== "html"
        ) {
          walk(child, block);
        }
      });
    };
    walk(tree, 0);

    // Tokenise all text at once (one separator char per segment, matching
    // the offsets above) so number and side hints can come from neighbouring
    // nodes, e.g. "**Qxd5** — чёрный ферзь…". Segments of different blocks
    // (paragraphs, list items) are separated by a newline: hints never cross
    // into the next list item.
    const fullText = segments
      .map(
        (segment, index) =>
          (index > 0
            ? segments[index - 1].block === segment.block
              ? " "
              : "\n"
            : "") + segment.node.value,
      )
      .join("");
    const tokens = [];
    for (const token of findMoveTokens(fullText)) {
      const segment = segments.find(
        (candidate) =>
          token.start >= candidate.offset &&
          token.end <= candidate.offset + candidate.node.value.length,
      );
      if (!segment) continue;
      const localStart = token.start - segment.offset;
      const localEnd = token.end - segment.offset;
      const value = segment.node.value;
      const leading = value.length - value.trimStart().length;
      const trailingEnd = value.trimEnd().length;
      const wholeNode =
        localStart === leading && localEnd === trailingEnd;
      const numberedInlineMove =
        localEnd === trailingEnd &&
        /^\s*\d+\s*(?:\.\.\.|…|\.)\s*$/.test(value.slice(0, localStart));
      // Inline code is linked when it is one move (`Nxc6`) or a single
      // numbered move (`3... dxe4`, `4. Nxe4`), ignoring FENs / longer code.
      if (
        segment.node.type === "inlineCode" &&
        !wholeNode &&
        !numberedInlineMove
      ) {
        continue;
      }
      const parentType = segment.parent.type;
      tokens.push({
        ...token,
        segment,
        localStart,
        localEnd,
        marked:
          (wholeNode || numberedInlineMove) &&
          (segment.node.type === "inlineCode" ||
            ((parentType === "strong" || parentType === "emphasis") &&
              segment.parent.children.length === 1)),
      });
    }

    const { lines, links } = resolveMoveTokens(tokens, fens);
    registry.lines = lines;
    registry.baseFen = uniqueFens(fens)[0] || null;

    // Group linked tokens per segment, then rewrite segments back to front
    // so sibling indexes stay valid. A bare square that is not a move
    // ("конь на d5", "поле f7") links to the position the text has reached
    // (the last move named before it) with that square outlined.
    const perSegment = new Map();
    let lastLink = null;
    tokens.forEach((token, index) => {
      let link = links[index];
      if (link) {
        lastLink = link;
      } else if (/^[a-h][1-8]$/.test(token.san) && token.text === token.san) {
        if (token.segment.node.type === "inlineCode") return;
        const before = token.segment.node.value.slice(0, token.localStart);
        const phrase = SQUARE_PHRASE_BEFORE.exec(before);
        if (phrase) token.localStart -= phrase[1].length;
        link = { square: token.san, context: lastLink };
      } else {
        return;
      }
      const list = perSegment.get(token.segment) || [];
      list.push({ token, link });
      perSegment.set(token.segment, list);
    });

    // Segments are in document order; offsets grow with it.
    const ordered = [...perSegment.entries()].sort(
      (a, b) => b[0].offset - a[0].offset,
    );
    for (const [segment, items] of ordered) {
      const { node, parent, index } = segment;
      const url = (link) =>
        link.square
          ? `${SQUARE_LINK_PREFIX}${link.context ? link.context.lineId : -1}-${link.context ? link.context.step : 0}-${link.square}`
          : `${MOVE_LINK_PREFIX}${link.lineId}-${link.step}`;
      if (node.type === "inlineCode") {
        parent.children.splice(index, 1, {
          type: "link",
          url: url(items[0].link),
          children: [node],
        });
        continue;
      }
      const pieces = [];
      let cursor = 0;
      for (const { token, link } of items) {
        const start = Math.max(token.localStart, cursor);
        if (start > cursor) {
          pieces.push({
            type: "text",
            value: node.value.slice(cursor, start),
          });
        }
        pieces.push({
          type: "link",
          url: url(link),
          children: [
            { type: "text", value: node.value.slice(start, token.localEnd) },
          ],
        });
        cursor = token.localEnd;
      }
      if (cursor < node.value.length) {
        pieces.push({ type: "text", value: node.value.slice(cursor) });
      }
      parent.children.splice(index, 1, ...pieces);
    }
  };

export const SQUARE_LINK_PREFIX = "#square-link-";

// "конь на d5", "пешка e4", "поле f7", "the knight on d5" — the words before a
// square that belong to the link.
const SQUARE_PHRASE_BEFORE =
  /(?:^|[^\p{L}])((?:кон[ьяюе]\p{L}*|слон\p{L}*|ладь\p{L}*|ферз\p{L}*|корол\p{L}*|пешк\p{L}*|пол[еяюi]\p{L}*|клетк\p{L}*|пункт\p{L}*|knight|bishop|rook|queen|king|pawn|square)\s+(?:на\s+|on\s+)?)$/iu;

/**
 * Parse `#square-link-<line>-<step>-<square>` → { lineId, step, square } or
 * null; lineId -1 = the reply's base position (no move named before it).
 */
export const parseSquareLinkHref = (href) => {
  if (typeof href !== "string" || !href.startsWith(SQUARE_LINK_PREFIX)) {
    return null;
  }
  const match = /^(-?\d+)-(\d+)-([a-h][1-8])$/.exec(
    href.slice(SQUARE_LINK_PREFIX.length),
  );
  return match
    ? { lineId: Number(match[1]), step: Number(match[2]), square: match[3] }
    : null;
};

/** Parse `#move-link-<line>-<step>` → { lineId, step } or null. */
export const parseMoveLinkHref = (href) => {
  if (typeof href !== "string" || !href.startsWith(MOVE_LINK_PREFIX)) {
    return null;
  }
  const [lineId, step] = href.slice(MOVE_LINK_PREFIX.length).split("-");
  const result = { lineId: Number(lineId), step: Number(step) };
  return Number.isInteger(result.lineId) && Number.isInteger(result.step)
    ? result
    : null;
};
