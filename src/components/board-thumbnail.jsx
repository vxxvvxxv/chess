import { memo } from "react";
import { defaultPieces } from "react-chessboard";

import { parseFenPlacement } from "@/lib/board-thumbnail";

// Same colours as the main board (board-panel.jsx).
const LIGHT = "#edeed1";
const DARK = "#779952";

/**
 * Static picture of a position for list cards (chess.com style): one inline
 * SVG, no interaction. Pieces are react-chessboard's own SVGs, so the
 * thumbnail looks like the real board.
 *
 * Each piece SVG is "100%" wide, i.e. the full 8×8 viewBox; a scale(1/8)
 * group shrinks it to one square.
 */
const BoardThumbnail = ({
  fen,
  orientation = "white",
  size = 72,
  className = "",
  title,
}) => {
  const pieces = parseFenPlacement(fen);
  if (pieces.length === 0) return null;
  const flipped = orientation === "black";
  const toX = (file) => (flipped ? 7 - file : file);
  const toY = (rank) => (flipped ? rank : 7 - rank);

  const squares = [];
  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      squares.push(
        <rect
          key={`${file}${rank}`}
          x={toX(file)}
          y={toY(rank)}
          width={1}
          height={1}
          fill={(file + rank) % 2 === 0 ? DARK : LIGHT}
        />,
      );
    }
  }

  return (
    <svg
      viewBox="0 0 8 8"
      width={size}
      height={size}
      className={`shrink-0 rounded-md border border-border/60 shadow-sm ${className}`}
      role="img"
      aria-label={title}
      shapeRendering="crispEdges"
    >
      {title && <title>{title}</title>}
      {squares}
      <g shapeRendering="geometricPrecision">
        {pieces.map(({ square, file, rank, piece }) => {
          const render = defaultPieces[piece];
          if (!render) return null;
          return (
            <g
              key={square}
              transform={`translate(${toX(file)} ${toY(rank)}) scale(0.125)`}
            >
              {render()}
            </g>
          );
        })}
      </g>
    </svg>
  );
};

export default memo(BoardThumbnail);
