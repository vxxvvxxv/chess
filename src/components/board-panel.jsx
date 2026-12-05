import {
  AlertTriangle,
  Trophy,
  Handshake,
  Eye,
  Crown,
  CircleUser,
  ChevronLeft,
  ChevronRight,
  Undo2,
  FastForward,
  Sparkles,
  Loader2,
  Flag,
} from "lucide-react";
import { useMemo, useRef, useState, useEffect, useCallback } from "react";
import { Chessboard, defaultPieces } from "react-chessboard";

import useI18n from "@/hooks/use-i18n";
import { getLegalMovesForSquare } from "@/lib/chess-helpers";
import { translateQuality } from "@/lib/i18n";
import { getMoveBadgeInfo, getSquareBadgePosition } from "@/lib/move-badges";
import { USER_ARROW_BOARD_OPTIONS } from "@/lib/variation-preview";

import { Dropdown } from "./control-bar";
import EvalBar from "./eval-bar";

// ── piece value map for captured material calculation ──
const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };

// ── sounds (Web Audio) ──
/**
 *
 */
const playSound = (type) => {
  try {
    const context = new (window.AudioContext || window.webkitAudioContext)();
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.connect(gain);
    gain.connect(context.destination);
    gain.gain.value = 0.08;

    if (type === "move") {
      osc.frequency.value = 400;
      osc.type = "sine";
      gain.gain.setTargetAtTime(0, context.currentTime + 0.06, 0.02);
      osc.start();
      osc.stop(context.currentTime + 0.1);
    } else if (type === "capture") {
      osc.frequency.value = 300;
      osc.type = "triangle";
      gain.gain.value = 0.12;
      gain.gain.setTargetAtTime(0, context.currentTime + 0.08, 0.03);
      osc.start();
      osc.stop(context.currentTime + 0.15);
    } else if (type === "check") {
      osc.frequency.value = 600;
      osc.type = "square";
      gain.gain.value = 0.06;
      gain.gain.setTargetAtTime(0, context.currentTime + 0.15, 0.04);
      osc.start();
      osc.stop(context.currentTime + 0.2);
    } else if (type === "end") {
      osc.frequency.value = 250;
      osc.type = "sawtooth";
      gain.gain.value = 0.1;
      gain.gain.setTargetAtTime(0, context.currentTime + 0.4, 0.1);
      osc.start();
      osc.stop(context.currentTime + 0.5);
    }
  } catch {
    // audio not available
  }
};

// ── compute captured pieces from move history of a chess.js game ──
/**
 *
 */
const getCapturedPieces = (game) => {
  const start = {
    w: { p: 8, n: 2, b: 2, r: 2, q: 1 },
    b: { p: 8, n: 2, b: 2, r: 2, q: 1 },
  };
  const board = game.board();
  const current = {
    w: { p: 0, n: 0, b: 0, r: 0, q: 0 },
    b: { p: 0, n: 0, b: 0, r: 0, q: 0 },
  };
  for (const row of board) {
    for (const sq of row) {
      if (sq && current[sq.color]?.[sq.type] !== undefined) {
        current[sq.color][sq.type]++;
      }
    }
  }
  // captured[color] = pieces of that color that were taken
  // capturedPts[color] = total point value of pieces taken from that side
  const captured = { w: [], b: [] };
  const capturedPts = { w: 0, b: 0 };
  for (const color of ["w", "b"]) {
    for (const piece of ["q", "r", "b", "n", "p"]) {
      const diff = start[color][piece] - current[color][piece];
      for (let index = 0; index < diff; index++) {
        captured[color].push(color + piece);
      }
      capturedPts[color] += (PIECE_VALUES[piece] || 0) * Math.max(0, diff);
    }
  }
  // material advantage: positive = white remaining material > black remaining material
  const whiteTotal = Object.entries(current.w).reduce(
    (s, [p, c]) => s + (PIECE_VALUES[p] || 0) * c,
    0,
  );
  const blackTotal = Object.entries(current.b).reduce(
    (s, [p, c]) => s + (PIECE_VALUES[p] || 0) * c,
    0,
  );
  return { captured, capturedPts, advantage: whiteTotal - blackTotal };
};

