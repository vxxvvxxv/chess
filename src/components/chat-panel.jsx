import {
  Send,
  Bot,
  User,
  Loader2,
  Cpu,
  Search,
  Lightbulb,
  Crosshair,
  Zap,
  AlertTriangle,
  Sparkles,
  BrainCircuit,
  BookOpen,
  X,
  ChevronRight,
  ChevronDown,
  TrendingUp,
  TrendingDown,
  Minus,
  Crown,
  Volume2,
  VolumeX,
  Square,
  Trash2,
  ExternalLink,
  Eye,
  MoveUpRight,
} from "lucide-react";
import {
  useState,
  useRef,
  useEffect,
  useMemo,
  useContext,
  createContext,
  createElement,
} from "react";
import ReactMarkdown from "react-markdown";

import AiErrorCard from "@/components/ai-error-card";
import OpeningExplorerPanel from "@/components/opening-explorer-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import WalkthroughCard from "@/components/walkthrough-card";
import useEngineArrows from "@/hooks/use-engine-arrows";
import useI18n from "@/hooks/use-i18n";
import useTts from "@/hooks/use-tts";
import { AUTO_ANALYSIS_DEPTH } from "@/hooks/use-auto-analysis";
import { parseLegacyAiErrorMessage } from "@/lib/ai-errors";
import { computeStepVisuals } from "@/lib/board-attack-visuals";
import { buildAnalysisLines } from "@/lib/chess-helpers";
import {
  AI_LINE_LINK_PREFIX,
  renderLineMarkers,
  stripBoardMarkers,
} from "@/lib/board-annotations";
import { translateQuality } from "@/lib/i18n";
import { scrollContainerToEnd } from "@/lib/scroll";
import { buildMoveCues } from "@/lib/tts-move-cues";
import { tablesToLists } from "@/lib/markdown-tables";
import { moveNumberPrefix, numberMoves } from "@/lib/move-notation";
import { buildOpeningStudyUrl } from "@/lib/study-link";
import {
  linkMovesByLine,
  parseMoveLinkHref,
  parseSquareLinkHref,
  remarkMoveLinks,
} from "@/lib/move-links";

// ── Quality colour map ────────────────────────────────────────────────────
const QUALITY_STYLES = {
  Brilliant: {
    border: "border-cyan-400/70 dark:border-cyan-500/60",
    bg: "bg-cyan-50/90 dark:bg-cyan-950/50",
    badge: "bg-cyan-100 text-cyan-800 border-cyan-300 dark:bg-cyan-500/20 dark:text-cyan-300 dark:border-cyan-500/40",
  },
  Best: {
    border: "border-lime-500/60 dark:border-lime-500/60",
    bg: "bg-lime-50/90 dark:bg-lime-950/40",
    badge: "bg-lime-100 text-lime-800 border-lime-400 dark:bg-lime-500/20 dark:text-lime-300 dark:border-lime-500/40",
  },
  Excellent: {
    border: "border-emerald-400/70 dark:border-emerald-500/60",
    bg: "bg-emerald-50/90 dark:bg-emerald-950/40",
    badge: "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/40",
  },
  Good: {
    border: "border-green-400/70 dark:border-green-600/50",
    bg: "bg-green-50/80 dark:bg-green-950/30",
    badge: "bg-green-100 text-green-800 border-green-300 dark:bg-green-500/20 dark:text-green-300 dark:border-green-500/40",
  },
  Inaccuracy: {
    border: "border-amber-400/70 dark:border-yellow-500/50",
    bg: "bg-amber-50/90 dark:bg-yellow-950/30",
    badge: "bg-amber-100 text-amber-800 border-amber-300 dark:bg-yellow-500/20 dark:text-yellow-300 dark:border-yellow-500/40",
  },
  Mistake: {
    border: "border-orange-400/70 dark:border-orange-500/60",
    bg: "bg-orange-50/90 dark:bg-orange-950/40",
    badge: "bg-orange-100 text-orange-800 border-orange-300 dark:bg-orange-500/20 dark:text-orange-300 dark:border-orange-500/40",
  },
  Blunder: {
    border: "border-red-400/80 dark:border-red-500/70",
    bg: "bg-red-50/90 dark:bg-red-950/50",
    badge: "bg-red-100 text-red-800 border-red-300 dark:bg-red-500/20 dark:text-red-300 dark:border-red-500/40",
  },
};

const AI_MARKDOWN_COMPONENTS = {
  h1: ({ children, ...properties }) => (
    <h1 className="text-base font-semibold" {...properties}>
      {children}
    </h1>
  ),
  h2: ({ children, ...properties }) => (
    <h2 className="mt-3 text-sm font-semibold" {...properties}>
      {children}
    </h2>
  ),
  h3: ({ children, ...properties }) => (
    <h3
      className="mt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground"
      {...properties}
    >
      {children}
    </h3>
  ),
  p: ({ children, ...properties }) => (
    <p className="mb-2 last:mb-0" {...properties}>
      {children}
    </p>
  ),
  ul: ({ children, ...properties }) => (
    <ul className="mb-2 list-disc pl-5 space-y-1 last:mb-0" {...properties}>
      {children}
    </ul>
  ),
  ol: ({ children, ...properties }) => (
    <ol className="mb-2 list-decimal pl-5 space-y-1 last:mb-0" {...properties}>
      {children}
    </ol>
  ),
  li: ({ children, ...properties }) => (
    <li className="leading-relaxed" {...properties}>
      {children}
    </li>
  ),
  // react-markdown v10 no longer passes `inline`: fenced blocks carry a
  // language class or end with a newline, inline code does neither.
  code: ({ className, children, node: _node, ...properties }) =>
    !className && !String(children ?? "").includes("\n") ? (
      <code
        className="rounded bg-black/15 px-1 py-0.5 font-mono text-[0.92em]"
        {...properties}
      >
        {children}
      </code>
    ) : (
      <code
        className={`block overflow-x-auto rounded-md bg-black/20 p-3 font-mono text-xs ${className || ""}`}
        {...properties}
      >
        {children}
      </code>
    ),
  strong: ({ children, ...properties }) => (
    <strong className="font-semibold" {...properties}>
      {children}
    </strong>
  ),
  a: ({ children, ...properties }) => (
    <a
      className="text-cyan-700 hover:text-cyan-900 dark:text-cyan-300 dark:hover:text-cyan-200 underline underline-offset-2"
      rel="noreferrer"
      target="_blank"
      {...properties}
    >
      {children}
    </a>
  ),
};

// ── AI reply markdown with clickable moves ────────────────────────────────
// Legal moves in the text become buttons that preview the line on the board
// (see lib/move-links.js). `fens` are the positions the reply talks about.
// The link component is module-level (stable) and reads per-message data from
// context, so buttons are not remounted (and keep focus) when the active move
// changes.
const MoveLinkContext = createContext(null);

