import { Chess } from "chess.js";
import {
  ArrowLeftRight,
  BookOpen,
  BrainCircuit,
  Loader2,
  RefreshCw,
  Square,
  Volume2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Chessboard } from "react-chessboard";
import ReactMarkdown from "react-markdown";

import { Button } from "@/components/ui/button";
import useI18n from "@/hooks/use-i18n";
import useTts from "@/hooks/use-tts";
import {
  translateCategory,
  translateDifficulty,
  translateSide,
} from "@/lib/i18n";
import {
  loadTutorialByFile,
  loadTutorialCatalog,
  normalizeSan,
} from "@/lib/opening-tutorials";
import { askActiveCoachOnce } from "@/lib/quick-ai";
import { getCoachLanguage, getElo, getTtsSettings } from "@/lib/settings";
import { stripBoardMarkers } from "@/lib/board-annotations";
import { tablesToLists } from "@/lib/markdown-tables";
import { speakText, stopSpeaking } from "@/lib/tts";

const CATEGORY_STYLE = {
  open: { color: "text-blue-400", emoji: "⚔️" },
  "semi-open": { color: "text-yellow-400", emoji: "🔀" },
  closed: { color: "text-purple-400", emoji: "🛡️" },
  flank: { color: "text-green-400", emoji: "🌀" },
};

const sideLabel = (side) => (side === "black" ? "Black" : "White");

const buildSquareStyles = (lastMoveSquares, focusSquares) => {
  const styles = {};

  for (const square of focusSquares) {
    styles[square] = {
      backgroundColor: "rgba(56, 189, 248, 0.18)",
      boxShadow: "inset 0 0 0 2px rgba(56, 189, 248, 0.5)",
    };
  }

  for (const square of Object.keys(lastMoveSquares)) {
    styles[square] = {
      ...(styles[square] ?? {}),
      backgroundColor: "rgba(250, 204, 21, 0.35)",
    };
  }

  return styles;
};

const buildCorrectionArrow = (fen, san) => {
  try {
    const preview = new Chess(fen);
    const move = preview.move(san);
    if (!move) return [];

    return [
      {
        startSquare: move.from,
        endSquare: move.to,
        color: "#22c55e",
      },
    ];
  } catch {
    return [];
  }
};

/**
 *
 */
