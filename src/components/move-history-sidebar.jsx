import {
  ArrowDownUp,
  ChevronLeft,
  BookOpen,
  SkipBack,
  SkipForward,
  ChevronRight,
  X,
  Copy,
  BarChart2,
  Loader2,
  Timer,
  MessageSquare,
} from "lucide-react";
import { useRef, useEffect, useMemo, useState, Fragment } from "react";

import { Button } from "@/components/ui/button";
import { formatTime } from "@/hooks/use-chess-clock";
import useI18n from "@/hooks/use-i18n";
import { translateQuality } from "@/lib/i18n";
import { getMoveBadgeInfo } from "@/lib/move-badges";
import { scrollContainerToEnd, scrollIntoViewWithin } from "@/lib/scroll";

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };

/**
 *
 */
const getMaterialAdvantage = (game) => {
  const board = game.board();
  let whiteTotal = 0;
  let blackTotal = 0;
  for (const row of board) {
    for (const sq of row) {
      if (!sq) continue;
      const val = PIECE_VALUES[sq.type] || 0;
      if (sq.color === "w") whiteTotal += val;
      else blackTotal += val;
    }
  }
  return whiteTotal - blackTotal;
};

const MoveQualityDot = ({ quality, lang }) => {
  const badge = getMoveBadgeInfo(quality);
  if (!badge) return null;
  const label = translateQuality(badge.quality, lang);
  return (
    <span
      title={label}
      aria-label={label}
      className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-black leading-none select-none"
      style={{
        backgroundColor: badge.bg,
        color: badge.text,
        fontWeight: 900,
        letterSpacing: badge.symbol.length > 1 ? "-0.06em" : "0",
      }}
    >
      {badge.symbol}
    </span>
  );
};

/**
 *
 */
