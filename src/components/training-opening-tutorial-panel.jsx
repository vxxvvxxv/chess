import { Chess } from "chess.js";
import {
  ArrowLeftRight,
  BookOpen,
  BrainCircuit,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Info,
  Lightbulb,
  LoaderCircle,
  Play,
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
  HINT_LEVEL_MAX,
  hintBoardMarks,
  lessonStepLabel,
  lessonStepPrefix,
  moveReviewIndex,
  recentStepIndexes,
  replayLessonSteps,
  reviewIndexForStep,
  summarizeLessonHelp,
} from "@/lib/opening-lesson";
import {
  loadTutorialByFile,
  loadTutorialCatalog,
  normalizeSan,
} from "@/lib/opening-tutorials";
import { findTutorialsForOpening, openingFamily } from "@/lib/study-link";
import { TYPE_TUTORIAL } from "@/lib/progress";
import useProgressStore from "@/store/use-progress-store";

const CAT_STYLE = {
  open: "text-blue-400 bg-blue-500/10 border-blue-500/20",
  "semi-open": "text-yellow-400 bg-yellow-500/10 border-yellow-500/20",
  closed: "text-purple-400 bg-purple-500/10 border-purple-500/20",
  flank: "text-green-400 bg-green-500/10 border-green-500/20",
};

// Delay before the scripted opponent reply, so the learner sees their own
// move land first. The explanation does not disappear: it stays in the
// "move breakdown" card.
const OPPONENT_DELAY_MS = 900;

const Badge = ({ label, className }) => (
  <span
    className={`shrink-0 whitespace-nowrap text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded border ${className}`}
  >
    {label}
  </span>
);

const SectionTitle = ({ children }) => (
  <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
    {children}
  </p>
);

const TextList = ({ items }) =>
  items.map((item) => (
    <p key={item} className="text-[11px] text-muted-foreground leading-relaxed">
      {item}
    </p>
  ));

/**
 * Reference about the opening (description, objectives, plans, mistakes).
 * Shown in full before the first move and after the last one; during the
 * steps it opens from the ⓘ button in the header.
 */
const ReferenceCard = ({ tutorial, showMistakes, t }) => (
  <div className="rounded-xl p-3 bg-muted/30 border border-border space-y-3">
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <Info className="h-3.5 w-3.5 text-cyan-400" />
        <span className="text-[11px] font-semibold text-cyan-400">
          {t("opening.overview")}
        </span>
      </div>
      <p className="text-[11px] text-muted-foreground leading-relaxed">
        {tutorial.description}
      </p>
    </div>
    {tutorial.objectives?.length > 0 && (
      <div className="space-y-1.5">
        <SectionTitle>{t("opening.objectives")}</SectionTitle>
        <TextList items={tutorial.objectives} />
      </div>
    )}
    {tutorial.plans?.length > 0 && (
      <div className="space-y-1.5">
        <SectionTitle>{t("opening.plans")}</SectionTitle>
        <TextList items={tutorial.plans} />
      </div>
    )}
    {showMistakes && tutorial.commonMistakes?.length > 0 && (
      <div className="space-y-1.5">
        <SectionTitle>{t("opening.commonMistakes")}</SectionTitle>
        <TextList items={tutorial.commonMistakes} />
      </div>
    )}
  </div>
);

/** Explanation of one played step: "2. d4 · Title" + coaching. */
const StepExplanation = ({ steps, index, showTask, t }) => {
  const step = steps[index];
  if (!step) return null;
  // Player steps without coaching only have an imperative instruction
  // ("Play d4 …"), which reads wrong after the move: show the title only.
  const text =
    step.coaching || (step.actor === "opponent" ? step.instruction : "");
  return (
    <div className="space-y-1">
      <p className="text-[11px] text-foreground/90 leading-relaxed">
        <span className="font-mono font-semibold text-primary/90">
          {lessonStepLabel(steps, index)}
        </span>
        {step.title && <span> · {step.title}</span>}
      </p>
      {showTask && step.actor === "player" && step.instruction && (
        <p className="text-[11px] text-muted-foreground/80 leading-relaxed italic">
          {t("opening.taskWas", { text: step.instruction })}
        </p>
      )}
      {text && (
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          {text}
        </p>
      )}
    </div>
  );
};