export default function OpeningDrillMode({ onClose }) {
  const { lang, t } = useI18n();
  const chessReference = useRef(new Chess());
  const opponentTimeoutReference = useRef(null);
  const wrongMoveTimeoutReference = useRef(null);

  const [phase, setPhase] = useState("select");
  const [searchQuery, setSearchQuery] = useState("");
  const [catalog, setCatalog] = useState([]);
  const [catalogState, setCatalogState] = useState("loading");
  const [catalogError, setCatalogError] = useState("");

  const [tutorial, setTutorial] = useState(null);
  const [tutorialState, setTutorialState] = useState("idle");
  const [tutorialError, setTutorialError] = useState("");

  const [fen, setFen] = useState(chessReference.current.fen());
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [status, setStatus] = useState("idle");
  const [lastMoveSquares, setLastMoveSquares] = useState({});
  const [correctionArrow, setCorrectionArrow] = useState([]);
  const [boardOrientation, setBoardOrientation] = useState("white");
  const [aiExplanation, setAiExplanation] = useState("");
  const [aiError, setAiError] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const { speakingId, loadingId, speak, stop } = useTts();
  // Bumped on tutorial reset/unmount so a late AI reply for a previous
  // tutorial is dropped instead of being shown or spoken.
  const aiRequestIdReference = useRef(0);

  useEffect(
    () => () => {
      aiRequestIdReference.current += 1;
      stopSpeaking();
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;

    const loadCatalog = async () => {
      setCatalogState("loading");
      setCatalogError("");

      try {
        const data = await loadTutorialCatalog(lang);
        if (cancelled) return;
        setCatalog(data.items);
        setCatalogState("ready");
      } catch (error) {
        if (cancelled) return;
        setCatalogError(
          error instanceof Error ? error.message : "Failed to load tutorials.",
        );
        setCatalogState("error");
      }
    };

    loadCatalog();

    return () => {
      cancelled = true;
      clearTimeout(opponentTimeoutReference.current);
      clearTimeout(wrongMoveTimeoutReference.current);
    };
  }, [lang]);

  const resetBoardState = useCallback((nextTutorial) => {
    chessReference.current = new Chess();
    setFen(chessReference.current.fen());
    setCurrentStepIndex(0);
    setStatus("idle");
    setLastMoveSquares({});
    setCorrectionArrow([]);
    setBoardOrientation(nextTutorial.defaultOrientation);
    aiRequestIdReference.current += 1;
    setAiExplanation("");
    setAiError("");
    setAiLoading(false);
    stopSpeaking();
  }, []);

  const openTutorial = useCallback(
    async (entry) => {
      clearTimeout(opponentTimeoutReference.current);
      clearTimeout(wrongMoveTimeoutReference.current);
      setTutorialState("loading");
      setTutorialError("");

      try {
        const loadedTutorial = await loadTutorialByFile(entry.file);
        setTutorial(loadedTutorial);
        resetBoardState(loadedTutorial);
        setTutorialState("ready");
        setPhase("drill");
      } catch (error) {
        setTutorial(null);
        setTutorialError(
          error instanceof Error ? error.message : "Failed to open tutorial.",
        );
        setTutorialState("error");
        setPhase("select");
      }
    },
    [resetBoardState],
  );

  const restartTutorial = useCallback(() => {
    if (!tutorial) return;
    clearTimeout(opponentTimeoutReference.current);
    clearTimeout(wrongMoveTimeoutReference.current);
    resetBoardState(tutorial);
    setTutorialState("ready");
  }, [resetBoardState, tutorial]);

  const currentStep = tutorial?.steps[currentStepIndex] ?? null;
  const previousStep =
    tutorial && currentStepIndex > 0
      ? tutorial.steps[currentStepIndex - 1]
      : null;

  useEffect(() => {
    clearTimeout(opponentTimeoutReference.current);

    if (
      phase !== "drill" ||
      tutorialState !== "ready" ||
      !tutorial ||
      !currentStep ||
      currentStep.actor !== "opponent"
    ) {
      return undefined;
    }

    setStatus("opponent");

    opponentTimeoutReference.current = setTimeout(() => {
      try {
        const move = chessReference.current.move(currentStep.san);
        if (!move) {
          throw new Error(
            `The tutorial move ${currentStep.san} is illegal in the current position.`,
          );
        }

        setFen(chessReference.current.fen());
        setLastMoveSquares({ [move.from]: true, [move.to]: true });
        setCorrectionArrow([]);
        setCurrentStepIndex((index) => index + 1);

        if (currentStepIndex + 1 >= tutorial.steps.length) {
          setStatus("complete");
          return;
        }

        setStatus("idle");
      } catch (error) {
        setTutorialError(
          error instanceof Error
            ? error.message
            : "Failed to play tutorial move.",
        );
        setTutorialState("error");
      }
    }, 950);

    return () => clearTimeout(opponentTimeoutReference.current);
  }, [currentStep, currentStepIndex, phase, tutorial, tutorialState]);

  const handleDrop = useCallback(
    (from, to) => {
      if (
        tutorialState !== "ready" ||
        !tutorial ||
        !currentStep ||
        currentStep.actor !== "player" ||
        status === "complete"
      ) {
        return false;
      }

      let move;
      try {
        move = chessReference.current.move({ from, to, promotion: "q" });
        if (!move) return false;
      } catch {
        return false;
      }

      if (normalizeSan(move.san) === currentStep.san) {
        setFen(chessReference.current.fen());
        setLastMoveSquares({ [move.from]: true, [move.to]: true });
        setCorrectionArrow([]);
        setStatus("idle");
        setCurrentStepIndex((index) => index + 1);

        if (currentStepIndex + 1 >= tutorial.steps.length) {
          setStatus("complete");
        }

        return true;
      }

      chessReference.current.undo();
      setStatus("wrong");
      setCorrectionArrow(
        buildCorrectionArrow(chessReference.current.fen(), currentStep.san),
      );
      clearTimeout(wrongMoveTimeoutReference.current);
      wrongMoveTimeoutReference.current = setTimeout(() => {
        setStatus((value) => (value === "wrong" ? "idle" : value));
        setCorrectionArrow([]);
      }, 2200);
      return false;
    },
    [currentStep, currentStepIndex, status, tutorial, tutorialState],
  );

  const filteredCatalog = catalog.filter((entry) => {
    if (!searchQuery.trim()) return true;

    const query = searchQuery.toLowerCase();
    return [entry.title, entry.eco, entry.summary, ...(entry.tags ?? [])]
      .join(" ")
      .toLowerCase()
      .includes(query);
  });

  const progressPct = tutorial
    ? Math.round((currentStepIndex / tutorial.steps.length) * 100)
    : 0;

  const cat = CATEGORY_STYLE[tutorial?.category] ?? CATEGORY_STYLE.open;
  const displayArrows =
    correctionArrow.length > 0 ? correctionArrow : (currentStep?.arrows ?? []);
  const squareStyles = buildSquareStyles(
    lastMoveSquares,
    currentStep?.focusSquares ?? previousStep?.focusSquares ?? [],
  );

  const isPlayerTurn =
    tutorialState === "ready" &&
    status !== "complete" &&
    currentStep?.actor === "player";

  const statusMessage =
    status === "complete"
      ? (tutorial?.completionSummary ?? "Tutorial complete.")
      : status === "wrong"
        ? currentStep?.hint ||
          `Look again and find ${currentStep?.san ?? "the move"}.`
        : status === "opponent"
          ? `${sideLabel(tutorial?.side)}'s opponent demonstrates ${currentStep?.san}.`
          : currentStep?.instruction || "Follow the lesson step by step.";

  if (phase === "select") {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4 animate-in fade-in duration-200">
        <div className="bg-card border border-border rounded-2xl shadow-2xl animate-in fade-in zoom-in-95 duration-200 w-full max-w-4xl overflow-hidden flex flex-col max-h-[92vh]">
          <div className="flex items-center justify-between p-4 border-b border-border">
            <div>
              <p className="text-[10px] uppercase tracking-widest text-primary font-semibold">
                {t("opening.title")}
              </p>
              <h2 className="text-base font-semibold text-foreground mt-0.5">
                {t("opening.drillTitle")}
              </h2>
            </div>
            <button
              onClick={onClose}
              className="text-muted-foreground hover:text-foreground p-1 rounded-md hover:bg-secondary"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] min-h-0 flex-1">
            <div className="border-r border-border p-4 bg-black/10 space-y-4">
              <div className="rounded-xl border border-border bg-secondary/20 p-3 space-y-2">
                <p className="text-xs font-semibold text-foreground">
                  {t("opening.overview")}
                </p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {t("training.modOpeningDesc")}
                </p>
              </div>

              <div className="rounded-xl border border-border bg-secondary/20 p-3 space-y-2">
                <p className="text-xs font-semibold text-foreground">
                  {t("opening.search")}
                </p>
                <input
                  type="text"
                  placeholder={t("opening.search")}
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  className="w-full bg-secondary/50 border border-border rounded-md px-3 py-2 text-sm text-foreground placeholder-muted-foreground outline-none focus:border-primary/70 transition-colors"
                />
              </div>
            </div>

            <div className="min-h-0 flex flex-col">
              {catalogState === "loading" && (
                <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  {t("opening.loading")}
                </div>
              )}

              {catalogState === "error" && (
                <div className="flex-1 flex items-center justify-center p-6">
                  <div className="max-w-md rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300 space-y-3">
                    <p className="font-semibold text-red-200">
                      Could not load tutorial library
                    </p>
                    <p>{catalogError}</p>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => window.location.reload()}
                    >
                      <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                      Retry
                    </Button>
                  </div>
                </div>
              )}

              {catalogState === "ready" && (
                <div className="overflow-y-auto flex-1 p-3">
                  <div className="grid gap-3">
                    {filteredCatalog.map((entry) => {
                      const entryCategory =
                        CATEGORY_STYLE[entry.category] ??
                        CATEGORY_STYLE["semi-open"];

                      return (
                        <button
                          key={entry.id}
                          onClick={() => openTutorial(entry)}
                          className="w-full rounded-2xl border border-border bg-secondary/20 hover:bg-secondary/35 transition-colors p-4 text-left"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="space-y-2 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-lg">
                                  {entryCategory.emoji}
                                </span>
                                <span className="text-sm font-semibold text-foreground">
                                  {entry.title}
                                </span>
                                <span className="text-[10px] font-mono text-muted-foreground bg-secondary/60 px-1 rounded">
                                  {entry.eco}
                                </span>
                                <span
                                  className={`text-[10px] font-semibold uppercase tracking-wide ${entryCategory.color}`}
                                >
                                  {translateCategory(entry.category, lang)}
                                </span>
                              </div>
                              <p className="text-sm text-muted-foreground leading-relaxed">
                                {entry.summary}
                              </p>
                              <div className="flex items-center gap-2 flex-wrap text-[11px] text-muted-foreground">
                                <span className="rounded-full border border-border px-2 py-0.5">
                                  {t("opening.playAs", {
                                    side: translateSide(entry.side, lang),
                                  })}
                                </span>
                                <span className="rounded-full border border-border px-2 py-0.5">
                                  {t("opening.steps", { n: entry.stepCount })}
                                </span>
                                <span className="rounded-full border border-border px-2 py-0.5">
                                  {translateDifficulty(entry.difficulty, lang)}
                                </span>
                              </div>
                            </div>

                            <div className="shrink-0 text-primary text-xs font-semibold">
                              Open tutorial
                            </div>
                          </div>
                        </button>
                      );
                    })}

                    {filteredCatalog.length === 0 && (
                      <div className="rounded-2xl border border-border bg-secondary/20 p-6 text-center text-sm text-muted-foreground">
                        No tutorials match your search.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-card border border-border rounded-2xl shadow-2xl flex flex-col lg:flex-row gap-0 w-full max-w-295 overflow-hidden max-h-[95vh]">
        <div className="shrink-0 w-full lg:w-130 p-4 bg-black/20 border-b lg:border-b-0 lg:border-r border-border">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <p className="text-[10px] uppercase tracking-widest text-primary font-semibold">
                Opening Tutorial
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {tutorial?.title} · Play as {sideLabel(tutorial?.side)}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() =>
                  setBoardOrientation((value) =>
                    value === "white" ? "black" : "white",
                  )
                }
                className="text-muted-foreground hover:text-foreground p-1.5 rounded-md hover:bg-secondary"
                title="Flip board"
              >
                <ArrowLeftRight className="w-4 h-4" />
              </button>
              <button
                onClick={() => setPhase("select")}
                className="text-muted-foreground hover:text-foreground p-1.5 rounded-md hover:bg-secondary"
                title="Change tutorial"
              >
                <BookOpen className="w-4 h-4" />
              </button>
              <button
                onClick={onClose}
                className="text-muted-foreground hover:text-foreground p-1.5 rounded-md hover:bg-secondary"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="rounded-xl overflow-hidden shadow-2xl">
            <Chessboard
              options={{
                id: "opening-tutorial-board",
                position: fen,
                onPieceDrop: ({ sourceSquare, targetSquare }) =>
                  handleDrop(sourceSquare, targetSquare),
                boardOrientation,
                allowDragging: isPlayerTurn,
                canDragPiece: () => isPlayerTurn,
                animationDurationInMs: 220,
                boardStyle: { borderRadius: "12px" },
                darkSquareStyle: { backgroundColor: "var(--board-dark, #4a7c59)" },
                lightSquareStyle: { backgroundColor: "var(--board-light, #f0d9b5)" },
                squareStyles,
                showNotation: true,
                arrows: displayArrows,
                clearArrowsOnPositionChange: false,
                clearArrowsOnClick: false,
              }}
            />
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {t("opening.boardView")}{" "}
              {boardOrientation === "white"
                ? t("opening.whiteBottom")
                : t("opening.blackBottom")}
            </span>
            <span>{t("opening.completePct", { pct: progressPct })}</span>
          </div>
        </div>

        <div className="flex-1 min-w-0 overflow-y-auto p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-semibold text-foreground">
                  {tutorial?.title}
                </span>
                <span className="text-[10px] font-mono text-muted-foreground bg-secondary/60 px-1 rounded">
                  {tutorial?.eco}
                </span>
                <span
                  className={`text-[10px] font-semibold uppercase tracking-wide ${cat.color}`}
                >
                  {cat.emoji} {translateCategory(tutorial?.category, lang)}
                </span>
                <span className="text-[10px] font-semibold uppercase tracking-wide text-primary rounded-full border border-primary/30 px-2 py-0.5">
                  {translateDifficulty(tutorial?.difficulty, lang)}
                </span>
              </div>
              <p className="text-sm text-muted-foreground leading-relaxed max-w-3xl">
                {tutorial?.description}
              </p>
            </div>

            <div className="flex gap-2 shrink-0">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={aiLoading || !tutorial}
                onClick={async () => {
                  if (!tutorial || aiLoading) return;
                  const requestId = aiRequestIdReference.current;
                  const isStale = () =>
                    aiRequestIdReference.current !== requestId;
                  setAiLoading(true);
                  setAiError("");
                  try {
                    const lang = getCoachLanguage();
                    const elo = getElo();
                    const step = currentStep || previousStep;
                    const prompt =
                      lang === "ru"
                        ? [
                            `Ученик (~${elo} ELO) изучает дебют "${tutorial.title}" (${tutorial.eco || ""}) за ${tutorial.side === "black" ? "чёрных" : "белых"}.`,
                            `Основная линия: ${tutorial.line}`,
                            `Текущая позиция (FEN): ${fen}`,
                            step
                              ? `Текущий ход: ${step.san} — ${step.title}`
                              : "",
                            step?.coaching ? `Заметка: ${step.coaching}` : "",
                            tutorial.plans?.length
                              ? `Планы: ${tutorial.plans.join("; ")}`
                              : "",
                            tutorial.commonMistakes?.length
                              ? `Типичные ошибки: ${tutorial.commonMistakes.join("; ")}`
                              : "",
                            "",
                            "Объясни на понятном русском языке (удобно для озвучки голосом):",
                            "1. **Главная идея дебюта и текущего хода**",
                            "2. **Дальнейший план и тактика**",
                            "3. **Главная ловушка или типичный зевок, которого нужно избежать**",
                          ]
                            .filter(Boolean)
                            .join("\n")
                        : `Explain the opening "${tutorial.title}" (${tutorial.eco}), current move ${step?.san || ""}, key plans, and main traps for a ${elo} ELO player.`;
                    const text = await askActiveCoachOnce({ fen, prompt });
                    if (isStale()) return;
                    setAiExplanation(text);
                    const tts = getTtsSettings();
                    if (tts.enabled && tts.autoSpeak && text) {
                      speakText(text, { id: "opening-drill-ai" }).catch(
                        () => {},
                      );
                    }
                  } catch (error) {
                    if (isStale()) return;
                    setAiError(
                      error instanceof Error
                        ? error.message
                        : t("ai.requestError"),
                    );
                  } finally {
                    if (!isStale()) setAiLoading(false);
                  }
                }}
                className="gap-1.5 border-cyan-600/40 bg-cyan-50 hover:bg-cyan-100 text-cyan-900 hover:text-cyan-950 dark:border-cyan-500/40 dark:bg-cyan-500/10 dark:hover:bg-cyan-500/20 dark:text-cyan-200"
              >
                {aiLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <BrainCircuit className="w-3.5 h-3.5" />
                )}
                {t("opening.explainWithAiVoice")}
              </Button>
              {aiExplanation && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    speakingId === "opening-drill-ai"
                      ? stop()
                      : speak(aiExplanation, "opening-drill-ai")
                  }
                  title={t("common.speakStop")}
                >
                  {loadingId === "opening-drill-ai" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                  ) : speakingId === "opening-drill-ai" ? (
                    <Square className="w-3.5 h-3.5 text-amber-400" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
                  )}
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={restartTutorial}>
                <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                {t("common.restart")}
              </Button>
            </div>
          </div>

          {aiError && (
            <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
              {aiError}
            </div>
          )}

          {aiExplanation && (
            <div className="rounded-xl border border-cyan-300 bg-cyan-50/90 dark:border-cyan-500/30 dark:bg-cyan-950/30 p-4 text-sm leading-relaxed prose dark:prose-invert max-w-none prose-p:my-1 prose-li:my-0.5">
              <ReactMarkdown skipHtml>
                {tablesToLists(stripBoardMarkers(aiExplanation))}
              </ReactMarkdown>
            </div>
          )}

          {tutorialState === "error" && (
            <div className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300 space-y-2">
              <p className="font-semibold text-red-900 dark:text-red-200">Tutorial error</p>
              <p>
                {tutorialError || "This tutorial script could not continue."}
              </p>
            </div>
          )}

          <div className="rounded-xl border border-border bg-secondary/20 p-4 space-y-2">
            <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>
                {t("opening.stepOf", {
                  cur: Math.min(
                    currentStepIndex + 1,
                    tutorial?.steps.length ?? 1,
                  ),
                  total: tutorial?.steps.length ?? 0,
                })}
              </span>
              <span>{t("opening.masteredPct", { pct: progressPct })}</span>
            </div>
            <div className="h-2 bg-border rounded-full overflow-hidden">
              <div
                className="h-full bg-primary transition-all duration-500 ease-out"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          <div className="grid xl:grid-cols-[1.25fr_0.75fr] gap-4">
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-secondary/20 p-4 space-y-3">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <p className="text-xs font-semibold uppercase tracking-widest text-primary">
                    {status === "complete"
                      ? t("opening.result")
                      : currentStep?.actor === "player"
                        ? t("opening.yourMove")
                        : t("opening.coachMove")}
                  </p>
                  {currentStep && status !== "complete" && (
                    <span className="text-[11px] rounded-full border border-border px-2 py-0.5 text-muted-foreground">
                      {t("opening.scriptedMove", { san: currentStep.san })}
                    </span>
                  )}
                </div>

                <div className="space-y-2">
                  <h3 className="text-lg font-semibold text-foreground">
                    {status === "complete"
                      ? tutorial?.completionTitle
                      : currentStep?.title || t("opening.followTutorial")}
                  </h3>
                  <p
                    className={`text-sm leading-relaxed ${
                      status === "wrong"
                        ? "text-red-300"
                        : status === "complete"
                          ? "text-green-300"
                          : "text-muted-foreground"
                    }`}
                  >
                    {statusMessage}
                  </p>
                </div>

                {status !== "complete" && currentStep?.coaching && (
                  <div className="rounded-lg border border-border/70 bg-background/40 p-3 text-sm text-foreground leading-relaxed">
                    {currentStep.coaching}
                  </div>
                )}
              </div>

              {previousStep && status !== "complete" && (
                <div className="rounded-xl border border-border bg-secondary/20 p-4 space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                    {t("opening.lastMoveExplained")}
                  </p>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-foreground">
                      {previousStep.title}
                    </span>
                    <span className="text-[10px] font-mono text-muted-foreground bg-secondary/60 px-1 rounded">
                      {previousStep.san}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {previousStep.coaching || previousStep.instruction}
                  </p>
                </div>
              )}

              <div className="rounded-xl border border-border bg-secondary/20 p-4 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  {t("opening.fullLine")}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {tutorial?.steps.map((step, index) => {
                    const isPlayed = index < currentStepIndex;
                    const isCurrent =
                      index === currentStepIndex && status !== "complete";

                    return (
                      <span
                        key={`${Math.floor(index / 2) + 1}-${step.actor}-${step.san}-${step.title}`}
                        className={`text-xs px-2 py-1 rounded font-mono border ${
                          isPlayed
                            ? "text-muted-foreground bg-secondary/40 border-border/50"
                            : isCurrent
                              ? step.actor === "player"
                                ? "text-primary bg-primary/15 border-primary/40"
                                : "text-yellow-300 bg-yellow-500/10 border-yellow-500/30"
                              : "text-muted-foreground/40 border-border/30"
                        }`}
                        title={
                          step.actor === "player" ? "Your move" : "Coach move"
                        }
                      >
                        {index % 2 === 0 && `${Math.floor(index / 2) + 1}.`}
                        {step.san}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-secondary/20 p-4 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  {t("opening.whatLearning")}
                </p>
                <div className="space-y-2 text-sm text-muted-foreground leading-relaxed">
                  {tutorial?.objectives.map((objective) => (
                    <p key={objective}>{objective}</p>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-border bg-secondary/20 p-4 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  {t("opening.plans")}
                </p>
                <div className="space-y-2 text-sm text-muted-foreground leading-relaxed">
                  {tutorial?.plans.map((plan) => (
                    <p key={plan}>{plan}</p>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-border bg-secondary/20 p-4 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  {t("opening.commonMistakes")}
                </p>
                <div className="space-y-2 text-sm text-muted-foreground leading-relaxed">
                  {tutorial?.commonMistakes.map((mistake) => (
                    <p key={mistake}>{mistake}</p>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-border bg-secondary/20 p-4 space-y-2">
                <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  {t("opening.fullLine")}
                </p>
                <p className="text-sm text-foreground leading-relaxed">
                  {tutorial?.line}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