const CAPTURED_PIECE_NAMES = {
  ru: { q: "Ферзь", r: "Ладья", b: "Слон", n: "Конь", p: "Пешка" },
  en: { q: "Queen", r: "Rook", b: "Bishop", n: "Knight", p: "Pawn" },
};

const formatCapturedTooltip = (pieces, lang) => {
  if (!pieces.length) return "";
  const names = CAPTURED_PIECE_NAMES[lang] || CAPTURED_PIECE_NAMES.en;
  const counts = [];
  for (const code of pieces) {
    const type = code[1];
    const last = counts.at(-1);
    if (last && last.type === type) last.count += 1;
    else counts.push({ type, count: 1 });
  }
  return counts
    .map(({ type, count }) =>
      count > 1 ? `${names[type] || type} ×${count}` : names[type] || type,
    )
    .join(", ");
};

// ── Captured piece row — defined outside BoardPanel to avoid React warnings ──
const CapturedRow = ({ pieces = [], diff = 0, lang = "ru" }) => {
  if (pieces.length === 0 && diff === 0) {
    return <div className="min-h-6" />;
  }
  const tooltip = formatCapturedTooltip(pieces, lang);
  return (
    <div
      className="flex items-center gap-1.5 min-h-6"
      title={tooltip || undefined}
      aria-label={tooltip || undefined}
    >
      {pieces.length > 0 && (
        <div className="inline-flex items-center rounded-full bg-stone-300/70 dark:bg-[#666a64]/85 border border-stone-400/50 dark:border-white/10 px-2 py-0.5">
          {pieces.map((code, index) => {
            const key = `${code[0]}${code[1].toUpperCase()}`;
            const PieceSvg = defaultPieces[key];
            if (!PieceSvg) return null;
            const prevType = index > 0 ? pieces[index - 1][1] : null;
            const sameGroup = prevType === code[1];
            const isWhitePiece = code[0] === "w";
            return (
              <span
                key={`${code}-${index}`}
                className={`inline-flex h-[18px] w-[18px] sm:h-5 sm:w-5 shrink-0 items-center justify-center ${
                  index === 0 ? "" : sameGroup ? "-ml-2" : "ml-0.5"
                }`}
                style={{
                  filter: isWhitePiece
                    ? "drop-shadow(0 1px 1.2px rgba(0, 0, 0, 0.35))"
                    : "none",
                }}
              >
                <PieceSvg />
              </span>
            );
          })}
        </div>
      )}
      {Number.isFinite(diff) && diff !== 0 && (
        <span className="text-xs font-semibold tabular-nums text-muted-foreground">
          {diff > 0 ? `+${diff}` : `−${Math.abs(diff)}`}
        </span>
      )}
    </div>
  );
};