/**
 * Lesson moves as a move list that works like tabs: played moves open a
 * review of that step, the current one is marked, moves not played yet are
 * locked placeholders that do not reveal the move.
 */
const StepStrip = ({
  steps,
  playedCount,
  viewIndex,
  helpByStep,
  isComplete,
  onSelect,
  t,
}) => (
  <div className="flex flex-wrap gap-1" role="tablist">
    {steps.map((step, index) => {
      const key = `${index}-${step.san}`;
      if (index < playedCount) {
        const isLive = viewIndex === null && index === playedCount - 1;
        const isSelected = viewIndex === index || isLive;
        const help = helpByStep[index];
        const hadHelp = Boolean(help?.errors || help?.hints);
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={isSelected}
            onClick={() => onSelect(index)}
            title={hadHelp ? t("opening.withHelp") : undefined}
            className={`relative min-h-7 text-[11px] font-mono px-1.5 py-0.5 rounded border transition-colors ${
              isSelected
                ? "bg-primary border-primary text-primary-foreground font-semibold"
                : step.actor === "player"
                  ? "bg-primary/5 border-primary/30 text-primary/90 hover:bg-primary/15"
                  : "bg-muted/40 border-border text-muted-foreground hover:bg-muted"
            }`}
          >
            {lessonStepPrefix(index)}
            {step.san}
            {step.actor === "player" && hadHelp && (
              <span className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-amber-400" />
            )}
          </button>
        );
      }
      if (index === playedCount && !isComplete) {
        return (
          <span
            key={key}
            className="min-h-7 inline-flex items-center text-[11px] font-mono px-1.5 py-0.5 rounded border border-dashed border-primary/60 text-primary animate-pulse"
          >
            {lessonStepPrefix(index)}?
          </span>
        );
      }
      return (
        <span
          key={key}
          title={t("opening.lockedStep")}
          aria-label={t("opening.lockedStep")}
          className="min-h-7 w-5 inline-flex items-center justify-center"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/30" />
        </span>
      );
    })}
  </div>
);

