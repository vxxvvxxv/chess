import { Chess } from "chess.js";
import {
  Brain,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  Lightbulb,
  LoaderCircle,
  Puzzle,
  RotateCcw,
  SkipForward,
  Trophy,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import BoardThumbnail from "@/components/board-thumbnail";
import { Button } from "@/components/ui/button";
import useI18n from "@/hooks/use-i18n";
import {
  THEME_GUIDE_RU,
  translateDifficulty,
  translateSide,
  translateTheme,
} from "@/lib/i18n";
import { formatMoveWithNumber, moveNumberPrefix } from "@/lib/move-notation";
import { HINT_LEVEL_MAX } from "@/lib/opening-lesson";
import { TYPE_QUIZ } from "@/lib/progress";
import {
  isExpectedMove,
  numberedSolution,
  quizHintMarks,
  solutionArrows,
  solutionToUci,
} from "@/lib/puzzle-quiz";
import { loadQuizByFile, loadQuizCatalog } from "@/lib/puzzle-quizzes";
import useProgressStore from "@/store/use-progress-store";

const THEME_GUIDE = {
  checkmate: {
    intro: "Your goal is checkmate. Look for forcing moves first.",
    hint: "Checks, captures, and direct mating nets matter most here.",
  },
  fork: {
    intro: "One move should attack two targets at once.",
    hint: "Look for a knight or queen jump that hits multiple valuable pieces.",
  },
  pin: {
    intro: "A pinned piece cannot move freely without losing something bigger.",
    hint: "Line up your attack with the king, queen, or rook behind it.",
  },
  skewer: {
    intro: "Attack the more valuable piece first so the one behind it falls.",
    hint: "Long-range pieces are usually best for skewers.",
  },
  discovered: {
    intro: "Move one piece so another attack is revealed behind it.",
    hint: "Find the hidden line first, then clear it with tempo.",
  },
  deflection: {
    intro: "Remove a defender from its job before cashing in.",
    hint: "Ask which enemy piece is overloaded or guarding too much.",
  },
  "back-rank": {
    intro: "Back-rank weaknesses come from trapped kings and missing luft.",
    hint: "Check if the king has no escape square on the back rank.",
  },
  hanging: {
    intro: "An undefended piece can often be won cleanly.",
    hint: "Scan for loose pieces before calculating deep tactics.",
  },
  promotion: {
    intro: "Promotion races are about tempo and precise calculation.",
    hint: "Count checks and forcing moves before auto-queening.",
  },
};

const DIFF_STYLE = {
  easy: "text-green-400 bg-green-500/10 border-green-500/20",
  medium: "text-yellow-400 bg-yellow-500/10 border-yellow-500/20",
  hard: "text-red-400 bg-red-500/10 border-red-500/20",
};

const Badge = ({ label, className }) => (
  <span
    className={`shrink-0 whitespace-nowrap text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded border ${className}`}
  >
    {label}
  </span>
);

const EMPTY_MARKS = { squares: [], arrows: [] };

const TrainingPuzzleQuizPanel = ({
  onBoardUpdate,
  onRegisterMoveHandler,
  onBack,
}) => {
  const { lang, isRu, t } = useI18n();
  const [phase, setPhase] = useState("list");
  const [searchQuery, setSearchQuery] = useState("");
  const [difficultyFilter, setDifficultyFilter] = useState("all");
  const [solveFilter, setSolveFilter] = useState("all");
  const [catalog, setCatalog] = useState([]);
  const [catalogState, setCatalogState] = useState("loading");
  const [catalogError, setCatalogError] = useState("");
  const [selectedEntry, setSelectedEntry] = useState(null);
  const [selectedQuiz, setSelectedQuiz] = useState(null);
  const [solutionStep, setSolutionStep] = useState(0);
  const [status, setStatus] = useState("idle");
  const [quizError, setQuizError] = useState("");
  const [wrongCount, setWrongCount] = useState(0);
  // Everything the board shows is derived from this state by one effect.
  const [liveFen, setLiveFen] = useState(null);
  const [lastMove, setLastMove] = useState(null);
  const [hintLevel, setHintLevel] = useState(0);
  const [wrongMove, setWrongMove] = useState(null);
  const [notice, setNotice] = useState(null);
  const [showGuide, setShowGuide] = useState(false);

  const { fetchProgress, isSolved, solveItem, getSolvedCount } =
    useProgressStore();

  const chessReference = useRef(null);
  const orientationReference = useRef("white");
  const engineTimerReference = useRef(null);
  const scrollReference = useRef(null);

  useEffect(() => {
    const loadProgress = async () => {
      await fetchProgress();
    };
    loadProgress();
  }, [fetchProgress]);

  useEffect(() => {
    let cancelled = false;

    const loadCatalog = async () => {
      setCatalogState("loading");
      setCatalogError("");

      try {
        const data = await loadQuizCatalog(lang);
        if (cancelled) return;
        setCatalog(data.items);
        setCatalogState("ready");
      } catch (error) {
        if (cancelled) return;
        setCatalogState("error");
        setCatalogError(
          error instanceof Error ? error.message : t("quiz.loadFailed"),
        );
      }
    };

    loadCatalog();

    return () => {
      cancelled = true;
      clearTimeout(engineTimerReference.current);
    };
  }, [lang, t]);

  const initializeQuiz = useCallback(
    (quiz, entry) => {
      clearTimeout(engineTimerReference.current);
      // Solutions may be written in SAN; play on with canonical UCI.
      const solution = solutionToUci(quiz.fen, quiz.solution);
      if (solution.length === 0) {
        setQuizError(t("quiz.openFailed"));
        return;
      }

      const game = new Chess(quiz.fen);
      chessReference.current = game;
      orientationReference.current = game.turn() === "b" ? "black" : "white";
      setSelectedEntry(entry);
      setSelectedQuiz({ ...quiz, solution });
      setSolutionStep(0);
      setStatus("idle");
      setWrongCount(0);
      setQuizError("");
      setLiveFen(game.fen());
      setLastMove(null);
      setHintLevel(0);
      setWrongMove(null);
      setNotice(null);
      setShowGuide(false);
      setPhase("training");
    },
    [t],
  );

  const openQuiz = useCallback(
    async (entry) => {
      try {
        const quiz = await loadQuizByFile(entry.file);
        initializeQuiz(quiz, entry);
      } catch (error) {
        setQuizError(
          error instanceof Error ? error.message : t("quiz.openFailed"),
        );
      }
    },
    [initializeQuiz, t],
  );

  const guide = useMemo(
    () => THEME_GUIDE[selectedQuiz?.theme] || {},
    [selectedQuiz],
  );
  const themeGuide = isRu ? THEME_GUIDE_RU[selectedQuiz?.theme] : guide;
  const themeHint = themeGuide?.hint || t("quiz.defaultHint");

  const finishSolved = useCallback(() => {
    setStatus("solved");
    if (selectedEntry?.id) {
      solveItem(selectedEntry.id, TYPE_QUIZ);
    }
  }, [selectedEntry?.id, solveItem]);

  const playEngineStep = useCallback(
    (step, playerMove) => {
      const quiz = selectedQuiz;
      const game = chessReference.current;
      if (!quiz || !game || step >= quiz.solution.length) return;

      const uci = quiz.solution[step];
      engineTimerReference.current = setTimeout(() => {
        try {
          const fenBefore = game.fen();
          const move = game.move({
            from: uci.slice(0, 2),
            to: uci.slice(2, 4),
            promotion: uci[4] || "q",
          });
          if (!move) return;

          const nextStep = step + 1;
          setSolutionStep(nextStep);
          setLiveFen(game.fen());
          setLastMove({ from: move.from, to: move.to });
          setNotice({
            move: playerMove,
            reply: formatMoveWithNumber(fenBefore, move.san),
          });

          if (nextStep >= quiz.solution.length) {
            finishSolved();
            return;
          }

          setStatus("idle");
        } catch {
          /* ignore */
        }
      }, 700);
    },
    [finishSolved, selectedQuiz],
  );

  const handleTrainingMove = useCallback(
    (from, to) => {
      const game = chessReference.current;
      const quiz = selectedQuiz;

      if (!game || !quiz || status === "solved" || status === "revealed") {
        return false;
      }

      const expectedUci = quiz.solution[solutionStep];
      if (!expectedUci) return false;

      try {
        const fenBefore = game.fen();
        const move = game.move({ from, to, promotion: expectedUci[4] || "q" });
        if (!move) return false;
        const label = formatMoveWithNumber(fenBefore, move.san);

        if (isExpectedMove(expectedUci, from, to)) {
          const nextStep = solutionStep + 1;
          setSolutionStep(nextStep);
          setLiveFen(game.fen());
          setLastMove({ from: move.from, to: move.to });
          setHintLevel(0);
          setWrongMove(null);
          setNotice({ move: label, reply: null });

          if (nextStep >= quiz.solution.length) {
            finishSolved();
          } else {
            setStatus("correct-step");
            playEngineStep(nextStep, label);
          }

          return true;
        }

        // Wrong move: take it back and give the next level of help
        // (1st — the theme hint, 2nd — the piece, 3rd — the arrow).
        game.undo();
        setWrongCount((count) => count + 1);
        setStatus("wrong");
        setWrongMove({ san: label });
        setHintLevel((level) => Math.min(level + 1, HINT_LEVEL_MAX));
        return false;
      } catch {
        return false;
      }
    },
    [finishSolved, playEngineStep, selectedQuiz, solutionStep, status],
  );

  useEffect(() => {
    if (phase !== "training") {
      onRegisterMoveHandler(null);
      return () => onRegisterMoveHandler(null);
    }

    onRegisterMoveHandler(handleTrainingMove);
    return () => onRegisterMoveHandler(null);
  }, [handleTrainingMove, onRegisterMoveHandler, phase]);

  const isPlayerTurn = status === "idle" || status === "wrong";
  const expectedUci = selectedQuiz?.solution[solutionStep];

  // The board is derived from the puzzle state: the live position with the
  // current hint marks, or the whole remaining line once it is revealed.
  useEffect(() => {
    if (phase !== "training" || !selectedQuiz || !liveFen) return;

    const marks =
      isPlayerTurn && expectedUci
        ? quizHintMarks(liveFen, expectedUci, hintLevel)
        : EMPTY_MARKS;
    onBoardUpdate({
      fen: liveFen,
      orientation: orientationReference.current,
      arrows:
        status === "revealed"
          ? solutionArrows(selectedQuiz.solution, solutionStep)
          : marks.arrows,
      lastMove,
      highlightSquares: marks.squares,
      isReviewing: false,
      isTrainingActive: true,
    });
  }, [
    phase,
    selectedQuiz,
    liveFen,
    lastMove,
    status,
    solutionStep,
    isPlayerTurn,
    expectedUci,
    hintLevel,
    onBoardUpdate,
  ]);

  // A new step or state starts at the top: the task and the feedback must
  // stay in view (important on a narrow screen).
  useEffect(() => {
    if (scrollReference.current) scrollReference.current.scrollTop = 0;
  }, [phase, selectedQuiz, solutionStep, status]);

  const handleHint = () => {
    if (!isPlayerTurn || !expectedUci) return;
    setHintLevel((level) => Math.min(level + 1, HINT_LEVEL_MAX));
  };

  const handleReveal = () => {
    if (!selectedQuiz || !chessReference.current) return;

    clearTimeout(engineTimerReference.current);
    setStatus("revealed");
    setHintLevel(0);
    setWrongMove(null);
    setNotice(null);
  };

  const handleRetry = () => {
    if (selectedQuiz && selectedEntry) {
      initializeQuiz(selectedQuiz, selectedEntry);
    }
  };

  const handleNextQuiz = () => {
    if (!catalog.length || !selectedEntry) return;
    const currentIndex = catalog.findIndex(
      (entry) => entry.id === selectedEntry.id,
    );
    const nextEntry = catalog[(currentIndex + 1) % catalog.length];
    openQuiz(nextEntry);
  };

  const handleBackToList = () => {
    clearTimeout(engineTimerReference.current);
    onRegisterMoveHandler(null);
    onBoardUpdate({
      fen: null,
      orientation: "white",
      arrows: [],
      lastMove: null,
      highlightSquares: [],
      isReviewing: false,
      isTrainingActive: false,
    });
    setPhase("list");
    setSelectedEntry(null);
    setSelectedQuiz(null);
    setSolutionStep(0);
    setStatus("idle");
    setLiveFen(null);
    setLastMove(null);
    setHintLevel(0);
    setWrongMove(null);
    setNotice(null);
    setQuizError("");
  };

  const displayed = catalog.filter((entry) => {
    const matchesDifficulty =
      difficultyFilter === "all" || entry.difficulty === difficultyFilter;
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !query ||
      [entry.title, entry.description, entry.theme]
        .join(" ")
        .toLowerCase()
        .includes(query);

    const matchesSolve =
      solveFilter === "all" ||
      (solveFilter === "solved" && isSolved(entry.id, TYPE_QUIZ)) ||
      (solveFilter === "unsolved" && !isSolved(entry.id, TYPE_QUIZ));

    return matchesDifficulty && matchesSearch && matchesSolve;
  });

  const solvedCount = getSolvedCount(TYPE_QUIZ);

  if (phase === "list") {
    return (
      <div className="flex flex-col h-full animate-in fade-in duration-150">
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border shrink-0">
          <button
            onClick={onBack}
            className="text-muted-foreground hover:text-foreground transition-colors"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <Puzzle className="h-4 w-4 text-primary" />
          <span className="text-sm font-semibold">{t("quiz.title")}</span>
          <span className="ml-auto text-xs text-muted-foreground">
            {t("quiz.count", { n: catalog.length })}
          </span>
        </div>

        <div className="px-3 py-2 border-b border-border shrink-0 space-y-2">
          <input
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder={t("quiz.search")}
            className="w-full bg-muted/50 border border-border rounded-md px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary/50 transition-colors"
          />
          <div className="flex gap-1.5 overflow-x-auto">
            {["all", "easy", "medium", "hard"].map((difficulty) => (
              <button
                key={difficulty}
                onClick={() => setDifficultyFilter(difficulty)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors border whitespace-nowrap ${
                  difficultyFilter === difficulty
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border/50 text-muted-foreground hover:bg-muted/50"
                }`}
              >
                {translateDifficulty(difficulty, lang)}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {t("quiz.libraryNote")}
            </p>
            <div className="flex gap-1 shrink-0">
              {[
                { key: "all", label: t("common.all") },
                { key: "unsolved", label: t("common.toSolve") },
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
              {t("quiz.loading")}
            </div>
          )}

          {catalogState === "error" && (
            <div className="rounded-xl border border-red-500/30 bg-red-950/20 p-3 text-xs text-red-300">
              {catalogError}
            </div>
          )}

          {quizError && (
            <div className="rounded-xl border border-red-500/30 bg-red-950/20 p-3 text-xs text-red-300">
              {quizError}
            </div>
          )}

          {displayed.map((entry) => {
            const solved = isSolved(entry.id, TYPE_QUIZ);
            return (
              <button
                key={entry.id}
                onClick={() => openQuiz(entry)}
                className="w-full text-left p-3 rounded-lg border border-border/50 hover:border-primary/40 hover:bg-primary/5 transition-all group"
              >
                {/* Starting position on the left, seen by the side to move
                    (chess.com style). Badge on top, so the title gets the
                    full width and wraps; full description below. */}
                <div className="flex items-start gap-3">
                  <BoardThumbnail
                    fen={entry.fen}
                    orientation={entry.turn}
                    size={76}
                    title={entry.title}
                  />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Badge
                        label={translateDifficulty(entry.difficulty, lang)}
                        className={DIFF_STYLE[entry.difficulty]}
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
                      {entry.description}
                    </p>
                    <div className="flex items-center gap-1.5 flex-wrap text-[10px] text-muted-foreground">
                      <span className="rounded border border-border px-1.5 py-0.5">
                        {t("quiz.toMove", {
                          side: translateSide(entry.turn, lang),
                        })}
                      </span>
                      <span className="rounded border border-border px-1.5 py-0.5">
                        {t("quiz.ply", { n: entry.moveCount })}
                      </span>
                      <span className="rounded border border-border px-1.5 py-0.5">
                        {translateTheme(entry.theme, lang)}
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

  const totalMoves = selectedQuiz?.solution.length ?? 1;
  const progressPct = Math.round((solutionStep / totalMoves) * 100);
  const isFinished = status === "solved" || status === "revealed";
  const numberedLine = selectedQuiz
    ? numberedSolution(selectedQuiz.fen, selectedQuiz.solution)
    : [];
  const playedLine = numberedLine.slice(0, solutionStep);
  const guideOpen = showGuide || wrongCount > 0 || isFinished;

  const hintButtonLabel =
    hintLevel === 0
      ? t("quiz.hintBtn")
      : hintLevel === HINT_LEVEL_MAX - 1
        ? t("quiz.showMove")
        : t("quiz.moreHint");

  const renderNowCard = () => {
    if (status === "solved") {
      return (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <Trophy className="h-3.5 w-3.5 text-yellow-400" />
            <span className="text-[11px] font-semibold text-yellow-400">
              {t("quiz.solvedTitle")}
            </span>
          </div>
          <p className="text-[11px] text-foreground/80 leading-relaxed">
            {t("quiz.solvedFeedback")}
          </p>
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            {t("quiz.solvedDesc", {
              theme: translateTheme(selectedQuiz?.theme, lang),
            })}
          </p>
        </div>
      );
    }

    if (status === "revealed") {
      return (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <Info className="h-3.5 w-3.5 text-amber-300" />
            <span className="text-[11px] font-semibold text-amber-300">
              {t("quiz.revealedTitle")}
            </span>
          </div>
          <p className="text-[11px] text-foreground/80 leading-relaxed">
            {t("quiz.revealedFeedback")}
          </p>
        </div>
      );
    }

    if (status === "correct-step") {
      return (
        <div className="space-y-1">
          {notice?.move && (
            <p className="text-[11px] text-emerald-300 leading-relaxed flex items-start gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-px" />
              {t("quiz.correctMove", { move: notice.move })}
            </p>
          )}
          <div className="flex items-center gap-1.5">
            <LoaderCircle className="h-3.5 w-3.5 text-muted-foreground animate-spin" />
            <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
              {t("quiz.opponentMove")}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {t("quiz.opponentThinking")}
          </p>
        </div>
      );
    }

    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-primary uppercase tracking-wide">
            {t("quiz.yourMove")}
          </span>
          <span className="text-[10px] font-mono text-muted-foreground">
            {moveNumberPrefix(liveFen)}?
          </span>
        </div>
        {notice?.reply && !wrongMove && (
          <p className="text-[11px] text-emerald-700 dark:text-emerald-300 leading-relaxed flex items-start gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-px" />
            {t("quiz.correctReply", {
              move: notice.move,
              reply: notice.reply,
            })}
          </p>
        )}
        <p className="text-[11px] text-foreground/85 leading-relaxed">
          {selectedQuiz?.description || t("quiz.findSolution")}
        </p>
        {wrongMove && (
          <p className="text-[11px] text-red-700 dark:text-red-300 leading-relaxed flex items-start gap-1.5">
            <XCircle className="h-3.5 w-3.5 shrink-0 mt-px" />
            {t("quiz.notTheMove", { san: wrongMove.san })}
          </p>
        )}
        {hintLevel >= 1 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200 leading-relaxed space-y-0.5">
            <p>{themeHint}</p>
            {hintLevel === 2 && <p>{t("quiz.hintPiece")}</p>}
            {hintLevel >= 3 && <p>{t("quiz.hintArrow")}</p>}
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

  const nowCardTone =
    status === "solved"
      ? "border-emerald-500/40 bg-emerald-950/30"
      : status === "revealed"
        ? "border-amber-500/40 bg-amber-500/5"
        : wrongMove && isPlayerTurn
          ? "border-red-500/40 bg-red-950/20"
          : "border-primary/40 bg-primary/5";

  return (
    <div className="flex flex-col h-full animate-in fade-in slide-in-from-right-2 duration-200">
      <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border shrink-0">
        <button
          onClick={handleBackToList}
          className="text-muted-foreground hover:text-foreground"
          aria-label={t("quiz.title")}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <Puzzle className="h-4 w-4 text-primary shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold leading-snug break-words">
            {selectedQuiz?.title}
          </p>
          <p className="text-[10px] text-muted-foreground">
            {translateTheme(selectedQuiz?.theme, lang)} ·{" "}
            {t("quiz.toMove", {
              side: translateSide(selectedEntry?.turn, lang),
            })}
          </p>
        </div>
        <Badge
          label={translateDifficulty(selectedQuiz?.difficulty, lang)}
          className={DIFF_STYLE[selectedQuiz?.difficulty]}
        />
        {!isFinished && (
          <button
            onClick={() => setShowGuide((value) => !value)}
            className={`hover:text-foreground ${
              guideOpen ? "text-cyan-400" : "text-muted-foreground"
            }`}
            title={t("quiz.whatToLookFor")}
            aria-label={t("quiz.whatToLookFor")}
            aria-pressed={guideOpen}
          >
            <Info className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="px-3 py-2 border-b border-border shrink-0 space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
          <span>
            {t("quiz.moveOf", { cur: solutionStep, total: totalMoves })}
          </span>
          <span className="text-primary font-medium">{progressPct}%</span>
        </div>
        <div className="h-1 rounded-full bg-muted/50 overflow-hidden">
          <div
            className="h-full rounded-full bg-primary transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        {!isFinished && playedLine.length > 0 && (
          <div
            className="flex flex-wrap gap-x-1.5 gap-y-1 pt-0.5"
            aria-label={t("opening.scriptProgress")}
          >
            {playedLine.map(({ san, prefix }, index) => (
              <span
                key={`${san}-${index}`}
                className={`text-[11px] font-mono px-1.5 py-0.5 rounded border ${
                  index % 2 === 0
                    ? "bg-primary/10 border-primary/30 text-primary"
                    : "bg-muted/40 border-border text-foreground/80"
                }`}
              >
                {prefix}
                {san}
              </span>
            ))}
          </div>
        )}
      </div>

      <div
        ref={scrollReference}
        className="flex-1 overflow-y-auto px-3 py-3 space-y-3"
      >
        {guideOpen && (
          <div className="rounded-xl p-3 bg-muted/30 border border-border space-y-1.5">
            <div className="flex items-center gap-1.5">
              <Brain className="h-3.5 w-3.5 text-cyan-400" />
              <span className="text-[11px] font-semibold text-cyan-400">
                {t("quiz.whatToLookFor")}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {themeGuide?.intro || t("quiz.defaultHint")}
            </p>
            {themeGuide?.hint && (
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                {themeGuide.hint}
              </p>
            )}
          </div>
        )}

        {isFinished && numberedLine.length > 0 && (
          <div className="rounded-xl p-3 bg-muted/30 border border-border space-y-1.5">
            <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
              {t("quiz.solutionLine")}
            </p>
            <div className="flex flex-wrap gap-x-1.5 gap-y-1">
              {numberedLine.map(({ san, prefix }, index) => (
                <span
                  key={`${san}-${index}`}
                  className={`text-[11px] font-mono px-1.5 py-0.5 rounded border ${
                    index % 2 === 0
                      ? "bg-primary/10 border-primary/30 text-primary"
                      : "bg-red-500/10 border-red-500/30 text-red-400"
                  }`}
                >
                  {prefix}
                  {san}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <div
        className={`mx-3 mb-2 rounded-xl border p-3 shrink-0 ${nowCardTone}`}
        aria-live="polite"
      >
        {renderNowCard()}
      </div>

      <div className="px-3 py-2.5 border-t border-border shrink-0 space-y-2">
        {!isFinished && (
          <Button
            variant="outline"
            size="sm"
            className="w-full text-xs h-7"
            onClick={handleReveal}
          >
            <SkipForward className="h-3 w-3 mr-1" />
            {t("quiz.revealBtn")}
          </Button>
        )}
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            className="flex-1 text-xs h-7"
            onClick={handleRetry}
          >
            <RotateCcw className="h-3 w-3 mr-1" />
            {t("common.retry")}
          </Button>
          <Button
            size="sm"
            className="flex-1 text-xs h-7"
            onClick={handleNextQuiz}
          >
            {t("common.next")}
            <ChevronRight className="h-3 w-3 ml-1" />
          </Button>
        </div>
      </div>
    </div>
  );
};

export default TrainingPuzzleQuizPanel;