// One clickable move: previews `line` up to `step` on the board.
const MoveLinkButton = ({
  line,
  step,
  cardKey,
  kind,
  activeVariation,
  onPreviewVariation,
  children,
}) => {
  const { t } = useI18n();
  const isActive =
    activeVariation?.cardKey === cardKey && activeVariation?.step === step;
  const label = t("preview.showAiMove", { move: line.moves[step - 1] });
  return (
    <button
      type="button"
      onClick={() => {
        const visuals = computeStepVisuals({
          startFen: line.startFen,
          moves: line.moves,
          ply: step,
          showAttacks: true,
          kind,
        });
        onPreviewVariation({
          cardKey,
          kind,
          startFen: line.startFen,
          moves: line.moves,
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
      }}
      aria-pressed={isActive}
      aria-label={label}
      title={label}
      className={`inline rounded px-0.5 -mx-0.5 font-mono font-semibold text-cyan-700 underline decoration-dotted decoration-cyan-600/70 underline-offset-2 cursor-pointer transition-colors hover:bg-cyan-500/15 hover:text-cyan-900 dark:text-cyan-300 dark:decoration-cyan-400/70 dark:hover:text-cyan-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/70 ${
        isActive
          ? "bg-cyan-200/80 text-cyan-950 ring-1 ring-cyan-600 dark:bg-cyan-500/25 dark:text-cyan-100 dark:ring-cyan-400"
          : ""
      }`}
    >
      {children}
    </button>
  );
};

// A square named in the text ("конь на d5", "пешку e4"): highlights that
// square (+ chess.js pressure arrows) directly on the currently shown board
// without rewinding or cancelling moves.
const SquareLinkButton = ({ target, context, children }) => {
  const { t } = useI18n();
  const hasHighlight = typeof context?.onHighlightSquare === "function";
  const line =
    target.lineId >= 0 ? context?.registry.lines[target.lineId] : null;
  const startFen = line ? line.startFen : context?.registry.baseFen;
  if (
    !hasHighlight &&
    (!startFen || typeof context?.onPreviewVariation !== "function")
  ) {
    return children;
  }
  const cardKey = `${context.linkKey}#square-${target.lineId}-${target.step}-${target.square}`;
  const isActive = context.activeVariation?.cardKey === cardKey;
  const label = t("preview.showSquare", { square: target.square });
  return (
    <button
      type="button"
      onClick={() => {
        if (hasHighlight) {
          context.onHighlightSquare(target.square, { cardKey });
          return;
        }
        context.onPreviewVariation({
          cardKey,
          kind: "ai",
          startFen,
          moves: line ? line.moves.slice(0, target.step) : [],
          step: line ? target.step : 0,
          overlaySquares: [target.square],
        });
      }}
      aria-pressed={isActive}
      aria-label={label}
      title={label}
      className={`inline rounded px-0.5 -mx-0.5 text-cyan-700 underline decoration-dotted decoration-cyan-600/60 underline-offset-2 cursor-pointer transition-colors hover:bg-cyan-500/15 hover:text-cyan-950 dark:text-cyan-200 dark:decoration-cyan-400/60 dark:hover:text-cyan-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/70 ${
        isActive
          ? "bg-cyan-200/80 ring-1 ring-cyan-600 dark:bg-cyan-500/20 dark:ring-cyan-400"
          : ""
      }`}
    >
      {children}
    </button>
  );
};

// Seconds between moves when a line is played on the board.
const LINE_PLAY_STEP_MS = 1100;

// "▶ 7. d4 cxd4 8. cxd4 Nxd5" — a line the coach sent as a {{line:…}}
// marker (checked with chess.js): plays it on the board move by move.
const AiLineButton = ({ line, cardKey, context, children }) => {
  const timerReference = useRef(null);
  useEffect(() => () => clearTimeout(timerReference.current), []);
  const isActive = context.activeVariation?.cardKey === cardKey;
  const show = (step) =>
    context.onPreviewVariation({
      cardKey,
      kind: "ai",
      startFen: line.startFen,
      moves: line.moves,
      step,
    });
  const play = () => {
    clearTimeout(timerReference.current);
    let step = 1;
    show(step);
    const next = () => {
      step += 1;
      if (step > line.moves.length) return;
      show(step);
      timerReference.current = setTimeout(next, LINE_PLAY_STEP_MS);
    };
    timerReference.current = setTimeout(next, LINE_PLAY_STEP_MS);
  };
  return (
    <button
      type="button"
      onClick={play}
      aria-pressed={isActive}
      title={
        line.complete
          ? undefined
          : "Часть хода невозможна — показаны только легальные ходы"
      }
      className={`inline-flex items-center rounded-md border px-1.5 py-0.5 mx-0.5 font-mono text-[12px] font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/70 ${
        isActive
          ? "border-cyan-600 bg-cyan-200/80 text-cyan-950 dark:border-cyan-400 dark:bg-cyan-500/25 dark:text-cyan-100"
          : "border-cyan-400/70 bg-cyan-50 text-cyan-800 hover:bg-cyan-100 dark:border-cyan-500/40 dark:bg-cyan-500/10 dark:text-cyan-300 dark:hover:bg-cyan-500/20"
      }`}
    >
      {children}
    </button>
  );
};

const MoveLinkOrAnchor = ({ href, children, node: _node, ...rest }) => {
  const context = useContext(MoveLinkContext);
  if (typeof href === "string" && href.startsWith(AI_LINE_LINK_PREFIX)) {
    const index = Number(href.slice(AI_LINE_LINK_PREFIX.length));
    const line = context?.registry.aiLines?.[index];
    if (!line || typeof context.onPreviewVariation !== "function") {
      return children;
    }
    return (
      <AiLineButton
        line={line}
        cardKey={`${context.linkKey}#ai-line-${index}`}
        context={context}
      >
        {children}
      </AiLineButton>
    );
  }
  const squareTarget = parseSquareLinkHref(href);
  if (squareTarget) {
    return (
      <SquareLinkButton target={squareTarget} context={context}>
        {children}
      </SquareLinkButton>
    );
  }
  const target = parseMoveLinkHref(href);
  if (!target) return AI_MARKDOWN_COMPONENTS.a({ href, children, ...rest });
  const line = context?.registry.lines[target.lineId];
  if (!line) return children;
  return (
    <MoveLinkButton
      line={line}
      step={target.step}
      cardKey={`${context.linkKey}#${target.lineId}`}
      kind="ai"
      activeVariation={context.activeVariation}
      onPreviewVariation={context.onPreviewVariation}
    >
      {children}
    </MoveLinkButton>
  );
};

// ── Engine text (e.g. "Анализ позиции") with clickable moves ──────────────
// Every text line is its own variation from the analysed position.
const EngineText = ({
  content,
  fens,
  linkKey,
  activeVariation,
  onPreviewVariation,
}) => {
  const rows = useMemo(() => linkMovesByLine(content, fens), [content, fens]);
  return rows.map((row, rowIndex) => {
    const pieces = [];
    let cursor = 0;
    for (const [tokenIndex, token] of row.tokens.entries()) {
      if (!token.link) continue;
      if (token.start > cursor)
        pieces.push(row.text.slice(cursor, token.start));
      pieces.push(
        <MoveLinkButton
          key={`${rowIndex}-${tokenIndex}`}
          line={row.lines[token.link.lineId]}
          step={token.link.step}
          cardKey={`${linkKey}#${rowIndex}-${token.link.lineId}`}
          kind="engine"
          activeVariation={activeVariation}
          onPreviewVariation={onPreviewVariation}
        >
          {token.text}
        </MoveLinkButton>,
      );
      cursor = token.end;
    }
    if (cursor < row.text.length) pieces.push(row.text.slice(cursor));
    return (
      <span key={rowIndex}>
        {pieces}
        {rowIndex < rows.length - 1 ? "\n" : null}
      </span>
    );
  });
};

// ── Continuous analysis panel ("Анализ" mode) ─────────────────────────────
// Pinned above the engine buttons: eval + top lines of the current position,
// refreshed on every move. Moves are clickable like in analysis messages.
const formatShortEval = (result, fen) => {
  const sign = String(fen).split(" ")[1] === "b" ? -1 : 1;
  if (result?.isMate && result.mateIn !== null && result.mateIn !== undefined) {
    return `#${sign * result.mateIn}`;
  }
  if (result?.scoreCp === null || result?.scoreCp === undefined) return "";
  const value = (sign * result.scoreCp) / 100;
  return value >= 0 ? `+${value.toFixed(2)}` : value.toFixed(2);
};

const AutoAnalysisPanel = ({
  autoAnalysis,
  activeVariation,
  onPreviewVariation,
}) => {
  const { t } = useI18n();
  const { status, fen, result } = autoAnalysis;
  const content = useMemo(
    () =>
      status === "ready" && result
        ? buildAnalysisLines(result, fen).join("\n")
        : "",
    [status, result, fen],
  );

  return (
    <div
      className="rounded-md border border-cyan-400/70 bg-cyan-50/90 dark:border-cyan-500/50 dark:bg-cyan-950/30 px-2.5 py-2 text-[11px]"
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-semibold text-cyan-900 dark:text-cyan-200">
          <span className="relative flex h-2 w-2" aria-hidden="true">
            {status !== "gameover" && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-500 dark:bg-cyan-400 opacity-60" />
            )}
            <span className="relative inline-flex h-2 w-2 rounded-full bg-cyan-600 dark:bg-cyan-400" />
          </span>
          {t("analysis.panelTitle")}
          <span className="font-normal text-cyan-700 dark:text-cyan-400/80">
            · {t("analysis.depth", { depth: AUTO_ANALYSIS_DEPTH })}
          </span>
        </span>
        {status === "ready" && result ? (
          <span className="font-mono font-semibold tabular-nums text-cyan-950 dark:text-cyan-100">
            {formatShortEval(result, fen)}
          </span>
        ) : status === "running" ? (
          <Loader2 className="h-3 w-3 animate-spin text-cyan-700 dark:text-cyan-400" />
        ) : null}
      </div>
      <div className="mt-1 min-h-[3.75rem] font-mono leading-5 whitespace-pre-wrap text-slate-900 dark:text-cyan-50">
        {status === "ready" && content ? (
          onPreviewVariation ? (
            <EngineText
              content={content}
              fens={[fen]}
              linkKey={`auto-analysis-${fen}`}
              activeVariation={activeVariation}
              onPreviewVariation={onPreviewVariation}
            />
          ) : (
            content
          )
        ) : (
          <span className="font-sans text-muted-foreground">
            {status === "running"
              ? t("analysis.running")
              : status === "gameover"
                ? t("analysis.gameOver")
                : t("analysis.waiting")}
          </span>
        )}
      </div>
    </div>
  );
};

const AI_MARKDOWN_WITH_MOVE_LINKS = {
  ...AI_MARKDOWN_COMPONENTS,
  a: MoveLinkOrAnchor,
};

export const AiMarkdown = ({
  content,
  fens,
  linkKey,
  activeVariation,
  onPreviewVariation,
  onHighlightSquare = null,
}) => {
  const canLink =
    typeof onPreviewVariation === "function" &&
    Array.isArray(fens) &&
    fens.length > 0;
  // Filled by the remark plugin on each parse, read by the link buttons.
  const registry = useMemo(() => ({ lines: [], aiLines: [] }), []);
  // {{line:…}} markers → "▶ …" buttons (checked against the positions).
  const rendered = useMemo(
    () => renderLineMarkers(content, canLink ? fens : []),
    [content, canLink, fens],
  );
  registry.aiLines = rendered.lines;
  const plugins = useMemo(
    () => (canLink ? [remarkMoveLinks({ fens, registry })] : []),
    [canLink, fens, registry],
  );
  const contextValue = useMemo(
    () => ({
      registry,
      linkKey,
      activeVariation,
      onPreviewVariation,
      onHighlightSquare,
    }),
    [registry, linkKey, activeVariation, onPreviewVariation, onHighlightSquare],
  );

  return (
    <MoveLinkContext.Provider value={contextValue}>
      <ReactMarkdown
        components={
          canLink ? AI_MARKDOWN_WITH_MOVE_LINKS : AI_MARKDOWN_COMPONENTS
        }
        remarkPlugins={plugins}
        skipHtml
      >
        {/* Hidden board markers ({{arrow:c4-f7}}) are for speech only;
            tables become lists (no GFM tables here, narrow panel). */}
        {tablesToLists(stripBoardMarkers(rendered.text))}
      </ReactMarkdown>
    </MoveLinkContext.Provider>
  );
};

const SEVERITY_STYLES = {
  critical: {
    border: "border-red-400/80 dark:border-red-500/70",
    bg: "bg-red-50/90 dark:bg-red-950/50",
    icon: "text-red-600 dark:text-red-400",
  },
  high: {
    border: "border-orange-400/80 dark:border-orange-500/60",
    bg: "bg-orange-50/90 dark:bg-orange-950/40",
    icon: "text-orange-600 dark:text-orange-400",
  },
  medium: {
    border: "border-amber-400/80 dark:border-yellow-500/50",
    bg: "bg-amber-50/90 dark:bg-yellow-950/30",
    icon: "text-amber-600 dark:text-yellow-400",
  },
  low: {
    border: "border-blue-400/70 dark:border-blue-500/40",
    bg: "bg-blue-50/90 dark:bg-blue-950/30",
    icon: "text-blue-600 dark:text-blue-400",
  },
  info: {
    border: "border-teal-400/70 dark:border-teal-500/50",
    bg: "bg-teal-50/90 dark:bg-teal-950/30",
    icon: "text-teal-600 dark:text-teal-400",
  },
};

const formatCompactTokens = (value) => {
  if (!value) return "0";
  if (value >= 1000) {
    return `${(value / 1000).toFixed(value >= 10_000 ? 0 : 1)}k`;
  }
  return `${value}`;
};

// ── Eval score colour helper ──────────────────────────────────────────────
/**
 *
 */
const evalColor = (wScore) => {
  if (wScore === null) return "text-muted-foreground";
  if (wScore > 1.5) return "text-emerald-700 dark:text-emerald-400";
  if (wScore > 0.3) return "text-green-700 dark:text-green-400";
  if (wScore < -1.5) return "text-red-600 dark:text-red-400";
  if (wScore < -0.3) return "text-orange-700 dark:text-orange-400";
  return "text-muted-foreground";
};
/**
 *
 */
const evalIcon = (wScore) => {
  if (wScore === null) return Minus;
  if (wScore > 0.3) return TrendingUp;
  if (wScore < -0.3) return TrendingDown;
  return Minus;
};

// ── Move chip — renders a single SAN token as a styled pill ──────────────
/**
 *
 */
const MoveChip = ({
  move,
  prefix = "",
  onClick,
  isActive = false,
  ariaLabel,
}) => {
  // Detect special SAN features for mini colouring
  const isCapture = move.includes("x");
  const isCheck = move.includes("+");
  const isMate = move.includes("#");
  const isCastle = move.startsWith("O-O");
  const isPromotion = move.includes("=");

  let cls = "bg-muted/80 text-foreground border-border dark:bg-white/[0.06] dark:text-foreground/80 dark:border-white/10";
  if (isMate) cls = "bg-red-100 text-red-800 border-red-300 dark:bg-red-500/20 dark:text-red-300 dark:border-red-500/30";
  else if (isCheck) {
    cls = "bg-amber-100 text-amber-800 border-amber-300 dark:bg-yellow-500/15 dark:text-yellow-300 dark:border-yellow-500/25";
  } else if (isCapture) {
    cls = "bg-orange-100 text-orange-800 border-orange-300 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/25";
  } else if (isCastle) cls = "bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/25";
  else if (isPromotion) {
    cls = "bg-purple-100 text-purple-800 border-purple-300 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/25";
  }

  const content = (
    <>
      {/* Real move number, lichess style: "11." for White, "11..." for Black */}
      {prefix && (
        <span className="text-[9px] text-muted-foreground mr-0.5">
          {prefix.trim()}
        </span>
      )}
      {move}
    </>
  );
  const base = `inline-flex items-center gap-0.5 text-[11px] font-mono font-medium px-1.5 py-0.5 rounded border ${cls}`;

  if (!onClick) return <span className={base}>{content}</span>;

  // Clickable chip: shows this point of the line on the board (preview only)
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={isActive}
      aria-label={ariaLabel}
      title={ariaLabel}
      className={`${base} cursor-pointer transition-all hover:bg-accent dark:hover:brightness-125 hover:border-foreground/30 dark:hover:border-white/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/70 ${
        isActive
          ? "ring-2 ring-cyan-600 dark:ring-cyan-400 border-cyan-500 dark:border-cyan-300/80 dark:brightness-125"
          : ""
      }`}
    >
      {content}
    </button>
  );
};