const TrainingOpeningTutorialPanel = ({
  onBoardUpdate,
  onRegisterMoveHandler,
  onRegisterNavHandler,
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
  // Lesson state. Everything shown is derived from these: the step the
  // lesson waits at, whether it started, the step under review (null =
  // live position), the hint level and the last wrong attempt.
  const [isStarted, setIsStarted] = useState(false);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [viewStepIndex, setViewStepIndex] = useState(null);
  const [hintLevel, setHintLevel] = useState(0);
  const [wrongMove, setWrongMove] = useState(null);
  const [helpByStep, setHelpByStep] = useState({});
  const [showReference, setShowReference] = useState(false);
  const [liveFen, setLiveFen] = useState(new Chess().fen());
  const [tutorialError, setTutorialError] = useState("");
  const [boardOrientation, setBoardOrientation] = useState("white");

  const { fetchProgress, isSolved, solveItem, getSolvedCount } =
    useProgressStore();

  const chessReference = useRef(new Chess());
  const opponentTimerReference = useRef(null);
  const scrollReference = useRef(null);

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
    };
  }, [lang]);

  useEffect(() => {
    const loadProgress = async () => {
      await fetchProgress();
    };
    loadProgress();
  }, [fetchProgress]);

  const resetTutorial = useCallback((tutorial, { started = false } = {}) => {
    clearTimeout(opponentTimerReference.current);
    chessReference.current = new Chess();
    setSelectedTutorial(tutorial);
    setIsStarted(started);
    setCurrentStepIndex(0);
    setViewStepIndex(null);
    setHintLevel(0);
    setWrongMove(null);
    setHelpByStep({});
    setShowReference(false);
    setLiveFen(chessReference.current.fen());
    setTutorialError("");
    setBoardOrientation(tutorial.defaultOrientation ?? "white");
  }, []);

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

  const steps = selectedTutorial?.steps ?? [];
  const totalSteps = steps.length;
  const currentStep = steps[currentStepIndex] ?? null;
  const isComplete = isStarted && totalSteps > 0 && currentStepIndex >= totalSteps;
  const isOpponentTurn =
    isStarted && !isComplete && currentStep?.actor === "opponent";
  const isPlayerTurn =
    isStarted && !isComplete && currentStep?.actor === "player";
  const isReviewing = viewStepIndex !== null;

  const finishIfLast = useCallback(
    (nextIndex) => {
      if (!selectedTutorial || nextIndex < selectedTutorial.steps.length) {
        return;
      }
      if (selectedTutorial.id) solveItem(selectedTutorial.id, TYPE_TUTORIAL);
    },
    [selectedTutorial, solveItem],
  );

  // Scripted opponent reply. It is played in the live position even while
  // the learner reviews an earlier step (the review stays where it is).
  useEffect(() => {
    clearTimeout(opponentTimerReference.current);
    if (phase !== "training" || !isOpponentTurn || !currentStep) {
      return undefined;
    }

    opponentTimerReference.current = setTimeout(() => {
      let move = null;
      try {
        move = chessReference.current.move(currentStep.san);
      } catch {
        move = null;
      }
      if (!move) {
        setTutorialError(`Illegal tutorial move: ${currentStep.san}`);
        return;
      }
      const nextIndex = currentStepIndex + 1;
      setLiveFen(chessReference.current.fen());
      setCurrentStepIndex(nextIndex);
      finishIfLast(nextIndex);
    }, OPPONENT_DELAY_MS);

    return () => clearTimeout(opponentTimerReference.current);
  }, [phase, isOpponentTurn, currentStep, currentStepIndex, finishIfLast]);

  // The board always shows a position derived from the lesson state: the
  // reviewed step, or the live position with the current hint marks.
  useEffect(() => {
    if (phase !== "training" || !selectedTutorial) return;

    if (viewStepIndex !== null) {
      const review = replayLessonSteps(
        selectedTutorial.steps,
        viewStepIndex + 1,
      );
      onBoardUpdate({
        fen: review.fen,
        orientation: boardOrientation,
        arrows: [],
        lastMove: review.lastMove,
        highlightSquares: [],
        isReviewing: true,
        isTrainingActive: true,
      });
      return;
    }

    const history = chessReference.current.history({ verbose: true });
    const last = history.at(-1);
    const marks = isPlayerTurn
      ? hintBoardMarks(liveFen, currentStep.san, hintLevel)
      : { squares: [], arrows: [] };
    onBoardUpdate({
      fen: liveFen,
      orientation: boardOrientation,
      arrows: marks.arrows,
      lastMove: last ? { from: last.from, to: last.to } : null,
      highlightSquares: marks.squares,
      isReviewing: false,
      isTrainingActive: true,
    });
  }, [
    phase,
    selectedTutorial,
    viewStepIndex,
    liveFen,
    boardOrientation,
    isPlayerTurn,
    currentStep,
    hintLevel,
    onBoardUpdate,
  ]);

  // New content (a lesson opened or started, a step played, a review
  // opened) starts at the top. React reuses the list's scroll container
  // for the lesson, so its old scroll offset must be reset too.
  useEffect(() => {
    if (scrollReference.current) scrollReference.current.scrollTop = 0;
  }, [phase, selectedTutorial, isStarted, currentStepIndex, viewStepIndex]);

  const markHelp = useCallback((index, field) => {
    setHelpByStep((previous) => {
      const entry = previous[index] ?? { errors: 0, hints: 0 };
      return { ...previous, [index]: { ...entry, [field]: entry[field] + 1 } };
    });
  }, []);

  const handleTrainingMove = useCallback(
    (from, to) => {
      const game = chessReference.current;
      if (!game || !isPlayerTurn || isReviewing || !currentStep) return false;

      let move = null;
      try {
        move = game.move({ from, to, promotion: "q" });
      } catch {
        move = null;
      }
      if (!move) return false;

      if (normalizeSan(move.san) === currentStep.san) {
        const nextIndex = currentStepIndex + 1;
        setLiveFen(game.fen());
        setCurrentStepIndex(nextIndex);
        setHintLevel(0);
        setWrongMove(null);
        finishIfLast(nextIndex);
        return true;
      }

      // Wrong move: take it back and give the next level of help
      // (1st — the text hint, 2nd — the piece, 3rd — the arrow).
      game.undo();
      const errors = (helpByStep[currentStepIndex]?.errors ?? 0) + 1;
      markHelp(currentStepIndex, "errors");
      setWrongMove({ san: move.san });
      setHintLevel((level) => Math.max(level, Math.min(errors, HINT_LEVEL_MAX)));
      return false;
    },
    [
      isPlayerTurn,
      isReviewing,
      currentStep,
      currentStepIndex,
      finishIfLast,
      helpByStep,
      markHelp,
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

  const stepReview = useCallback(
    (delta) => {
      setViewStepIndex((index) =>
        moveReviewIndex(index, delta, currentStepIndex),
      );
    },
    [currentStepIndex],
  );

  // ← / → / Esc walk through the played moves (App routes the keys here
  // while a lesson is open, so they never move the hidden game history).
  useEffect(() => {
    if (!onRegisterNavHandler) return undefined;
    if (phase !== "training") {
      onRegisterNavHandler(null);
      return () => onRegisterNavHandler(null);
    }
    onRegisterNavHandler((key) => {
      if (key === "ArrowLeft") stepReview(-1);
      else if (key === "ArrowRight") stepReview(1);
      else if (key === "Escape") setViewStepIndex(null);
      else return false;
      return true;
    });
    return () => onRegisterNavHandler(null);
  }, [onRegisterNavHandler, phase, stepReview]);

  const handleHint = () => {
    if (!isPlayerTurn) return;
    markHelp(currentStepIndex, "hints");
    setHintLevel((level) => Math.min(level + 1, HINT_LEVEL_MAX));
  };

  const handleBackToList = () => {
    clearTimeout(opponentTimerReference.current);
    onRegisterMoveHandler(null);
    onRegisterNavHandler?.(null);
    onBoardUpdate({
      fen: null,
      orientation: "white",
      arrows: [],
      isTrainingActive: false,
    });
    setPhase("list");
    setSelectedTutorial(null);
    setCurrentStepIndex(0);
    setViewStepIndex(null);
    setIsStarted(false);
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

  const recentIndexes = recentStepIndexes(steps, currentStepIndex);
  const helpSummary = summarizeLessonHelp(steps, helpByStep);
  const explainedIndex = isReviewing
    ? viewStepIndex
    : currentStepIndex > 0
      ? currentStepIndex - 1
      : null;
  const explainedStep = explainedIndex === null ? null : steps[explainedIndex];

  const hintButtonLabel =
    hintLevel === 0
      ? t("opening.hint")
      : hintLevel === HINT_LEVEL_MAX - 1
        ? t("opening.showMove")
        : t("opening.moreHint");

  const renderNowCard = () => {
    if (!selectedTutorial) return null;

    if (!isStarted) {
      return (
        <div className="space-y-2">
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            {t("opening.introReady")}
          </p>
          <Button
            size="sm"
            className="w-full text-xs h-8 gap-1.5"
            onClick={() => setIsStarted(true)}
          >
            <Play className="h-3.5 w-3.5" />
            {t("opening.start")}
          </Button>
        </div>
      );
    }

    if (isReviewing) {
      return (
        <div className="flex items-center gap-2">
          <Eye className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          <span className="flex-1 min-w-0 text-[11px] text-foreground/90">
            {t("opening.reviewing", {
              move: lessonStepLabel(steps, viewStepIndex),
            })}
          </span>
          <button
            type="button"
            onClick={() => stepReview(-1)}
            disabled={viewStepIndex <= 0}
            aria-label={t("opening.prevMove")}
            title={`${t("opening.prevMove")} (←)`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border hover:bg-accent disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => stepReview(1)}
            aria-label={t("opening.nextMove")}
            title={`${t("opening.nextMove")} (→)`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border hover:bg-accent"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <Button
            size="sm"
            className="h-7 text-[11px] px-2"
            onClick={() => setViewStepIndex(null)}
            title={`${t("opening.backToCurrent")} (Esc)`}
          >
            {t("opening.backToCurrent")}
          </Button>
        </div>
      );
    }

    if (isComplete) {
      return (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <Star className="h-3.5 w-3.5 text-yellow-400" />
            <span className="text-[11px] font-semibold text-yellow-400">
              {selectedTutorial.completionTitle || t("common.done")}
            </span>
          </div>
          {selectedTutorial.completionSummary && (
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {selectedTutorial.completionSummary}
            </p>
          )}
          <p className="text-[11px] text-emerald-300">
            {t("opening.cleanMoves", {
              n: helpSummary.clean,
              total: helpSummary.total,
            })}
          </p>
        </div>
      );
    }

    if (isOpponentTurn) {
      return (
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <LoaderCircle className="h-3.5 w-3.5 text-muted-foreground animate-spin" />
            <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
              {t("opening.opponentMove")}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {t("opening.opponentThinking")}
          </p>
        </div>
      );
    }

    if (!currentStep) return null;

    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-primary uppercase tracking-wide">
            {t("opening.yourMove")}
          </span>
          <span className="text-[10px] font-mono text-muted-foreground">
            {lessonStepPrefix(currentStepIndex)}?
          </span>
        </div>
        {currentStep.title && (
          <p className="text-xs font-medium text-foreground leading-snug">
            {currentStep.title}
          </p>
        )}
        {currentStep.instruction && (
          <p className="text-[11px] text-foreground/80 leading-relaxed">
            {currentStep.instruction}
          </p>
        )}
        {wrongMove && (
          <p className="text-[11px] text-red-700 dark:text-red-300 leading-relaxed flex items-start gap-1.5">
            <XCircle className="h-3.5 w-3.5 shrink-0 mt-px" />
            {t("opening.notTheMove", { san: wrongMove.san })}
          </p>
        )}
        {hintLevel >= 1 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200 leading-relaxed space-y-0.5">
            {currentStep.hint && <p>{currentStep.hint}</p>}
            {hintLevel === 2 && <p>{t("opening.hintPiece")}</p>}
            {hintLevel >= 3 && <p>{t("opening.hintArrow")}</p>}
          </div>
        )}
        {hintLevel < HINT_LEVEL_MAX && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-[11px] gap-1.5"
            onClick={handleHint}
          >
            <Lightbulb className="h-3.5 w-3.5" />
            {hintButtonLabel}
          </Button>
        )}
      </div>
    );
  };

  const nowCardTone = isReviewing
    ? "border-amber-400/70 bg-amber-50/70 dark:border-amber-500/40 dark:bg-amber-500/5"
    : isComplete
      ? "border-emerald-400/70 bg-emerald-50/80 dark:border-emerald-500/40 dark:bg-emerald-950/30"
      : wrongMove && isPlayerTurn
        ? "border-red-400/70 bg-red-50/80 dark:border-red-500/40 dark:bg-red-950/20"
        : "border-primary/40 bg-primary/5";

  return (
    <div className="flex flex-col h-full animate-in fade-in slide-in-from-right-2 duration-200">
      <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border shrink-0">
        <button
          onClick={handleBackToList}
          className="text-muted-foreground hover:text-foreground"
          aria-label={t("opening.tutorialLibrary")}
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
        {isStarted && !isComplete && (
          <button
            onClick={() => setShowReference((value) => !value)}
            className={`hover:text-foreground ${
              showReference ? "text-cyan-400" : "text-muted-foreground"
            }`}
            title={t("opening.reference")}
            aria-label={t("opening.reference")}
            aria-pressed={showReference}
          >
            <Info className="h-4 w-4" />
          </button>
        )}
        <button
          onClick={() =>
            setBoardOrientation((value) =>
              value === "white" ? "black" : "white",
            )
          }
          className="text-muted-foreground hover:text-foreground"
          title={t("sidebar.flipTitle")}
        >
          <ArrowLeftRight className="h-4 w-4" />
        </button>
      </div>

      {isStarted && (
        <div className="px-3 py-2 border-b border-border shrink-0 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>
              {t("opening.stepOf", {
                cur: Math.min(currentStepIndex + 1, totalSteps || 1),
                total: totalSteps,
              })}
            </span>
            {isComplete && <Check className="h-3.5 w-3.5 text-green-500" />}
          </div>
          <StepStrip
            steps={steps}
            playedCount={currentStepIndex}
            viewIndex={viewStepIndex}
            helpByStep={helpByStep}
            isComplete={isComplete}
            onSelect={(index) =>
              setViewStepIndex(reviewIndexForStep(index, currentStepIndex))
            }
            t={t}
          />
        </div>
      )}

      <div
        ref={scrollReference}
        className="flex-1 overflow-y-auto px-3 py-3 space-y-3"
      >
        {tutorialError && (
          <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-950/20 dark:text-red-300">
            {tutorialError}
          </div>
        )}

        {isReviewing && (
          <div className="rounded-xl p-3 bg-muted/30 border border-amber-500/30 space-y-1.5">
            <StepExplanation
              steps={steps}
              index={viewStepIndex}
              showTask
              t={t}
            />
          </div>
        )}

        {!isReviewing && isStarted && recentIndexes.length > 0 && (
          <div className="rounded-xl p-3 bg-muted/20 border border-border space-y-2.5">
            <SectionTitle>{t("opening.recentMoves")}</SectionTitle>
            {recentIndexes.map((index) => (
              <StepExplanation
                key={index}
                steps={steps}
                index={index}
                t={t}
              />
            ))}
          </div>
        )}

        {selectedTutorial &&
          (!isStarted || isComplete || showReference) && (
            <ReferenceCard
              tutorial={selectedTutorial}
              showMistakes={isComplete || showReference}
              t={t}
            />
          )}
      </div>

      <div
        className={`mx-3 mb-2 rounded-xl border p-3 shrink-0 ${nowCardTone}`}
        aria-live="polite"
      >
        {renderNowCard()}
      </div>

      <div className="px-3 py-2.5 border-t border-border shrink-0 space-y-2">
        {onExplainOpening && selectedTutorial && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full text-xs h-8 gap-1.5 border-cyan-600/40 bg-cyan-50 hover:bg-cyan-100 text-cyan-900 hover:text-cyan-950 dark:border-cyan-500/40 dark:bg-cyan-500/10 dark:hover:bg-cyan-500/20 dark:text-cyan-200"
            onClick={() =>
              onExplainOpening({
                name: selectedTutorial.title,
                eco: selectedTutorial.eco,
                line: selectedTutorial.line,
                fen: isReviewing
                  ? replayLessonSteps(steps, viewStepIndex + 1).fen
                  : chessReference.current.fen(),
                side: selectedTutorial.side,
                stepSan: explainedStep?.san || "",
                stepTitle: explainedStep?.title || "",
                coaching:
                  explainedStep?.coaching ||
                  selectedTutorial.description ||
                  "",
                plans: selectedTutorial.plans || [],
                commonMistakes: selectedTutorial.commonMistakes || [],
              })
            }
          >
            <BrainCircuit className="h-3.5 w-3.5" />
            {t("opening.explainWithAi")}
            <Volume2 className="h-3.5 w-3.5 ml-auto text-cyan-700 dark:text-cyan-300" />
          </Button>
        )}
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            className="flex-1 text-xs h-7"
            onClick={() =>
              selectedTutorial &&
              resetTutorial(selectedTutorial, { started: true })
            }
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