const MoveHistorySidebar = ({
  moveHistory = [], // { san, fen, from, to }[]
  onFlipBoard,
  onUndo,
  onCopyPgn,
  moveQuality,
  moveQualities = {},
  game,
  viewIndex, // null = live, -1 = start, 0..n-1 = historical
  onJumpToMove,
  onExitReview,
  onNavigateBack,
  onNavigateForward,
  isAnalyzing = false,
  analysisProgress = 0,
  gameReport = null,
  onViewReport,
  // Chess clock
  clockEnabled = false,
  timeWhite = null,
  timeBlack = null,
  currentTurn = "w",
  clockFlagged = null,
  // Annotations
  annotations = {},
  onAnnotationChange = null,
}) => {
  const { lang, t } = useI18n();
  const materialAdvantage = useMemo(
    () => getMaterialAdvantage(game),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [game, moveHistory],
  );

  // Build pairs from { san }[] entries
  const pairs = [];
  for (let index = 0; index < moveHistory.length; index += 2) {
    pairs.push({
      number: Math.floor(index / 2) + 1,
      white: moveHistory[index]?.san ?? moveHistory[index],
      whiteIdx: index,
      black: moveHistory[index + 1]
        ? (moveHistory[index + 1]?.san ?? moveHistory[index + 1])
        : null,
      blackIdx: index + 1,
    });
  }

  const isReviewMode = viewIndex !== null;
  const endReference = useRef(null);
  const activeRowReference = useRef(null);
  const [editingAnnotationIndex, setEditingAnnotationIndex] = useState(null);
  const [annotationDraft, setAnnotationDraft] = useState("");

  // Auto-scroll to bottom when new moves arrive (live mode)
  useEffect(() => {
    if (!isReviewMode) {
      scrollContainerToEnd(endReference.current);
    }
  }, [moveHistory, isReviewMode]);

  // Scroll active (reviewed) move into view
  useEffect(() => {
    if (isReviewMode && activeRowReference.current) {
      scrollIntoViewWithin(activeRowReference.current);
    }
  }, [viewIndex, isReviewMode]);

  const isMoveActive = (index) => {
    if (viewIndex === null) return false;
    return viewIndex === index;
  };

  const isLastLiveMove = (index) => {
    if (viewIndex !== null) return false;
    return index === moveHistory.length - 1;
  };

  const liveQualityBadge = !isReviewMode ? getMoveBadgeInfo(moveQuality) : null;

  return (
    <div className="flex flex-col h-full border-r border-border bg-card">
      {/* Controls: Flip (left) + Undo & Copy PGN (right) — fixed positions, never shifts */}
      <div className="flex items-center justify-between gap-1 px-1.5 py-2 border-b border-border shrink-0">
        <Button
          variant="ghost"
          size="sm"
          onClick={onFlipBoard}
          title={t("sidebar.flipTitle")}
          className="text-muted-foreground h-7 px-1.5 text-xs shrink-0"
        >
          <ArrowDownUp className="h-3 w-3 shrink-0" />
          {t("sidebar.flip")}
        </Button>

        <div className="flex items-center gap-0.5 shrink-0">
          <Button
            variant="ghost"
            size="sm"
            onClick={onUndo}
            disabled={moveHistory.length === 0 || isReviewMode}
            title={t("sidebar.undoTitle")}
            className="text-muted-foreground h-7 px-1.5 text-xs shrink-0"
          >
            <ChevronLeft className="h-3 w-3 shrink-0" />
            {t("sidebar.undo")}
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={onCopyPgn}
            disabled={moveHistory.length === 0}
            title={t("sidebar.copyPgn")}
            className="text-muted-foreground h-7 w-7 p-0 shrink-0"
          >
            <Copy className="h-3 w-3" />
          </Button>
        </div>
      </div>

      {/* Fixed-height sub-bar: review navigation OR latest move quality badge (prevents any layout jump) */}
      <div
        className={`flex items-center h-8 px-1.5 border-b border-border shrink-0 ${
          isReviewMode ? "gap-0.5 bg-primary/5" : "justify-between bg-secondary/10"
        }`}
      >
        {isReviewMode ? (
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onJumpToMove(-1)}
              title={t("sidebar.goStart")}
              className="h-6 w-6 p-0 text-muted-foreground hover:text-foreground"
            >
              <SkipBack className="h-3 w-3" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={onNavigateBack}
              title={t("sidebar.prevMove")}
              className="h-6 w-6 p-0 text-muted-foreground hover:text-foreground"
            >
              <ChevronLeft className="h-3 w-3" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={onNavigateForward}
              title={t("sidebar.nextMove")}
              className="h-6 w-6 p-0 text-muted-foreground hover:text-foreground"
            >
              <ChevronRight className="h-3 w-3" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onJumpToMove(moveHistory.length - 1)}
              title={t("sidebar.goEnd")}
              className="h-6 w-6 p-0 text-muted-foreground hover:text-foreground"
            >
              <SkipForward className="h-3 w-3" />
            </Button>
            <div className="flex-1" />
            <Button
              variant="ghost"
              size="sm"
              onClick={onExitReview}
              title={t("sidebar.exitReview")}
              className="h-6 px-2 text-[10px] text-primary hover:text-primary gap-1"
            >
              <X className="h-3 w-3" />
              {t("sidebar.live")}
            </Button>
          </>
        ) : liveQualityBadge ? (
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-black leading-none select-none"
              style={{
                backgroundColor: liveQualityBadge.bg,
                color: liveQualityBadge.text,
                fontWeight: 900,
                letterSpacing:
                  liveQualityBadge.symbol.length > 1 ? "-0.06em" : "0",
              }}
            >
              {liveQualityBadge.symbol}
            </span>
            <span className="text-xs font-semibold truncate text-foreground">
              {translateQuality(liveQualityBadge.quality, lang)}
            </span>
          </div>
        ) : (
          <span className="text-[11px] text-muted-foreground/70 truncate">
            {moveHistory.length > 0
              ? `${Math.ceil(moveHistory.length / 2)} ${t("common.moves")}`
              : ""}
          </span>
        )}
      </div>

      {/* Move list */}
      <div className="flex-1 overflow-y-auto min-h-0">
        {pairs.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center text-muted-foreground p-4">
            <BookOpen className="h-8 w-8 mb-2 opacity-20" />
            <p className="text-xs">{t("sidebar.noMoves")}</p>
            <p className="text-[10px] mt-1 opacity-60">
              {t("sidebar.makeMoveHint")}
            </p>
          </div>
        ) : (
          <table className="w-full text-xs font-mono border-collapse">
            <thead>
              <tr className="text-muted-foreground border-b border-border sticky top-0 bg-card">
                <th className="text-left px-2 py-1.5 w-7">#</th>
                <th className="text-left px-2 py-1.5">
                  {t("common.white")}{" "}
                  {materialAdvantage > 0 ? `+${materialAdvantage}` : ""}
                </th>
                <th className="text-left px-2 py-1.5">
                  {t("common.black")}{" "}
                  {materialAdvantage < 0 ? `+${-materialAdvantage}` : ""}
                </th>
              </tr>
            </thead>
            <tbody>
              {pairs.map((pair) => {
                const whiteActive = isMoveActive(pair.whiteIdx);
                const blackActive = isMoveActive(pair.blackIdx);
                const whiteLastLive = isLastLiveMove(pair.whiteIdx);
                const blackLastLive = isLastLiveMove(pair.blackIdx);
                const rowReference =
                  whiteActive || blackActive ? activeRowReference : null;
                const whiteNote = annotations[pair.whiteIdx];
                const blackNote = annotations[pair.blackIdx];

                /**
                 *
                 */
                const openAnnotation = (index, currentNote) => {
                  if (!onAnnotationChange) return;
                  setEditingAnnotationIndex(index);
                  setAnnotationDraft(currentNote || "");
                };

                /**
                 *
                 */
                const saveAnnotation = () => {
                  if (onAnnotationChange && editingAnnotationIndex !== null) {
                    onAnnotationChange(
                      editingAnnotationIndex,
                      annotationDraft.trim(),
                    );
                  }
                  setEditingAnnotationIndex(null);
                  setAnnotationDraft("");
                };

                return (
                  <Fragment key={pair.number}>
                    <tr
                      ref={rowReference}
                      className="border-b border-border/30 transition-colors group"
                    >
                      <td className="px-2 py-1 text-muted-foreground">
                        {pair.number}.
                      </td>
                      {/* White move cell */}
                      <td className="px-2 py-1">
                        <div className="flex items-center gap-1">
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={() => onJumpToMove(pair.whiteIdx)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                onJumpToMove(pair.whiteIdx);
                              }
                            }}
                            className={`cursor-pointer rounded transition-colors
                              ${
                                whiteActive
                                  ? "bg-primary text-primary-foreground font-bold px-1"
                                  : whiteLastLive
                                    ? "font-bold text-primary hover:bg-secondary/60"
                                    : "font-semibold text-foreground hover:bg-secondary/60"
                              }`}
                          >
                            {pair.white}
                          </span>
                          <MoveQualityDot
                            quality={moveQualities[pair.whiteIdx]}
                            lang={lang}
                          />
                          {onAnnotationChange && (
                            <button
                              onClick={() =>
                                openAnnotation(pair.whiteIdx, whiteNote)
                              }
                              className={`opacity-0 group-hover:opacity-100 transition-opacity rounded p-0.5 hover:bg-secondary ${
                                whiteNote
                                  ? "!opacity-100 text-primary"
                                  : "text-muted-foreground"
                              }`}
                              title={whiteNote || "Add annotation"}
                            >
                              <MessageSquare className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </div>
                        {whiteNote && (
                          <p className="text-[10px] text-primary/70 italic mt-0.5 font-sans">
                            {whiteNote}
                          </p>
                        )}
                      </td>
                      {/* Black move cell */}
                      <td className="px-2 py-1">
                        {pair.black ? (
                          <div className="flex items-center gap-1">
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={() => onJumpToMove(pair.blackIdx)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  onJumpToMove(pair.blackIdx);
                                }
                              }}
                              className={`cursor-pointer rounded transition-colors
                                ${
                                  blackActive
                                    ? "bg-primary text-primary-foreground font-bold px-1"
                                    : blackLastLive
                                      ? "font-bold text-primary hover:bg-secondary/60"
                                      : "text-foreground hover:bg-secondary/60"
                                }`}
                            >
                              {pair.black}
                            </span>
                            <MoveQualityDot
                              quality={moveQualities[pair.blackIdx]}
                              lang={lang}
                            />
                            {onAnnotationChange && (
                              <button
                                onClick={() =>
                                  openAnnotation(pair.blackIdx, blackNote)
                                }
                                className={`opacity-0 group-hover:opacity-100 transition-opacity rounded p-0.5 hover:bg-secondary ${
                                  blackNote
                                    ? "!opacity-100 text-primary"
                                    : "text-muted-foreground"
                                }`}
                                title={blackNote || "Add annotation"}
                              >
                                <MessageSquare className="h-2.5 w-2.5" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground/40">—</span>
                        )}
                        {blackNote && (
                          <p className="text-[10px] text-primary/70 italic mt-0.5 font-sans">
                            {blackNote}
                          </p>
                        )}
                      </td>
                    </tr>
                    {/* Inline annotation editor row */}
                    {editingAnnotationIndex !== null &&
                      (editingAnnotationIndex === pair.whiteIdx ||
                        editingAnnotationIndex === pair.blackIdx) && (
                        <tr
                          key={`note-${pair.number}`}
                          className="bg-primary/5"
                        >
                          <td colSpan={3} className="px-2 py-1.5">
                            <div className="flex gap-1 items-end">
                              {}
                              <textarea
                                autoFocus
                                value={annotationDraft}
                                onChange={(e) =>
                                  setAnnotationDraft(e.target.value)
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" && !e.shiftKey) {
                                    e.preventDefault();
                                    saveAnnotation();
                                  }
                                  if (e.key === "Escape") {
                                    setEditingAnnotationIndex(null);
                                  }
                                }}
                                placeholder={t("sidebar.notePlaceholder")}
                                className="flex-1 bg-secondary/50 border border-primary/30 rounded px-2 py-1 text-[11px] text-foreground placeholder-muted-foreground resize-none outline-none focus:border-primary/70 font-sans"
                                rows={2}
                              />
                              <button
                                onClick={saveAnnotation}
                                className="text-[10px] bg-primary text-primary-foreground rounded px-2 py-1 hover:bg-primary/80 transition-colors font-medium"
                              >
                                {t("common.save")}
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
        <div ref={endReference} />
      </div>

      {/* Post-game analysis status */}
      {(isAnalyzing || gameReport) && (
        <div className="shrink-0 border-t border-border px-2 py-2">
          {isAnalyzing ? (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin text-primary" />
              <span>{t("sidebar.analyzing")}</span>
              <span className="ml-auto tabular-nums">{analysisProgress}%</span>
            </div>
          ) : gameReport ? (
            <button
              onClick={onViewReport}
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md bg-primary/10 hover:bg-primary/20 text-primary text-xs font-medium transition-colors"
            >
              <BarChart2 className="h-3.5 w-3.5" />
              {t("sidebar.viewReport")}
            </button>
          ) : null}
        </div>
      )}

      {/* Chess clock panel */}
      {clockEnabled && timeWhite !== null && timeBlack !== null && (
        <div className="shrink-0 border-t border-border px-3 py-2 bg-secondary/10">
          <div className="flex items-center gap-1 mb-1.5">
            <Timer className="h-3 w-3 text-muted-foreground" />
            <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">
              {t("sidebar.clock")}
            </span>
          </div>
          <div className="flex gap-2">
            {/* Black clock */}
            <div
              className={`flex-1 rounded-md border px-2 py-1.5 text-center transition-colors ${
                clockFlagged === "b"
                  ? "border-red-500/60 bg-red-500/10"
                  : currentTurn === "b" && !clockFlagged
                    ? "border-primary/70 bg-primary/10"
                    : "border-border bg-secondary/30"
              }`}
            >
              <p className="text-[9px] uppercase tracking-widest text-muted-foreground mb-0.5">
                {t("common.black")}
              </p>
              <p
                className={`text-lg font-mono font-bold tabular-nums leading-none ${
                  clockFlagged === "b"
                    ? "text-red-400"
                    : currentTurn === "b" && !clockFlagged
                      ? "text-primary"
                      : "text-foreground"
                }`}
              >
                {clockFlagged === "b"
                  ? t("sidebar.timeUp")
                  : formatTime(timeBlack)}
              </p>
            </div>
            {/* White clock */}
            <div
              className={`flex-1 rounded-md border px-2 py-1.5 text-center transition-colors ${
                clockFlagged === "w"
                  ? "border-red-500/60 bg-red-500/10"
                  : currentTurn === "w" && !clockFlagged
                    ? "border-primary/70 bg-primary/10"
                    : "border-border bg-secondary/30"
              }`}
            >
              <p className="text-[9px] uppercase tracking-widest text-muted-foreground mb-0.5">
                {t("common.white")}
              </p>
              <p
                className={`text-lg font-mono font-bold tabular-nums leading-none ${
                  clockFlagged === "w"
                    ? "text-red-400"
                    : currentTurn === "w" && !clockFlagged
                      ? "text-primary"
                      : "text-foreground"
                }`}
              >
                {clockFlagged === "w"
                  ? t("sidebar.timeUp")
                  : formatTime(timeWhite)}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MoveHistorySidebar;
