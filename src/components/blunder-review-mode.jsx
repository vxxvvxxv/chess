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
  Lightbulb,
  Swords,
  AlertTriangle,
  Sparkles,
  CheckCircle2,
} from "lucide-react";
import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { Chessboard } from "react-chessboard";
import ReactMarkdown from "react-markdown";

import { Button } from "@/components/ui/button";
import useI18n from "@/hooks/use-i18n";
import useTts from "@/hooks/use-tts";
import { stripBoardMarkers } from "@/lib/board-annotations";
import { pvToSan } from "@/lib/chess-helpers";
import { translateQuality, translateSide } from "@/lib/i18n";
import { tablesToLists } from "@/lib/markdown-tables";
import { prefixForMove } from "@/lib/move-notation";
import { askActiveCoachOnce } from "@/lib/quick-ai";
import { getCoachLanguage, getElo, getTtsSettings } from "@/lib/settings";
import { computeSolveQuality } from "@/lib/srs";
import { getStockfishEngine } from "@/lib/stockfish";
import { speakText, stopSpeaking } from "@/lib/tts";

const MAX_ATTEMPTS = 3;
const STRONG_ALTERNATIVE_CP_THRESHOLD = 35;

// ── helpers ───────────────────────────────────────────────────────────────────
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

/**
 * Build playable frames for a line starting at `startFen`:
 * frames[0] = { fen: startFen, move: null }
 * frames[k] = { fen, move: { from, to, san } }
 */
const buildLineFrames = (startFen, sanMoves = []) => {
  const frames = [];
  if (!startFen) return frames;
  try {
    const g = new Chess(startFen);
    frames.push({ fen: g.fen(), move: null });
    for (const san of sanMoves) {
      if (!san) break;
      const mv = g.move(san);
      if (!mv) break;
      frames.push({
        fen: g.fen(),
        move: { from: mv.from, to: mv.to, san: mv.san },
      });
    }
  } catch {
    /* invalid FEN */
  }
  return frames;
};

const normalizeEvalForPlayer = (result, fenTurn, playerSide) => {
  if (!result) return null;
  if (result.isMate && result.mateIn !== null && result.mateIn !== undefined) {
    const givingMate = result.mateIn > 0;
    const whiteScore =
      fenTurn === "w" ? (givingMate ? 30000 : -30000) : givingMate ? -30000 : 30000;
    return playerSide === "w" ? whiteScore : -whiteScore;
  }
  if (result.scoreCp === null || result.scoreCp === undefined) return null;
  const whiteScore = fenTurn === "w" ? result.scoreCp : -result.scoreCp;
  return playerSide === "w" ? whiteScore : -whiteScore;
};

