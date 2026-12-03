/**
 * Hidden board markers in AI coach replies.
 *
 * The coach is asked to tag what it talks about right after the phrase:
 *   "слон давит на f7 {{arrow:c4-f7}}"   → an arrow c4 → f7
 *   "пешки d5 и e4 {{mark:d5,e4}}"       → outlined squares
 * The markers are removed from the displayed text and from speech; while the
 * reply is read aloud they are shown on the board at the moment the voice
 * reaches them (see lib/tts-move-cues.js).
 */

export const BOARD_MARKER_RULE = `- Board markers: when you point at concrete squares or at a piece's pressure / attack / route, add a hidden marker right after that phrase. {{arrow:c4-f7}} — an arrow from c4 to f7 (several: {{arrow:c4-f7,d1-h5}}); {{mark:d5,e4}} — squares to highlight. Markers refer to the position at that point of your explanation (after the moves you have just named). They are hidden from the student and shown on the board while your text is read aloud. Use real squares only, at most one marker per sentence, never inside a move like "8.Bc4".`;

const SQUARE = "[a-h][1-8]";
const ARROW_LIST = `${SQUARE}\\s*[-–>]{1,2}\\s*${SQUARE}(?:\\s*,\\s*${SQUARE}\\s*[-–>]{1,2}\\s*${SQUARE})*`;
const SQUARE_LIST = `${SQUARE}(?:\\s*,\\s*${SQUARE})*`;

// {{arrow:c4-f7}} / {{arrows: c4-f7, d1-h5}} / {{mark:d5,e4}} / {{squares:d5}}
const MARKER_RE = new RegExp(
  `\\s?\\{\\{\\s*(?:(arrows?)\\s*:\\s*(${ARROW_LIST})|(mark|marks|squares?)\\s*:\\s*(${SQUARE_LIST}))\\s*\\}\\}`,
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
    const arrows = match[2] ? parseArrows(match[2]) : [];
    const squares = match[4] ? parseSquares(match[4]) : [];
    if (arrows.length === 0 && squares.length === 0) continue;
    markers.push({
      start: match.index,
      end: match.index + match[0].length,
      arrows,
      squares,
    });
  }
  return markers;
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
