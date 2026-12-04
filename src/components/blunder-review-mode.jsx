import { Chess } from "chess.js";
import {
  X,
  ChevronLeft,
  ChevronRight,
  SkipForward,
  Target,
  BrainCircuit,
  Volume2,
  Square,
  Loader2,
} from "lucide-react";
import { useState, useMemo, useEffect, useRef } from "react";
import { Chessboard } from "react-chessboard";
import ReactMarkdown from "react-markdown";

import { Button } from "@/components/ui/button";
import useI18n from "@/hooks/use-i18n";
import useTts from "@/hooks/use-tts";
import { pvToSan } from "@/lib/chess-helpers";
import { translateQuality, translateSide } from "@/lib/i18n";
import { askActiveCoachOnce } from "@/lib/quick-ai";
import { getCoachLanguage, getElo, getTtsSettings } from "@/lib/settings";
import { getStockfishEngine } from "@/lib/stockfish";
import { stripBoardMarkers } from "@/lib/board-annotations";
import { tablesToLists } from "@/lib/markdown-tables";
import { prefixForMove } from "@/lib/move-notation";
import { speakText, stopSpeaking } from "@/lib/tts";

// ── helpers ───────────────────────────────────────────────────────────────────
/**
 *
 */
const getMoveSquares = (fen, san) => {
  try {
    const g = new Chess(fen);
    const mv = g.move(san);
    if (!mv) return null;
    return { from: mv.from, to: mv.to };
  } catch {
    return null;
  }
};

// ── BlunderReviewMode ─────────────────────────────────────────────────────────
// Full-screen overlay: shows each blunder/mistake position, asks the player
// to find the correct move. Reveals the engine's best move after each attempt.
/**
 *
 */