// ── Move line — sequence of SAN chips ────────────────────────────────────
/**
 *
 */
// `prefixes[i]` is the real move number of moves[i] ("12. ", "11... " or
// "" — see lib/move-notation); `stepOffset` = steps before this chip row.
const MoveLine = ({
  moves,
  prefixes = [],
  stepOffset = 0,
  onSelect,
  activeIndex = -1,
  getAriaLabel,
}) => {
  if (!moves || moves.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1 items-center">
      {moves.map((m, index) => (
        <MoveChip
          key={index}
          move={m}
          prefix={prefixes[index] || ""}
          onClick={onSelect ? () => onSelect(index) : undefined}
          isActive={index === activeIndex}
          ariaLabel={getAriaLabel?.(m, stepOffset + index + 1)}
        />
      ))}
    </div>
  );
};

// ── My-Move Analysis Card ─────────────────────────────────────────────────
/**
 *
 */
const MyMoveCard = ({
  card,
  onExplainMove,
  activeVariation,
  onPreviewVariation,
}) => {
  const { lang, t } = useI18n();
  const qs = QUALITY_STYLES[card.quality] || QUALITY_STYLES.Good;
  const hasSuggestion = card.suggestion && card.suggestion.bestMove;
  const isErrorMove =
    card.quality === "Blunder" ||
    card.quality === "Mistake" ||
    card.quality === "Inaccuracy";
  const hasPunishment =
    isErrorMove &&
    Array.isArray(card.punishmentLine) &&
    card.punishmentLine.length > 0;

  // ── Clickable lines → variation preview on the board ──
  // "Better was" starts before the player's move (preFen), the opponent's
  // punishment line starts after it (postFen).
  const cardKey = `${card.preFen}|${card.moveSan}`;
  const punishmentMoves = hasPunishment ? card.punishmentLine.slice(0, 4) : [];
  const bestMoves = hasSuggestion
    ? [card.suggestion.bestMove, ...(card.suggestion.line || []).slice(0, 4)]
    : [];
  const canPreview = typeof onPreviewVariation === "function";
  const previewLine = (kind, startFen, moves) =>
    canPreview && startFen && moves.length > 0
      ? (index) =>
          onPreviewVariation({
            cardKey,
            kind,
            startFen,
            moves,
            step: index + 1,
          })
      : undefined;
  const activeStep = (kind) =>
    activeVariation?.cardKey === cardKey && activeVariation?.kind === kind
      ? activeVariation.step
      : 0;
  const chipLabel = (move, n) => t("preview.showMove", { move, n });
  // Real move numbers: the punishment line starts after the player's move,
  // the better line from the position before it.
  const punishmentPrefixes = numberMoves(card.postFen, punishmentMoves).map(
    (m) => m.prefix,
  );
  const bestPrefixes = numberMoves(card.preFen, bestMoves).map((m) => m.prefix);
  const selectPunishment = previewLine(
    "punishment",
    card.postFen,
    punishmentMoves,
  );
  const selectBest = previewLine("best", card.preFen, bestMoves);
  const bestActiveStep = activeStep("best");

  return (
    <div
      className={`rounded-xl border ${qs.border} ${qs.bg} p-3 text-sm space-y-2 w-full`}
    >
      {/* Header row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-base">{card.qualityEmoji}</span>
          <span
            className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${qs.badge}`}
          >
            {translateQuality(card.quality, lang)}
          </span>
          <MoveChip
            move={card.moveSan}
            prefix={moveNumberPrefix(card.preFen)}
          />
        </div>
        {card.evalAfter && (
          <span
            className={`text-xs font-mono tabular-nums ${evalColor(card.evalAfterRaw ?? null)}`}
          >
            {card.evalAfter}
          </span>
        )}
      </div>

      {/* Varied message */}
      <p className="text-xs text-foreground/80 leading-relaxed">
        {card.message}
      </p>

      {/* cp lost hint */}
      {card.cpLost !== null && card.cpLost > 20 && (
        <p className="text-[11px] text-muted-foreground">
          {t("card.cpLost", { cp: card.cpLost })}
        </p>
      )}

      {/* Opponent punishment line */}
      {hasPunishment && (
        <div className="pt-1.5 border-t border-border dark:border-white/10 space-y-1">
          <span className="text-[11px] font-semibold text-red-700 dark:text-red-300">
            {t("card.punishment")}
          </span>
          <MoveLine
            moves={punishmentMoves}
            prefixes={punishmentPrefixes}
            onSelect={selectPunishment}
            activeIndex={activeStep("punishment") - 1}
            getAriaLabel={selectPunishment ? chipLabel : undefined}
          />
        </div>
      )}

      {/* Alternative suggestion */}
      {hasSuggestion && (
        <div className="mt-1 pt-2 border-t border-border dark:border-white/10 space-y-1.5">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-3 w-3 text-cyan-700 dark:text-cyan-400 shrink-0" />
            <span className="text-[11px] font-semibold text-cyan-800 dark:text-cyan-300">
              {t("card.betterWas")}
            </span>
            <MoveChip
              move={card.suggestion.bestMove}
              prefix={bestPrefixes[0]}
              onClick={selectBest ? () => selectBest(0) : undefined}
              isActive={bestActiveStep === 1}
              ariaLabel={
                selectBest ? chipLabel(card.suggestion.bestMove, 1) : undefined
              }
            />
          </div>
          {card.suggestion.line.length > 0 && (
            <div className="pl-5">
              <MoveLine
                moves={bestMoves.slice(1)}
                prefixes={bestPrefixes.slice(1)}
                stepOffset={1}
                onSelect={
                  selectBest ? (index) => selectBest(index + 1) : undefined
                }
                activeIndex={bestActiveStep - 2}
                getAriaLabel={selectBest ? chipLabel : undefined}
              />
            </div>
          )}
          <p className="text-[11px] text-muted-foreground/70 pl-5 italic">
            {card.suggestion.eloContext}
          </p>
        </div>
      )}

      {/* Ask AI to explain move & speak */}
      {onExplainMove && (
        <div className="pt-1.5 border-t border-border dark:border-white/10">
          <button
            type="button"
            onClick={() => onExplainMove(card)}
            className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-lg bg-linear-to-r from-amber-100/90 to-cyan-100/80 border border-amber-400/70 hover:border-amber-500 hover:from-amber-200/80 hover:to-cyan-200/70 dark:from-amber-500/15 dark:to-cyan-500/15 dark:border-amber-500/30 dark:hover:border-amber-400/60 dark:hover:from-amber-500/25 dark:hover:to-cyan-500/25 transition-all text-left group"
          >
            <BrainCircuit className="h-3.5 w-3.5 text-amber-700 dark:text-amber-300 shrink-0" />
            <span className="text-[11px] font-semibold text-amber-950 group-hover:text-amber-950 dark:text-amber-200 dark:group-hover:text-amber-100">
              {isErrorMove ? t("card.explainError") : t("card.explainMove")}
            </span>
            <Volume2 className="h-3 w-3 text-cyan-700 dark:text-cyan-300 ml-auto shrink-0" />
          </button>
        </div>
      )}
    </div>
  );
};