// ── Variation preview bar — shown above the board while a line is previewed ──
const VariationPreviewBar = ({ preview, maxWidth }) => {
  const { lang, t } = useI18n();
  const exploreBadge = preview.evalInfo?.quality
    ? getMoveBadgeInfo(preview.evalInfo.quality)
    : null;
  const lineName =
    preview.kind === "punishment"
      ? t("preview.linePunishment")
      : preview.kind === "ai"
        ? t("preview.lineAi")
        : preview.kind === "explore"
          ? t("preview.lineExplore")
          : preview.kind === "engine"
            ? t("preview.lineEngine")
            : preview.kind === "threat"
              ? t("preview.lineThreat")
              : t("preview.lineBest");
  const title =
    preview.total === 0
      ? t("preview.titlePosition", { line: lineName })
      : preview.step === 0
        ? t("preview.titleStart", { line: lineName, total: preview.total })
        : t("preview.title", {
            line: lineName,
            step: preview.step,
            total: preview.total,
          });
  const accent =
    preview.kind === "punishment"
      ? "border-red-500/50 bg-red-500/10"
      : preview.kind === "explore"
        ? "border-amber-500/50 bg-amber-500/10"
        : "border-emerald-500/50 bg-emerald-500/10";
  const iconButton =
    "inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-background/60 hover:bg-accent disabled:opacity-40 disabled:pointer-events-none transition-colors";
  return (
    <div
      role="status"
      aria-live="polite"
      className={`w-full flex flex-wrap items-center gap-1.5 px-2 py-1 rounded-md border text-xs ${accent}`}
      style={{ maxWidth }}
    >
      <Eye className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      <span className="flex-1 min-w-[120px] truncate font-medium flex items-center gap-1.5" title={title}>
        <span className="truncate">{title}</span>
        {preview.san && (
          <span className="font-mono text-muted-foreground shrink-0">
            {preview.san}
          </span>
        )}
        {preview.isEvaluatingMove && (
          <Loader2 className="h-3 w-3 animate-spin text-amber-300 shrink-0" />
        )}
        {exploreBadge && !preview.isEvaluatingMove && (
          <span className="inline-flex items-center gap-1 shrink-0">
            <span
              className="inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-black leading-none"
              style={{
                backgroundColor: exploreBadge.bg,
                color: exploreBadge.text,
                fontWeight: 900,
              }}
              title={translateQuality(exploreBadge.quality, lang)}
            >
              {exploreBadge.symbol}
            </span>
            {preview.evalInfo?.bestSan &&
              preview.evalInfo.bestSan !== preview.rawSan && (
                <span className="text-[11px] text-emerald-700 dark:text-emerald-300 font-mono">
                  ({t("preview.betterShort", { move: preview.evalInfo.bestSan })})
                </span>
              )}
          </span>
        )}
      </span>
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          className={iconButton}
          onClick={preview.onPrevious}
          disabled={preview.step <= 0}
          aria-label={t("preview.prev")}
          title={`${t("preview.prev")} (←)`}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={iconButton}
          onClick={preview.onNext}
          disabled={preview.step >= preview.total}
          aria-label={t("preview.next")}
          title={`${t("preview.next")} (→)`}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
        {typeof preview.onExtend === "function" && (
          <button
            type="button"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-cyan-600/40 bg-cyan-50 px-2 text-cyan-800 font-semibold hover:bg-cyan-100 dark:border-cyan-500/40 dark:bg-cyan-500/15 dark:text-cyan-200 dark:hover:bg-cyan-500/25 disabled:opacity-40 disabled:pointer-events-none transition-colors"
            onClick={preview.onExtend}
            disabled={preview.isExtending || preview.isGameOver}
            aria-label={t("preview.extendTitle")}
            title={t("preview.extendTitle")}
          >
            {preview.isExtending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FastForward className="h-3.5 w-3.5" />
            )}
            <span>{t("preview.extend")}</span>
          </button>
        )}
        {typeof preview.onExplainIdea === "function" && (
          <button
            type="button"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-amber-600/40 bg-amber-50 px-2 text-amber-800 font-semibold hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200 dark:hover:bg-amber-500/25 disabled:opacity-40 disabled:pointer-events-none transition-colors"
            onClick={preview.onExplainIdea}
            disabled={preview.isExplainLoading}
            aria-label={t("preview.explainIdeaTitle")}
            title={t("preview.explainIdeaTitle")}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{t("preview.explainIdea")}</span>
          </button>
        )}
        <button
          type="button"
          className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2 text-primary-foreground font-semibold hover:bg-primary/90 transition-colors"
          onClick={preview.onExit}
          title={`${t("preview.exit")} (Esc)`}
        >
          <Undo2 className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{t("preview.exit")}</span>
        </button>
      </div>
    </div>
  );
};

/**
 *
 */
/** Horizontal room taken by the eval bar plus its gap to the board. */
const getEvalBarSpace = (narrow) => (narrow ? 24 + 4 : 38 + 8);

