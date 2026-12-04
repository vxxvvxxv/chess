import { Chess } from "chess.js";

/**
 * Hidden board markers in AI coach replies.
 *
 * The coach is asked to tag what it talks about right after the phrase:
 *   "слон давит на f7 {{arrow:c4-f7}}"   → an arrow c4 → f7
 *   "пешки d5 и e4 {{mark:d5,e4}}"       → outlined squares
 *   "{{line:7. d4 cxd4 8. cxd4 Nxd5}} Белые …" → a concrete line (SAN from
 *                                          the live position), checked with
 *                                          chess.js, shown as a "▶" button
 *                                          and played on the board by voice
 * The markers are removed from the displayed text and from speech; while the
 * reply is read aloud they are shown on the board at the moment the voice
 * reaches them (see lib/tts-move-cues.js).
 */

export const BOARD_MARKER_RULE = `- Lines: whenever you give a concrete sequence of moves (also when you describe it in words), put a marker RIGHT BEFORE that explanation with the WHOLE sequence in English SAN with move numbers, starting from the live position: {{line:7. d4 cxd4 8. cxd4 Nxd5}}. For an alternative deeper in a line, repeat the moves leading to it: {{line:7. d4 cxd4 8. cxd4 Nxd5 9. exd5}}. The app checks every move and plays the line on the board while your text is read aloud. Before writing a move, check it against the FEN, the piece list and the legal moves given with the position — never write a move that is not legal there.
- Board markers: when you point at concrete squares or at a piece's pressure / attack / route, add a hidden marker right after that phrase. {{arrow:c4-f7}} — an arrow from c4 to f7 (several: {{arrow:c4-f7,d1-h5}}); {{mark:d5,e4}} — squares to highlight. Markers refer to the position at that point of your explanation (after the moves you have just named). They are hidden from the student and shown on the board while your text is read aloud. Use real squares only, at most one marker per sentence, never inside a move like "8.Bc4".`;

const SQUARE = "[a-h][1-8]";
const ARROW_LIST = `${SQUARE}\\s*[-–>]{1,2}\\s*${SQUARE}(?:\\s*,\\s*${SQUARE}\\s*[-–>]{1,2}\\s*${SQUARE})*`;
const SQUARE_LIST = `${SQUARE}(?:\\s*,\\s*${SQUARE})*`;

// {{arrow:c4-f7}} / {{arrows: c4-f7, d1-h5}} / {{mark:d5,e4}} / {{squares:d5}}
// / {{line:7. d4 cxd4 8. cxd4}}
const MARKER_RE = new RegExp(
  `\\s?\\{\\{\\s*(?:(arrows?)\\s*:\\s*(${ARROW_LIST})|(mark|marks|squares?)\\s*:\\s*(${SQUARE_LIST})|(line|variation)\\s*:\\s*([^{}]{1,400}?))\\s*\\}\\}`,
  "gi",
);

const ARROW_COLOR = "rgba(239, 68, 68, 0.85)";

const parseArrows = (list) =>
  list
    .split(",")
    .map((part) =>
      part
        .trim()
        .toLowerCase()
        .split(/\s*[-–>]{1,2}\s*/),
    )
    .filter(([from, to]) => from && to && from !== to)
    .map(([startSquare, endSquare]) => ({
      startSquare,
      endSquare,
      color: ARROW_COLOR,
    }));

const parseSquares = (list) => [
  ...new Set(list.split(",").map((part) => part.trim().toLowerCase())),
];

/**
 * Markers in reading order with their offsets in `text`.
 * @returns {{ start: number, end: number, arrows: object[], squares: string[] }[]}
 */
export const findBoardMarkers = (text) => {
  if (typeof text !== "string" || !text.includes("{{")) return [];
  const markers = [];
  for (const match of text.matchAll(MARKER_RE)) {
    const start = match.index;
    const end = match.index + match[0].length;
    if (match[6]) {
      const line = parseLineText(match[6]);
      if (line.sans.length > 0) {
        markers.push({ start, end, arrows: [], squares: [], line });
      }
      continue;
    }
    const arrows = match[2] ? parseArrows(match[2]) : [];
    const squares = match[4] ? parseSquares(match[4]) : [];
    if (arrows.length === 0 && squares.length === 0) continue;
    markers.push({ start, end, arrows, squares });
  }
  return markers;
};

// ── Lines ({{line:…}}) ───────────────────────────────────────────────────────

const NUMBER_RE = /^(\d+)(\.{1,3}|…)$/;

/**
 * "7. d4 cxd4 8. cxd4 Nxd5!" → { sans: ["d4","cxd4","cxd4","Nxd5"],
 * firstNumber: 7, firstSide: "w" } (side from "7." / "7...").
 */
export const parseLineText = (text) => {
  const sans = [];
  let firstNumber = null;
  let firstSide = null;
  const parts = String(text || "")
    .replace(/(\d+)(\.{1,3}|…)(?=\S)/g, "$1$2 ")
    .split(/[\s,;]+/)
    .filter(Boolean);
  for (const part of parts) {
    const number = NUMBER_RE.exec(part);
    if (number) {
      if (sans.length === 0) {
        firstNumber = Number(number[1]);
        firstSide = number[2] === "." ? "w" : "b";
      }
      continue;
    }
    const san = part.replace(/[!?]+$/, "").replace(/^0-0(-0)?/, "O-O$1");
    if (
      /^(?:O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=?[QRBN])?)[+#]?$/.test(
        san,
      )
    ) {
      sans.push(san);
    }
  }
  return { sans, firstNumber, firstSide };
};

