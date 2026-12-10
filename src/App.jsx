/* eslint-disable max-lines-per-function */
import { Chess } from "chess.js";
import { useState, useCallback, useRef, useEffect, useMemo } from "react";

import BlunderReviewMode from "@/components/blunder-review-mode";
import BoardPanel, { playSound } from "@/components/board-panel";
import ChatPanel from "@/components/chat-panel";
import CoachDashboard, {
  COACH_DATA_UPDATED_EVENT,
  notifyCoachDataUpdated,
} from "@/components/coach-dashboard";
import ControlBar from "@/components/control-bar";
import EndgameMode from "@/components/endgame-mode";
import EngineDownloadBanner from "@/components/engine-download-banner";
import GameReportDialog from "@/components/game-report-dialog";
import MobilePanelTabs from "@/components/mobile-panel-tabs";
import MoveHistorySidebar from "@/components/move-history-sidebar";
import OpeningDrillMode from "@/components/opening-drill-mode";
import OpeningStatsPanel from "@/components/opening-stats-panel";
import PiperDownloadBanner from "@/components/piper-download-banner";
import PositionSetupDialog from "@/components/position-setup-dialog";
import PuzzleMode from "@/components/puzzle-mode";
import SavedGamesDialog from "@/components/saved-games-dialog";
import SettingsDialog from "@/components/settings-dialog";
import TrainingPanel from "@/components/training-panel";
import useAiChat from "@/hooks/use-ai-chat";
import { useChessClock, TIME_CONTROLS } from "@/hooks/use-chess-clock";
import useAutoAnalysis from "@/hooks/use-auto-analysis";
import useDarkMode from "@/hooks/use-dark-mode";
import useDisplayEval from "@/hooks/use-display-eval";
import useEngineArrows from "@/hooks/use-engine-arrows";
import useEngineCoach from "@/hooks/use-engine-coach";
import { computeStepVisuals } from "@/lib/board-attack-visuals";
import { migrateMoveHistory, pvToSan } from "@/lib/chess-helpers";
import {
  buildMoveQualityMap,
  selectBoardMoveBadge,
} from "@/lib/move-badges";
import {
  autoSave,
  clearAutoSave,
  listDueBlunders,
  loadAutoSave,
  saveBlunderAiExplanation,
  saveGameStat,
  updateBlunderSrs,
  upsertBlunders,
} from "@/lib/db";
import useI18n from "@/hooks/use-i18n";
import { getBestMove } from "@/lib/engine";
import { buildMyMoveCard } from "@/lib/intelligence";
import { recordOpeningResult, detectOpening } from "@/lib/opening-stats";
import { OPENINGS } from "@/lib/openings";
import { revealOnNarrowScreen } from "@/lib/scroll";
import { getAutoAnalysis, getElo, saveAutoAnalysis } from "@/lib/settings";
import {
  getPlayEngineMove,
  getStockfishEngine,
  destroyStockfishEngine,
  StockfishEngine,
} from "@/lib/stockfish";
import {
  appendMoveToPreview,
  createPositionPreview,
  createVariationPreview,
  explorePreviewMove,
  explorePreviewSanMove,
  extendVariationPreview,
  getVariationFrame,
  getVariationMoveLabel,
  isVariationPreviewCurrent,
  selectOverlaySquares,
  selectProgrammaticArrows,
  stepVariationPreview,
} from "@/lib/variation-preview";
import { setMovePreviewHandler } from "@/lib/tts-move-cues";
import { parseStudyRequest } from "@/lib/study-link";

// A tab opened from "study this opening" (?study=opening&…): it starts in the
// opening tutorials and never loads, writes or clears the autosaved game, so
// the main tab's game stays intact.
const STUDY_REQUEST =
  typeof window === "undefined"
    ? null
    : parseStudyRequest(window.location.search);

