import { Chess } from "chess.js";
import {
  ArrowLeftRight,
  BookOpen,
  Brain,
  BrainCircuit,
  CheckCircle2,
  Check,
  ChevronLeft,
  Info,
  RotateCcw,
  Star,
  Volume2,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import BoardThumbnail from "@/components/board-thumbnail";
import { Button } from "@/components/ui/button";
import useI18n from "@/hooks/use-i18n";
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
import { prefixForMove } from "@/lib/move-notation";
import { findTutorialsForOpening, openingFamily } from "@/lib/study-link";
import { TYPE_TUTORIAL } from "@/lib/progress";
import useProgressStore from "@/store/use-progress-store";

const CAT_STYLE = {
  open: "text-blue-400 bg-blue-500/10 border-blue-500/20",
  "semi-open": "text-yellow-400 bg-yellow-500/10 border-yellow-500/20",
  closed: "text-purple-400 bg-purple-500/10 border-purple-500/20",
  flank: "text-green-400 bg-green-500/10 border-green-500/20",
};

const Badge = ({ label, className }) => (
  <span
    className={`shrink-0 whitespace-nowrap text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded border ${className}`}
  >
    {label}
  </span>
);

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

const TrainingOpeningTutorialPanel = ({
  onBoardUpdate,
  onRegisterMoveHandler,
  onBack,
  onExplainOpening,
  initialStudy = null,
}) => {
  const { lang, t } = useI18n();
  const [phase, setPhase] = useState("list");
  const [searchQuery, setSearchQuery] = useState("");
  const [solveFilter, setSolveFilter] = useState("all"); // "all" | "solved" | "unsolved"
  const [catalog, setCatalog] = useState([]);
  const [catalogState, setCatalogState] = useState("loading");
  const [catalogError, setCatalogError] = useState("");
  const [selectedTutorial, setSelectedTutorial] = useState(null);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [status, setStatus] = useState("idle");
  const [feedback, setFeedback] = useState(null);
  const [tutorialError, setTutorialError] = useState("");
  const [boardOrientation, setBoardOrientation] = useState("white");

  const { fetchProgress, isSolved, solveItem, getSolvedCount } =
    useProgressStore();

  const chessReference = useRef(new Chess());
  const opponentTimerReference = useRef(null);
  const wrongMoveTimerReference = useRef(null);

  const pushBoardState = useCallback(
    (arrows = [], orientation = boardOrientation) => {
      onBoardUpdate({
        fen: chessReference.current.fen(),
        orientation,
        arrows,
        isTrainingActive: true,
      });
    },
    [boardOrientation, onBoardUpdate],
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
        setCatalogState("error");
        setCatalogError(
          error instanceof Error ? error.message : "Failed to load tutorials.",
        );
      }
    };

    loadCatalog();

    return () => {
      cancelled = true;
      clearTimeout(opponentTimerReference.current);
      clearTimeout(wrongMoveTimerReference.current);
    };
  }, [lang]);

  useEffect(() => {
    const loadProgress = async () => {
      await fetchProgress();
    };
    loadProgress();
  }, [fetchProgress]);

  const resetTutorial = useCallback(
    (tutorial) => {
      clearTimeout(opponentTimerReference.current);
      clearTimeout(wrongMoveTimerReference.current);
      chessReference.current = new Chess();
      setSelectedTutorial(tutorial);
      setCurrentStepIndex(0);
      setStatus("idle");
      setTutorialError("");
      setBoardOrientation(tutorial.defaultOrientation ?? "white");
      setFeedback({
        type: "info",
        text:
          tutorial.steps[0]?.instruction ||
          tutorial.summary ||
          "Follow the tutorial step by step.",
      });

      onBoardUpdate({
        fen: chessReference.current.fen(),
        orientation: tutorial.defaultOrientation ?? "white",
        arrows: [],
        isTrainingActive: true,
      });
    },
    [onBoardUpdate],
  );

  const openTutorial = useCallback(
    async (entry) => {
      try {
        const tutorial = await loadTutorialByFile(entry.file);
        resetTutorial(tutorial);
        setPhase("training");
      } catch (error) {
        setTutorialError(
          error instanceof Error ? error.message : "Failed to open tutorial.",
        );
      }
    },
    [resetTutorial],
  );

  // Opened from a "study this opening" link (new tab): open the matching
  // tutorial, or filter the list to the opening family — once.
  const appliedStudyReference = useRef(false);
  useEffect(() => {
    if (!initialStudy || appliedStudyReference.current) return;
    if (catalogState !== "ready") return;
    appliedStudyReference.current = true;
    const matches = findTutorialsForOpening(catalog, initialStudy);
    if (matches.length === 1) openTutorial(matches[0]);
    else if (matches.length > 1)
      setSearchQuery(openingFamily(initialStudy.name));
  }, [initialStudy, catalogState, catalog, openTutorial]);

  const currentStep = selectedTutorial?.steps[currentStepIndex] ?? null;
  const previousStep =
    selectedTutorial && currentStepIndex > 0
      ? selectedTutorial.steps[currentStepIndex - 1]
      : null;

  useEffect(() => {
    clearTimeout(opponentTimerReference.current);

    if (
      phase !== "training" ||
      !selectedTutorial ||
      !currentStep ||
      currentStep.actor !== "opponent"
    ) {
      return undefined;
    }

    setStatus("opponent");
    setFeedback({
      type: "info",
      text:
        currentStep.instruction ||
        `${selectedTutorial.side === "black" ? "White" : "Black"} demonstrates ${currentStep.san}.`,
    });

    opponentTimerReference.current = setTimeout(() => {
      try {
        const move = chessReference.current.move(currentStep.san);
        if (!move) {
          throw new Error(`Illegal tutorial move: ${currentStep.san}`);
        }

        const nextIndex = currentStepIndex + 1;
        setCurrentStepIndex(nextIndex);
        pushBoardState(currentStep.arrows ?? []);

        if (nextIndex >= selectedTutorial.steps.length) {
          setStatus("complete");
          setFeedback({
            type: "success",
            text: selectedTutorial.completionSummary || "Tutorial complete.",
          });
          if (selectedTutorial?.id) {
            solveItem(selectedTutorial.id, TYPE_TUTORIAL);
          }
          return;
        }

        setStatus("idle");
      } catch (error) {
        setTutorialError(
          error instanceof Error
            ? error.message
            : "Failed to continue the tutorial.",
        );
      }
    }, 900);

    return () => clearTimeout(opponentTimerReference.current);
  }, [
    currentStep,
    currentStepIndex,
    phase,
    pushBoardState,
    selectedTutorial,
    solveItem,
  ]);

  const handleTrainingMove = useCallback(
    (from, to) => {
      const game = chessReference.current;
      if (
        !game ||
        !selectedTutorial ||
        !currentStep ||
        currentStep.actor !== "player" ||
        status === "complete"
      ) {
        return false;
      }

      try {
        const move = game.move({ from, to, promotion: "q" });
        if (!move) return false;

        if (normalizeSan(move.san) === currentStep.san) {
          const nextIndex = currentStepIndex + 1;
          setCurrentStepIndex(nextIndex);
          pushBoardState(currentStep.arrows ?? []);
          setFeedback({
            type: "info",
            text:
              currentStep.coaching ||
              currentStep.instruction ||
              `Correct: ${currentStep.san}`,
          });

          if (nextIndex >= selectedTutorial.steps.length) {
            setStatus("complete");
            setFeedback({
              type: "success",
              text: selectedTutorial.completionSummary || "Tutorial complete.",
            });
            if (selectedTutorial?.id) {
              solveItem(selectedTutorial.id, TYPE_TUTORIAL);
            }
          } else {
            setStatus("idle");
          }

          return true;
        }

        game.undo();
        setStatus("wrong");
        setFeedback({
          type: "error",
          text:
            currentStep.hint ||
            `Not quite. Find ${currentStep.san} and follow the plan.`,
        });
        pushBoardState(buildCorrectionArrow(game.fen(), currentStep.san));

        clearTimeout(wrongMoveTimerReference.current);
        wrongMoveTimerReference.current = setTimeout(() => {
          setStatus((value) => (value === "wrong" ? "idle" : value));
          pushBoardState(currentStep.arrows ?? []);
        }, 2000);
        return false;
      } catch {
        return false;
      }
    },
    [
      currentStep,
      currentStepIndex,
      pushBoardState,
      selectedTutorial,
      status,
      solveItem,
    ],
  );

  useEffect(() => {
    if (phase !== "training") {
      onRegisterMoveHandler(null);
      return () => onRegisterMoveHandler(null);
    }

    onRegisterMoveHandler(handleTrainingMove);
    return () => onRegisterMoveHandler(null);
  }, [handleTrainingMove, onRegisterMoveHandler, phase]);

  const handleBackToList = () => {
    clearTimeout(opponentTimerReference.current);
    clearTimeout(wrongMoveTimerReference.current);
    onRegisterMoveHandler(null);
    onBoardUpdate({
      fen: null,
      orientation: "white",
      arrows: [],
      isTrainingActive: false,
    });
    setPhase("list");
    setSelectedTutorial(null);
    setCurrentStepIndex(0);
    setStatus("idle");
    setTutorialError("");
  };

  const displayed = catalog
    .filter((entry) => {
      if (!searchQuery.trim()) return true;

      const query = searchQuery.toLowerCase();
      return [entry.title, entry.eco, entry.summary, ...(entry.tags ?? [])]
        .join(" ")
        .toLowerCase()
        .includes(query);
    })
    .filter((entry) => {
      if (solveFilter === "all") return true;
      if (solveFilter === "solved") return isSolved(entry.id, TYPE_TUTORIAL);
      if (solveFilter === "unsolved") return !isSolved(entry.id, TYPE_TUTORIAL);
      return true;
    });

  const solvedCount = getSolvedCount(TYPE_TUTORIAL);

  if (phase === "list") {
    return (
      <div className="flex flex-col h-full animate-in fade-in duration-150">
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border shrink-0">
          <button
            onClick={onBack}
            className="text-muted-foreground hover:text-foreground"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <BookOpen className="h-4 w-4 text-primary" />
          <span className="text-sm font-semibold">{t("opening.title")}</span>
          <span className="ml-auto text-xs text-muted-foreground">
            {t("opening.count", { n: catalog.length })}
          </span>
        </div>

        <div className="px-3 py-2 border-b border-border shrink-0 space-y-2">
          <input
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder={t("opening.search")}
            className="w-full bg-muted/50 border border-border rounded-md px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary/50 transition-colors"
          />
          <div className="flex items-center justify-end gap-2">
            <div className="flex gap-1 shrink-0">
              {[
                { key: "all", label: t("common.all") },
                { key: "unsolved", label: t("common.toLearn") },
                { key: "solved", label: t("common.done") },
              ].map(({ key, label }) => (
                <button
                  key={key}
                  onClick={() => setSolveFilter(key)}
                  className={`px-2 py-0.5 rounded text-[10px] font-medium transition-colors border ${
                    solveFilter === key
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border/50 text-muted-foreground hover:bg-muted/50"
                  }`}
                >
                  {label}
                  {key === "solved" && solvedCount > 0 && (
                    <span className="ml-1 text-primary/60">
                      ({solvedCount})
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-y-auto flex-1 px-2 py-2 space-y-1.5">
          {catalogState === "loading" && (
            <div className="rounded-xl border border-border bg-muted/20 p-3 text-xs text-muted-foreground">
              {t("opening.loading")}
            </div>
          )}

          {catalogState === "error" && (
            <div className="rounded-xl border border-red-500/30 bg-red-950/20 p-3 text-xs text-red-300">
              {catalogError}
            </div>
          )}

          {tutorialError && (
            <div className="rounded-xl border border-red-500/30 bg-red-950/20 p-3 text-xs text-red-300">
              {tutorialError}
            </div>
          )}

          {displayed.map((entry) => {
            const solved = isSolved(entry.id, TYPE_TUTORIAL);
            return (
              <button
                key={entry.id}
                onClick={() => openTutorial(entry)}
                className="w-full text-left p-3 rounded-lg border border-border/50 hover:border-primary/40 hover:bg-primary/5 transition-all group"
              >
                {/* Position picture on the left (chess.com style). ECO +
                    category on top, so the title gets the full width and
                    wraps instead of being cut; full summary below. */}
                <div className="flex items-start gap-3">
                  <BoardThumbnail
                    fen={entry.fen}
                    orientation={entry.side}
                    size={76}
                    title={entry.title}
                  />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {entry.eco && (
                        <span className="text-[10px] font-mono text-primary/60">
                          {entry.eco}
                        </span>
                      )}
                      <Badge
                        label={translateCategory(entry.category, lang)}
                        className={
                          CAT_STYLE[entry.category] ||
                          "text-muted-foreground bg-muted/30 border-border"
                        }
                      />
                      {solved && (
                        <Check
                          className="h-3.5 w-3.5 text-green-500 shrink-0 ml-auto"
                          aria-label={t("training.solvedMark")}
                        />
                      )}
                    </div>
                    <p className="text-xs font-semibold leading-snug break-words text-foreground group-hover:text-primary transition-colors">
                      {entry.title}
                    </p>
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      {entry.summary}
                    </p>
                    <div className="flex items-center gap-1.5 flex-wrap text-[10px] text-muted-foreground">
                      <span className="rounded border border-border px-1.5 py-0.5">
                        {t("opening.playAs", {
                          side: translateSide(entry.side, lang),
                        })}
                      </span>
                      <span className="rounded border border-border px-1.5 py-0.5">
                        {t("opening.steps", { n: entry.stepCount })}
                      </span>
                      <span className="rounded border border-border px-1.5 py-0.5">
                        {translateDifficulty(entry.difficulty, lang)}
                      </span>
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const totalSteps = selectedTutorial?.steps.length ?? 0;
  const progressPct =
    totalSteps > 0 ? Math.round((currentStepIndex / totalSteps) * 100) : 0;
  const progressMoves =
    selectedTutorial?.steps.slice(0, currentStepIndex) ?? [];

  return (
    <div className="flex flex-col h-full animate-in fade-in slide-in-from-right-2 duration-200">
      <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border shrink-0">
        <button
          onClick={handleBackToList}
          className="text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <BookOpen className="h-4 w-4 text-primary shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold leading-snug break-words">
            {selectedTutorial?.title}
          </p>
          <p className="text-[10px] text-muted-foreground">
            {selectedTutorial?.eco} ·{" "}
            {t("opening.playAs", {
              side: translateSide(selectedTutorial?.side, lang),
            })}
          </p>
        </div>
        <button
          onClick={() => {
            const nextOrientation =
              boardOrientation === "white" ? "black" : "white";
            setBoardOrientation(nextOrientation);
            pushBoardState([], nextOrientation);
          }}
          className="text-muted-foreground hover:text-foreground"
          title={t("sidebar.flipTitle")}
        >
          <ArrowLeftRight className="h-4 w-4" />
        </button>
      </div>

      <div className="px-3 py-2 border-b border-border shrink-0">
        <div className="flex items-center justify-between text-[11px] text-muted-foreground mb-1.5">
          <span>
            {t("opening.stepOf", {
              cur: Math.min(currentStepIndex + 1, totalSteps || 1),
              total: totalSteps,
            })}
          </span>
          <span className="text-primary font-medium">{progressPct}%</span>
        </div>
        <div className="h-1 rounded-full bg-muted/50 overflow-hidden">
          <div
            className="h-full rounded-full bg-primary transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
        {feedback && (
          <div
            className={`rounded-xl p-3 text-xs leading-relaxed border ${
              feedback.type === "success"
                ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-300"
                : feedback.type === "error"
                  ? "bg-red-950/40 border-red-500/40 text-red-300"
                  : "bg-muted/40 border-border text-foreground/80"
            }`}
          >
            {feedback.type === "success" && (
              <CheckCircle2 className="h-3.5 w-3.5 inline mr-1.5" />
            )}
            {feedback.type === "error" && (
              <XCircle className="h-3.5 w-3.5 inline mr-1.5" />
            )}
            {feedback.type === "info" && (
              <Info className="h-3.5 w-3.5 inline mr-1.5" />
            )}
            {feedback.text}
          </div>
        )}

        <div className="rounded-xl p-3 bg-muted/30 border border-border space-y-1.5">
          <div className="flex items-center gap-1.5">
            <Brain className="h-3.5 w-3.5 text-cyan-400" />
            <span className="text-[11px] font-semibold text-cyan-400">
              {t("opening.overview")}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            {selectedTutorial?.description}
          </p>
        </div>

        {currentStep && status !== "complete" && (
          <div className="rounded-xl p-3 bg-muted/30 border border-border space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-primary uppercase tracking-wide">
                {currentStep.actor === "player"
                  ? t("opening.yourMove")
                  : t("opening.coachMove")}
              </span>
              <span className="text-[10px] font-mono text-muted-foreground">
                {currentStep.san}
              </span>
            </div>
            <p className="text-[11px] text-foreground/90 leading-relaxed">
              {currentStep.title}
            </p>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {currentStep.coaching || currentStep.instruction}
            </p>
          </div>
        )}

        {progressMoves.length > 0 && (
          <div className="rounded-xl p-3 bg-muted/20 border border-border space-y-1.5">
            <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
              {t("opening.scriptProgress")}
            </p>
            <div className="flex flex-wrap gap-1">
              {progressMoves.map((step, index) => (
                <span
                  key={`${index}-${step.actor}-${step.san}`}
                  className={`text-[11px] font-mono px-1.5 py-0.5 rounded border ${
                    step.actor === "player"
                      ? "bg-primary/10 border-primary/30 text-primary"
                      : "bg-muted/40 border-border text-muted-foreground"
                  }`}
                >
                  {Math.floor(index / 2) + 1}
                  {index % 2 === 0 ? ". " : "... "}
                  {step.san}
                </span>
              ))}
            </div>
          </div>
        )}

        {previousStep && status !== "complete" && (
          <div className="rounded-xl p-3 bg-muted/20 border border-border space-y-1.5">
            <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
              {t("opening.lastMoveExplained")}
            </p>
            <p className="text-[11px] text-foreground/90 leading-relaxed">
              {previousStep.title} ·{" "}
              {prefixForMove(
                Math.floor((currentStepIndex - 1) / 2) + 1,
                (currentStepIndex - 1) % 2 === 0 ? "w" : "b",
              )}
              {previousStep.san}
            </p>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {previousStep.coaching || previousStep.instruction}
            </p>
          </div>
        )}

        {status === "complete" && (
          <div className="rounded-xl p-3 bg-emerald-950/30 border border-emerald-500/30 space-y-1.5">
            <div className="flex items-center gap-1.5">
              <Star className="h-3.5 w-3.5 text-yellow-400" />
              <span className="text-[11px] font-semibold text-yellow-400">
                {selectedTutorial?.completionTitle || t("common.done")}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {selectedTutorial?.completionSummary}
            </p>
          </div>
        )}

        {selectedTutorial?.objectives?.length > 0 && (
          <div className="rounded-xl p-3 bg-muted/20 border border-border space-y-1.5">
            <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
              {t("opening.objectives")}
            </p>
            {selectedTutorial.objectives.map((objective) => (
              <p
                key={objective}
                className="text-[11px] text-muted-foreground leading-relaxed"
              >
                {objective}
              </p>
            ))}
          </div>
        )}

        {selectedTutorial?.plans?.length > 0 && (
          <div className="rounded-xl p-3 bg-muted/20 border border-border space-y-1.5">
            <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
              {t("opening.plans")}
            </p>
            {selectedTutorial.plans.map((plan) => (
              <p
                key={plan}
                className="text-[11px] text-muted-foreground leading-relaxed"
              >
                {plan}
              </p>
            ))}
          </div>
        )}
      </div>

      <div className="px-3 py-2.5 border-t border-border shrink-0 space-y-2">
        {onExplainOpening && selectedTutorial && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full text-xs h-8 gap-1.5 border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-200"
            onClick={() =>
              onExplainOpening({
                name: selectedTutorial.title,
                eco: selectedTutorial.eco,
                line: selectedTutorial.line,
                fen: chessReference.current.fen(),
                side: selectedTutorial.side,
                stepSan: currentStep?.san || previousStep?.san || "",
                stepTitle: currentStep?.title || previousStep?.title || "",
                coaching:
                  currentStep?.coaching ||
                  previousStep?.coaching ||
                  selectedTutorial.description ||
                  "",
                plans: selectedTutorial.plans || [],
                commonMistakes: selectedTutorial.commonMistakes || [],
              })
            }
          >
            <BrainCircuit className="h-3.5 w-3.5" />
            {t("opening.explainWithAi")}
            <Volume2 className="h-3.5 w-3.5 ml-auto text-cyan-300" />
          </Button>
        )}
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            className="flex-1 text-xs h-7"
            onClick={() => selectedTutorial && resetTutorial(selectedTutorial)}
          >
            <RotateCcw className="h-3 w-3 mr-1" />
            {t("common.restart")}
          </Button>
          <Button
            size="sm"
            className="flex-1 text-xs h-7"
            onClick={handleBackToList}
          >
            <BookOpen className="h-3 w-3 mr-1" />
            {t("opening.tutorialLibrary")}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default TrainingOpeningTutorialPanel;