const BlunderReviewMode = ({ blunders = [], onClose }) => {
  const { lang, t } = useI18n();
  const [index, setIndex] = useState(0);
  const [answered, setAnswered] = useState(false);
  const [playerMoveSan, setPlayerMoveSan] = useState(null);
  const [isCorrect, setIsCorrect] = useState(false);
  const [aiExplanation, setAiExplanation] = useState("");
  const [aiError, setAiError] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const { speakingId, loadingId, speak, stop } = useTts();
  // Bumped whenever the shown blunder changes (or the overlay unmounts) so a
  // late AI reply for a previous blunder is dropped instead of shown/spoken.
  const aiRequestIdReference = useRef(0);

  const blunder = blunders[index] ?? null;

  useEffect(() => {
    aiRequestIdReference.current += 1;
    setAiExplanation("");
    setAiError("");
    setAiLoading(false);
    stopSpeaking();
    return () => {
      aiRequestIdReference.current += 1;
      stopSpeaking();
    };
  }, [index]);

  // ── All hooks must be called unconditionally before any early return ───────
  const blunderSquares = useMemo(
    () => (blunder ? getMoveSquares(blunder.preFen, blunder.san) : null),
    [blunder],
  );
  const bestSquares = useMemo(
    () =>
      blunder?.bestSan ? getMoveSquares(blunder.preFen, blunder.bestSan) : null,
    [blunder],
  );

  const arrows = useMemo(() => {
    if (answered && bestSquares) {
      return [
        {
          startSquare: bestSquares.from,
          endSquare: bestSquares.to,
          color: "#22c55e",
        },
      ];
    }
    if (!answered && blunderSquares) {
      return [
        {
          startSquare: blunderSquares.from,
          endSquare: blunderSquares.to,
          color: "#ef4444",
        },
      ];
    }
    return [];
  }, [answered, blunderSquares, bestSquares]);

  // Square highlights: red tint on blunder squares, green tint after answering
  const squareStyles = useMemo(() => {
    const styles = {};
    if (answered && bestSquares) {
      styles[bestSquares.from] = { backgroundColor: "rgba(34,197,94,0.25)" };
      styles[bestSquares.to] = { backgroundColor: "rgba(34,197,94,0.35)" };
    } else if (!answered && blunderSquares) {
      styles[blunderSquares.from] = { backgroundColor: "rgba(239,68,68,0.22)" };
      styles[blunderSquares.to] = { backgroundColor: "rgba(239,68,68,0.32)" };
    }
    return styles;
  }, [answered, blunderSquares, bestSquares]);

  // ── Early return after all hooks ──────────────────────────────────────────
  if (!blunder) return null;

  const isLastItem = index === blunders.length - 1;
  const totalErrors = blunders.length;
  const orientation = blunder.side === "w" ? "white" : "black";
  const whoPlayed = translateSide(blunder.side, lang);

  // ── Board interaction ───────────────────────────────────────────────────────
  /**
   *
   */
  const handleDrop = ({ sourceSquare, targetSquare }) => {
    if (answered) return false;
    try {
      const g = new Chess(blunder.preFen);
      const move = g.move({
        from: sourceSquare,
        to: targetSquare,
        promotion: "q",
      });
      if (!move) return false;
      const isRight = move.san === blunder.bestSan;
      setPlayerMoveSan(move.san);
      setIsCorrect(isRight);
      setAnswered(true);
      return true;
    } catch {
      return false;
    }
  };

  /**
   *
   */
  const handleSkip = () => {
    setAnswered(true);
    setPlayerMoveSan(null);
    setIsCorrect(false);
  };

  /**
   *
   */
  const handleNext = () => {
    if (isLastItem) {
      onClose();
      return;
    }
    setIndex((index_) => index_ + 1);
    setAnswered(false);
    setPlayerMoveSan(null);
    setIsCorrect(false);
  };

  /**
   *
   */
  const handlePrevious = () => {
    if (index === 0) return;
    setIndex((index_) => index_ - 1);
    setAnswered(false);
    setPlayerMoveSan(null);
    setIsCorrect(false);
  };

  /**
   *
   */
  const jumpTo = (index_) => {
    setIndex(index_);
    setAnswered(false);
    setPlayerMoveSan(null);
    setIsCorrect(false);
  };

  const handleExplainBlunder = async () => {
    if (!blunder || aiLoading) return;
    const requestId = aiRequestIdReference.current;
    const isStale = () => aiRequestIdReference.current !== requestId;
    setAiLoading(true);
    setAiError("");
    try {
      let punishmentLine = "";
      let bestLine = blunder.bestSan || "";
      try {
        const sf = getStockfishEngine();
        const postGame = new Chess(blunder.preFen);
        postGame.move(blunder.san);
        // The engine runs one search at a time — analyze sequentially.
        const preResult = await sf.analyze(blunder.preFen, 12, 1);
        const postResult = await sf.analyze(postGame.fen(), 12, 1);
        const bestSans = pvToSan(blunder.preFen, preResult?.pv || []);
        const punishSans = pvToSan(postGame.fen(), postResult?.pv || []);
        if (bestSans.length > 0) bestLine = bestSans.join(" ");
        if (punishSans.length > 0) punishmentLine = punishSans.join(" ");
      } catch {
        // Proceed with basic blunder metadata if Stockfish busy
      }

      const language = getCoachLanguage();
      const elo = getElo();
      const prompt =
        language === "ru"
          ? [
              `Ученик (~${elo} ELO) разбирает ошибку из своей партии. Ход ${blunder.moveNum} (${whoPlayed === "White" ? "Белые" : "Чёрные"}): сыграно ${blunder.san} (${blunder.quality}, потеря ${blunder.cpLost ?? "?"} сантипешек).`,
              `Позиция до хода (FEN): ${blunder.preFen}`,
              punishmentLine
                ? `Ответ соперника (наказание по Stockfish): ${punishmentLine}`
                : "",
              `Лучший ход по Stockfish: ${blunder.bestSan} (линия: ${bestLine})`,
              "",
              "Кратко и понятно на русском языке (удобно для озвучки) объясни:",
              "1. **Почему ход плохой**",
              "2. **Что последует за ним** (тактика наказания)",
              "3. **Почему лучший ход сильнее и какая тактика/план дальше**",
            ]
              .filter(Boolean)
              .join("\n")
          : `Student (~${elo} ELO) played ${blunder.san} (${blunder.quality}). Best move: ${blunder.bestSan} (${bestLine}). Punishment: ${punishmentLine || "n/a"}. Explain: 1) why the move is bad, 2) what follows, 3) why ${blunder.bestSan} is better.`;

      if (isStale()) return;
      const text = await askActiveCoachOnce({ fen: blunder.preFen, prompt });
      if (isStale()) return;
      setAiExplanation(text);
      const tts = getTtsSettings();
      if (tts.enabled && tts.autoSpeak && text) {
        speakText(text, { id: `blunder-review-${index}` }).catch(() => {});
      }
    } catch (error) {
      if (isStale()) return;
      setAiError(error instanceof Error ? error.message : t("ai.requestError"));
    } finally {
      if (!isStale()) setAiLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-3 sm:p-5 animate-in fade-in duration-200">
      <div className="bg-card border border-border rounded-2xl shadow-2xl animate-in fade-in zoom-in-95 duration-200 flex flex-col lg:flex-row w-full max-w-245 max-h-[95vh] overflow-hidden">
        {/* ── Board section ────────────────────────────────────────────────── */}
        <div className="lg:shrink-0 lg:w-130 flex flex-col items-center justify-center p-3 sm:p-5 bg-black/30">
          {/* Board header */}
          <div className="w-full mb-2 flex items-center justify-between">
            <span className="text-xs text-muted-foreground font-medium">
              {answered ? (
                <span className="text-green-400 font-semibold">
                  {t("blunder.bestShown")}
                </span>
              ) : (
                <span className="text-red-400 font-semibold">
                  {t("blunder.blunderLabel")} {blunder.qualityEmoji}{" "}
                  {prefixForMove(blunder.moveNum, blunder.side)}
                  {blunder.san}
                </span>
              )}
            </span>
            <span className="text-[10px] text-muted-foreground/60 uppercase tracking-wider">
              {t("quiz.toMove", { side: whoPlayed })}
            </span>
          </div>

          {/* The board – full width of its container */}
          <div
            className="w-full"
            style={{ maxWidth: "min(100%, calc(95vh - 220px))" }}
          >
            <Chessboard
              options={{
                id: "blunder-review-board",
                position: blunder.preFen,
                boardOrientation: orientation,
                allowDragging: !answered,
                canDragPiece: () => !answered,
                boardStyle: { borderRadius: "4px", overflow: "hidden" },
                darkSquareStyle: { backgroundColor: "#4a7c59" },
                lightSquareStyle: { backgroundColor: "#f0d9b5" },
                showNotation: true,
                arrows,
                clearArrowsOnPositionChange: false,
                clearArrowsOnClick: false,
                squareStyles,
                onPieceDrop: handleDrop,
              }}
            />
          </div>
        </div>

        {/* ── Info panel ───────────────────────────────────────────────────── */}
        <div className="flex flex-col flex-1 p-5 gap-4 min-w-0 overflow-y-auto">
          {/* Header */}
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 mb-0.5">
                <Target className="w-3.5 h-3.5 text-primary" />
                <p className="text-[11px] uppercase tracking-widest text-primary font-semibold">
                  {t("blunder.title")}
                </p>
              </div>
              <p className="text-xs text-muted-foreground">
                {t("blunder.errorOf", { cur: index + 1, total: totalErrors })}
              </p>
            </div>
            <button
              onClick={onClose}
              className="text-muted-foreground hover:text-foreground transition-colors p-1.5 rounded-md hover:bg-secondary"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Blunder info card */}
          <div className="border border-red-500/20 rounded-xl p-3.5 bg-red-500/5">
            <p className="text-[10px] uppercase tracking-widest text-red-400/80 font-semibold mb-1.5">
              {t("blunder.moveNum", { side: whoPlayed, num: blunder.moveNum })}
            </p>
            <div className="flex items-baseline gap-2">
              <span className="text-red-400 font-bold text-lg">
                {blunder.qualityEmoji}{" "}
                {prefixForMove(blunder.moveNum, blunder.side)}
                {blunder.san}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {translateQuality(blunder.quality, lang)}
                {blunder.cpLost ? ` (−${blunder.cpLost} cp)` : ""}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground mt-1.5">
              {t("blunder.redArrowHint")}
            </p>
          </div>

          {/* Puzzle prompt / result */}
          {!answered ? (
            <div className="flex-1 flex flex-col justify-center gap-4">
              <div className="text-center">
                <p className="text-[15px] font-semibold text-foreground mb-1.5">
                  {t("blunder.prompt", { side: whoPlayed })}
                </p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {t("blunder.dragHint")}
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleSkip}
                className="self-center text-muted-foreground text-xs gap-1.5"
              >
                <SkipForward className="w-3.5 h-3.5" />
                {t("blunder.showAnswer")}
              </Button>
            </div>
          ) : (
            <div className="flex-1 flex flex-col gap-3">
              {/* Result badge */}
              {playerMoveSan ? (
                <div
                  className={`rounded-xl p-3.5 border ${
                    isCorrect
                      ? "border-green-500/30 bg-green-500/10"
                      : "border-orange-500/30 bg-orange-500/8"
                  }`}
                >
                  <p
                    className={`text-sm font-bold mb-1 ${isCorrect ? "text-green-400" : "text-orange-400"}`}
                  >
                    {isCorrect ? t("blunder.correct") : t("blunder.notQuite")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t("blunder.youPlayed")}{" "}
                    <strong
                      className={`${isCorrect ? "text-green-300" : "text-orange-300"}`}
                    >
                      {playerMoveSan}
                    </strong>
                  </p>
                </div>
              ) : (
                <div className="rounded-xl p-3.5 border border-border bg-secondary/20">
                  <p className="text-xs text-muted-foreground">
                    {t("blunder.answerRevealed")}
                  </p>
                </div>
              )}

              {/* Best move */}
              <div className="rounded-xl border border-green-500/25 p-3.5 bg-green-500/5">
                <p className="text-[10px] uppercase tracking-widest text-green-400/80 font-semibold mb-1.5">
                  {t("blunder.bestMove")}
                </p>
                <p className="text-2xl font-bold text-green-300 tracking-wide">
                  {prefixForMove(blunder.moveNum, blunder.side)}
                  {blunder.bestSan}
                </p>
                <p className="text-xs text-muted-foreground mt-1.5">
                  {t("blunder.greenArrowHint")}
                </p>
              </div>

              {/* AI Explanation + Voice */}
              <div className="space-y-2">
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={aiLoading}
                    onClick={handleExplainBlunder}
                    className="flex-1 text-xs gap-1.5 border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200"
                  >
                    {aiLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <BrainCircuit className="w-3.5 h-3.5" />
                    )}
                    {t("blunder.explainBtn")}
                  </Button>
                  {aiExplanation && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        speakingId === `blunder-review-${index}`
                          ? stop()
                          : speak(aiExplanation, `blunder-review-${index}`)
                      }
                      title={t("common.speakStop")}
                    >
                      {loadingId === `blunder-review-${index}` ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                      ) : speakingId === `blunder-review-${index}` ? (
                        <Square className="w-3.5 h-3.5 text-amber-400" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
                      )}
                    </Button>
                  )}
                </div>

                {aiError && (
                  <p className="text-xs text-red-400 rounded-lg border border-red-500/30 bg-red-950/30 p-2.5">
                    {aiError}
                  </p>
                )}

                {aiExplanation && (
                  <div className="rounded-xl border border-border bg-secondary/40 p-3 text-xs leading-relaxed prose prose-invert max-w-none prose-p:my-1 prose-li:my-0.5">
                    <ReactMarkdown skipHtml>
                      {tablesToLists(stripBoardMarkers(aiExplanation))}
                    </ReactMarkdown>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Progress dots */}
          {totalErrors > 1 && (
            <div className="flex flex-wrap gap-1.5 justify-center py-1">
              {blunders.map((b, index_) => (
                <button
                  key={b.id}
                  onClick={() => jumpTo(index_)}
                  title={`${b.side === "w" ? "White" : "Black"} move ${b.moveNum}: ${b.san} (${b.quality})`}
                  className={`w-2.5 h-2.5 rounded-full transition-all ${
                    index_ === index
                      ? "ring-2 ring-primary ring-offset-1 ring-offset-card bg-primary scale-110"
                      : b.quality === "Blunder"
                        ? "bg-red-500/50 hover:bg-red-500/80"
                        : "bg-orange-500/50 hover:bg-orange-500/80"
                  }`}
                />
              ))}
            </div>
          )}

          {/* Navigation */}
          <div className="flex items-center justify-between pt-3 border-t border-border">
            <Button
              variant="ghost"
              size="sm"
              onClick={handlePrevious}
              disabled={index === 0}
              className="text-muted-foreground gap-1"
            >
              <ChevronLeft className="w-4 h-4" />
              {t("common.prev")}
            </Button>

            <Button
              variant={answered ? "default" : "ghost"}
              size="sm"
              onClick={handleNext}
              disabled={!answered && !isLastItem}
              className={`gap-1 ${!answered ? "text-muted-foreground" : ""}`}
            >
              {isLastItem ? t("common.finish") : t("common.next")}
              {!isLastItem && <ChevronRight className="w-4 h-4" />}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default BlunderReviewMode;