const makeGameId = () =>
  `game-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

// ─────────────────────────────────────────────────────────────────────────────
const App = () => {
  const { t } = useI18n();
  const gameReference = useRef(new Chess());
  const currentGameIdReference = useRef(makeGameId());
  const [fen, setFen] = useState(gameReference.current.fen());
  const [messages, setMessages] = useState([]);
  const [moveHistory, setMoveHistory] = useState([]); // { san, fen, from, to }[]
  const [viewIndex, setViewIndex] = useState(null);
  const viewIndexReference = useRef(null);
  useEffect(() => {
    viewIndexReference.current = viewIndex;
  }, [viewIndex]);

  const [isLiveMode, setIsLiveMode] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [moveQuality, setMoveQuality] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Narrow screens (< lg): which side panel is shown under the board.
  const [mobilePanel, setMobilePanel] = useState("coach");
  const [lastMoveSquares, setLastMoveSquares] = useState(null);
  const [evalScore, setEvalScore] = useState(null);
  const [boardOrientation, setBoardOrientation] = useState("white");

  const [opponent, setOpponent] = useState("engine");
  const [difficulty, setDifficulty] = useState("medium");
  const [playerColor, setPlayerColor] = useState("white");
  const playerColorReference = useRef(playerColor);
  useEffect(() => {
    playerColorReference.current = playerColor;
  }, [playerColor]);
  const opponentReference = useRef(opponent);
  useEffect(() => {
    opponentReference.current = opponent;
  }, [opponent]);
  const triggerAIMoveReference = useRef(null);
  const [isAIThinking, setIsAIThinking] = useState(false);

  // ── Theme mode (system / light / dark) + visual design theme preset ──────
  const {
    themeMode,
    setThemeMode,
    designTheme,
    setDesignTheme,
    activeDesignTheme,
    isDarkMode,
    systemPrefersDark,
    toggleDarkMode,
  } = useDarkMode();

  // ── Review mode ──────────────────────────────────────────────────────────
  const displayGame = useMemo(() => {
    if (viewIndex === null) return gameReference.current;
    const g = new Chess();
    if (viewIndex < 0) return g;
    const entry = moveHistory[viewIndex];
    if (entry?.fen) g.load(entry.fen);
    return g;
  }, [viewIndex, moveHistory]);

  const displayLastMoveSquares = useMemo(() => {
    if (viewIndex === null) return lastMoveSquares;
    if (viewIndex < 0) return null;
    const entry = moveHistory[viewIndex];
    return entry ? { from: entry.from, to: entry.to } : null;
  }, [viewIndex, moveHistory, lastMoveSquares]);

  // ── Training board state (declared early — used in displayBoardGame memo) ───
  // Shape: { fen: string|null, orientation: string, arrows: [],
  //   isTrainingActive: bool, lastMove: {from,to}|null,
  //   highlightSquares: string[], isReviewing: bool }
  // (lastMove / highlightSquares / isReviewing are set by opening lessons.)
  const [bestMoveArrows, setBestMoveArrows] = useState([]);
  const { showEngineArrows } = useEngineArrows();
  const [trainingBoard, setTrainingBoard] = useState({
    fen: null,
    orientation: "white",
    arrows: [],
    isTrainingActive: false,
    lastMove: null,
    highlightSquares: [],
    isReviewing: false,
  });
  // Ref to training move handler set by TrainingPanel
  const trainingHandlerReference = useRef(null);
  // Ref to a lesson's ←/→/Esc handler (fn(key) → true when handled)
  const trainingNavReference = useRef(null);

  // ── Training display overrides ────────────────────────────────────────────
  // When learning mode is on and a training scenario is loaded, override the
  // board with the training position.
  // ── Variation preview (engine line from a move card shown on the board) ──
  // Purely a display override: the real game (gameReference, moveHistory,
  // evals, autosave, live analysis) never sees these positions. The preview
  // is dropped automatically as soon as the real game state changes.
  const [variationPreviewState, setVariationPreviewState] = useState(null);
  const variationPreview = isVariationPreviewCurrent(variationPreviewState, {
    fen,
    moveHistory,
    viewIndex,
    isLiveMode,
  })
    ? variationPreviewState
    : null;

  // Narrow screens: the page scrolls and the board may be out of view when
  // a move in the history or a line in a chat card is tapped — bring it back.
  // Fires when review / a preview starts, not on every step through it.
  const boardAreaReference = useRef(null);
  const isReviewing = viewIndex !== null;
  const previewIdentity = variationPreview
    ? `${variationPreview.kind}|${variationPreview.cardKey ?? ""}`
    : null;
  useEffect(() => {
    if (!isReviewing && !previewIdentity) return;
    revealOnNarrowScreen(boardAreaReference.current);
  }, [isReviewing, previewIdentity]);
  const variationFrame = getVariationFrame(variationPreview);
  const variationPreviewReference = useRef(null);
  // Snapshot of the real game a new preview is tied to (read by async AI
  // board actions, which arrive after the request was sent).
  const previewBaseReference = useRef(null);
  useEffect(() => {
    variationPreviewReference.current = variationPreview;
    previewBaseReference.current = { fen, moveHistory, viewIndex, isLiveMode };
  }, [variationPreview, fen, moveHistory, viewIndex, isLiveMode]);

  // A variation preview (a clicked move, or a move/marker the voice is
  // reading) is shown over the lesson board too; leaving it returns to it.
  const isLessonBoardShown = trainingBoard.isTrainingActive && !variationFrame;
  const displayBoardGame = useMemo(() => {
    if (variationFrame?.fen) {
      try {
        return new Chess(variationFrame.fen);
      } catch {
        /* fall back to the lesson / real game */
      }
    }
    if (trainingBoard.isTrainingActive && trainingBoard.fen) {
      const g = new Chess();
      try {
        g.load(trainingBoard.fen);
      } catch {
        /* ignore */
      }
      return g;
    }
    return displayGame;
  }, [
    trainingBoard.isTrainingActive,
    trainingBoard.fen,
    variationFrame?.fen,
    displayGame,
  ]);

  const displayBoardOrientation = trainingBoard.isTrainingActive
    ? trainingBoard.orientation
    : boardOrientation;

  // Programmatic arrows only — user right-click arrows live inside the board.
  // The "engine arrows" toggle hides analysis / best-move / blunder arrows
  // (kept in state, so they come back when the toggle is switched on again).
  const displayBoardArrows = selectProgrammaticArrows({
    trainingBoard: variationFrame ? null : trainingBoard,
    variationPreview,
    bestMoveArrows: showEngineArrows ? bestMoveArrows : [],
  });

  const displayBoardLastMove = variationFrame
    ? variationFrame.lastMove
    : trainingBoard.isTrainingActive
      ? (trainingBoard.lastMove ?? null)
      : displayLastMoveSquares;

  const aiTimeoutReference = useRef(null);
  const [savedGamesOpen, setSavedGamesOpen] = useState(false);
  const autoSaveTimerReference = useRef(null);
  const hasRestoredAutoSaveReference = useRef(false);
  const [positionSetupOpen, setPositionSetupOpen] = useState(false);

  // ── Game report & resignation ────────────────────────────────────────────
  const [gameReport, setGameReport] = useState(null);
  const [gameReportOpen, setGameReportOpen] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [resignedSide, setResignedSide] = useState(null);

  // Best-move arrow while stepping through an analyzed game in history review
  const reviewBestArrow = useMemo(() => {
    if (
      viewIndex === null ||
      variationFrame ||
      trainingBoard.isTrainingActive ||
      !showEngineArrows
    ) {
      return [];
    }
    const entry = gameReport?.moveSummary?.[viewIndex];
    if (
      !entry?.bestUci ||
      entry.bestUci.length < 4 ||
      entry.bestSan === entry.san ||
      entry.quality === "Best" ||
      entry.quality === "Brilliant"
    ) {
      return [];
    }
    return [
      {
        startSquare: entry.bestUci.slice(0, 2),
        endSquare: entry.bestUci.slice(2, 4),
        color: "#22c55e",
      },
    ];
  }, [
    viewIndex,
    variationFrame,
    trainingBoard.isTrainingActive,
    showEngineArrows,
    gameReport,
  ]);

  // ── Move quality badges (board piece corner + move history sidebar) ──────
  const moveQualities = useMemo(
    () => buildMoveQualityMap({ moveHistory, messages, gameReport }),
    [moveHistory, messages, gameReport],
  );
  const activeBoardMoveBadge = useMemo(
    () =>
      selectBoardMoveBadge({
        moveHistory,
        viewIndex,
        moveQualities,
        fallbackQuality: moveQuality,
        isPreviewMode: Boolean(variationFrame),
        variationPreview,
        isTrainingActive: trainingBoard.isTrainingActive,
      }),
    [
      moveHistory,
      viewIndex,
      moveQualities,
      moveQuality,
      variationFrame,
      variationPreview,
      trainingBoard.isTrainingActive,
    ],
  );

  // ── Eval bar follows the board ──────────────────────────────────────────
  // While the board shows another position (variation preview, own line,
  // history review) the eval bar shows that position's evaluation. Never
  // searched while the opponent thinks or the game is being analysed, so the
  // single Stockfish worker is not interrupted.
  const displayEvalScore = useDisplayEval({
    displayFen: trainingBoard.isTrainingActive ? null : displayBoardGame.fen(),
    realFen: fen,
    realEval: evalScore,
    canAnalyze: !isAIThinking && !isAnalyzing,
  });
  const [analysisProgress, setAnalysisProgress] = useState(0);
  const [blunderReviewSession, setBlunderReviewSession] = useState(null); // { blunders, title } | null
  const [coachDashboardOpen, setCoachDashboardOpen] = useState(false);
  const [dueBlundersCount, setDueBlundersCount] = useState(0);
  const [sparringContext, setSparringContext] = useState(null);

  const refreshDueBlundersCount = useCallback(() => {
    listDueBlunders()
      .then((list) => setDueBlundersCount(list.length))
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshDueBlundersCount();
    window.addEventListener(COACH_DATA_UPDATED_EVENT, refreshDueBlundersCount);
    return () =>
      window.removeEventListener(
        COACH_DATA_UPDATED_EVENT,
        refreshDueBlundersCount,
      );
  }, [refreshDueBlundersCount]);

  // ── Training modes ───────────────────────────────────────────────────────
  const [puzzleOpen, setPuzzleOpen] = useState(false);
  const [openingDrillOpen, setOpeningDrillOpen] = useState(false);
  const [endgameOpen, setEndgameOpen] = useState(false);
  const [openingStatsOpen, setOpeningStatsOpen] = useState(false);

  // ── Chess clock ──────────────────────────────────────────────────────────
  const [clockEnabled, setClockEnabled] = useState(false);
  const [clockTimeControl, setClockTimeControl] = useState(TIME_CONTROLS[2]);

  // ── Annotations ──────────────────────────────────────────────────────────
  const [annotations, setAnnotations] = useState({});

  // ── Premove ──────────────────────────────────────────────────────────────
  const [premove, setPremove] = useState(null);
  const premoveReference = useRef(null);
  useEffect(() => {
    premoveReference.current = premove;
  }, [premove]);

  // ── Coach mode ───────────────────────────────────────────────────────────
  const [coachMode, setCoachMode] = useState("engine");
  const isLiveModeReference = useRef(isLiveMode);
  useEffect(() => {
    isLiveModeReference.current = isLiveMode;
  }, [isLiveMode]);

  // ── Chess clock hook ─────────────────────────────────────────────────────
  const clock = useChessClock({
    enabled: clockEnabled,
    timeControlMs: clockTimeControl?.time ?? 180_000,
    incrementMs: clockTimeControl?.inc ?? 2000,
    currentTurn: gameReference.current.turn(),
    isGameOver: gameReference.current.isGameOver(),
    isReviewMode: viewIndex !== null || variationPreview !== null,
  });
  const clockReference = useRef(clock);
  useEffect(() => {
    clockReference.current = clock;
  });

  // ── Record game outcome & analyzed blunders into IndexedDB Coach Vault ───
  const difficultyReference = useRef(difficulty);
  useEffect(() => {
    difficultyReference.current = difficulty;
  }, [difficulty]);

  const recordGameOutcome = useCallback(
    ({ result = null, history = [], report = null } = {}) => {
      if (STUDY_REQUEST || sparringContext) return;
      const side = playerColorReference.current === "black" ? "b" : "w";
      const opp = opponentReference.current;
      let playerResult = "analyzed";
      if (result === "d") {
        playerResult = "draw";
      } else if (result === "w" || result === "b") {
        playerResult =
          opp === "manual"
            ? result === "w"
              ? "win"
              : "loss"
            : result === side
              ? "win"
              : "loss";
      }
      const opening =
        report?.opening ||
        detectOpening(
          (history || []).map((m) => m.san),
          OPENINGS,
        );
      const sideReport = side === "w" ? report?.white : report?.black;
      const stat = {
        id: currentGameIdReference.current,
        result: playerResult,
        winner: result,
        playerColor: side,
        opponent: opp,
        difficulty: difficultyReference.current,
        movesCount: history?.length ?? 0,
        pgn: gameReference.current.pgn(),
        eco: opening?.eco ?? null,
        openingName: opening?.name ?? null,
        ...(sideReport
          ? {
              accuracy: sideReport.accuracy,
              acpl: sideReport.acpl,
              estimatedElo: sideReport.estimatedElo,
              phaseAccuracy: sideReport.phaseAccuracy ?? null,
              blundersCount: sideReport.counts?.Blunder ?? 0,
              mistakesCount: sideReport.counts?.Mistake ?? 0,
            }
          : {}),
        ...(report
          ? {
              whiteAccuracy: report.white?.accuracy ?? null,
              blackAccuracy: report.black?.accuracy ?? null,
              whiteEstimatedElo: report.white?.estimatedElo ?? null,
              blackEstimatedElo: report.black?.estimatedElo ?? null,
            }
          : {}),
      };

      const tasks = [saveGameStat(stat)];
      const toIngest =
        opp === "manual" ? report?.blunders : report?.playerBlunders;
      if (Array.isArray(toIngest) && toIngest.length > 0) {
        tasks.push(
          upsertBlunders(
            toIngest.map((b) => ({
              ...b,
              gameId: currentGameIdReference.current,
            })),
          ),
        );
      }
      Promise.all(tasks)
        .then(() => notifyCoachDataUpdated())
        .catch((error) => console.error("Failed to persist coach stats:", error));
    },
    [sparringContext],
  );

  // ── Engine coach ─────────────────────────────────────────────────────────
  const autoExplainMoveReference = useRef(null);
  // Bumped on New Game / Load / Clear chat: async engine and AI work started
  // before the bump drops its results instead of leaking into the new game.
  const gameEpochReference = useRef(0);
  const bumpGameEpoch = useCallback(() => {
    gameEpochReference.current += 1;
  }, []);
  const {
    applyEvalScore,
    updateEvalBar,
    engineLiveAnalyzePlayerMove,
    runThreatDetection,
    handleEngineBestMove,
    handleEngineHint,
    handleThinkLikeGM,
    triggerPostGameAnalysis,
    isAnalyzingRef,
  } = useEngineCoach({
    gameRef: gameReference,
    setMessages,
    setEvalScore,
    setMoveQuality,
    setIsLoading,
    setBestMoveArrows,
    setIsAnalyzing,
    setAnalysisProgress,
    setGameReport,
    setGameReportOpen,
    onAutoExplainMove: (card) =>
      autoExplainMoveReference.current?.(card, { auto: true }),
    onAnalysisComplete: (report, history, opts) => {
      recordGameOutcome({
        result: opts?.result ?? report?.result ?? null,
        history,
        report,
      });
    },
    gameEpochRef: gameEpochReference,
  });

  // ── Continuous analysis ("Анализ" mode) ─────────────────────────────────
  // While on, the top engine lines (arrows + variants panel) are recomputed
  // for every position where it is the player's turn — and for every
  // position when you play both sides. Never during the engine opponent's
  // turn, so its move search keeps the single Stockfish worker.
  const [isAutoAnalysis, setIsAutoAnalysis] = useState(getAutoAnalysis);
  const isLiveGameOver = useMemo(() => {
    try {
      return new Chess(fen).isGameOver();
    } catch {
      return true;
    }
  }, [fen]);
  const isPlayersTurn =
    opponent === "manual" || fen.split(" ")[1] === playerColor[0];
  const { analysis: autoAnalysis, status: autoAnalysisStatus } =
    useAutoAnalysis({
      enabled: isAutoAnalysis && isLiveMode,
      fen,
      canAnalyze:
        isPlayersTurn &&
        !isAIThinking &&
        !isLiveGameOver &&
        viewIndex === null &&
        !trainingBoard.isTrainingActive,
      gameRef: gameReference,
      setBestMoveArrows,
      applyEvalScore,
    });
  const handleToggleAutoAnalysis = useCallback(() => {
    const next = saveAutoAnalysis(!isAutoAnalysis);
    setIsAutoAnalysis(next);
    if (!next) setBestMoveArrows([]);
  }, [isAutoAnalysis]);

  // ── AI board action callbacks (Claude / Gemini board tools) ─────────────
  // AI demonstrations are shown as a variation preview and never touch the
  // real game: previously set_board_position replaced the game (history
  // wiped, wrong side to move → only premoves possible) and make_move played
  // moves in it. "Back to game" / Esc restores the real position.
  const handleAISetPosition = useCallback((newFen) => {
    const preview = createPositionPreview({
      kind: "ai",
      startFen: newFen,
      base: previewBaseReference.current,
    });
    if (preview) setVariationPreviewState(preview); // invalid FEN → ignore
  }, []);

  const handleAIMakeMove = useCallback((san) => {
    setVariationPreviewState((previous) => {
      const base = previewBaseReference.current;
      // Continue the AI's own demonstration while it is still on screen…
      if (
        previous?.kind === "ai" &&
        isVariationPreviewCurrent(previous, base)
      ) {
        return appendMoveToPreview(previous, san);
      }
      // …otherwise demonstrate the move from the real current position.
      const fresh = createPositionPreview({
        kind: "ai",
        startFen: gameReference.current.fen(),
        base,
      });
      const next = appendMoveToPreview(fresh, san);
      return next && next.positions.length > 0 ? next : previous;
    });
  }, []);

  const handleAIFlipBoard = useCallback((orientation) => {
    setBoardOrientation(orientation);
  }, []);

  // ── AI chat ──────────────────────────────────────────────────────────────
  const {
    handleSendMessage,
    handleRequestWalkthrough,
    handleExplainPreviewPosition,
    handleAskAI,
    handleLearnWithAI,
    handleExplainMoveError,
    handleExplainOpening,
    tokenStats,
  } = useAiChat({
    gameRef: gameReference,
    messages,
    setMessages,
    setIsLoading,
    setMoveQuality,
    setCoachMode,
    boardActions: {
      setPosition: handleAISetPosition,
      makeMove: handleAIMakeMove,
      flipBoard: handleAIFlipBoard,
    },
    gameEpochRef: gameEpochReference,
    autoAnalysis: {
      status: autoAnalysisStatus,
      fen,
      result: autoAnalysis?.result ?? null,
    },
  });

  useEffect(() => {
    autoExplainMoveReference.current = handleExplainMoveError;
  }, [handleExplainMoveError]);

  // ── Auto-load last auto-save on mount ────────────────────────────────────
  useEffect(() => {
    if (STUDY_REQUEST) return; // study tab: leave the autosave alone
    loadAutoSave()
      .then((saved) => {
        const hasMoves = Boolean(saved?.moveHistory?.length);
        const hasMessages = Boolean(saved?.messages?.length);
        if (!saved || (!hasMoves && !hasMessages)) return;
        // eslint-disable-next-line promise/always-return
        try {
          const game = new Chess();
          if (saved.pgn) game.loadPgn(saved.pgn);
          else if (saved.fen) game.load(saved.fen);
          gameReference.current = game;
          setFen(game.fen());
          setMoveHistory(migrateMoveHistory(saved.moveHistory || []));
          if (Array.isArray(saved.messages)) {
            setMessages(saved.messages);
          }
          if (saved.evalScore !== undefined) {
            setEvalScore(saved.evalScore);
          }
          if (saved.moveQuality !== undefined) {
            setMoveQuality(saved.moveQuality);
          }
          if (saved.gameReport !== undefined) {
            setGameReport(saved.gameReport);
          }
          if (saved.resignedSide !== undefined) {
            setResignedSide(saved.resignedSide ?? null);
          }
          if (saved.gameId) {
            currentGameIdReference.current = saved.gameId;
          }
          if (saved.annotations && typeof saved.annotations === "object") {
            setAnnotations(saved.annotations);
          }
          if (typeof saved.isLiveMode === "boolean") {
            setIsLiveMode(saved.isLiveMode);
          }
          if (saved.coachMode) {
            setCoachMode(saved.coachMode);
          }
          if (saved.boardOrientation) {
            setBoardOrientation(saved.boardOrientation);
          }
          if (saved.opponent) {
            setOpponent(saved.opponent);
          }
          if (saved.difficulty) {
            setDifficulty(saved.difficulty);
          }
          if (saved.playerColor) {
            setPlayerColor(saved.playerColor);
          }
          const hist = game.history({ verbose: true });
          if (hist.length > 0) {
            const last = hist.at(-1);
            setLastMoveSquares({ from: last.from, to: last.to });
            setTimeout(() => {
              const sf = getStockfishEngine();
              sf.analyze(game.fen(), 10, 1)
                // eslint-disable-next-line promise/no-nesting
                .then((result) => applyEvalScore(result, game.fen()))
                // eslint-disable-next-line promise/no-nesting
                .catch(() => {});
            }, 800);
          }
        } catch (error) {
          console.error("Failed to restore auto-save:", error);
        }
      })
      .catch(console.error)
      .then(() => {
        hasRestoredAutoSaveReference.current = true;
        return null;
      })
      .catch(() => {
        hasRestoredAutoSaveReference.current = true;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Auto-save debounced 500 ms (board + engine evals + AI chat) ──────────
  useEffect(() => {
    if (!hasRestoredAutoSaveReference.current) return;
    if (moveHistory.length === 0 && messages.length === 0) return;
    clearTimeout(autoSaveTimerReference.current);
    autoSaveTimerReference.current = setTimeout(() => {
      autoSave({
        gameId: currentGameIdReference.current,
        fen: gameReference.current.fen(),
        pgn: gameReference.current.pgn(),
        moveHistory,
        messages,
        evalScore,
        moveQuality,
        gameReport,
        resignedSide,
        annotations,
        isLiveMode,
        coachMode,
        opponent,
        difficulty,
        boardOrientation,
        playerColor,
        name: `Auto-save · ${moveHistory.length} moves`,
      }).catch(console.error);
    }, 500);
    return () => clearTimeout(autoSaveTimerReference.current);
  }, [
    fen,
    moveHistory,
    messages,
    evalScore,
    moveQuality,
    gameReport,
    resignedSide,
    annotations,
    isLiveMode,
    coachMode,
    opponent,
    difficulty,
    boardOrientation,
    playerColor,
  ]);

  // ── Load a saved game ────────────────────────────────────────────────────
  const handleLoadGame = useCallback(
    (saved) => {
      clearTimeout(aiTimeoutReference.current);
      bumpGameEpoch();
      destroyStockfishEngine();
      try {
        const game = new Chess();
        if (saved.pgn) game.loadPgn(saved.pgn);
        else if (saved.fen) game.load(saved.fen);
        gameReference.current = game;
        setFen(game.fen());
        setMoveHistory(migrateMoveHistory(saved.moveHistory || []));
        setMoveQuality(saved.moveQuality ?? null);
        setMessages(Array.isArray(saved.messages) ? saved.messages : []);
        setIsAIThinking(false);
        setEvalScore(saved.evalScore ?? null);
        setGameReport(saved.gameReport ?? null);
        setResignedSide(saved.resignedSide ?? null);
        currentGameIdReference.current = saved.gameId || saved.id || makeGameId();
        setIsAnalyzing(false);
        setAnalysisProgress(0);
        setBlunderReviewSession(null);
        isAnalyzingRef.current = false;
        setPremove(null);
        premoveReference.current = null;
        setAnnotations(
          saved.annotations && typeof saved.annotations === "object"
            ? saved.annotations
            : {},
        );
        if (typeof saved.isLiveMode === "boolean") {
          setIsLiveMode(saved.isLiveMode);
        }
        if (saved.coachMode) setCoachMode(saved.coachMode);
        if (saved.boardOrientation) setBoardOrientation(saved.boardOrientation);
        if (saved.opponent) setOpponent(saved.opponent);
        if (saved.difficulty) setDifficulty(saved.difficulty);
        if (saved.playerColor) setPlayerColor(saved.playerColor);
        const hist = game.history({ verbose: true });
        if (hist.length > 0) {
          const last = hist.at(-1);
          setLastMoveSquares({ from: last.from, to: last.to });
        } else {
          setLastMoveSquares(null);
        }
        const loadedFen = game.fen();
        setTimeout(() => {
          getStockfishEngine()
            .analyze(loadedFen, 10, 1)
            .then((result) => applyEvalScore(result, loadedFen))
            .catch(() => {});
        }, 500);
      } catch (error) {
        console.error("Failed to load saved game:", error);
      }
    },
    [applyEvalScore, bumpGameEpoch, isAnalyzingRef],
  );

  // ── Get snapshot for saving ──────────────────────────────────────────────
  const getCurrentSnapshot = useCallback(
    () => ({
      fen: gameReference.current.fen(),
      pgn: gameReference.current.pgn(),
      moveHistory,
      messages,
      evalScore,
      moveQuality,
      gameReport,
      annotations,
      isLiveMode,
      coachMode,
      opponent,
      difficulty,
      boardOrientation,
      playerColor,
    }),
    [
      moveHistory,
      messages,
      evalScore,
      moveQuality,
      gameReport,
      annotations,
      isLiveMode,
      coachMode,
      opponent,
      difficulty,
      boardOrientation,
      playerColor,
    ],
  );

  // ── Trigger AI/engine opponent move ──────────────────────────────────────
  const triggerAIMove = useCallback(
    async (currentFen, currentHistory) => {
      clearTimeout(aiTimeoutReference.current);
      setIsAIThinking(true);

      const executeMove = async () => {
        try {
          const game = gameReference.current;
          if (game.fen() !== currentFen) return;

          let uciFrom, uciTo, uciPromotion;

          if (opponent === "engine") {
            const uciMove = await getPlayEngineMove(currentFen, difficulty);
            if (!uciMove) return;
            const parsed = StockfishEngine.uciToMove(uciMove);
            if (!parsed) return;
            uciFrom = parsed.from;
            uciTo = parsed.to;
            uciPromotion = parsed.promotion;
          } else {
            const san = getBestMove(currentFen, difficulty);
            if (!san) return;
            const temporaryGame = new Chess(currentFen);
            const mv = temporaryGame.move(san);
            if (!mv) return;
            uciFrom = mv.from;
            uciTo = mv.to;
            uciPromotion = mv.promotion;
          }

          if (game.fen() !== currentFen) return;

          const move = game.move({
            from: uciFrom,
            to: uciTo,
            promotion: uciPromotion,
          });
          if (!move) return;

          const newHistory = [
            ...currentHistory,
            { san: move.san, fen: game.fen(), from: move.from, to: move.to },
          ];
          setFen(game.fen());
          setMoveHistory(newHistory);
          setLastMoveSquares({ from: move.from, to: move.to });
          clockReference.current.addIncrement(move.color);

          if (game.isCheckmate() || game.isStalemate() || game.isDraw()) {
            playSound("end");
            const gameResult = game.isCheckmate() ? move.color : "d";
            const openingMatch = detectOpening(
              newHistory.map((m) => m.san),
              OPENINGS,
            );
            if (openingMatch) {
              recordOpeningResult({
                eco: openingMatch.eco,
                name: openingMatch.name,
                gameResult,
                playerColor: playerColorReference.current[0],
              });
            }
            recordGameOutcome({ result: gameResult, history: newHistory });
            setTimeout(
              () =>
                triggerPostGameAnalysis(newHistory, {
                  result: gameResult,
                  playerColor: playerColorReference.current[0],
                }),
              1200,
            );
          } else if (game.inCheck()) {
            playSound("check");
          } else if (move.captured) {
            playSound("capture");
          } else {
            playSound("move");
          }

          updateEvalBar(game.fen());
          if (isLiveModeReference.current) {
            // Always record Stockfish threat cards asynchronously in Live mode,
            // even while the user is viewing the AI Coach tab.
            runThreatDetection(
              game,
              move.color,
              move.to,
              move.san,
              newHistory.map((m) => m.san),
            );
          }
        } catch (error) {
          console.error("Engine move error:", error);
        } finally {
          setIsAIThinking(false);
          const pm = premoveReference.current;
          if (pm && !gameReference.current.isGameOver()) {
            setPremove(null);
            premoveReference.current = null;
            setTimeout(
              () => handleMoveReference.current?.(pm.from, pm.to, pm.piece),
              60,
            );
          }
        }
      };

      if (opponent === "engine") {
        executeMove();
      } else {
        aiTimeoutReference.current = setTimeout(executeMove, 400);
      }
    },

    [
      difficulty,
      opponent,
      recordGameOutcome,
      triggerPostGameAnalysis,
      updateEvalBar,
      runThreatDetection,
    ],
  );

  // Keep triggerAIMoveReference in sync so handleAIMakeMove can call it
  useEffect(() => {
    triggerAIMoveReference.current = triggerAIMove;
  }, [triggerAIMove]);

  // ── Player color change ──────────────────────────────────────────────────
  const handlePlayerColorChange = useCallback(
    (color) => {
      if (moveHistory.length > 0) return;
      setPlayerColor(color);
      setBoardOrientation(color);
      if (color === "black" && opponent !== "manual") {
        setTimeout(() => triggerAIMove(gameReference.current.fen(), []), 150);
      }
    },
    [moveHistory.length, opponent, triggerAIMove],
  );

  // ── Review navigation ────────────────────────────────────────────────────
  const handleJumpToMove = useCallback((index) => setViewIndex(index), []);
  const handleExitReview = useCallback(() => setViewIndex(null), []);

  const handleNavigateBack = useCallback(() => {
    setViewIndex((previous) => {
      if (previous === null) {
        return moveHistory.length > 0 ? moveHistory.length - 1 : null;
      }
      return previous > 0 ? previous - 1 : -1;
    });
  }, [moveHistory.length]);

  const handleNavigateForward = useCallback(() => {
    setViewIndex((previous) => {
      if (previous === null) return null;
      const next = previous + 1;
      return next >= moveHistory.length ? null : next;
    });
  }, [moveHistory.length]);

  // ── Variation preview controls ───────────────────────────────────────────
  const handlePreviewVariation = useCallback(
    ({
      cardKey,
      kind,
      startFen,
      moves,
      step,
      overlayArrows = null,
      overlaySquares = null,
      overlayStep = null,
    }) => {
      const base = { fen, moveHistory, viewIndex, isLiveMode };
      // No moves → just show the position (e.g. one the AI coach set up).
      const preview =
        Array.isArray(moves) && moves.length > 0
          ? createVariationPreview({
              cardKey,
              kind,
              startFen,
              moves,
              step,
              base,
              overlayArrows,
              overlaySquares,
              overlayStep,
            })
          : createPositionPreview({
              cardKey,
              kind,
              startFen,
              base,
              overlayArrows,
              overlaySquares,
            });
      if (preview) setVariationPreviewState(preview);
    },
    [fen, moveHistory, viewIndex, isLiveMode],
  );
  const handleVariationStep = useCallback((delta) => {
    setVariationPreviewState((previous) =>
      stepVariationPreview(previous, delta),
    );
  }, []);
  const handleExitVariationPreview = useCallback(() => {
    setVariationPreviewState(null);
  }, []);

  // Extend the currently previewed variation by 4 plies using local Stockfish (0 AI tokens).
  const [isExtendingPreview, setIsExtendingPreview] = useState(false);
  const isExtendingPreviewReference = useRef(false);
  const handleExtendVariationPreview = useCallback(async () => {
    const current = variationPreviewReference.current;
    if (!current || isExtendingPreviewReference.current) return;
    const frame = getVariationFrame(current);
    const targetFen = frame?.fen;
    if (!targetFen) return;
    try {
      if (new Chess(targetFen).isGameOver()) return;
    } catch {
      return;
    }

    const epoch = gameEpochReference.current;
    isExtendingPreviewReference.current = true;
    setIsExtendingPreview(true);
    try {
      const result = await getStockfishEngine().analyze(targetFen, 14, 1);
      if (gameEpochReference.current !== epoch) return;
      const continuationSans = pvToSan(targetFen, (result?.pv || []).slice(0, 4));
      if (continuationSans.length === 0) return;

      let playedSan = null;
      setVariationPreviewState((previous) => {
        if (!previous) return previous;
        const latestFrame = getVariationFrame(previous);
        if (latestFrame?.fen !== targetFen) return previous;
        const { preview: updated, addedCount } = extendVariationPreview(
          previous,
          continuationSans,
        );
        if (addedCount > 0) {
          playedSan = getVariationFrame(updated)?.san || null;
          return updated;
        }
        return previous;
      });
      if (playedSan) {
        playSound(
          playedSan.includes("+")
            ? "check"
            : playedSan.includes("x")
              ? "capture"
              : "move",
        );
      }
    } catch (error) {
      console.error("Failed to extend variation preview:", error);
    } finally {
      isExtendingPreviewReference.current = false;
      setIsExtendingPreview(false);
    }
  }, []);

  // Ask AI to explain the strategic/tactical idea of the exact currently previewed position.
  const handleExplainCurrentPreview = useCallback(() => {
    const current = variationPreviewReference.current;
    if (!current) return;
    const frame = getVariationFrame(current);
    if (!frame?.fen) return;
    const movesUpToStep = current.positions
      .slice(0, frame.step)
      .map((p) => p.san);
    const lastMoveLabel = getVariationMoveLabel(current);
    handleExplainPreviewPosition({
      targetFen: frame.fen,
      startFen: current.startFen,
      movesUpToStep,
      lastMoveLabel,
    });
  }, [handleExplainPreviewPosition]);

  // Play a SAN move clicked inside the Lichess Opening Explorer in preview mode.
  const handlePlayExplorerMove = useCallback(
    (san) => {
      const next = explorePreviewSanMove(variationPreview, san, {
        displayFen: displayGame.fen(),
        base: { fen, moveHistory, viewIndex, isLiveMode },
      });
      if (!next) return false;
      setVariationPreviewState(next);
      const playedSan = getVariationFrame(next)?.san || "";
      playSound(
        playedSan.includes("+")
          ? "check"
          : playedSan.includes("x")
            ? "capture"
            : "move",
      );
      return true;
    },
    [variationPreview, displayGame, fen, moveHistory, viewIndex, isLiveMode],
  );

  // Highlight a square (+ chess.js pressure arrows) directly on whatever
  // position is currently displayed on the board — never rewinding moves.
  const handleHighlightSquare = useCallback(
    (square, { cardKey = null } = {}) => {
      if (typeof square !== "string" || !/^[a-h][1-8]$/.test(square)) return;
      const base = { fen, moveHistory, viewIndex, isLiveMode };
      setVariationPreviewState((previous) => {
        if (previous && isVariationPreviewCurrent(previous, base)) {
          const frame = getVariationFrame(previous);
          const currentFen = frame?.fen || previous.startFen;
          const visuals = computeStepVisuals({
            startFen: currentFen,
            moves: [],
            ply: 0,
            focusSquares: [square],
            showAttacks: true,
          });
          return {
            ...previous,
            overlayStep: frame?.step ?? previous.step,
            overlaySquares: [square],
            overlayArrows: visuals.overlayArrows,
          };
        }
        const currentFen = displayGame.fen();
        const visuals = computeStepVisuals({
          startFen: currentFen,
          moves: [],
          ply: 0,
          focusSquares: [square],
          showAttacks: true,
        });
        return (
          createPositionPreview({
            cardKey: cardKey || `square-highlight-${square}`,
            kind: "ai",
            startFen: currentFen,
            base,
            overlayArrows: visuals.overlayArrows,
            overlaySquares: [square],
          }) || previous
        );
      });
    },
    [displayGame, fen, moveHistory, viewIndex, isLiveMode],
  );

  // A new lesson position replaces whatever preview was shown over it.
  useEffect(() => {
    setVariationPreviewState(null);
  }, [trainingBoard.fen, trainingBoard.isTrainingActive]);

  // Speech (auto-speak and the speak buttons) shows moves and the coach's
  // board markers through the same preview as clicking a move.
  useEffect(
    () => setMovePreviewHandler(handlePreviewVariation),
    [handlePreviewVariation],
  );

  const [isEvaluatingExplore, setIsEvaluatingExplore] = useState(false);

  // A move made while reviewing history or previewing a line: explore it as
  // an own line from the displayed position. The real game is not touched,
  // and Stockfish asynchronously evaluates the explored move (0 AI tokens)
  // so it gets a Chess.com-style badge and better-move hint right in the sandbox.
  const handleExploreMove = useCallback(
    (from, to) => {
      const next = explorePreviewMove(
        variationPreview,
        { from, to },
        {
          displayFen: displayGame.fen(),
          base: { fen, moveHistory, viewIndex, isLiveMode },
        },
      );
      if (!next) return false;
      setVariationPreviewState(next);
      const frame = getVariationFrame(next);
      const san = frame?.san || "";
      playSound(
        san.includes("+") ? "check" : san.includes("x") ? "capture" : "move",
      );

      // Evaluate explored move asynchronously with local Stockfish
      if (next.kind === "explore" && frame?.step > 0 && frame.fen && !isAnalyzing) {
        const targetStep = frame.step;
        const postFen = frame.fen;
        const preFen =
          targetStep === 1
            ? next.startFen
            : next.positions[targetStep - 2]?.fen;
        if (preFen) {
          const epoch = gameEpochReference.current;
          setIsEvaluatingExplore(true);
          const sf = getStockfishEngine();
          Promise.resolve()
            .then(async () => {
              const preResult = await sf.analyze(preFen, 11, 1);
              if (gameEpochReference.current !== epoch) return;
              const postResult = await sf.analyze(postFen, 10, 1);
              if (gameEpochReference.current !== epoch) return;
              const card = buildMyMoveCard(
                preFen,
                san,
                preResult,
                postResult,
                getElo(),
                0,
                postFen,
              );
              const evalInfo = {
                quality: card.quality,
                cpLost: card.cpLost,
                evalAfter: card.evalAfter,
                bestSan: card.suggestion?.bestMove || null,
                bestUci: card.bestMoveUci || null,
              };
              setVariationPreviewState((previous) => {
                if (!previous || previous.kind !== "explore") return previous;
                const pos = previous.positions?.[targetStep - 1];
                if (!pos || pos.fen !== postFen) return previous;
                const updatedPositions = previous.positions.map((entry, idx) =>
                  idx === targetStep - 1 ? { ...entry, evalInfo } : entry,
                );
                const showBestArrow =
                  evalInfo.bestUci?.length >= 4 &&
                  (card.quality === "Inaccuracy" ||
                    card.quality === "Mistake" ||
                    card.quality === "Blunder");
                return {
                  ...previous,
                  positions: updatedPositions,
                  ...(showBestArrow && previous.step === targetStep
                    ? {
                        overlayStep: targetStep,
                        overlayArrows: [
                          {
                            startSquare: evalInfo.bestUci.slice(0, 2),
                            endSquare: evalInfo.bestUci.slice(2, 4),
                            color: "#22c55e",
                          },
                        ],
                      }
                    : {}),
                };
              });
            })
            .catch(() => {
              /* ignore interrupted search */
            })
            .finally(() => {
              setIsEvaluatingExplore(false);
            });
        }
      }

      return true;
    },
    [
      variationPreview,
      displayGame,
      fen,
      moveHistory,
      viewIndex,
      isLiveMode,
      isAnalyzing,
    ],
  );

  // ── Keyboard navigation ──────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (event) => {
      if (
        event.target.tagName === "INPUT" ||
        event.target.tagName === "TEXTAREA"
      ) {
        return;
      }
      // While a variation is previewed, arrows step through the line and
      // Escape returns to the game (instead of navigating the move history).
      if (variationPreviewReference.current) {
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          handleVariationStep(-1);
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          handleVariationStep(1);
        } else if (event.key === "Escape") {
          event.preventDefault();
          handleExitVariationPreview();
        }
        return;
      }
      // An open lesson walks through its own played moves.
      if (trainingNavReference.current?.(event.key)) {
        event.preventDefault();
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        handleNavigateBack();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        handleNavigateForward();
      } else if (
        event.key === "Escape" &&
        viewIndexReference.current !== null
      ) {
        handleExitReview();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    handleNavigateBack,
    handleNavigateForward,
    handleExitReview,
    handleVariationStep,
    handleExitVariationPreview,
  ]);

  // ── Reset training state when switching TO live mode ────────────────────
  useEffect(() => {
    if (isLiveMode) {
      trainingHandlerReference.current = null;
      trainingNavReference.current = null;
      setTrainingBoard({
        fen: null,
        orientation: "white",
        arrows: [],
        isTrainingActive: false,
        lastMove: null,
        highlightSquares: [],
        isReviewing: false,
      });
    }
  }, [isLiveMode]);

  // ── Training board callbacks ─────────────────────────────────────────────
  const handleTrainingBoardUpdate = useCallback((state) => {
    setTrainingBoard({
      fen: state.fen ?? null,
      orientation: state.orientation ?? "white",
      arrows: state.arrows ?? [],
      isTrainingActive: state.isTrainingActive ?? false,
      lastMove: state.lastMove ?? null,
      highlightSquares: state.highlightSquares ?? [],
      isReviewing: Boolean(state.isReviewing),
    });
  }, []);

  const handleRegisterMoveHandler = useCallback((function_) => {
    trainingHandlerReference.current = function_ ?? null;
  }, []);

  const handleRegisterNavHandler = useCallback((function_) => {
    trainingNavReference.current = function_ ?? null;
  }, []);

  // ── Make a board move ────────────────────────────────────────────────────
  const handleMove = useCallback(
    (sourceSquare, targetSquare, piece) => {
      // ── Route to training handler when training is active ──
      if (trainingHandlerReference.current) {
        return Boolean(
          trainingHandlerReference.current(sourceSquare, targetSquare),
        );
      }

      const game = gameReference.current;
      const preFen = game.fen();

      if (viewIndexReference.current !== null) return false;
      // The board shows a previewed line or the match has been resigned — never move from it.
      if (variationPreviewReference.current || resignedSide) return false;

      const pieceCode =
        typeof piece === "string" ? piece : piece?.pieceType || "";

      // Queue if not player's turn
      if (
        opponent !== "manual" &&
        game.turn() !== playerColorReference.current[0]
      ) {
        const sourcePiece = game.get(sourceSquare);
        if (
          sourcePiece &&
          sourcePiece.color === playerColorReference.current[0]
        ) {
          let promotion;
          if (pieceCode) {
            const isPawn = pieceCode[1] === "P" || pieceCode[1] === "p";
            const isLastRank =
              (pieceCode[0] === "w" && targetSquare[1] === "8") ||
              (pieceCode[0] === "b" && targetSquare[1] === "1");
            if (isPawn && isLastRank) promotion = "q";
          }
          const pm = {
            from: sourceSquare,
            to: targetSquare,
            promotion,
            piece: pieceCode,
          };
          setPremove(pm);
          premoveReference.current = pm;
        }
        return false;
      }

      // Detect pawn promotion
      let promotion;
      if (pieceCode) {
        const isPawn = pieceCode[1] === "P" || pieceCode[1] === "p";
        const isLastRank =
          (pieceCode[0] === "w" && targetSquare[1] === "8") ||
          (pieceCode[0] === "b" && targetSquare[1] === "1");
        if (isPawn && isLastRank) promotion = "q";
      } else {
        const p = game.get(sourceSquare);
        if (p?.type === "p") {
          const isLastRank =
            (p.color === "w" && targetSquare[1] === "8") ||
            (p.color === "b" && targetSquare[1] === "1");
          if (isLastRank) promotion = "q";
        }
      }

      let move = null;
      try {
        move = game.move({ from: sourceSquare, to: targetSquare, promotion });
      } catch {
        return false;
      }
      if (!move) return false;

      setFen(game.fen());
      setMoveHistory((previous) => [
        ...previous,
        { san: move.san, fen: game.fen(), from: move.from, to: move.to },
      ]);
      setMoveQuality(null);
      setLastMoveSquares({ from: sourceSquare, to: targetSquare });
      setBestMoveArrows([]);
      clockReference.current.addIncrement(move.color);
      setPremove(null);
      premoveReference.current = null;

      const newMoveHistory = [
        ...moveHistory,
        { san: move.san, fen: game.fen(), from: move.from, to: move.to },
      ];

      if (game.isCheckmate() || game.isStalemate() || game.isDraw()) {
        playSound("end");
        const playerGameResult = game.isCheckmate() ? move.color : "d";
        const openingMatchPlayer = detectOpening(
          newMoveHistory.map((m) => m.san),
          OPENINGS,
        );
        if (openingMatchPlayer) {
          recordOpeningResult({
            eco: openingMatchPlayer.eco,
            name: openingMatchPlayer.name,
            gameResult: playerGameResult,
            playerColor: playerColorReference.current[0],
          });
        }
        recordGameOutcome({ result: playerGameResult, history: newMoveHistory });
        setTimeout(
          () =>
            triggerPostGameAnalysis(newMoveHistory, {
              result: playerGameResult,
              playerColor: playerColorReference.current[0],
            }),
          1200,
        );
      } else if (game.inCheck()) {
        playSound("check");
      } else if (move.captured) {
        playSound("capture");
      } else {
        playSound("move");
      }

      const postFen = game.fen();

      if (isLiveMode) {
        // Always run Stockfish move evaluation asynchronously in Live mode
        // (recorded into the Engine tab even when the AI Coach tab is active),
        // without burning AI API quota on every move.
        const playerAnalysis = engineLiveAnalyzePlayerMove(
          preFen,
          move.san,
          postFen,
        );
        if (opponent !== "manual" && !game.isGameOver()) {
          playerAnalysis
            .then(() => triggerAIMove(postFen, newMoveHistory))
            .catch(() => triggerAIMove(postFen, newMoveHistory));
        }
      } else {
        updateEvalBar(postFen);
        if (opponent !== "manual" && !game.isGameOver()) {
          triggerAIMove(postFen, newMoveHistory);
        }
      }

      return move;
    },

    [
      isLiveMode,
      moveHistory,
      opponent,
      recordGameOutcome,
      resignedSide,
      triggerAIMove,
      triggerPostGameAnalysis,
      updateEvalBar,
      engineLiveAnalyzePlayerMove,
    ],
  );

  const handleMoveReference = useRef(handleMove);
  useEffect(() => {
    handleMoveReference.current = handleMove;
  }, [handleMove]);

  // ── Undo ─────────────────────────────────────────────────────────────────
  const handleUndo = useCallback(() => {
    setViewIndex(null);
    const game = gameReference.current;
    const undone = game.undo();
    if (undone) {
      setFen(game.fen());
      setMoveHistory((previous) => previous.slice(0, -1));
      setMoveQuality(null);
      // Blunder / best-move arrows refer to a position that no longer exists.
      setBestMoveArrows([]);
      const history = game.history({ verbose: true });
      if (history.length > 0) {
        const last = history.at(-1);
        setLastMoveSquares({ from: last.from, to: last.to });
      } else {
        setLastMoveSquares(null);
      }
      playSound("move");
    }
  }, []);

  // ── New game ─────────────────────────────────────────────────────────────
  const handleNewGame = useCallback(() => {
    clearTimeout(aiTimeoutReference.current);
    clearTimeout(autoSaveTimerReference.current);
    bumpGameEpoch();
    if (!STUDY_REQUEST) clearAutoSave().catch(console.error);
    destroyStockfishEngine();
    gameReference.current = new Chess();
    currentGameIdReference.current = makeGameId();
    setSparringContext(null);
    setFen(gameReference.current.fen());
    setMoveHistory([]);
    setViewIndex(null);
    setMoveQuality(null);
    setMessages([]);
    setLastMoveSquares(null);
    setIsAIThinking(false);
    setEvalScore(null);
    setBestMoveArrows([]);
    setGameReport(null);
    setResignedSide(null);
    setIsAnalyzing(false);
    setAnalysisProgress(0);
    setBlunderReviewSession(null);
    isAnalyzingRef.current = false;
    clockReference.current.reset();
    setPremove(null);
    premoveReference.current = null;
    setAnnotations({});
    if (playerColorReference.current === "black" && opponent !== "manual") {
      setTimeout(() => triggerAIMove(gameReference.current.fen(), []), 150);
    }
  }, [opponent, triggerAIMove, isAnalyzingRef, bumpGameEpoch]);

  // ── Load position from FEN/PGN ───────────────────────────────────────────
  const handleLoadPosition = useCallback(
    ({ type, fen: loadFen, pgn, game: loadedGame }) => {
      clearTimeout(aiTimeoutReference.current);
      bumpGameEpoch();
      destroyStockfishEngine();
      try {
        const g = loadedGame || new Chess();
        if (!loadedGame) {
          if (type === "fen") g.load(loadFen);
          else if (type === "pgn") g.loadPgn(pgn);
        }
        gameReference.current = g;
        currentGameIdReference.current = makeGameId();
        setFen(g.fen());
        const hist = g.history({ verbose: true });
        const temporaryG = new Chess();
        const newHistory = hist.map((m) => {
          temporaryG.move(m);
          return { san: m.san, fen: temporaryG.fen(), from: m.from, to: m.to };
        });
        setMoveHistory(newHistory);
        setViewIndex(null);
        setBestMoveArrows([]);
        setMoveQuality(null);
        setMessages([]);
        setIsAIThinking(false);
        setEvalScore(null);
        setGameReport(null);
        setResignedSide(null);
        setIsAnalyzing(false);
        setAnalysisProgress(0);
        setBlunderReviewSession(null);
        isAnalyzingRef.current = false;
        setPremove(null);
        premoveReference.current = null;
        setAnnotations({});
        if (hist.length > 0) {
          const last = hist.at(-1);
          setLastMoveSquares({ from: last.from, to: last.to });
        } else {
          setLastMoveSquares(null);
        }
        setPositionSetupOpen(false);
        if (g.isGameOver() && newHistory.length > 0) {
          setTimeout(() => triggerPostGameAnalysis(newHistory), 1200);
        }
      } catch (error) {
        console.error("Failed to load position:", error);
      }

      return true;
    },
    [triggerPostGameAnalysis, isAnalyzingRef, bumpGameEpoch],
  );

  // ── Copy PGN ─────────────────────────────────────────────────────────────
  const handleCopyPgn = useCallback(() => {
    navigator.clipboard
      .writeText(gameReference.current.pgn())
      .catch(console.error);
  }, []);

  // ── Annotation change ────────────────────────────────────────────────────
  const handleAnnotationChange = useCallback((index, text) => {
    setAnnotations((previous) => {
      if (!text) {
        const next = { ...previous };
        delete next[index];
        return next;
      }
      return { ...previous, [index]: text };
    });
  }, []);

  // ── Load endgame scenario ────────────────────────────────────────────────
  const handleLoadEndgameScenario = useCallback(
    ({ fen: scenarioFen, playerColor: pc }) => {
      setOpponent("engine");
      setPlayerColor(pc);
      setBoardOrientation(pc);
      handleLoadPosition({ type: "fen", fen: scenarioFen });
    },
    [handleLoadPosition],
  );

  // ── Resign & on-demand full game analysis / Estimated ELO ────────────────
  const getCurrentGameResult = useCallback(
    (resignedOverride = resignedSide) => {
      if (resignedOverride) return resignedOverride === "w" ? "b" : "w";
      const g = gameReference.current;
      if (g.isCheckmate()) return g.turn() === "w" ? "b" : "w";
      if (g.isStalemate() || g.isDraw()) return "d";
      return null;
    },
    [resignedSide],
  );

  const handleAnalyzeGame = useCallback(() => {
    if (moveHistory.length < 2 || isAnalyzing) return;
    triggerPostGameAnalysis(moveHistory, {
      result: getCurrentGameResult(),
      playerColor: playerColorReference.current[0],
    });
  }, [moveHistory, isAnalyzing, triggerPostGameAnalysis, getCurrentGameResult]);

  const handleResign = useCallback(() => {
    if (moveHistory.length < 1 || resignedSide || gameReference.current.isGameOver()) {
      return;
    }
    clearTimeout(aiTimeoutReference.current);
    setIsAIThinking(false);
    setPremove(null);
    premoveReference.current = null;
    const side =
      opponent === "manual"
        ? gameReference.current.turn()
        : playerColorReference.current === "white"
          ? "w"
          : "b";
    const winner = side === "w" ? "b" : "w";
    setResignedSide(side);
    playSound("end");
    const openingMatch = detectOpening(
      moveHistory.map((m) => m.san),
      OPENINGS,
    );
    if (openingMatch) {
      recordOpeningResult({
        eco: openingMatch.eco,
        name: openingMatch.name,
        gameResult: winner,
        playerColor: playerColorReference.current[0],
      });
    }
    recordGameOutcome({ result: winner, history: moveHistory });
    if (moveHistory.length >= 2) {
      triggerPostGameAnalysis(moveHistory, {
        result: winner,
        playerColor: playerColorReference.current[0],
      });
    }
  }, [
    moveHistory,
    opponent,
    recordGameOutcome,
    resignedSide,
    triggerPostGameAnalysis,
  ]);

  // ── Coach Dashboard & Blunder Trainer actions ────────────────────────────
  const handleStartBlunderDrill = useCallback((list, title = null) => {
    if (!Array.isArray(list) || list.length === 0) return;
    setCoachDashboardOpen(false);
    setBlunderReviewSession({ blunders: list, title });
  }, []);

  const handleBlunderReviewed = useCallback(async (blunderId, quality) => {
    const updated = await updateBlunderSrs(blunderId, quality);
    notifyCoachDataUpdated();
    return updated;
  }, []);

  const handleCacheBlunderAi = useCallback(async (blunderId, text) => {
    await saveBlunderAiExplanation(blunderId, text);
    notifyCoachDataUpdated();
  }, []);

  const handlePracticeBlunderPosition = useCallback(
    (blunder) => {
      if (!blunder?.preFen) return;
      const snapshot = getCurrentSnapshot();
      const targetColor = blunder.side === "b" ? "black" : "white";
      setSparringContext({
        blunder,
        previousSnapshot: snapshot,
      });
      setBlunderReviewSession(null);
      setCoachDashboardOpen(false);
      setIsLiveMode(true);
      setOpponent("engine");
      setPlayerColor(targetColor);
      setBoardOrientation(targetColor);
      handleLoadPosition({ type: "fen", fen: blunder.preFen });
    },
    [getCurrentSnapshot, handleLoadPosition],
  );

  const handleResetSparringPosition = useCallback(() => {
    if (!sparringContext?.blunder?.preFen) return;
    handleLoadPosition({ type: "fen", fen: sparringContext.blunder.preFen });
  }, [sparringContext, handleLoadPosition]);

  const handleExitSparring = useCallback(() => {
    const prev = sparringContext?.previousSnapshot;
    setSparringContext(null);
    if (prev && (prev.moveHistory?.length > 0 || prev.messages?.length > 0)) {
      handleLoadGame(prev);
    } else {
      handleNewGame();
    }
  }, [sparringContext, handleLoadGame, handleNewGame]);

  const handleLoadGameFromCoachHistory = useCallback(
    (pgn, stat) => {
      if (!pgn) return;
      setSparringContext(null);
      setIsLiveMode(true);
      const pc = stat?.playerColor === "b" ? "black" : "white";
      setPlayerColor(pc);
      setBoardOrientation(pc);
      handleLoadPosition({ type: "pgn", pgn });
      if (stat?.id) {
        currentGameIdReference.current = stat.id;
      }
    },
    [handleLoadPosition],
  );

  // ── Pre-warm Stockfish ───────────────────────────────────────────────────
  useEffect(() => {
    if (opponent === "engine") {
      getStockfishEngine().init().catch(console.error);
    }
  }, [opponent]);

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col min-h-dvh lg:h-screen">
      <ControlBar
        isLiveMode={isLiveMode}
        onToggleLiveMode={setIsLiveMode}
        onNewGame={handleNewGame}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenSavedGames={() => setSavedGamesOpen(true)}
        onOpenCoachDashboard={() => setCoachDashboardOpen(true)}
        dueBlundersCount={dueBlundersCount}
        opponent={opponent}
        onOpponentChange={setOpponent}
        difficulty={difficulty}
        onDifficultyChange={setDifficulty}
        themeMode={themeMode}
        systemPrefersDark={systemPrefersDark}
        onThemeModeChange={setThemeMode}
        designTheme={designTheme}
        onDesignThemeChange={setDesignTheme}
        isDarkMode={isDarkMode}
        onToggleDarkMode={toggleDarkMode}
        isGameInProgress={moveHistory.length > 0}
        onSetPosition={() => setPositionSetupOpen(true)}
        onOpenPuzzles={() => setPuzzleOpen(true)}
        onOpenOpeningDrill={() => setOpeningDrillOpen(true)}
        onOpenEndgame={() => setEndgameOpen(true)}
        onOpenOpeningStats={() => setOpeningStatsOpen(true)}
        clockEnabled={clockEnabled}
        clockTimeControl={clockTimeControl}
        onToggleClock={() => setClockEnabled((enabled) => !enabled)}
        onSetTimeControl={setClockTimeControl}
      />

      {sparringContext && (
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-emerald-50 border-b border-emerald-300 text-xs text-emerald-900 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-200 flex-wrap">
          <span className="font-medium truncate">
            {t("blunder.sparringBanner", {
              num: sparringContext.blunder.moveNum,
              played: sparringContext.blunder.san,
              best: sparringContext.blunder.bestSan,
            })}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleResetSparringPosition}
              className="px-2 py-0.5 rounded border border-emerald-600/40 hover:bg-emerald-100 dark:border-emerald-500/40 dark:hover:bg-emerald-500/20 font-semibold transition-colors"
            >
              {t("blunder.sparringReset")}
            </button>
            <button
              type="button"
              onClick={handleExitSparring}
              className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition-colors"
            >
              {t("blunder.sparringExit")}
            </button>
          </div>
        </div>
      )}

      {/* Desktop (lg+): three columns. Narrow screens: board on top, then a
          tab strip switching between the side panels (page scrolls). */}
      <div className="flex flex-col lg:grid lg:grid-cols-[220px_1fr_380px] lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        <div
          className={`${mobilePanel === "moves" ? "block" : "hidden"} order-3 h-[85dvh] min-h-[420px] min-w-0 lg:order-none lg:block lg:h-auto lg:min-h-0`}
        >
          <MoveHistorySidebar
            game={gameReference.current}
            moveHistory={moveHistory}
            moveQuality={moveQuality}
            moveQualities={moveQualities}
            viewIndex={viewIndex}
            onJumpToMove={handleJumpToMove}
            onExitReview={handleExitReview}
            onNavigateBack={handleNavigateBack}
            onNavigateForward={handleNavigateForward}
            onFlipBoard={() =>
              setBoardOrientation((o) => (o === "white" ? "black" : "white"))
            }
            onUndo={handleUndo}
            onCopyPgn={handleCopyPgn}
            isAnalyzing={isAnalyzing}
            analysisProgress={analysisProgress}
            gameReport={gameReport}
            onViewReport={() => setGameReportOpen(true)}
            onAnalyzeGame={handleAnalyzeGame}
            onResign={handleResign}
            isGameEnded={
              gameReference.current.isGameOver() || Boolean(resignedSide)
            }
            onPreviewVariation={handlePreviewVariation}
            clockEnabled={clockEnabled}
            timeWhite={clock.timeWhite}
            timeBlack={clock.timeBlack}
            currentTurn={gameReference.current.turn()}
            clockFlagged={clock.flagged}
            annotations={annotations}
            onAnnotationChange={handleAnnotationChange}
          />
        </div>

        <div
          ref={boardAreaReference}
          className="order-1 flex items-center justify-center bg-background overflow-hidden p-2 h-[min(100vw_+_120px,75dvh)] min-h-[400px] lg:order-none lg:h-auto lg:min-h-0 lg:p-4"
        >
          <BoardPanel
            game={displayBoardGame}
            onMove={handleMove}
            lastMoveSquares={displayBoardLastMove}
            isAIThinking={isAIThinking && !trainingBoard.isTrainingActive}
            boardOrientation={displayBoardOrientation}
            evalScore={displayEvalScore}
            showEvalBar={!trainingBoard.isTrainingActive}
            boardTheme={activeDesignTheme.board}
            isReviewMode={
              trainingBoard.isTrainingActive
                ? trainingBoard.isReviewing
                : viewIndex !== null
            }
            variationPreview={
              variationFrame
                ? {
                    kind: variationPreview.kind,
                    step: variationFrame.step,
                    total: variationFrame.total,
                    san: getVariationMoveLabel(variationPreview),
                    rawSan: variationFrame.san,
                    evalInfo:
                      variationPreview.kind === "explore" &&
                      variationFrame.step > 0
                        ? variationPreview.positions?.[variationFrame.step - 1]
                            ?.evalInfo || null
                        : null,
                    isEvaluatingMove:
                      variationPreview.kind === "explore" &&
                      isEvaluatingExplore,
                    onPrevious: () => handleVariationStep(-1),
                    onNext: () => handleVariationStep(1),
                    onExtend: handleExtendVariationPreview,
                    isExtending: isExtendingPreview,
                    isGameOver: displayBoardGame.isGameOver(),
                    onExplainIdea: handleExplainCurrentPreview,
                    isExplainLoading: isLoading,
                    onExit: handleExitVariationPreview,
                  }
                : null
            }
            arrows={
              reviewBestArrow.length > 0 ? reviewBestArrow : displayBoardArrows
            }
            highlightSquares={
              isLessonBoardShown
                ? trainingBoard.highlightSquares
                : selectOverlaySquares(variationPreview)
            }
            moveBadge={activeBoardMoveBadge}
            resignedSide={resignedSide}
            premove={variationFrame ? null : premove}
            showPlayerColor={!trainingBoard.isTrainingActive}
            playerColor={playerColor}
            onPlayerColorChange={handlePlayerColorChange}
            isGameInProgress={moveHistory.length > 0}
            onCancelPremove={() => {
              setPremove(null);
              premoveReference.current = null;
            }}
            onExploreMove={
              trainingBoard.isTrainingActive ? null : handleExploreMove
            }
          />
        </div>

        <MobilePanelTabs
          value={mobilePanel}
          onChange={setMobilePanel}
          isLiveMode={isLiveMode}
          className="order-2 lg:hidden"
        />

        <div
          className={`${mobilePanel === "coach" ? "block" : "hidden"} order-3 h-[85dvh] min-h-[420px] min-w-0 overflow-hidden lg:order-none lg:block lg:h-auto lg:min-h-0 lg:overflow-visible`}
        >
          {!isLiveMode ? (
            <TrainingPanel
              initialStudy={STUDY_REQUEST}
              onBoardUpdate={handleTrainingBoardUpdate}
              onRegisterMoveHandler={handleRegisterMoveHandler}
              onRegisterNavHandler={handleRegisterNavHandler}
              messages={messages}
              onSendMessage={handleSendMessage}
              isLoading={isLoading}
              onAskAI={handleAskAI}
              onLearnWithAI={handleLearnWithAI}
              onExplainOpening={handleExplainOpening}
              onPreviewVariation={handlePreviewVariation}
              onHighlightSquare={handleHighlightSquare}
              activeVariation={
                variationPreview
                  ? {
                      cardKey: variationPreview.cardKey,
                      kind: variationPreview.kind,
                      step: variationPreview.step,
                    }
                  : null
              }
              tokenStats={tokenStats}
              setMessages={setMessages}
              dueBlundersCount={dueBlundersCount}
              onStartBlunderDrill={handleStartBlunderDrill}
              onLoadPgnGame={handleLoadGameFromCoachHistory}
            />
          ) : (
            <ChatPanel
              messages={messages}
              onSendMessage={handleSendMessage}
              isLoading={isLoading}
              coachMode={coachMode}
              onCoachModeChange={setCoachMode}
              isLiveMode={isLiveMode}
              autoAnalysis={{
                status:
                  autoAnalysisStatus !== "off" && isLiveGameOver
                    ? "gameover"
                    : autoAnalysisStatus,
                fen,
                result: autoAnalysis?.result ?? null,
              }}
              onToggleAutoAnalysis={handleToggleAutoAnalysis}
              onEngineBestMove={handleEngineBestMove}
              onEngineHint={handleEngineHint}
              onThinkLikeGM={() => {
                setCoachMode("ai");
                handleThinkLikeGM(moveHistory.map((m) => m.san));
              }}
              onRequestWalkthrough={handleRequestWalkthrough}
              onAskAI={handleAskAI}
              onLearnWithAI={handleLearnWithAI}
              onExplainMove={handleExplainMoveError}
              activeVariation={
                variationPreview
                  ? {
                      cardKey: variationPreview.cardKey,
                      kind: variationPreview.kind,
                      step: variationPreview.step,
                    }
                  : null
              }
              onPreviewVariation={handlePreviewVariation}
              onHighlightSquare={handleHighlightSquare}
              displayFen={displayBoardGame.fen()}
              onPlayExplorerMove={handlePlayExplorerMove}
              onClearChat={() => {
                setVariationPreviewState(null);
                bumpGameEpoch();
                setMessages([]);
                if (moveHistory.length === 0 && !STUDY_REQUEST) {
                  clearAutoSave().catch(console.error);
                }
              }}
              tokenStats={tokenStats}
            />
          )}
        </div>
      </div>

      {/* Dialogs & Overlays */}
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />

      <GameReportDialog
        open={gameReportOpen}
        onOpenChange={setGameReportOpen}
        report={gameReport}
        moveHistory={moveHistory}
        onJumpToMove={handleJumpToMove}
        onReviewBlunders={(list) =>
          handleStartBlunderDrill(
            list && list.length > 0 ? list : gameReport?.blunders || [],
          )
        }
        onOpenCoachDashboard={() => setCoachDashboardOpen(true)}
      />

      {blunderReviewSession && blunderReviewSession.blunders?.length > 0 && (
        <BlunderReviewMode
          blunders={blunderReviewSession.blunders}
          title={blunderReviewSession.title}
          onClose={() => setBlunderReviewSession(null)}
          onPracticeFromPosition={handlePracticeBlunderPosition}
          onBlunderReviewed={handleBlunderReviewed}
          onCacheAiExplanation={handleCacheBlunderAi}
          boardTheme={activeDesignTheme.board}
        />
      )}

      <CoachDashboard
        mode="modal"
        open={coachDashboardOpen}
        onClose={() => setCoachDashboardOpen(false)}
        onStartBlunderDrill={handleStartBlunderDrill}
        onLoadPgnGame={handleLoadGameFromCoachHistory}
      />

      <PositionSetupDialog
        open={positionSetupOpen}
        onOpenChange={setPositionSetupOpen}
        onLoadPosition={handleLoadPosition}
      />

      <SavedGamesDialog
        open={savedGamesOpen}
        onClose={() => setSavedGamesOpen(false)}
        onLoadGame={handleLoadGame}
        currentGameSnapshot={getCurrentSnapshot()}
      />

      {puzzleOpen && <PuzzleMode onClose={() => setPuzzleOpen(false)} />}
      {openingDrillOpen && (
        <OpeningDrillMode onClose={() => setOpeningDrillOpen(false)} />
      )}
      {endgameOpen && (
        <EndgameMode
          onClose={() => setEndgameOpen(false)}
          onLoadScenario={handleLoadEndgameScenario}
        />
      )}
      <OpeningStatsPanel
        open={openingStatsOpen}
        onClose={() => setOpeningStatsOpen(false)}
      />

      <EngineDownloadBanner />
      <PiperDownloadBanner />
    </div>
  );
};

export default App;