// ── BlunderReviewMode ─────────────────────────────────────────────────────────
// Interactive coach drill for mistakes/blunders:
// - Up to 3 attempts + Stockfish strong-alternative check (<= 35 cp loss)
// - 2-step hints (highlight piece -> reveal answer)
// - Deterministic 0-token explanation + interactive Punishment / Best line player
// - "Play vs Stockfish" sparring launch + SM-2 SRS tracking + cached AI explanations
const BlunderReviewMode = ({
  blunders = [],
  onClose,
  onPracticeFromPosition = null,
  onBlunderReviewed = null,
  onCacheAiExplanation = null,
  title = null,
  boardTheme = null,
}) => {
  const { lang, t } = useI18n();
  const [index, setIndex] = useState(0);
  const [answered, setAnswered] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [hintLevel, setHintLevel] = useState(0); // 0 = none, 1 = piece square, 2 = revealed
  const [checkingAlt, setCheckingAlt] = useState(false);
  const [attemptFeedback, setAttemptFeedback] = useState(null); // { type, text }
  const [playerMoveSan, setPlayerMoveSan] = useState(null);
  const [isCorrect, setIsCorrect] = useState(false);
  const [isAlternative, setIsAlternative] = useState(false);
  const [selectedSquare, setSelectedSquare] = useState(null);

  // Interactive line playback mode: "position" | "punishment" | "best"
  const [lineMode, setLineMode] = useState("position");
  const [lineStep, setLineStep] = useState(0);

  const [aiExplanation, setAiExplanation] = useState("");
  const [aiError, setAiError] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [srsFeedback, setSrsFeedback] = useState(null);
  const { speakingId, loadingId, speak, stop } = useTts();

  const aiRequestIdReference = useRef(0);
  const reviewedThisSessionRef = useRef(new Set());

  const blunder = blunders[index] ?? null;

  useEffect(() => {
    aiRequestIdReference.current += 1;
    setAnswered(false);
    setAttempts(0);
    setHintLevel(0);
    setCheckingAlt(false);
    setAttemptFeedback(null);
    setPlayerMoveSan(null);
    setIsCorrect(false);
    setIsAlternative(false);
    setSelectedSquare(null);
    setLineMode("position");
    setLineStep(0);
    setAiExplanation(blunder?.aiExplanation || "");
    setAiError("");
    setAiLoading(false);
    setSrsFeedback(null);
    stopSpeaking();
    return () => {
      aiRequestIdReference.current += 1;
      stopSpeaking();
    };
  }, [index, blunder?.id, blunder?.aiExplanation]);

  const blunderSquares = useMemo(
    () => (blunder ? getMoveSquares(blunder.preFen, blunder.san) : null),
    [blunder],
  );
  const bestSquares = useMemo(
    () =>
      blunder?.bestSan ? getMoveSquares(blunder.preFen, blunder.bestSan) : null,
    [blunder],
  );

  // Line frames for Punishment (starts with the played blunder move, then punishmentLine)
  const punishmentFrames = useMemo(() => {
    if (!blunder?.preFen || !blunder?.san) return [];
    const seq = [
      blunder.san,
      ...(Array.isArray(blunder.punishmentLine) ? blunder.punishmentLine : []),
    ];
    return buildLineFrames(blunder.preFen, seq);
  }, [blunder]);

  // Line frames for Best line (starts from preFen)
  const bestFrames = useMemo(() => {
    if (!blunder?.preFen) return [];
    const seq =
      Array.isArray(blunder.bestLine) && blunder.bestLine.length > 0
        ? blunder.bestLine
        : blunder.bestSan
          ? [blunder.bestSan]
          : [];
    return buildLineFrames(blunder.preFen, seq);
  }, [blunder]);

  const activeLineFrames =
    lineMode === "punishment"
      ? punishmentFrames
      : lineMode === "best"
        ? bestFrames
        : [];
  const activeFrame =
    lineMode !== "position" && activeLineFrames.length > 0
      ? activeLineFrames[Math.min(lineStep, activeLineFrames.length - 1)]
      : null;

  const displayFen = activeFrame?.fen || blunder?.preFen || "";

  const arrows = useMemo(() => {
    if (activeFrame?.move) {
      return [
        {
          startSquare: activeFrame.move.from,
          endSquare: activeFrame.move.to,
          color: lineMode === "punishment" ? "#ef4444" : "#22c55e",
        },
      ];
    }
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
  }, [activeFrame, lineMode, answered, blunderSquares, bestSquares]);

  const squareStyles = useMemo(() => {
    const styles = {};
    if (activeFrame?.move) {
      const bg =
        lineMode === "punishment"
          ? "rgba(239,68,68,0.28)"
          : "rgba(34,197,94,0.28)";
      styles[activeFrame.move.from] = { backgroundColor: bg };
      styles[activeFrame.move.to] = { backgroundColor: bg };
      return styles;
    }
    if (answered && bestSquares) {
      styles[bestSquares.from] = { backgroundColor: "rgba(34,197,94,0.25)" };
      styles[bestSquares.to] = { backgroundColor: "rgba(34,197,94,0.35)" };
    } else if (!answered) {
      if (blunderSquares) {
        styles[blunderSquares.from] = { backgroundColor: "rgba(239,68,68,0.22)" };
        styles[blunderSquares.to] = { backgroundColor: "rgba(239,68,68,0.32)" };
      }
      if (hintLevel >= 1 && bestSquares) {
        styles[bestSquares.from] = {
          backgroundColor: "rgba(6,182,212,0.45)",
          boxShadow: "inset 0 0 0 3px #06b6d4",
        };
      }
      if (selectedSquare) {
        styles[selectedSquare] = {
          ...(styles[selectedSquare] || {}),
          backgroundColor: "rgba(250,204,21,0.42)",
        };
      }
    }
    return styles;
  }, [
    activeFrame,
    lineMode,
    answered,
    blunderSquares,
    bestSquares,
    hintLevel,
    selectedSquare,
  ]);

  const recordOutcome = useCallback(
    async ({ solved, attemptsUsed, usedHint, alt = false, revealed = false }) => {
      if (!blunder?.id || reviewedThisSessionRef.current.has(blunder.id)) return;
      reviewedThisSessionRef.current.add(blunder.id);
      const q = computeSolveQuality({
        solved,
        attempts: attemptsUsed,
        usedHint,
        isAlternative: alt,
        revealedAnswer: revealed,
      });
      try {
        const updated = await onBlunderReviewed?.(blunder.id, q);
        if (updated?.srs) {
          setSrsFeedback(updated.srs);
        }
      } catch {
        /* non-blocking */
      }
    },
    [blunder?.id, onBlunderReviewed],
  );

  // ── Early return after all hooks ──────────────────────────────────────────
  if (!blunder) return null;

  const isLastItem = index === blunders.length - 1;
  const totalErrors = blunders.length;
  const orientation = blunder.side === "w" ? "white" : "black";
  const whoPlayed = translateSide(blunder.side, lang);
  const deterministicReason =
    lang === "ru" ? blunder.shortReasonRu : blunder.shortReasonEn;
  const themeLabel = blunder.primaryTheme
    ? t(`coach.theme.${blunder.primaryTheme}`)
    : null;

  const evaluateCandidateMove = async (from, to) => {
    if (answered || checkingAlt || lineMode !== "position") return false;
    let move = null;
    let nextFen = null;
    try {
      const g = new Chess(blunder.preFen);
      move = g.move({ from, to, promotion: "q" });
      if (!move) return false;
      nextFen = g.fen();
    } catch {
      return false;
    }

    setSelectedSquare(null);
    const nextAttempt = attempts + 1;

    // 1. Exact Stockfish #1 best move
    if (move.san === blunder.bestSan) {
      setPlayerMoveSan(move.san);
      setIsCorrect(true);
      setIsAlternative(false);
      setAnswered(true);
      setAttemptFeedback(null);
      recordOutcome({
        solved: true,
        attemptsUsed: nextAttempt,
        usedHint: hintLevel >= 1,
      });
      return true;
    }

    // 2. Same blunder repeated
    if (move.san === blunder.san) {
      setAttempts(nextAttempt);
      if (nextAttempt >= MAX_ATTEMPTS) {
        setPlayerMoveSan(move.san);
        setIsCorrect(false);
        setAnswered(true);
        recordOutcome({ solved: false, attemptsUsed: nextAttempt, usedHint: hintLevel >= 1 });
      } else {
        setAttemptFeedback({
          type: "warn",
          text: t("blunder.sameMistake", {
            san: move.san,
            left: MAX_ATTEMPTS - nextAttempt,
          }),
        });
      }
      return false;
    }

    // 3. Check whether the candidate is a strong Stockfish alternative (<= 35 cp loss)
    const requestId = aiRequestIdReference.current;
    setCheckingAlt(true);
    try {
      const sf = getStockfishEngine();
      let evalBeforePlayer =
        blunder.evalBeforeCp !== null && blunder.evalBeforeCp !== undefined
          ? blunder.side === "w"
            ? blunder.evalBeforeCp
            : -blunder.evalBeforeCp
          : null;
      if (evalBeforePlayer === null) {
        const preRes = await sf.analyze(blunder.preFen, 10, 1);
        evalBeforePlayer = normalizeEvalForPlayer(preRes, blunder.side, blunder.side);
      }
      const postRes = await sf.analyze(nextFen, 10, 1);
      if (aiRequestIdReference.current !== requestId) return false;

      const oppTurn = blunder.side === "w" ? "b" : "w";
      const evalAfterPlayer = normalizeEvalForPlayer(postRes, oppTurn, blunder.side);
      const cpLoss =
        evalBeforePlayer !== null && evalAfterPlayer !== null
          ? Math.max(0, evalBeforePlayer - evalAfterPlayer)
          : null;

      if (cpLoss !== null && cpLoss <= STRONG_ALTERNATIVE_CP_THRESHOLD) {
        setPlayerMoveSan(move.san);
        setIsCorrect(true);
        setIsAlternative(true);
        setAnswered(true);
        setAttemptFeedback(null);
        recordOutcome({
          solved: true,
          attemptsUsed: nextAttempt,
          usedHint: hintLevel >= 1,
          alt: true,
        });
        return true;
      }

      setAttempts(nextAttempt);
      if (nextAttempt >= MAX_ATTEMPTS) {
        setPlayerMoveSan(move.san);
        setIsCorrect(false);
        setIsAlternative(false);
        setAnswered(true);
        setAttemptFeedback(null);
        recordOutcome({ solved: false, attemptsUsed: nextAttempt, usedHint: hintLevel >= 1 });
      } else {
        const lossLabel =
          cpLoss !== null ? ` (−${(cpLoss / 100).toFixed(1)})` : "";
        setAttemptFeedback({
          type: "error",
          text: t("blunder.tryAgain", {
            san: move.san,
            loss: lossLabel,
            left: MAX_ATTEMPTS - nextAttempt,
          }),
        });
      }
      return false;
    } catch {
      // Engine busy/unavailable: fall back to strict attempt count
      setAttempts(nextAttempt);
      if (nextAttempt >= MAX_ATTEMPTS) {
        setPlayerMoveSan(move.san);
        setIsCorrect(false);
        setAnswered(true);
        recordOutcome({ solved: false, attemptsUsed: nextAttempt, usedHint: hintLevel >= 1 });
      } else {
        setAttemptFeedback({
          type: "error",
          text: t("blunder.tryAgain", {
            san: move.san,
            loss: "",
            left: MAX_ATTEMPTS - nextAttempt,
          }),
        });
      }
      return false;
    } finally {
      if (aiRequestIdReference.current === requestId) {
        setCheckingAlt(false);
      }
    }
  };

  const handleDrop = ({ sourceSquare, targetSquare }) => {
    if (answered || checkingAlt || lineMode !== "position") return false;
    // Validate legality synchronously for react-chessboard, evaluate asynchronously
    try {
      const g = new Chess(blunder.preFen);
      const mv = g.move({ from: sourceSquare, to: targetSquare, promotion: "q" });
      if (!mv) return false;
    } catch {
      return false;
    }
    evaluateCandidateMove(sourceSquare, targetSquare);
    return true;
  };

  const handleSquareClick = ({ square }) => {
    if (answered || checkingAlt || lineMode !== "position") return;
    if (selectedSquare) {
      if (selectedSquare === square) {
        setSelectedSquare(null);
        return;
      }
      try {
        const g = new Chess(blunder.preFen);
        const mv = g.move({ from: selectedSquare, to: square, promotion: "q" });
        if (mv) {
          evaluateCandidateMove(selectedSquare, square);
          return;
        }
      } catch {
        /* not a legal move — fall through to reselect */
      }
    }
    try {
      const g = new Chess(blunder.preFen);
      const piece = g.get(square);
      if (piece && piece.color === g.turn()) {
        setSelectedSquare(square);
      } else {
        setSelectedSquare(null);
      }
    } catch {
      setSelectedSquare(null);
    }
  };

  const handleHint = () => {
    if (answered) return;
    if (hintLevel === 0) {
      setHintLevel(1);
    } else {
      handleSkip();
    }
  };

  const handleSkip = () => {
    setHintLevel(2);
    setAnswered(true);
    setPlayerMoveSan(null);
    setIsCorrect(false);
    setIsAlternative(false);
    recordOutcome({
      solved: false,
      attemptsUsed: attempts + 1,
      usedHint: true,
      revealed: true,
    });
  };

  const handleSwitchLine = (nextMode) => {
    setLineMode(nextMode);
    if (nextMode === "position") {
      setLineStep(0);
    } else {
      setLineStep(1);
    }
  };

  const handleNext = () => {
    if (isLastItem) {
      onClose();
      return;
    }
    setIndex((i) => i + 1);
  };

  const handlePrevious = () => {
    if (index === 0) return;
    setIndex((i) => i - 1);
  };

  const handleExplainBlunder = async () => {
    if (!blunder || aiLoading) return;
    const requestId = aiRequestIdReference.current;
    const isStale = () => aiRequestIdReference.current !== requestId;
    setAiLoading(true);
    setAiError("");
    try {
      let punishmentLine = Array.isArray(blunder.punishmentLine)
        ? blunder.punishmentLine.join(" ")
        : "";
      let bestLine =
        Array.isArray(blunder.bestLine) && blunder.bestLine.length > 0
          ? blunder.bestLine.join(" ")
          : blunder.bestSan || "";

      if (!punishmentLine || !bestLine) {
        try {
          const sf = getStockfishEngine();
          const postGame = new Chess(blunder.preFen);
          postGame.move(blunder.san);
          const preResult = await sf.analyze(blunder.preFen, 12, 1);
          const postResult = await sf.analyze(postGame.fen(), 12, 1);
          const bestSans = pvToSan(blunder.preFen, preResult?.pv || []);
          const punishSans = pvToSan(postGame.fen(), postResult?.pv || []);
          if (bestSans.length > 0) bestLine = bestSans.join(" ");
          if (punishSans.length > 0) punishmentLine = punishSans.join(" ");
        } catch {
          /* proceed with existing metadata */
        }
      }

      const language = getCoachLanguage();
      const elo = getElo();
      const prompt =
        language === "ru"
          ? [
              `Ученик (~${elo} ELO) разбирает ошибку из своей партии. Ход ${blunder.moveNum} (${blunder.side === "w" ? "Белые" : "Чёрные"}): сыграно ${blunder.san} (${blunder.quality}, потеря ${blunder.cpLost ?? "?"} сантипешек).`,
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
      if (blunder.id && text) {
        onCacheAiExplanation?.(blunder.id, text);
      }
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 dark:bg-black/80 backdrop-blur-sm p-3 sm:p-5 animate-in fade-in duration-200">
      <div className="bg-card border border-border rounded-2xl shadow-2xl animate-in fade-in zoom-in-95 duration-200 flex flex-col lg:flex-row w-full max-w-255 max-h-[95vh] overflow-hidden">
        {/* ── Board section ────────────────────────────────────────────────── */}
        <div className="lg:shrink-0 lg:w-130 flex flex-col items-center justify-center p-3 sm:p-5 bg-muted/60 dark:bg-black/30">
          {/* Board header */}
          <div className="w-full mb-2 flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground font-medium truncate">
              {lineMode === "punishment" ? (
                <span className="text-red-600 dark:text-red-400 font-semibold">
                  {t("blunder.linePunishment")} ({lineStep}/
                  {Math.max(0, punishmentFrames.length - 1)})
                </span>
              ) : lineMode === "best" ? (
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                  {t("blunder.lineBest")} ({lineStep}/
                  {Math.max(0, bestFrames.length - 1)})
                </span>
              ) : answered ? (
                <span className="text-emerald-700 dark:text-green-400 font-semibold">
                  {t("blunder.bestShown")}
                </span>
              ) : (
                <span className="text-red-600 dark:text-red-400 font-semibold">
                  {t("blunder.blunderLabel")} {blunder.qualityEmoji}{" "}
                  {prefixForMove(blunder.moveNum, blunder.side)}
                  {blunder.san}
                </span>
              )}
            </span>
            <span className="text-[10px] text-muted-foreground/70 uppercase tracking-wider shrink-0">
              {t("quiz.toMove", { side: whoPlayed })}
            </span>
          </div>

          {/* The board */}
          <div
            className="w-full"
            style={{ maxWidth: "min(100%, calc(95vh - 260px))" }}
          >
            <Chessboard
              options={{
                id: "blunder-review-board",
                position: displayFen,
                boardOrientation: orientation,
                allowDragging: !answered && !checkingAlt && lineMode === "position",
                canDragPiece: () =>
                  !answered && !checkingAlt && lineMode === "position",
                boardStyle: { borderRadius: "4px", overflow: "hidden" },
                darkSquareStyle: {
                  backgroundColor:
                    boardTheme?.darkSquare || "var(--board-dark, #4a7c59)",
                },
                lightSquareStyle: {
                  backgroundColor:
                    boardTheme?.lightSquare || "var(--board-light, #f0d9b5)",
                },
                showNotation: true,
                arrows,
                clearArrowsOnPositionChange: false,
                clearArrowsOnClick: false,
                squareStyles,
                onPieceDrop: handleDrop,
                onSquareClick: handleSquareClick,
              }}
            />
          </div>

          {/* Built-in interactive line player (Punishment vs Best line) */}
          {answered && (punishmentFrames.length > 1 || bestFrames.length > 1) && (
            <div className="w-full mt-3 flex flex-col gap-2">
              <div className="flex items-center justify-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => handleSwitchLine("position")}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                    lineMode === "position"
                      ? "bg-secondary border-primary text-foreground"
                      : "border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t("blunder.tabPosition")}
                </button>
                {punishmentFrames.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleSwitchLine("punishment")}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                      lineMode === "punishment"
                        ? "bg-red-100 border-red-400 text-red-800 dark:bg-red-500/20 dark:border-red-500/60 dark:text-red-300"
                        : "border-border text-muted-foreground hover:text-red-700 dark:hover:text-red-300"
                    }`}
                  >
                    {t("blunder.tabPunishment")}
                  </button>
                )}
                {bestFrames.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleSwitchLine("best")}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                      lineMode === "best"
                        ? "bg-emerald-100 border-emerald-400 text-emerald-800 dark:bg-emerald-500/20 dark:border-emerald-500/60 dark:text-emerald-300"
                        : "border-border text-muted-foreground hover:text-emerald-700 dark:hover:text-emerald-300"
                    }`}
                  >
                    {t("blunder.tabBestLine")}
                  </button>
                )}
              </div>

              {lineMode !== "position" && activeLineFrames.length > 1 && (
                <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-secondary/60 border border-border text-xs">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2"
                    disabled={lineStep <= 0}
                    onClick={() => setLineStep((s) => Math.max(0, s - 1))}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </Button>
                  <div className="flex-1 flex flex-wrap justify-center gap-1 font-mono text-[11px]">
                    {activeLineFrames.slice(1).map((f, idx) => {
                      const stepNum = idx + 1;
                      const isCur = stepNum === lineStep;
                      return (
                        <button
                          key={`${lineMode}-${stepNum}-${f.move?.san}`}
                          type="button"
                          onClick={() => setLineStep(stepNum)}
                          className={`px-1.5 py-0.5 rounded transition-colors ${
                            isCur
                              ? lineMode === "punishment"
                                ? "bg-red-100 text-red-900 dark:bg-red-500/30 dark:text-red-200 font-bold"
                                : "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/30 dark:text-emerald-200 font-bold"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {f.move?.san}
                        </button>
                      );
                    })}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2"
                    disabled={lineStep >= activeLineFrames.length - 1}
                    onClick={() =>
                      setLineStep((s) =>
                        Math.min(activeLineFrames.length - 1, s + 1),
                      )
                    }
                  >
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* ── Info panel ───────────────────────────────────────────────────── */}
        <div className="flex flex-col flex-1 p-5 gap-3.5 min-w-0 overflow-y-auto">
          {/* Header */}
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 mb-0.5">
                <Target className="w-3.5 h-3.5 text-primary" />
                <p className="text-[11px] uppercase tracking-widest text-primary font-semibold">
                  {title || t("blunder.title")}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-xs text-muted-foreground">
                  {t("blunder.errorOf", { cur: index + 1, total: totalErrors })}
                </p>
                {themeLabel && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded-full border border-amber-400/60 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300 font-medium">
                    {themeLabel}
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("common.close")}
              className="text-muted-foreground hover:text-foreground transition-colors p-1.5 rounded-md hover:bg-secondary"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Blunder info card */}
          <div className="border border-red-300 dark:border-red-500/20 rounded-xl p-3 bg-red-50/70 dark:bg-red-500/5">
            <p className="text-[10px] uppercase tracking-widest text-red-700 dark:text-red-400/80 font-semibold mb-1">
              {t("blunder.moveNum", { side: whoPlayed, num: blunder.moveNum })}
            </p>
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-red-700 dark:text-red-400 font-bold text-lg">
                {blunder.qualityEmoji}{" "}
                {prefixForMove(blunder.moveNum, blunder.side)}
                {blunder.san}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {translateQuality(blunder.quality, lang)}
                {blunder.cpLost ? ` (−${(blunder.cpLost / 100).toFixed(1)})` : ""}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground mt-1">
              {t("blunder.redArrowHint")}
            </p>
          </div>

          {/* Puzzle prompt / result */}
          {!answered ? (
            <div className="flex-1 flex flex-col justify-center gap-3">
              <div className="text-center">
                <p className="text-[15px] font-semibold text-foreground mb-1">
                  {t("blunder.prompt", { side: whoPlayed })}
                </p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {t("blunder.dragHintAttempts", {
                    left: Math.max(1, MAX_ATTEMPTS - attempts),
                  })}
                </p>
              </div>

              {checkingAlt && (
                <div className="flex items-center justify-center gap-2 text-xs text-cyan-700 dark:text-cyan-300 py-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{t("blunder.checkingAlt")}</span>
                </div>
              )}

              {hintLevel === 1 && bestSquares && (
                <div className="rounded-lg border border-cyan-300 bg-cyan-50 p-2.5 text-xs text-cyan-900 dark:border-cyan-500/30 dark:bg-cyan-500/10 dark:text-cyan-200 flex items-center gap-2">
                  <Lightbulb className="w-4 h-4 shrink-0 text-cyan-600 dark:text-cyan-400" />
                  <span>
                    {t("blunder.hintSquare", {
                      square: bestSquares.from.toUpperCase(),
                    })}
                  </span>
                </div>
              )}

              {attemptFeedback && (
                <div className="rounded-lg border border-orange-300 bg-orange-50 p-2.5 text-xs text-orange-900 dark:border-orange-500/30 dark:bg-orange-500/10 dark:text-orange-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-orange-600 dark:text-orange-400" />
                  <span>{attemptFeedback.text}</span>
                </div>
              )}

              <div className="flex items-center justify-center gap-2 flex-wrap pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={checkingAlt}
                  onClick={handleHint}
                  className="text-xs gap-1.5 border-cyan-600/40 bg-cyan-50 text-cyan-800 hover:bg-cyan-100 hover:text-cyan-950 dark:border-cyan-500/40 dark:bg-transparent dark:text-cyan-300 dark:hover:bg-cyan-500/15"
                >
                  <Lightbulb className="w-3.5 h-3.5" />
                  {hintLevel === 0
                    ? t("blunder.hintPiece")
                    : t("blunder.showAnswer")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={checkingAlt}
                  onClick={handleSkip}
                  className="text-muted-foreground text-xs gap-1.5"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  {t("blunder.showAnswer")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col gap-3">
              {/* Result badge */}
              {playerMoveSan ? (
                <div
                  className={`rounded-xl p-3 border ${
                    isCorrect
                      ? "border-green-500/30 bg-green-500/10"
                      : "border-orange-500/30 bg-orange-500/8"
                  }`}
                >
                  <p
                    className={`text-sm font-bold mb-0.5 flex items-center gap-1.5 ${
                      isCorrect
                        ? "text-emerald-700 dark:text-green-400"
                        : "text-orange-700 dark:text-orange-400"
                    }`}
                  >
                    {isAlternative ? (
                      <>
                        <Sparkles className="w-4 h-4" />
                        {t("blunder.strongAlt")}
                      </>
                    ) : isCorrect ? (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        {t("blunder.correct")}
                      </>
                    ) : (
                      t("blunder.notQuite")
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t("blunder.youPlayed")}{" "}
                    <strong
                      className={
                        isCorrect
                          ? "text-emerald-800 dark:text-green-300"
                          : "text-orange-800 dark:text-orange-300"
                      }
                    >
                      {playerMoveSan}
                    </strong>
                    {srsFeedback && (
                      <span className="ml-2 text-[11px] text-cyan-700 dark:text-cyan-300">
                        ·{" "}
                        {t("blunder.srsNext", {
                          days: srsFeedback.intervalDays,
                        })}
                      </span>
                    )}
                  </p>
                </div>
              ) : (
                <div className="rounded-xl p-3 border border-border bg-secondary/40">
                  <p className="text-xs text-muted-foreground">
                    {t("blunder.answerRevealed")}
                  </p>
                </div>
              )}

              {/* Best move + deterministic 0-token explanation */}
              <div className="rounded-xl border border-emerald-300 dark:border-green-500/25 p-3 bg-emerald-50/70 dark:bg-green-500/5">
                <p className="text-[10px] uppercase tracking-widest text-emerald-700 dark:text-green-400/80 font-semibold mb-1">
                  {t("blunder.bestMove")}
                </p>
                <div className="flex items-baseline gap-3 flex-wrap">
                  <p className="text-xl font-bold text-emerald-800 dark:text-green-300 tracking-wide">
                    {prefixForMove(blunder.moveNum, blunder.side)}
                    {blunder.bestSan}
                  </p>
                  {bestFrames.length > 2 && (
                    <span className="text-[11px] font-mono text-muted-foreground">
                      {bestFrames
                        .slice(1, 5)
                        .map((f) => f.move?.san)
                        .join(" ")}
                    </span>
                  )}
                </div>
                {deterministicReason && (
                  <p className="text-xs text-foreground/90 mt-2 leading-relaxed">
                    {deterministicReason}
                  </p>
                )}
              </div>

              {/* Sparring vs Stockfish + AI Explanation */}
              <div className="space-y-2">
                {typeof onPracticeFromPosition === "function" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onPracticeFromPosition(blunder)}
                    className="w-full text-xs gap-1.5 border-emerald-500/50 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 hover:text-emerald-950 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:hover:bg-emerald-500/20 dark:text-emerald-200"
                  >
                    <Swords className="w-3.5 h-3.5" />
                    {t("blunder.playVsStockfish")}
                  </Button>
                )}

                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={aiLoading}
                    onClick={handleExplainBlunder}
                    className="flex-1 text-xs gap-1.5 border-amber-500/50 bg-amber-50 hover:bg-amber-100 text-amber-900 hover:text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/10 dark:hover:bg-amber-500/20 dark:text-amber-200"
                  >
                    {aiLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <BrainCircuit className="w-3.5 h-3.5" />
                    )}
                    {aiExplanation
                      ? t("blunder.explainAgainBtn")
                      : t("blunder.explainBtn")}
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
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-600 dark:text-cyan-400" />
                      ) : speakingId === `blunder-review-${index}` ? (
                        <Square className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                      )}
                    </Button>
                  )}
                </div>

                {aiError && (
                  <p className="text-xs text-red-700 dark:text-red-400 rounded-lg border border-red-300 bg-red-50 dark:border-red-500/30 dark:bg-red-950/30 p-2.5">
                    {aiError}
                  </p>
                )}

                {aiExplanation && (
                  <div className="rounded-xl border border-border bg-secondary/40 p-3 text-xs leading-relaxed prose dark:prose-invert max-w-none prose-p:my-1 prose-li:my-0.5">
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
                  key={b.id || `${b.moveNum}-${b.san}-${index_}`}
                  type="button"
                  onClick={() => setIndex(index_)}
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
              type="button"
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
              type="button"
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