// ── Best Move Card ────────────────────────────────────────────────────────
const BestMoveCard = ({
  card,
  linkKey,
  activeVariation,
  onPreviewVariation,
}) => {
  const { t } = useI18n();
  const lineMoves = card.line.slice(0, 5);
  const linePrefixes = numberMoves(card.fen, lineMoves).map((m) => m.prefix);
  // Cards built before `fen` was stored stay plain text.
  const canPreview =
    typeof onPreviewVariation === "function" && Boolean(card.fen);
  const cardKey = `${linkKey}#best-move`;
  const eColor = evalColor(card.wScore);

  return (
    <div className="rounded-xl border border-cyan-400/70 bg-cyan-50/90 dark:border-cyan-600/50 dark:bg-cyan-950/40 p-3 text-sm space-y-2.5 w-full">
      {/* Header */}
      <div className="flex items-center gap-2">
        <Lightbulb className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400 shrink-0" />
        <span className="text-xs font-semibold text-cyan-900 dark:text-cyan-300">
          {t("card.bestMoveTitle")}
        </span>
      </div>

      {/* Big move display */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-lg font-bold font-mono text-foreground">
            {card.fen && (
              <span className="text-sm font-medium text-muted-foreground mr-1">
                {moveNumberPrefix(card.fen).trim()}
              </span>
            )}
            {card.moveSan}
          </span>
          {card.tacticalTag && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-muted/80 text-muted-foreground border border-border dark:bg-white/[0.07] dark:border-white/10">
              {card.tacticalTag}
            </span>
          )}
        </div>
        <div
          className={`flex items-center gap-1 text-xs font-mono tabular-nums ${eColor}`}
        >
          {createElement(evalIcon(card.wScore), {
            className: "h-3 w-3 shrink-0",
          })}
          <span>{card.evalStr}</span>
        </div>
      </div>

      {/* Continuation line */}
      {card.line.length > 1 && (
        <div className="space-y-1 pt-1 border-t border-border dark:border-white/10">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide">
            {t("card.bestContinuation")}
          </p>
          <MoveLine
            moves={lineMoves}
            prefixes={linePrefixes}
            onSelect={
              canPreview
                ? (index) =>
                    onPreviewVariation({
                      cardKey,
                      kind: "engine",
                      startFen: card.fen,
                      moves: lineMoves,
                      step: index + 1,
                    })
                : undefined
            }
            activeIndex={
              activeVariation?.cardKey === cardKey
                ? activeVariation.step - 1
                : -1
            }
            getAriaLabel={
              canPreview
                ? (move, n) => t("preview.showMove", { move, n })
                : undefined
            }
          />
        </div>
      )}
    </div>
  );
};

// ── Hint Card ─────────────────────────────────────────────────────────────
const PIECE_ICONS = {
  p: "♟",
  n: "♞",
  b: "♝",
  r: "♜",
  q: "♛",
  k: "♚",
};

/**
 *
 */