const fenSide = (fen) => fen.split(" ")[1];
const fenNumber = (fen) => Number(fen.split(" ")[5]);

const playLegalPrefix = (fen, sans) => {
  let game;
  try {
    game = new Chess(fen);
  } catch {
    return [];
  }
  const moves = [];
  for (const san of sans) {
    try {
      moves.push(game.move(san).san);
    } catch {
      break; // chess.js throws on an illegal move: keep the legal prefix
    }
  }
  return moves;
};

/**
 * Pick the position a marker line starts from (preferring the one its move
 * number points at) and keep its legal moves.
 * @returns {{ startFen: string, moves: string[], complete: boolean }|null}
 */
export const resolveMarkerLine = (line, fens) => {
  if (!line || !Array.isArray(line.sans) || line.sans.length === 0) return null;
  let best = null;
  for (const fen of fens || []) {
    if (typeof fen !== "string" || !fen) continue;
    const numberMatches =
      line.firstNumber === null ||
      (fenNumber(fen) === line.firstNumber && fenSide(fen) === line.firstSide);
    const moves = playLegalPrefix(fen, line.sans);
    if (moves.length === 0) continue;
    const score = moves.length * 2 + (numberMatches ? 1 : 0);
    if (!best || score > best.score) best = { fen, moves, score };
  }
  if (!best) return null;
  return {
    startFen: best.fen,
    moves: best.moves,
    complete: best.moves.length === line.sans.length,
  };
};

// ── Position facts for the AI prompt ─────────────────────────────────────────

const PIECE_LETTER = { k: "K", q: "Q", r: "R", b: "B", n: "N", p: "P" };
const PIECE_ORDER = "KQRBNP";

/**
 * Piece list and legal moves of a position, so the model does not have to
 * decode the FEN itself (the main source of invented moves like "Nxf7").
 */
export const describePositionForAi = (fen) => {
  try {
    const game = new Chess(fen);
    const pieces = { w: [], b: [] };
    for (const row of game.board()) {
      for (const cell of row) {
        if (cell)
          pieces[cell.color].push(`${PIECE_LETTER[cell.type]}${cell.square}`);
      }
    }
    const sorted = (list) =>
      [...list].sort(
        (a, b) => PIECE_ORDER.indexOf(a[0]) - PIECE_ORDER.indexOf(b[0]),
      );
    const side = game.turn() === "w" ? "White" : "Black";
    return [
      `White pieces: ${sorted(pieces.w).join(" ")}`,
      `Black pieces: ${sorted(pieces.b).join(" ")}`,
      `Legal moves for ${side}: ${game.moves().join(" ") || "none"}`,
    ].join("\n");
  } catch {
    return "";
  }
};

/** `{{line:…}}` markers → markdown links to "#ai-line-<n>" for the chat. */
export const AI_LINE_LINK_PREFIX = "#ai-line-";

/**
 * Display text: line markers become "▶ 7. d4 cxd4 …" links (resolved against
 * `fens`; unresolvable ones are dropped), other markers are removed.
 * @returns {{ text: string, lines: { startFen: string, moves: string[], complete: boolean, label: string }[] }}
 */
export const renderLineMarkers = (text, fens) => {
  if (typeof text !== "string" || !text.includes("{{")) {
    return { text, lines: [] };
  }
  const lines = [];
  const out = text.replace(MARKER_RE, (...match) => {
    if (!match[6]) return "";
    const parsed = parseLineText(match[6]);
    const resolved = resolveMarkerLine(parsed, fens);
    if (!resolved) return "";
    const label = resolved.moves.join(" ");
    lines.push({ ...resolved, label });
    return ` [▶ ${formatMovesWithNumbers(resolved.startFen, resolved.moves)}](${AI_LINE_LINK_PREFIX}${lines.length - 1})`;
  });
  return { text: out, lines };
};

const formatMovesWithNumbers = (startFen, moves) => {
  let side = fenSide(startFen);
  let number = fenNumber(startFen) || 1;
  const parts = [];
  moves.forEach((san, index) => {
    if (side === "w") parts.push(`${number}. ${san}`);
    else parts.push(index === 0 ? `${number}... ${san}` : san);
    if (side === "b") number += 1;
    side = side === "w" ? "b" : "w";
  });
  return parts.join(" ");
};

/** Text without markers (for display and for speech). */
export const stripBoardMarkers = (text) =>
  typeof text === "string" && text.includes("{{")
    ? text.replace(MARKER_RE, "")
    : text;

/**
 * Same length as `text`, markers blanked with spaces: offsets stay valid while
 * the squares inside markers are not mistaken for moves.
 */
export const maskBoardMarkers = (text) =>
  typeof text === "string" && text.includes("{{")
    ? text.replace(MARKER_RE, (marker) => " ".repeat(marker.length))
    : text;

export { ARROW_COLOR as BOARD_MARKER_ARROW_COLOR };
