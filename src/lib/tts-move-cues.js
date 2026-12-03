import { linkMovesInText } from "@/lib/move-links";

// The board-preview handler (App's handlePreviewVariation), registered by the
// chat panel so auto-speak from hooks can show moves without prop drilling.
let movePreviewHandler = null;

export const setMovePreviewHandler = (handler) => {
  movePreviewHandler = typeof handler === "function" ? handler : null;
  return () => {
    if (movePreviewHandler === handler) movePreviewHandler = null;
  };
};

/**
 * Cues for `speakText(text, { cues })`: every move that the chat would turn
 * into a clickable link is shown on the board when the voice reaches it —
 * the same preview as clicking the move. The link buttons resolve lines from
 * the parsed markdown, which may number lines differently from this raw-text
 * pass, so speech uses its own `cardKey` ("#speech-<line>") rather than risk
 * highlighting the wrong button.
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
  let resolved;
  try {
    resolved = linkMovesInText(text, fens);
  } catch {
    return [];
  }
  const { lines, tokens } = resolved;
  return tokens
    .filter((token) => token.link && lines[token.link.lineId])
    .map((token) => {
      const line = lines[token.link.lineId];
      return {
        offset: token.start,
        run: () =>
          onPreviewVariation({
            cardKey: `${linkKey}#speech-${token.link.lineId}`,
            kind,
            startFen: line.startFen,
            moves: line.moves,
            step: token.link.step,
          }),
      };
    });
};