const HintCard = ({ card }) => {
  const { t } = useI18n();
  const eColor = evalColor(card.wScore);

  return (
    <div className="rounded-xl border border-violet-400/70 bg-violet-50/90 dark:border-violet-600/50 dark:bg-violet-950/40 p-3 text-sm space-y-2.5 w-full">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Crosshair className="h-3.5 w-3.5 text-violet-700 dark:text-violet-400 shrink-0" />
          <span className="text-xs font-semibold text-violet-900 dark:text-violet-300">
            {t("card.hintTitle")}
          </span>
        </div>
        {card.evalStr && (
          <div
            className={`flex items-center gap-1 text-xs font-mono tabular-nums ${eColor}`}
          >
            {createElement(evalIcon(card.wScore), {
              className: "h-3 w-3 shrink-0",
            })}
            <span>{card.evalStr}</span>
          </div>
        )}
      </div>

      {/* General motivating message */}
      <p className="text-xs text-foreground/90 leading-relaxed">
        {card.generalMsg}
      </p>

      {/* Piece-specific hint */}
      {card.pieceName && (
        <div className="flex items-start gap-2 pt-1 border-t border-border dark:border-white/10">
          <span className="text-base leading-none mt-0.5">
            {PIECE_ICONS[card.pieceType] || "♟"}
          </span>
          <div className="space-y-0.5">
            <p className="text-[11px] font-medium text-foreground/85">
              {t("card.thinkAboutPiece")}{" "}
              <span className="text-violet-800 dark:text-violet-300 font-semibold">{card.pieceName}</span>
              {card.fromSquare
                ? ` ${t("card.onSquare", { sq: card.fromSquare })}`
                : ""}
              .
            </p>
            {card.pieceContext && (
              <p className="text-[11px] text-muted-foreground italic">
                {card.pieceContext}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ── Threat Card ───────────────────────────────────────────────────────────
// Squares in a threat description ("пешка на d4") become buttons that show
// the threat on the board.
// Squares ("d4") and piece words ("ладья", "queen") in a threat text become
// buttons that show the threat on the board; the clicked piece's square is
// outlined. `mentions` ({ word, square }[]) come from buildThreatCard.
const SQUARE_IN_TEXT = /(?<![\p{L}\p{N}])([a-h][1-8])(?![\p{L}\p{N}])/gu;
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const BOARD_LINK_CLASS =
  "inline rounded px-0.5 -mx-0.5 font-semibold text-cyan-700 underline decoration-dotted decoration-cyan-600/70 underline-offset-2 cursor-pointer transition-colors hover:bg-cyan-500/15 hover:text-cyan-950 dark:text-cyan-300 dark:decoration-cyan-400/70 dark:hover:text-cyan-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/70";

// A piece word matches its inflected forms too: "король" → "королём",
// "ладья" → "ладьёй", "пешка" → "пешку", "queen" → "queens".
const pieceWordStem = (word) =>
  /[а-яё]/i.test(word) && /[аяьйоеёуюиы]$/i.test(word)
    ? word.slice(0, -1)
    : word;

const BoardLinkedText = ({ text, mentions = [], onShow, label }) => {
  if (!onShow || typeof text !== "string") return text;
  const stems = [
    ...new Set(
      (mentions || [])
        .map((m) => pieceWordStem(String(m?.word || "").toLowerCase()))
        .filter(Boolean),
    ),
  ];
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}])(?:([a-h][1-8])${
      stems.length
        ? `|((?:${stems.map(escapeRegExp).join("|")})\\p{L}{0,3})`
        : ""
    })(?![\\p{L}\\p{N}])`,
    "giu",
  );
  // The n-th occurrence of a piece maps to the n-th mention of that piece.
  const used = new Map();
  const squareOfWord = (found) => {
    const stem = stems.find((candidate) =>
      found.toLowerCase().startsWith(candidate),
    );
    const list = mentions.filter(
      (m) => pieceWordStem(String(m?.word || "").toLowerCase()) === stem,
    );
    const index = used.get(stem) ?? 0;
    used.set(stem, index + 1);
    return (list[index] ?? list.at(-1))?.square ?? null;
  };
  const pieces = [];
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > cursor) pieces.push(text.slice(cursor, match.index));
    const focus = match[1] ?? squareOfWord(match[2]);
    pieces.push(
      <button
        key={match.index}
        type="button"
        onClick={() => onShow(focus)}
        aria-label={`${label}: ${match[0]}${match[1] ? "" : ` (${focus})`}`}
        title={`${label}: ${match[0]}${match[1] ? "" : ` (${focus})`}`}
        className={`${BOARD_LINK_CLASS} ${match[1] ? "font-mono" : ""}`}
      >
        {match[0]}
      </button>,
    );
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) pieces.push(text.slice(cursor));
  return pieces;
};

const ThreatCard = ({
  card,
  onAskAI,
  onLearnWithAI,
  linkKey,
  activeVariation,
  onPreviewVariation,
}) => {
  const { t } = useI18n();
  const primary = card.primaryThreat;
  const ss = SEVERITY_STYLES[primary.severity] || SEVERITY_STYLES.medium;
  const isOpeningOnly = primary.id === "opening";

  // Show a threat on the board: the opponent's move (from the position
  // before it) plus the threat's arrows. Older cards without positions stay
  // plain text.
  const canShow =
    typeof onPreviewVariation === "function" &&
    Boolean(card.preFen || card.fen);
  const threatKey = (threat) => `${linkKey}#${threat.id}`;
  const showThreat = (threat, focusSquare = null) =>
    onPreviewVariation({
      cardKey: threatKey(threat),
      kind: "threat",
      ...(card.preFen
        ? { startFen: card.preFen, moves: [card.opponentMoveSan], step: 1 }
        : { startFen: card.fen, moves: [], step: 0 }),
      overlayArrows: threat.arrows || [],
      overlaySquares: focusSquare ? [focusSquare] : [],
    });
  const isShown = (threat) => activeVariation?.cardKey === threatKey(threat);
  const showLabel = t("card.showThreat");

  return (
    <div
      className={`rounded-xl border ${ss.border} ${ss.bg} p-3 text-sm space-y-2 w-full`}
    >
      {/* Header */}
      <div className="flex items-center gap-2">
        {isOpeningOnly ? (
          <BookOpen className={`h-4 w-4 shrink-0 ${ss.icon}`} />
        ) : (
          <AlertTriangle className={`h-4 w-4 shrink-0 ${ss.icon}`} />
        )}
        <span className="text-xs font-semibold text-foreground/90">
          <BoardLinkedText
            text={primary.name}
            mentions={primary.mentions}
            onShow={canShow ? (square) => showThreat(primary, square) : null}
            label={showLabel}
          />
        </span>
        <div className="ml-auto">
          <MoveChip
            move={card.opponentMoveSan}
            prefix={card.preFen ? moveNumberPrefix(card.preFen) : ""}
            onClick={canShow ? () => showThreat(primary) : undefined}
            isActive={canShow && isShown(primary)}
            ariaLabel={canShow ? showLabel : undefined}
          />
        </div>
      </div>

      {/* Description */}
      <p className="text-xs text-foreground/80 leading-relaxed">
        <BoardLinkedText
          text={primary.description}
          mentions={primary.mentions}
          onShow={canShow ? (square) => showThreat(primary, square) : null}
          label={showLabel}
        />
      </p>

      {/* Known opening / tactical pattern badge */}
      {card.knownPattern && !isOpeningOnly && (
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-teal-500/10 border border-teal-500/20">
          <BookOpen className="h-3 w-3 text-teal-400 shrink-0" />
          <span className="text-[11px] text-teal-300 font-medium">
            {card.knownPattern.type === "opening"
              ? t("card.openingTheory", { name: card.knownPattern.name })
              : card.knownPattern.name}
          </span>
          {card.knownPattern.eco && (
            <span className="text-[10px] text-teal-400/60 font-mono ml-auto">
              {card.knownPattern.eco}
            </span>
          )}
        </div>
      )}

      {/* Study the opening in a new tab (tutorials, own autosave-free tab) */}
      {card.knownPattern?.type === "opening" && (
        <a
          href={buildOpeningStudyUrl({
            name: card.knownPattern.name,
            eco: card.knownPattern.eco,
          })}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 text-[11px] text-teal-300 hover:text-teal-200 underline-offset-2 hover:underline transition-colors pl-0.5"
        >
          <ExternalLink className="h-3 w-3 shrink-0" />
          {t("card.studyOpeningNewTab", { name: card.knownPattern.name })}
        </a>
      )}

      {/* Opening idea one-liner */}
      {card.knownPattern?.idea && !isOpeningOnly && (
        <p className="text-[11px] text-muted-foreground/70 italic pl-1">
          {card.knownPattern.idea}
        </p>
      )}

      {/* Additional threats */}
      {card.allThreats.length > 1 && (
        <div className="pt-1 space-y-1">
          {card.allThreats.slice(1).map((threat, index) => (
            <div key={index} className="flex items-start gap-1.5">
              <span className="text-xs">{threat.icon}</span>
              <p className="text-[11px] text-muted-foreground">
                {threat.name}:{" "}
                <BoardLinkedText
                  text={threat.description}
                  mentions={threat.mentions}
                  onShow={
                    canShow ? (square) => showThreat(threat, square) : null
                  }
                  label={showLabel}
                />
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Action buttons */}
      {(card.hasLearnButton || card.hasAiButton) && (
        <div className="pt-1.5 border-t border-white/10 flex flex-col gap-1.5">
          {card.hasLearnButton && (
            <button
              onClick={() => onLearnWithAI?.(card)}
              className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-lg bg-linear-to-r from-teal-500/20 to-cyan-500/15 border border-teal-500/30 hover:border-teal-400/50 hover:from-teal-500/30 hover:to-cyan-500/25 transition-all text-left group"
            >
              <Sparkles className="h-3.5 w-3.5 text-teal-400 shrink-0 group-hover:text-teal-300" />
              <div className="flex flex-col min-w-0">
                <span className="text-[11px] font-semibold text-teal-300 group-hover:text-teal-200 leading-tight">
                  {t("card.learnWithAi")}
                </span>
                <span className="text-[10px] text-teal-400/60 leading-tight">
                  {card.knownPattern?.type === "opening"
                    ? t("card.understandOpening", {
                        name: card.knownPattern.name,
                      })
                    : t("card.understandPattern")}
                </span>
              </div>
              <ChevronRight className="h-3 w-3 text-teal-400/60 ml-auto shrink-0 group-hover:text-teal-300" />
            </button>
          )}

          {canShow && !isOpeningOnly && (
            <button
              type="button"
              onClick={() => showThreat(primary)}
              aria-pressed={isShown(primary)}
              className="flex items-center gap-1.5 text-[11px] text-cyan-400 hover:text-cyan-300 transition-colors pl-0.5"
            >
              <Eye className="h-3 w-3" />
              {showLabel}
            </button>
          )}

          {card.hasAiButton && (
            <button
              onClick={() => onAskAI?.(card)}
              className="flex items-center gap-1.5 text-[11px] text-cyan-400 hover:text-cyan-300 transition-colors pl-0.5"
            >
              <BrainCircuit className="h-3 w-3" />
              {t("card.askThreat")}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

// ── GM Thought Card — "Think Like a GM" feature ───────────────────────────
const VERDICT_STYLES = {
  best: "bg-emerald-500/15 text-emerald-300 border-emerald-500/25",
  good: "bg-blue-500/15 text-blue-300 border-blue-500/25",
  risky: "bg-orange-500/15 text-orange-300 border-orange-500/25",
  neutral: "bg-white/[0.06] text-foreground/70 border-white/10",
};

/**
 *
 */
const GMStepSection = ({
  stepNumber,
  title,
  icon: Icon,
  iconCls,
  children,
  defaultOpen = false,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-lg border border-white/10 overflow-hidden">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 w-full px-3 py-2 bg-white/3 hover:bg-white/6 transition-colors text-left"
      >
        <span className="flex items-center justify-center w-5 h-5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold shrink-0">
          {stepNumber}
        </span>
        {Icon && <Icon className={`h-3.5 w-3.5 shrink-0 ${iconCls}`} />}
        <span className="text-xs font-semibold text-foreground/90 flex-1">
          {title}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-muted-foreground/60 transition-transform shrink-0 ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div className="px-3 py-2.5 space-y-1.5 border-t border-white/6">
          {children}
        </div>
      )}
    </div>
  );
};

/**
 *
 */
const GMThoughtCard = ({ card }) => {
  if (!card || typeof card !== "object") return null;

  const {
    positionLabel,
    step1,
    step2,
    step3,
    step4,
    bestMove,
    bestMoveReason,
  } = card;

  return (
    <div className="rounded-xl border border-amber-600/40 bg-amber-950/20 p-3 text-sm space-y-3 w-full">
      {/* Header */}
      <div className="flex items-center gap-2">
        <div className="flex items-center justify-center w-7 h-7 rounded-full bg-amber-500/20 shrink-0">
          <Crown className="h-3.5 w-3.5 text-amber-400" />
        </div>
        <div>
          <p className="text-xs font-bold text-amber-300">GM Thought Process</p>
          {positionLabel && (
            <p className="text-[10px] text-amber-400/60 leading-tight">
              {positionLabel}
            </p>
          )}
        </div>
      </div>

      {/* Steps */}
      <div className="space-y-2">
        {/* Step 1: What's happening */}
        {step1 && (
          <GMStepSection
            stepNumber={1}
            title={step1.title || "What's Happening?"}
            icon={Search}
            iconCls="text-cyan-400"
            defaultOpen
          >
            {(step1.points || []).map((point, index) => (
              <div key={index} className="flex items-start gap-1.5">
                <span className="text-amber-400/70 text-[10px] mt-0.5 shrink-0">
                  →
                </span>
                <p className="text-[11px] text-foreground/80 leading-relaxed">
                  {point}
                </p>
              </div>
            ))}
          </GMStepSection>
        )}

        {/* Step 2: Candidate Moves */}
        {step2 && (
          <GMStepSection
            stepNumber={2}
            title={step2.title || "Candidate Moves"}
            icon={Lightbulb}
            iconCls="text-yellow-400"
            defaultOpen
          >
            {(step2.moves || []).map((m, index) => {
              const vStyle =
                VERDICT_STYLES[m.verdict] || VERDICT_STYLES.neutral;
              return (
                <div key={index} className="flex items-start gap-2">
                  <span
                    className={`inline-flex items-center text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border shrink-0 mt-0.5 ${vStyle}`}
                  >
                    {m.move}
                  </span>
                  <p className="text-[11px] text-foreground/75 leading-relaxed">
                    {m.idea}
                  </p>
                </div>
              );
            })}
          </GMStepSection>
        )}

        {/* Step 3: Calculation */}
        {step3 && (
          <GMStepSection
            stepNumber={3}
            title={step3.title || "Calculation"}
            icon={BrainCircuit}
            iconCls="text-violet-400"
          >
            {(step3.lines || []).map((line, index) => (
              <div key={index} className="space-y-0.5">
                <div className="flex items-center gap-1 flex-wrap">
                  {(line.sequence || []).map((mv, index) => (
                    <span
                      key={index}
                      className="text-[10px] font-mono px-1 py-0.5 rounded bg-white/6 border border-white/10 text-foreground/80"
                    >
                      {mv}
                    </span>
                  ))}
                  {line.eval && (
                    <span className="text-[10px] font-mono text-emerald-400/80 ml-1">
                      [{line.eval}]
                    </span>
                  )}
                </div>
                {line.verdict && (
                  <p className="text-[10px] text-muted-foreground/60 italic pl-1">
                    {line.verdict}
                  </p>
                )}
              </div>
            ))}
          </GMStepSection>
        )}

        {/* Step 4: Plan */}
        {step4 && (
          <GMStepSection
            stepNumber={4}
            title={step4.title || "The Plan"}
            icon={TrendingUp}
            iconCls="text-emerald-400"
          >
            {(step4.immediate || []).map((p, index) => (
              <div key={index} className="flex items-start gap-1.5">
                <span className="text-emerald-400/70 text-[10px] mt-0.5 shrink-0">
                  →
                </span>
                <p className="text-[11px] text-foreground/80 leading-relaxed">
                  {p}
                </p>
              </div>
            ))}
            {step4.longTerm?.length > 0 && (
              <div className="pt-1 border-t border-white/6 mt-1">
                <p className="text-[10px] text-muted-foreground/50 uppercase tracking-wide mb-1">
                  Long-term
                </p>
                {step4.longTerm.map((p, index) => (
                  <div key={index} className="flex items-start gap-1.5">
                    <span className="text-blue-400/70 text-[10px] mt-0.5 shrink-0">
                      →
                    </span>
                    <p className="text-[11px] text-foreground/70 leading-relaxed">
                      {p}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </GMStepSection>
        )}
      </div>

      {/* Best Move */}
      {bestMove && (
        <div className="pt-2 border-t border-amber-500/20 flex items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          <span className="text-xs font-semibold text-amber-300">
            Best Move:
          </span>
          <span className="font-mono font-bold text-base text-foreground">
            {bestMove}
          </span>
          {bestMoveReason && (
            <p className="text-[11px] text-muted-foreground/70 leading-snug ml-auto text-right max-w-[55%]">
              {bestMoveReason}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

// ── Glossary Dialog ───────────────────────────────────────────────────────
const GLOSSARY_SECTIONS = [
  {
    title: "Move Quality",
    items: [
      {
        symbol: "!!",
        label: "Brilliant",
        desc: "A rare, strong tactical strike or piece sacrifice confirmed as top-engine play.",
      },
      {
        symbol: "★",
        label: "Best",
        desc: "The engine's top choice — exact, optimal continuation.",
      },
      {
        symbol: "!",
        label: "Excellent",
        desc: "Only a tiny fraction off the best. Very strong, near-perfect play.",
      },
      {
        symbol: "✓",
        label: "Good",
        desc: "A solid, correct move. Nothing wrong here — you're playing well.",
      },
      {
        symbol: "?!",
        label: "Inaccuracy",
        desc: "A small imprecision. A slightly better move existed, but the position is still playable.",
      },
      {
        symbol: "?",
        label: "Mistake",
        desc: "A significant error. The position noticeably worsened — worth reviewing.",
      },
      {
        symbol: "??",
        label: "Blunder",
        desc: "A serious error. Often loses material or the game. Study these moments most.",
      },
    ],
  },
  {
    title: "Evaluation & Centipawns",
    items: [
      {
        symbol: "+",
        label: "Positive score",
        desc: "White has an advantage. E.g. +1.50 means White is up roughly 1.5 pawns in value.",
      },
      {
        symbol: "−",
        label: "Negative score",
        desc: "Black has an advantage. E.g. −0.88 means Black is better by about a pawn.",
      },
      {
        symbol: "0.00",
        label: "Equal",
        desc: "The position is balanced — neither side has a notable edge.",
      },
      {
        symbol: "cp",
        label: "Centipawns",
        desc: "100 cp = 1 pawn. Used to measure how much weaker your move was vs the engine's best.",
      },
      {
        symbol: "M#",
        label: "Mate in N",
        desc: "Forced checkmate in N moves. M1 = checkmate next move.",
      },
    ],
  },
  {
    title: "Chess Notation",
    items: [
      {
        symbol: "e4",
        label: "Pawn move",
        desc: "Lowercase letters are pawn moves. 'e4' means pawn moves to the e4 square.",
      },
      {
        symbol: "Nf3",
        label: "Piece move",
        desc: "Capital letter = piece type (N=Knight, B=Bishop, R=Rook, Q=Queen, K=King). 'Nf3' = Knight to f3.",
      },
      {
        symbol: "x",
        label: "Capture",
        desc: "'exf3' means the pawn on e captures the piece on f3. 'Nxe5' = Knight captures on e5.",
      },
      {
        symbol: "+",
        label: "Check",
        desc: "The king is under attack. E.g. 'Bb5+' = Bishop to b5, giving check.",
      },
      {
        symbol: "#",
        label: "Checkmate",
        desc: "The game is over — the king cannot escape. E.g. 'Qh7#'.",
      },
      {
        symbol: "O-O",
        label: "Kingside castle",
        desc: "King moves two squares right and rook jumps over. Short castling.",
      },
      {
        symbol: "O-O-O",
        label: "Queenside castle",
        desc: "King moves two squares left. Long castling.",
      },
      {
        symbol: "=Q",
        label: "Promotion",
        desc: "A pawn reaches the last rank and becomes a new piece. '=Q' means promoted to Queen.",
      },
    ],
  },
  {
    title: "Analysis Terms",
    items: [
      {
        symbol: "PV",
        label: "Principal Variation",
        desc: "The engine's predicted best sequence of moves for both sides from the current position.",
      },
      {
        symbol: "Best line",
        label: "Continuation",
        desc: "The sequence of moves the engine recommends. Studying this line teaches strong patterns.",
      },
      {
        symbol: "Fork",
        label: "Tactical threat",
        desc: "One piece attacks two or more enemy pieces simultaneously, winning material.",
      },
      {
        symbol: "Pin",
        label: "Tactical threat",
        desc: "A piece cannot move safely because a more valuable piece sits behind it on the same line.",
      },
      {
        symbol: "Hanging",
        label: "Tactical vulnerability",
        desc: "An undefended piece that can be captured for free.",
      },
      {
        symbol: "Tempo",
        label: "Initiative",
        desc: "A move that gains time by forcing your opponent to react. 'Losing a tempo' = wasting a move.",
      },
    ],
  },
];

/**
 *
 */
const GLOSSARY_SECTIONS_RU = [
  {
    title: "Оценка качества хода",
    items: [
      {
        symbol: "!!",
        label: "Блестяще",
        desc: "Редкий сильный тактический удар, жертва фигуры или форсированный мат.",
      },
      {
        symbol: "★",
        label: "Лучший",
        desc: "Точный выбор движка — сильнейший ход в позиции.",
      },
      {
        symbol: "!",
        label: "Отлично",
        desc: "Очень сильный ход, почти без потери оценки.",
      },
      { symbol: "✓", label: "Хорошо", desc: "Надёжный, правильный ход." },
      {
        symbol: "?!",
        label: "Неточность",
        desc: "Небольшая помарка — был более точный вариант.",
      },
      {
        symbol: "?",
        label: "Ошибка",
        desc: "Заметное ухудшение позиции, стоит разобрать.",
      },
      {
        symbol: "??",
        label: "Зевок",
        desc: "Грубая ошибка: потеря фигуры, тактики или партии.",
      },
    ],
  },
  {
    title: "Оценка и сантипешки",
    items: [
      {
        symbol: "+",
        label: "Плюс",
        desc: "Перевес у белых. Например, +1.50 ≈ преимущество в полторы пешки.",
      },
      {
        symbol: "−",
        label: "Минус",
        desc: "Перевес у чёрных. Например, −0.88 ≈ перевес чёрных почти в пешку.",
      },
      { symbol: "0.00", label: "Равенство", desc: "Позиция примерно равна." },
      {
        symbol: "cp",
        label: "Сантипешки",
        desc: "100 cp = 1 пешка. Показывает потерю оценки относительно лучшего хода.",
      },
      {
        symbol: "M#",
        label: "Мат в N",
        desc: "Форсированный мат в N ходов. M1 — мат в 1 ход.",
      },
    ],
  },
  {
    title: "Шахматная нотация",
    items: [
      {
        symbol: "e4",
        label: "Ход пешкой",
        desc: "Строчная буква — ход пешкой на указанное поле.",
      },
      {
        symbol: "Nf3",
        label: "Ход фигурой",
        desc: "N=Конь, B=Слон, R=Ладья, Q=Ферзь, K=Король.",
      },
      { symbol: "x", label: "Взятие", desc: "Bxe5 — слон бьёт на e5." },
      { symbol: "+", label: "Шах", desc: "Нападение на короля." },
      { symbol: "#", label: "Мат", desc: "Конец партии — королю некуда уйти." },
      {
        symbol: "O-O",
        label: "Короткая рокировка",
        desc: "Рокировка на королевский фланг.",
      },
      {
        symbol: "O-O-O",
        label: "Длинная рокировка",
        desc: "Рокировка на ферзевый фланг.",
      },
      {
        symbol: "=Q",
        label: "Превращение",
        desc: "Пешка дошла до последней горизонтали и стала ферзём.",
      },
    ],
  },
  {
    title: "Тактика и термины",
    items: [
      {
        symbol: "PV",
        label: "Главная линия",
        desc: "Лучшая последовательность ходов за обе стороны по оценке движка.",
      },
      {
        symbol: "Вилка",
        label: "Двойной удар",
        desc: "Одна фигура атакует сразу две цели соперника.",
      },
      {
        symbol: "Связка",
        label: "Ограничение фигуры",
        desc: "Фигура не может уйти, не подставив более ценную фигуру или короля.",
      },
      {
        symbol: "Темп",
        label: "Инициатива",
        desc: "Ход, который выигрывает время, вынуждая соперника отвечать.",
      },
    ],
  },
];

const GlossaryDialog = ({ open, onClose }) => {
  const { isRu, t } = useI18n();
  if (!open) return null;
  const sections = isRu ? GLOSSARY_SECTIONS_RU : GLOSSARY_SECTIONS;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-lg max-h-[85vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold">{t("chat.glossaryTitle")}</h2>
          </div>
          <button
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="overflow-y-auto flex-1 px-5 py-4 space-y-6">
          {sections.map((section) => (
            <div key={section.title}>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
                {section.title}
              </h3>
              <div className="space-y-2">
                {section.items.map((item) => (
                  <div key={item.label} className="flex items-start gap-3">
                    <span className="shrink-0 w-10 text-center text-xs font-mono font-bold text-primary/80 bg-primary/10 border border-primary/20 rounded px-1 py-0.5 leading-tight mt-0.5">
                      {item.symbol}
                    </span>
                    <div>
                      <span className="text-xs font-medium text-foreground/90">
                        {item.label}
                      </span>
                      <span className="text-xs text-muted-foreground ml-2">
                        {item.desc}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

// ── Message bubble ────────────────────────────────────────────────────────
/**
 *
 */
const MessageBubble = ({
  msg,
  msgKey,
  onAskAI,
  onLearnWithAI,
  onExplainMove,
  speakingId,
  loadingId,
  onSpeak,
  activeVariation,
  onPreviewVariation,
  onHighlightSquare,
  boardFens,
}) => {
  const { t, lang } = useI18n();
  // Special structured cards
  if (msg.type === "my-move-analysis" && typeof msg.content === "object") {
    return (
      <div className="flex gap-2.5 justify-start">
        <div className="shrink-0 h-7 w-7 rounded-full flex items-center justify-center bg-cyan-500/15">
          <Cpu className="h-3.5 w-3.5 text-cyan-400" />
        </div>
        <div className="flex-1 min-w-0">
          <MyMoveCard
            card={msg.content}
            onExplainMove={onExplainMove}
            activeVariation={activeVariation}
            onPreviewVariation={onPreviewVariation}
          />
        </div>
      </div>
    );
  }

  if (msg.type === "best-move-card" && typeof msg.content === "object") {
    return (
      <div className="flex gap-2.5 justify-start">
        <div className="shrink-0 h-7 w-7 rounded-full flex items-center justify-center bg-cyan-500/15">
          <Cpu className="h-3.5 w-3.5 text-cyan-400" />
        </div>
        <div className="flex-1 min-w-0">
          <BestMoveCard
            card={msg.content}
            linkKey={msg.id || msgKey}
            activeVariation={activeVariation}
            onPreviewVariation={onPreviewVariation}
          />
        </div>
      </div>
    );
  }

  if (msg.type === "hint-card" && typeof msg.content === "object") {
    return (
      <div className="flex gap-2.5 justify-start">
        <div className="shrink-0 h-7 w-7 rounded-full flex items-center justify-center bg-violet-500/15">
          <Crosshair className="h-3.5 w-3.5 text-violet-400" />
        </div>
        <div className="flex-1 min-w-0">
          <HintCard card={msg.content} />
        </div>
      </div>
    );
  }

  if (msg.type === "threat-card" && typeof msg.content === "object") {
    return (
      <div className="flex gap-2.5 justify-start">
        <div className="shrink-0 h-7 w-7 rounded-full flex items-center justify-center bg-orange-500/15">
          <AlertTriangle className="h-3.5 w-3.5 text-orange-400" />
        </div>
        <div className="flex-1 min-w-0">
          <ThreatCard
            card={msg.content}
            onAskAI={onAskAI}
            onLearnWithAI={onLearnWithAI}
            linkKey={msg.id || msgKey}
            activeVariation={activeVariation}
            onPreviewVariation={onPreviewVariation}
          />
        </div>
      </div>
    );
  }

  if (msg.type === "gm-thought" && typeof msg.content === "object") {
    return (
      <div className="flex gap-2.5 justify-start">
        <div className="shrink-0 h-7 w-7 rounded-full flex items-center justify-center bg-amber-500/15">
          <Crown className="h-3.5 w-3.5 text-amber-400" />
        </div>
        <div className="flex-1 min-w-0">
          <GMThoughtCard card={msg.content} />
        </div>
      </div>
    );
  }

  if (msg.type === "ai-walkthrough" && msg.walkthrough) {
    return (
      <div className="flex gap-2.5 justify-start">
        <div className="shrink-0 h-7 w-7 rounded-full flex items-center justify-center bg-cyan-500/15">
          <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
        </div>
        <div className="flex-1 min-w-0">
          <WalkthroughCard
            walkthrough={msg.walkthrough}
            notice={msg.notice}
            aiError={msg.aiError}
            linkKey={msg.id || msgKey}
            activeVariation={activeVariation}
            onPreviewVariation={onPreviewVariation}
          />
        </div>
      </div>
    );
  }

  const structuredAiError =
    (msg.type === "ai-error" && msg.aiError) ||
    (msg.role === "assistant" && typeof msg.content === "string"
      ? parseLegacyAiErrorMessage(msg.content, lang)
      : null);

  if (structuredAiError) {
    return (
      <div className="flex gap-2.5 justify-start">
        <div className="shrink-0 h-7 w-7 rounded-full flex items-center justify-center bg-amber-500/15">
          <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
        </div>
        <div className="flex-1 min-w-0">
          <AiErrorCard error={structuredAiError} />
        </div>
      </div>
    );
  }

  const isEngine = msg.type === "engine" || msg.type === "engine-query";
  const isUser = msg.role === "user";
  const isMarkdownAssistantMessage =
    !isUser && !isEngine && typeof msg.content === "string";

  return (
    <div className={`flex gap-2.5 ${isUser ? "justify-end" : "justify-start"}`}>
      {!isUser && (
        <div
          className={`shrink-0 h-7 w-7 rounded-full flex items-center justify-center
          ${isEngine ? "bg-cyan-500/15" : "bg-primary/10"}`}
        >
          {isEngine ? (
            <Cpu className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400" />
          ) : (
            <Bot className="h-3.5 w-3.5 text-primary" />
          )}
        </div>
      )}
      <div
        className={`max-w-[85%] rounded-lg px-3 py-2 text-sm leading-relaxed whitespace-pre-line ${
          isUser
            ? msg.type === "engine-query"
              ? "bg-cyan-100 text-cyan-950 border border-cyan-400/60 dark:bg-cyan-500/20 dark:text-cyan-100 dark:border-cyan-500/30"
              : "bg-primary text-primary-foreground"
            : isEngine
              ? "bg-cyan-50 text-cyan-950 border border-cyan-300 dark:bg-cyan-950/60 dark:text-cyan-50 dark:border-cyan-800/40 font-mono text-xs"
              : "bg-secondary text-secondary-foreground"
        }`}
      >
        {isMarkdownAssistantMessage ? (
          <div className="space-y-1.5">
            <div className="prose dark:prose-invert max-w-none prose-p:my-0 prose-headings:my-0 prose-li:my-0 text-sm">
              <AiMarkdown
                content={msg.content}
                fens={boardFens}
                linkKey={msg.id || msgKey}
                activeVariation={activeVariation}
                onPreviewVariation={onPreviewVariation}
                onHighlightSquare={onHighlightSquare}
              />
            </div>
            {msg.boardFen && onPreviewVariation && (
              <button
                type="button"
                onClick={() =>
                  onPreviewVariation({
                    cardKey: `${msg.id || msgKey}#position`,
                    kind: "ai",
                    startFen: msg.boardFen,
                    moves: [],
                    step: 0,
                  })
                }
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-700 hover:text-cyan-900 dark:text-cyan-300 dark:hover:text-cyan-200 transition-colors"
              >
                <Eye className="h-3 w-3" />
                {t("preview.showPosition")}
              </button>
            )}
            {onSpeak && (
              <div className="flex justify-end pt-1 border-t border-border dark:border-white/10">
                <button
                  type="button"
                  onClick={() =>
                    onSpeak(
                      msg.content,
                      msg.id || msgKey,
                      // Show each move on the board as the voice reaches it.
                      buildMoveCues({
                        text: msg.content,
                        fens: boardFens,
                        linkKey: msg.id || msgKey,
                        onPreviewVariation,
                      }),
                    )
                  }
                  className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
                  title="Озвучить / остановить"
                >
                  {loadingId === (msg.id || msgKey) ? (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin text-cyan-400" />
                      <span>Готовлю…</span>
                    </>
                  ) : speakingId === (msg.id || msgKey) ? (
                    <>
                      <Square className="h-3 w-3 text-amber-400" />
                      <span>Стоп</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3 w-3 text-cyan-400" />
                      <span>Озвучить</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        ) : msg.type === "engine" && boardFens && onPreviewVariation ? (
          <EngineText
            content={msg.content}
            fens={boardFens}
            linkKey={msg.id || msgKey}
            activeVariation={activeVariation}
            onPreviewVariation={onPreviewVariation}
          />
        ) : (
          msg.content
        )}
      </div>
      {isUser && (
        <div className="shrink-0 h-7 w-7 rounded-full bg-muted flex items-center justify-center">
          <User className="h-3.5 w-3.5 text-muted-foreground" />
        </div>
      )}
    </div>
  );
};

// ── Main panel ────────────────────────────────────────────────────────────
/**
 *
 */
const ChatPanel = ({
  messages,
  onSendMessage,
  isLoading,
  coachMode = "engine",
  onCoachModeChange,
  isLiveMode = false,
  autoAnalysis = null,
  onToggleAutoAnalysis,
  onEngineBestMove,
  onEngineHint,
  onThinkLikeGM,
  onRequestWalkthrough,
  onAskAI,
  onLearnWithAI,
  onExplainMove,
  onClearChat,
  tokenStats,
  activeVariation = null,
  onPreviewVariation,
  onHighlightSquare = null,
  displayFen = null,
  onPlayExplorerMove = null,
}) => {
  const [input, setInput] = useState("");
  const messagesEndReference = useRef(null);
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const { t } = useI18n();
  const {
    isSpeaking,
    speakingId,
    loadingId,
    ttsSettings,
    toggleAutoSpeak,
    speak,
    stop,
  } = useTts();
  const { showEngineArrows, toggleEngineArrows } = useEngineArrows();
  const isAutoAnalysisOn = Boolean(
    autoAnalysis && autoAnalysis.status !== "off",
  );

  const activeTab = coachMode === "ai" ? "ai" : "engine";

  /**
   *
   */
  const handleTabClick = (tab) => {
    onCoachModeChange?.(tab);
  };

  useEffect(() => {
    scrollContainerToEnd(messagesEndReference.current);
  }, [messages, activeTab]);

  /**
   *
   */
  const handleSend = () => {
    const text = input.trim();
    if (!text) return;
    onSendMessage(text);
    setInput("");
  };

  /**
   *
   */
  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // Positions each AI reply refers to, for clickable moves. Every new AI reply,
  // action, or walkthrough updates `lastContextFens` so stale move-analysis
  // cards from earlier turns never hijack later action messages.
  const messageBoardFens = useMemo(() => {
    const map = new WeakMap();
    let lastContextFens = null;
    for (const m of messages) {
      if (m?.type === "my-move-analysis" && typeof m.content === "object") {
        lastContextFens = [m.content.preFen, m.content.postFen].filter(Boolean);
      } else if (m?.type === "ai-walkthrough" && m.walkthrough?.fen) {
        lastContextFens = [m.walkthrough.fen];
      } else if (m?.type === "engine") {
        // Engine text is only linked from the position it analysed.
        if (m.boardFens?.length) map.set(m, m.boardFens);
      } else if (m?.role === "assistant" && typeof m.content === "string") {
        const own = Array.isArray(m.boardFens) ? m.boardFens : null;
        const fens = own?.length
          ? own
          : [m.boardFen, ...(lastContextFens || [])].filter(
              (fen, idx, all) => fen && all.indexOf(fen) === idx,
            );
        if (fens.length > 0) {
          map.set(m, fens);
          if (own?.length || m.boardFen) {
            lastContextFens = fens;
          }
        }
      }
    }
    return map;
  }, [messages]);

  const visibleMessages = messages.filter((m) => {
    if (activeTab === "engine") {
      return (
        // Auto-explained blunders (live engine mode) are shown on both tabs.
        m.showInEngine ||
        m.type === "engine" ||
        m.type === "engine-query" ||
        m.type === "my-move-analysis" ||
        m.type === "threat-card" ||
        m.type === "best-move-card" ||
        m.type === "hint-card"
      );
    }
    if (activeTab === "ai") {
      return (
        m.type !== "engine" &&
        m.type !== "engine-query" &&
        m.type !== "my-move-analysis" &&
        m.type !== "threat-card" &&
        m.type !== "best-move-card" &&
        m.type !== "hint-card"
      );
    }
    return false;
  });

  const tabs = [
    {
      id: "engine",
      icon: Cpu,
      label: t("chat.tabEngine"),
      iconCls: "text-cyan-400",
    },
    { id: "ai", icon: Bot, label: t("chat.tabAi") },
  ];

  const contextLabel = tokenStats
    ? `${formatCompactTokens(tokenStats.activeTokens)} / ${formatCompactTokens(tokenStats.targetTokens)}`
    : null;

  return (
    <div className="flex flex-col h-full border-l border-border bg-card">
      {/* Glossary modal */}
      <GlossaryDialog
        open={glossaryOpen}
        onClose={() => setGlossaryOpen(false)}
      />

      {/* Tab bar */}
      <div className="flex items-center border-b border-border">
        <div className="flex flex-1">
          {tabs.map(({ id, icon: Icon, label, iconCls }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                onClick={() => handleTabClick(id)}
                className={`flex items-center gap-1.5 px-3 py-3 text-sm font-medium transition-colors border-b-2 flex-1 justify-center ${
                  isActive
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon
                  className={`h-4 w-4 ${isActive && iconCls ? iconCls : ""}`}
                />
                <span>{label}</span>
                {id === "engine" && isLiveMode && (
                  <span className="ml-0.5 inline-flex items-center gap-0.5 text-[10px] bg-cyan-500/20 text-cyan-400 rounded-full px-1.5 py-0.5 leading-none">
                    <Zap className="h-2.5 w-2.5" />
                    Live
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {/* TTS controls & Glossary button */}
        <div className="flex items-center gap-0.5 shrink-0 mr-1.5">
          {isSpeaking && (
            <button
              type="button"
              onClick={stop}
              title={t("common.stopSpeaking")}
              className="p-1.5 rounded-md text-amber-400 hover:bg-muted/50 transition-colors"
            >
              <Square className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={toggleAutoSpeak}
            title={
              ttsSettings.autoSpeak
                ? t("common.autoSpeakOn")
                : t("common.autoSpeakOff")
            }
            className={`p-1.5 rounded-md hover:bg-muted/50 transition-colors ${
              ttsSettings.autoSpeak ? "text-cyan-400" : "text-muted-foreground"
            }`}
          >
            {ttsSettings.autoSpeak ? (
              <Volume2 className="h-3.5 w-3.5" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" />
            )}
          </button>
          {onClearChat && messages.length > 0 && (
            <button
              type="button"
              onClick={onClearChat}
              title={t("chat.clearChat")}
              className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setGlossaryOpen(true)}
            title={t("chat.glossaryTitle")}
            className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
          >
            <BookOpen className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Lichess Opening Explorer (0 AI tokens) — follows current board / preview FEN */}
      {activeTab === "engine" && displayFen && (
        <OpeningExplorerPanel
          displayFen={displayFen}
          onPlayMove={onPlayExplorerMove}
        />
      )}

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {visibleMessages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full text-center text-muted-foreground">
            {activeTab === "engine" ? (
              <>
                <Cpu className="h-10 w-10 mb-3 opacity-20 text-cyan-400" />
                <p className="text-sm">{t("chat.engineCoachTitle")}</p>
                <p className="text-xs mt-1">
                  {isLiveMode
                    ? t("chat.engineLiveHint")
                    : t("chat.engineManualHint")}
                </p>
              </>
            ) : (
              <>
                <Bot className="h-10 w-10 mb-3 opacity-30" />
                <p className="text-sm">{t("chat.aiCoachTitle")}</p>
                <p className="text-xs mt-1">{t("chat.aiCoachHint")}</p>
              </>
            )}
          </div>
        )}

        {visibleMessages.map((message, index) => (
          <MessageBubble
            key={message.id || index}
            msgKey={`chat-msg-${index}`}
            msg={message}
            onAskAI={onAskAI}
            onLearnWithAI={onLearnWithAI}
            onExplainMove={onExplainMove}
            speakingId={speakingId}
            loadingId={loadingId}
            onSpeak={speak}
            activeVariation={activeVariation}
            onPreviewVariation={onPreviewVariation}
            onHighlightSquare={onHighlightSquare}
            boardFens={messageBoardFens.get(message)}
          />
        ))}

        {isLoading && (
          <div className="flex gap-2.5 justify-start">
            <div
              className={`shrink-0 h-7 w-7 rounded-full flex items-center justify-center
              ${activeTab === "engine" ? "bg-cyan-500/15" : "bg-primary/10"}`}
            >
              {activeTab === "engine" ? (
                <Cpu className="h-3.5 w-3.5 text-cyan-400" />
              ) : (
                <Bot className="h-3.5 w-3.5 text-primary" />
              )}
            </div>
            <div className="bg-secondary rounded-lg px-3 py-2 text-sm text-muted-foreground flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {activeTab === "engine"
                ? t("chat.calculating")
                : t("chat.thinking")}
            </div>
          </div>
        )}

        <div ref={messagesEndReference} />
      </div>

      {/* Bottom action area */}
      {activeTab === "engine" ? (
        <div className="p-3 border-t border-border space-y-2">
          {isAutoAnalysisOn && (
            <AutoAnalysisPanel
              autoAnalysis={autoAnalysis}
              activeVariation={activeVariation}
              onPreviewVariation={onPreviewVariation}
            />
          )}
          <div className="grid grid-cols-3 gap-2">
            {/* "Анализ" is a mode switch: on = arrows + variants every move */}
            <Button
              variant="outline"
              size="sm"
              onClick={onToggleAutoAnalysis}
              aria-pressed={isAutoAnalysisOn}
              title={t(
                isAutoAnalysisOn
                  ? "analysis.toggleOnTitle"
                  : "analysis.toggleOffTitle",
              )}
              className={`relative flex flex-col h-auto py-2 gap-1 transition-colors ${
                isAutoAnalysisOn
                  ? "border-cyan-600 bg-cyan-100 text-cyan-950 ring-1 ring-cyan-500/50 hover:bg-cyan-200/80 dark:border-cyan-400 dark:bg-cyan-500/20 dark:text-cyan-100 dark:ring-cyan-400/60 dark:hover:bg-cyan-500/25"
                  : "border-cyan-600/35 bg-cyan-50/70 text-cyan-900 hover:bg-cyan-100 hover:text-cyan-950 hover:border-cyan-600/55 dark:border-cyan-800/40 dark:bg-transparent dark:text-cyan-300 dark:hover:bg-cyan-950/40 dark:hover:border-cyan-600/60"
              }`}
            >
              {isAutoAnalysisOn && (
                <span className="absolute right-1.5 top-1.5 rounded-sm bg-cyan-700 text-white dark:bg-cyan-400 dark:text-cyan-950 px-1 text-[9px] font-bold uppercase leading-3">
                  {t("analysis.onBadge")}
                </span>
              )}
              <Search
                className={`h-4 w-4 ${isAutoAnalysisOn ? "text-cyan-800 dark:text-cyan-200" : "text-cyan-700 dark:text-cyan-400"}`}
              />
              <span
                className={`text-[11px] ${isAutoAnalysisOn ? "font-semibold text-cyan-950 dark:text-cyan-100" : "text-cyan-800 dark:text-cyan-300"}`}
              >
                {t("chat.analyze")}
              </span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={onEngineBestMove}
              disabled={isLoading}
              className="flex flex-col h-auto py-2 gap-1 border-cyan-600/35 bg-cyan-50/70 text-cyan-900 hover:bg-cyan-100 hover:text-cyan-950 hover:border-cyan-600/55 dark:border-cyan-800/40 dark:bg-transparent dark:text-cyan-300 dark:hover:bg-cyan-950/40 dark:hover:border-cyan-600/60"
            >
              <Lightbulb className="h-4 w-4 text-cyan-700 dark:text-cyan-400" />
              <span className="text-[11px] text-cyan-800 dark:text-cyan-300">
                {t("chat.bestMove")}
              </span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={onEngineHint}
              disabled={isLoading}
              className="flex flex-col h-auto py-2 gap-1 border-cyan-600/35 bg-cyan-50/70 text-cyan-900 hover:bg-cyan-100 hover:text-cyan-950 hover:border-cyan-600/55 dark:border-cyan-800/40 dark:bg-transparent dark:text-cyan-300 dark:hover:bg-cyan-950/40 dark:hover:border-cyan-600/60"
            >
              <Crosshair className="h-4 w-4 text-cyan-700 dark:text-cyan-400" />
              <span className="text-[11px] text-cyan-800 dark:text-cyan-300">
                {t("chat.hint")}
              </span>
            </Button>
          </div>
          {/* Engine arrows toggle — shows/hides analysis & best-move arrows */}
          <button
            type="button"
            role="switch"
            aria-checked={showEngineArrows}
            onClick={toggleEngineArrows}
            title={t(
              showEngineArrows ? "chat.engineArrowsOn" : "chat.engineArrowsOff",
            )}
            className="w-full flex items-center justify-between gap-2 rounded-md border border-cyan-600/35 bg-cyan-50/60 px-3 py-1.5 text-[11px] text-cyan-900 transition-colors hover:bg-cyan-100 hover:border-cyan-600/60 dark:border-cyan-800/40 dark:bg-transparent dark:text-cyan-300 dark:hover:bg-cyan-950/40 dark:hover:border-cyan-600/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/70"
          >
            <span className="flex items-center gap-1.5">
              <MoveUpRight className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400" />
              {t("chat.engineArrows")}
            </span>
            <span
              aria-hidden="true"
              className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                showEngineArrows ? "bg-cyan-600 dark:bg-cyan-500" : "bg-muted-foreground/30 dark:bg-muted"
              }`}
            >
              <span
                className={`inline-block h-3 w-3 rounded-full bg-white shadow transition-transform ${
                  showEngineArrows ? "translate-x-3.5" : "translate-x-0.5"
                }`}
              />
            </span>
          </button>
          {/* Think Like a GM & Stockfish+AI Walkthrough */}
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={onThinkLikeGM}
              disabled={isLoading}
              className="w-full flex items-center justify-center gap-1.5 py-2 border-amber-500/50 bg-amber-50 hover:bg-amber-100 hover:border-amber-600/60 text-amber-900 hover:text-amber-950 dark:border-amber-700/40 dark:bg-amber-950/20 dark:hover:bg-amber-950/40 dark:hover:border-amber-600/60 dark:text-amber-300"
            >
              <Crown className="h-3.5 w-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
              <span className="text-[11px] font-semibold truncate">
                {t("chat.thinkLikeGm")}
              </span>
            </Button>
            {onRequestWalkthrough && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onRequestWalkthrough("")}
                disabled={isLoading}
                className="w-full flex items-center justify-center gap-1.5 py-2 border-cyan-600/40 bg-cyan-50 hover:bg-cyan-100 hover:border-cyan-600/70 text-cyan-900 hover:text-cyan-950 dark:border-cyan-600/50 dark:bg-cyan-950/30 dark:hover:bg-cyan-950/50 dark:hover:border-cyan-400/70 dark:text-cyan-200"
              >
                <Sparkles className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400 shrink-0" />
                <span className="text-[11px] font-semibold truncate">
                  {t("walkthrough.button")}
                </span>
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="p-3 border-t border-border space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-secondary/50 px-2 py-0.5">
                <BrainCircuit className="h-3 w-3" />
                <span>
                  {t("chat.context")} {contextLabel || "0 / 6k"}
                </span>
              </span>
              {tokenStats?.summaryEnabled && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/60 bg-emerald-50 px-2 py-0.5 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                  <Sparkles className="h-3 w-3" />
                  <span>{t("chat.summaryOn")}</span>
                </span>
              )}
            </div>
            <span>
              {tokenStats?.isApproximate ? t("chat.approx") : t("chat.exact")}
            </span>
          </div>
          {onRequestWalkthrough && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const question = input.trim();
                if (question) setInput("");
                onRequestWalkthrough(question);
              }}
              disabled={isLoading}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 border-cyan-600/40 bg-cyan-50 hover:bg-cyan-100 hover:border-cyan-600/70 text-cyan-900 hover:text-cyan-950 dark:border-cyan-600/50 dark:bg-cyan-950/25 dark:hover:bg-cyan-950/45 dark:hover:border-cyan-400/70 dark:text-cyan-200"
            >
              <Sparkles className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400 shrink-0" />
              <span className="text-[11px] font-semibold">
                {t("walkthrough.button")}
              </span>
              <Volume2 className="h-3 w-3 text-cyan-700/80 dark:text-cyan-400/80 ml-0.5 shrink-0" />
            </Button>
          )}
          <div className="flex gap-2">
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={t("chat.placeholder")}
              disabled={isLoading}
              className="flex-1"
            />
            <Button
              size="icon"
              onClick={handleSend}
              disabled={isLoading || !input.trim()}
            >
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ChatPanel;