const BoardPanel = ({
  game,
  onMove,
  lastMoveSquares,
  playerColor,
  onPlayerColorChange,
  isGameInProgress,
  // The "Play as" picker belongs to the game; lessons and quizzes set the
  // side themselves, so they hide it.
  showPlayerColor = true,
  isAIThinking = false,
  boardOrientation = "white",
  arrows = [],
  isReviewMode = false,
  variationPreview = null,
  premove = null,
  onCancelPremove = null,
  onExploreMove = null,
  highlightSquares = [],
  // Chess.com / Lichess-style circular badge rendered on a move's target square.
  moveBadge = null,
  // Side that resigned ("w" | "b" | null)
  resignedSide = null,
  // Vertical eval bar against the board's left edge (White's perspective).
  evalScore = null,
  showEvalBar = false,
  boardTheme = null,
}) => {
  const { lang, t } = useI18n();
  // While reviewing history or previewing a variation the real game is not
  // played: moves go to `onExploreMove` (an own analysis line) when given,
  // otherwise the board is locked.
  const isPreviewMode = Boolean(variationPreview);
  const isExploring = isReviewMode || isPreviewMode;
  const canExplore = isExploring && typeof onExploreMove === "function";
  const isLocked = isExploring && !canExplore;
  // The opponent thinking only blocks moves in the real game.
  const isBusy = isAIThinking && !canExplore;
  const commitMove = (from, to, piece) =>
    canExplore ? onExploreMove(from, to, piece) : onMove(from, to, piece);
  const containerReference = useRef(null);
  const [boardWidth, setBoardWidth] = useState(400);
  const [isNarrowBoard, setIsNarrowBoard] = useState(false);
  const [selectedSquare, setSelectedSquare] = useState(null);
  const [rightClickedSquares, setRightClickedSquares] = useState({});
  const [optionSquares, setOptionSquares] = useState({});
  // ── Track invalid/blocked square for shake animation ──
  const [invalidSquare, setInvalidSquare] = useState(null);

  // ── Resize board ──
  useEffect(() => {
    /**
     *
     */
    const updateSize = () => {
      if (containerReference.current) {
        const { width, height } =
          containerReference.current.getBoundingClientRect();
        // Phones: use (almost) the full width; wider layouts keep side room.
        const narrow = width < 480;
        const sideRoom = narrow ? 4 : 48;
        const barSpace = showEvalBar ? getEvalBarSpace(narrow) : 0;
        const maxSize = Math.min(width - sideRoom - barSpace, height - 120);
        setIsNarrowBoard(narrow);
        setBoardWidth(Math.max(240, Math.floor(maxSize)));
      }
    };
    updateSize();
    // The container also changes size without a window resize (layout
    // switching between stacked and column modes), so observe it directly.
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(updateSize);
    if (observer && containerReference.current) {
      observer.observe(containerReference.current);
    }
    window.addEventListener("resize", updateSize);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", updateSize);
    };
  }, [showEvalBar]);

  const evalBarWidth = isNarrowBoard ? 24 : 38;
  const evalBarGap = isNarrowBoard ? 4 : 8;
  // Rows above / below the board span the eval bar too.
  const rowWidth = showEvalBar
    ? boardWidth + getEvalBarSpace(isNarrowBoard)
    : boardWidth;

  // ── Clear shake animation after it plays ──
  useEffect(() => {
    if (invalidSquare) {
      const t = setTimeout(() => setInvalidSquare(null), 500);
      return () => clearTimeout(t);
    }
  }, [invalidSquare]);

  const fen = game.fen();
  const inCheck = game.inCheck();
  const isCheckmate = game.isCheckmate();
  const isStalemate = game.isStalemate();
  const isDraw = game.isDraw();
  const isGameOver = game.isGameOver() || (Boolean(resignedSide) && !isExploring);
  const turn = game.turn(); // 'w' or 'b'

  // ── Game status message ──
  const gameStatus = useMemo(() => {
    if (resignedSide) {
      return {
        text:
          resignedSide === "w"
            ? t("board.whiteResigned")
            : t("board.blackResigned"),
        subtext:
          resignedSide === "w" ? t("common.blackWins") : t("common.whiteWins"),
        icon: Flag,
        type: "resigned",
      };
    }
    if (isCheckmate) {
      return {
        text: t("board.checkmate"),
        subtext: turn === "w" ? t("common.blackWins") : t("common.whiteWins"),
        icon: Trophy,
        type: "checkmate",
      };
    }
    if (isStalemate) {
      return { text: t("board.stalemate"), icon: Handshake, type: "draw" };
    }
    if (isDraw) return { text: t("board.draw"), icon: Handshake, type: "draw" };
    if (inCheck) {
      return { text: t("board.check"), icon: AlertTriangle, type: "check" };
    }
    return null;
  }, [resignedSide, inCheck, isCheckmate, isStalemate, isDraw, turn, t]);

  // ── Captured pieces ──
  const { captured, advantage } = useMemo(
    () => getCapturedPieces(game),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [game, fen], // fen ensures re-computation on every move (game is mutable)
  );

  // ── Find king square when in check ──
  const checkSquare = useMemo(() => {
    if (!inCheck) return null;
    const board = game.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const sq = board[r][c];
        if (sq && sq.type === "k" && sq.color === turn) {
          const file = String.fromCharCode(97 + c);
          const rank = 8 - r;
          return `${file}${rank}`;
        }
      }
    }
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen, inCheck, turn]); // fen is sufficient — game is mutable object

  const moveBadgePosition = useMemo(
    () =>
      moveBadge
        ? getSquareBadgePosition(moveBadge.square, boardOrientation, boardWidth)
        : null,
    [moveBadge, boardOrientation, boardWidth],
  );

  // ── Clear selection, move dots and right-click marks on position change ──
  useEffect(() => {
    setSelectedSquare(null);
    setOptionSquares({});
    setRightClickedSquares({});
  }, [fen]);

  // ── Compute legal moves strictly for the piece on `square` ──
  const getMoveOptions = useCallback(
    (square) => {
      if (isLocked) return false;
      const moves = getLegalMovesForSquare(game, square);
      if (moves.length === 0) {
        setOptionSquares({});
        setSelectedSquare(null);
        return false;
      }

      const selectedPiece = game.get(square);
      const newSquares = {};
      // highlight selected square
      newSquares[square] = { background: "rgba(255, 255, 0, 0.4)" };
      moves.forEach((move) => {
        const targetPiece = game.get(move.to);
        const isCapture =
          (targetPiece && targetPiece.color !== selectedPiece?.color) ||
          move.flags?.includes("e"); // en passant capture
        newSquares[move.to] = {
          background: isCapture
            ? "radial-gradient(circle, rgba(0,0,0,.1) 85%, transparent 85%)"
            : "radial-gradient(circle, rgba(0,0,0,.2) 25%, transparent 25%)",
          borderRadius: "50%",
        };
      });
      setOptionSquares(newSquares);
      setSelectedSquare(square);
      return true;
    },
    [game, isLocked],
  );

  // ── Handle square click (click-to-move) ──
  /**
   *
   */
  const onSquareClick = ({ square }) => {
    if (isLocked) return;
    setRightClickedSquares({});

    // A piece is already selected — try to move or reselect
    if (selectedSquare) {
      // Clicking the same square deselects
      if (square === selectedSquare) {
        setSelectedSquare(null);
        setOptionSquares({});
        return;
      }

      // Is this a valid legal-move target?
      const isValidTarget = Boolean(optionSquares[square]);

      if (isValidTarget) {
        const result = commitMove(selectedSquare, square);
        if (result) {
          setSelectedSquare(null);
          setOptionSquares({});
          return;
        }
      }

      // Clicking own piece → reselect it
      const piece = game.get(square);
      if (piece && piece.color === turn) {
        const hasMoves = getMoveOptions(square);
        if (!hasMoves) setInvalidSquare(square); // fully pinned piece
        return;
      }

      // Clicked non-legal enemy/empty square — shake selected piece
      setInvalidSquare(selectedSquare);
      setSelectedSquare(null);
      setOptionSquares({});
      return;
    }

    // No piece selected yet — try to select
    const piece = game.get(square);
    if (piece && piece.color === turn) {
      const hasMoves = getMoveOptions(square);
      if (!hasMoves) {
        // Piece exists but no legal moves (pinned / blocked)
        setInvalidSquare(square);
      }
    } else if (piece) {
      // Wrong color piece — shake it
      setInvalidSquare(square);
    } else {
      setSelectedSquare(null);
      setOptionSquares({});
    }
  };

  // ── Handle piece drag begin (react-chessboard v5 passes { square, piece }) ──
  const onPieceDrag = ({ square, sourceSquare }) => {
    setRightClickedSquares({});
    if (isLocked) return;
    const fromSquare = square || sourceSquare;
    if (!fromSquare) return;
    getMoveOptions(fromSquare);
  };

  // ── Handle drop ──
  /**
   *
   */
  const onDrop = (sourceSquare, targetSquare, piece) => {
    if (isLocked) return false;
    setSelectedSquare(null);
    setOptionSquares({});
    setRightClickedSquares({});

    const result = commitMove(sourceSquare, targetSquare, piece);
    return Boolean(result);
  };

  // ── Left mouse-down anywhere on the board erases the user's right-click
  //    square marks (like lichess / chess.com). User arrows are cleared by
  //    react-chessboard itself (clearArrowsOnClick); programmatic arrows are
  //    passed via `arrows` and are unaffected. ──
  const onSquareMouseDown = (_square, event) => {
    if (event?.button === 0) setRightClickedSquares({});
  };

  // ── Right-click to highlight squares ──
  /**
   *
   */
  const onSquareRightClick = ({ square }) => {
    const color = "rgba(0, 0, 255, 0.4)";
    setRightClickedSquares((previous) => {
      const newSquares = { ...previous };
      if (newSquares[square]?.backgroundColor === color) {
        delete newSquares[square];
      } else {
        newSquares[square] = { backgroundColor: color };
      }
      return newSquares;
    });
  };

  // ── Combine all square styles ──
  const squareStyles = useMemo(() => {
    const styles = {};

    // Last move highlight
    if (lastMoveSquares) {
      if (lastMoveSquares.from) {
        styles[lastMoveSquares.from] = {
          backgroundColor: "rgba(255, 255, 0, 0.25)",
        };
      }
      if (lastMoveSquares.to) {
        styles[lastMoveSquares.to] = {
          backgroundColor: "rgba(255, 255, 0, 0.35)",
        };
      }
    }

    // ── King in check: solid red background with glow ──
    if (checkSquare) {
      styles[checkSquare] = {
        backgroundColor: "#ef4444",
        boxShadow: "0 0 0 3px #ef4444, 0 0 18px 6px rgba(239,68,68,0.6)",
        animation: "check-pulse 1s ease-in-out infinite",
      };
    }

    // ── Blocked/invalid move square: shake animation ──
    if (invalidSquare) {
      styles[invalidSquare] = {
        ...styles[invalidSquare],
        backgroundColor: "rgba(239, 68, 68, 0.35)",
        animation: "shake 0.45s ease-in-out",
      };
    }

    // Legal move dots / selected square
    Object.assign(styles, optionSquares);

    // Right-click highlights
    Object.assign(styles, rightClickedSquares);

    // Squares a card link points to (e.g. "ладья" → a1): outlined
    for (const square of highlightSquares || []) {
      styles[square] = {
        ...styles[square],
        boxShadow: "inset 0 0 0 4px rgba(34, 211, 238, 0.95)",
      };
    }

    // Premove highlight — cyan/teal
    if (premove) {
      styles[premove.from] = { backgroundColor: "rgba(20, 184, 166, 0.45)" };
      styles[premove.to] = { backgroundColor: "rgba(20, 184, 166, 0.65)" };
    }

    return styles;
  }, [
    lastMoveSquares,
    checkSquare,
    optionSquares,
    rightClickedSquares,
    invalidSquare,
    premove,
    highlightSquares,
  ]);

  return (
    <div
      ref={containerReference}
      className="flex flex-col items-center justify-center gap-2 w-full h-full"
    >
      {/* Reserved top banner slot (36px) — prevents the board from jumping when
          the variation preview bar or check/checkmate status appears/disappears. */}
      <div
        className="relative w-full h-9 shrink-0 flex items-center justify-center"
        style={{ maxWidth: rowWidth }}
      >
        {variationPreview && (
          <div className="absolute inset-x-0 top-0 z-20 flex justify-center rounded-md bg-background/95 backdrop-blur-xs">
            <VariationPreviewBar
              preview={variationPreview}
              maxWidth={rowWidth}
            />
          </div>
        )}

        {/* Game status banner */}
        {gameStatus && !isPreviewMode && (
          <div
            className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium ${
              gameStatus.type === "checkmate"
                ? "bg-amber-100 text-amber-800 dark:bg-yellow-500/15 dark:text-yellow-400"
                : gameStatus.type === "check"
                  ? "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-400"
                  : "bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400"
            }`}
          >
            <gameStatus.icon className="h-4 w-4" />
            {gameStatus.text}
            {gameStatus.subtext && (
              <span className="text-xs opacity-75 ml-1">
                · {gameStatus.subtext}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Captured pieces — opponent (top), aligned directly with the board (not under eval bar) */}
      <div
        className="w-full h-8 shrink-0 flex justify-between items-center gap-2 pr-1"
        style={{
          maxWidth: rowWidth,
          paddingLeft: showEvalBar ? evalBarWidth + evalBarGap : 4,
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          {showPlayerColor && !isGameInProgress && (
            <Dropdown
              label={t("board.playAs")}
              icon={playerColor === "white" ? Crown : CircleUser}
              options={[
                { value: "white", label: t("common.white"), icon: Crown },
                { value: "black", label: t("common.black"), icon: CircleUser },
              ]}
              value={playerColor}
              onChange={onPlayerColorChange}
            />
          )}
          <CapturedRow
            lang={lang}
            pieces={boardOrientation === "white" ? captured.w : captured.b}
            diff={boardOrientation === "white" ? -advantage : advantage}
          />
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <div
            className={`h-2.5 w-2.5 rounded-full ${
              (boardOrientation === "white" ? "b" : "w") === turn && !isGameOver
                ? "bg-primary animate-pulse"
                : "bg-muted-foreground/30"
            }`}
          />
          <span className="text-xs text-muted-foreground">
            {boardOrientation === "white"
              ? t("common.black")
              : t("common.white")}
          </span>
        </div>
      </div>

      {/* Eval bar + chess board */}
      <div className="flex items-stretch" style={{ gap: evalBarGap }}>
        {showEvalBar && (
          <EvalBar
            score={evalScore}
            orientation={boardOrientation}
            height={boardWidth}
            width={evalBarWidth}
          />
        )}
        <div
          className="rounded-lg overflow-hidden shadow-lg border border-border relative"
          style={{ width: boardWidth, height: boardWidth }}
        >
          {/* AI thinking overlay */}
          {isAIThinking && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/10 pointer-events-none">
              <div className="bg-card/90 border border-border rounded-full px-3 py-1.5 flex items-center gap-2 shadow-lg text-xs text-primary">
                <span className="animate-spin inline-block">⚙</span>
                {t("board.aiThinking")}
              </div>
            </div>
          )}
          {/* Review mode overlay badge */}
          {isReviewMode && !isPreviewMode && (
            <div className="absolute top-2 left-1/2 -translate-x-1/2 z-20 pointer-events-none">
              <div className="bg-amber-500/90 text-black text-[11px] font-bold px-2.5 py-1 rounded-full flex items-center gap-1.5 shadow-md">
                <Eye className="h-3 w-3" />
                {canExplore
                  ? t("board.reviewModeExplore")
                  : t("board.reviewMode")}
              </div>
            </div>
          )}
          {/* Premove indicator */}
          {premove && !isReviewMode && (
            <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-20">
              <button
                onClick={onCancelPremove}
                className="bg-teal-500/90 text-white text-[11px] font-bold px-2.5 py-1 rounded-full flex items-center gap-1.5 shadow-md hover:bg-teal-600/90 transition-colors"
                title={t("board.cancelPremove")}
              >
                <span className="animate-pulse">⚡</span>
                {t("board.premoveQueued")}
              </button>
            </div>
          )}
          <Chessboard
            options={{
              id: "main-board",
              position: fen,
              onPieceDrop: ({ sourceSquare, targetSquare, piece }) =>
                onDrop(sourceSquare, targetSquare, piece),
              onSquareClick: isBusy || isLocked ? () => {} : onSquareClick,
              onSquareMouseDown,
              onSquareRightClick,
              onPieceDrag,
              boardOrientation,
              animationDurationInMs: 200,
              allowDragging: !isGameOver && !isBusy && !isLocked,
              canDragPiece: () => !isGameOver && !isBusy && !isLocked,
              boardStyle: { borderRadius: "0px" },
              darkSquareStyle: {
                backgroundColor:
                  boardTheme?.darkSquare || "var(--board-dark, #779952)",
              },
              lightSquareStyle: {
                backgroundColor:
                  boardTheme?.lightSquare || "var(--board-light, #edeed1)",
              },
              squareStyles,
              dropSquareStyle: {
                boxShadow: "inset 0 0 1px 6px rgba(0,0,0,.1)",
              },
              showNotation: true,
              arrows,
              ...USER_ARROW_BOARD_OPTIONS,
            }}
          />
          {/* Move quality badge overlay (Chess.com / Lichess style: !!, ★, !, ✓, ?!, ?, ??) */}
          {moveBadge && moveBadgePosition && (
            <div
              data-testid="board-move-badge"
              role="img"
              aria-label={`${moveBadge.san ? `${moveBadge.san}: ` : ""}${translateQuality(moveBadge.quality, lang)}`}
              className="absolute z-20 pointer-events-none flex items-center justify-center rounded-full font-black leading-none select-none"
              style={{
                left: moveBadgePosition.left,
                top: moveBadgePosition.top,
                width: moveBadgePosition.size,
                height: moveBadgePosition.size,
                fontSize: moveBadgePosition.fontSize,
                fontWeight: 900,
                backgroundColor: moveBadge.bg,
                color: moveBadge.text,
                boxShadow: `0 2px 6px rgba(0, 0, 0, 0.45), 0 0 0 2px ${moveBadge.border}`,
                textShadow:
                  moveBadge.text === "#ffffff"
                    ? "0 1px 1px rgba(0, 0, 0, 0.3)"
                    : "none",
                letterSpacing: moveBadge.symbol.length > 1 ? "-0.06em" : "0",
              }}
            >
              {moveBadge.symbol}
            </div>
          )}
        </div>
      </div>

      {/* Captured pieces — player (bottom), aligned directly with the board (not under eval bar) */}
      <div
        className="w-full h-7 shrink-0 flex justify-between items-center pr-1"
        style={{
          maxWidth: rowWidth,
          paddingLeft: showEvalBar ? evalBarWidth + evalBarGap : 4,
        }}
      >
        <CapturedRow
          lang={lang}
          pieces={boardOrientation === "white" ? captured.b : captured.w}
          diff={boardOrientation === "white" ? advantage : -advantage}
        />
        <div className="flex items-center gap-1">
          <div
            className={`h-2.5 w-2.5 rounded-full ${
              (boardOrientation === "white" ? "w" : "b") === turn && !isGameOver
                ? "bg-primary animate-pulse"
                : "bg-muted-foreground/30"
            }`}
          />
          <span className="text-xs text-muted-foreground">
            {boardOrientation === "white"
              ? t("common.white")
              : t("common.black")}
          </span>
        </div>
      </div>
    </div>
  );
};

// Export the playSound so App can trigger it on moves
export { playSound };
export default BoardPanel;
