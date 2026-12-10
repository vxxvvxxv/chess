import { Chess } from "chess.js";
import { useRef, useCallback } from "react";

import { getGMThoughtProcess } from "@/lib/ai";
import { analyzeFullGame } from "@/lib/analyzer";
import {
  buildBestMoveCard,
  buildHintCard,
  buildLiveAnalysisMessage,
  fmtScore,
  pvToSan,
} from "@/lib/chess-helpers";
import { getClaudeGMThoughtProcess } from "@/lib/claude-ai";
import { getGoogleGMThoughtProcess } from "@/lib/google-ai";
import { getLanguage, t } from "@/lib/i18n";
import { buildMyMoveCard, buildThreatCard } from "@/lib/intelligence";
import {
  getActiveApiKey,
  getApiKey,
  getAutoExplainBlunders,
  getClaudeApiKey,
  getClaudeModel,
  getCoachLanguage,
  getElo,
  getGoogleApiKey,
  getGoogleModel,
  getModel,
  getProvider,
  getStockfishSettings,
  getTtsSettings,
} from "@/lib/settings";
import { getStockfishEngine } from "@/lib/stockfish";
import { speakText } from "@/lib/tts";

const toMoveBullet = (move) =>
  `- **${move.move}** (${move.verdict}): ${move.idea}`;

const toLineBullet = (line) => {
  const sequence = (line.sequence || []).join(" ");
  const suffix = line.eval ? ` [${line.eval}]` : "";
  const verdict = line.verdict ? ` - ${line.verdict}` : "";
  return `- ${sequence}${suffix}${verdict}`;
};

/** Pick the Russian or English variant for the current UI language. */
const localized = (ru, en) => (getLanguage() === "ru" ? ru : en);

const buildGMMarkdownFromAI = (gmData, fen) => {
  const sections = [`# ${t("chat.thinkLikeGm")}`];

  if (gmData.positionLabel) {
    sections.push(
      `**${localized("Позиция", "Position")}:** ${gmData.positionLabel}`,
    );
  }

  sections.push(`**FEN:** \`${fen}\``);

  if (gmData.step1?.points?.length) {
    sections.push(
      "",
      `## ${gmData.step1.title || localized("Что происходит?", "What's Happening?")}`,
      ...gmData.step1.points.map((point) => `- ${point}`),
    );
  }

  if (gmData.step2?.moves?.length) {
    sections.push(
      "",
      `## ${gmData.step2.title || localized("Ходы-кандидаты", "Candidate Moves")}`,
      ...gmData.step2.moves.map(toMoveBullet),
    );
  }

  if (gmData.step3?.lines?.length) {
    sections.push(
      "",
      `## ${gmData.step3.title || localized("Расчёт вариантов", "Calculation")}`,
      ...gmData.step3.lines.map(toLineBullet),
    );
  }

  if (gmData.step4) {
    const immediate = gmData.step4.immediate || [];
    const longTerm = gmData.step4.longTerm || [];
    sections.push(
      "",
      `## ${gmData.step4.title || localized("План", "The Plan")}`,
    );

    if (immediate.length) {
      sections.push(
        `### ${localized("Сейчас", "Immediate")}`,
        ...immediate.map((point) => `- ${point}`),
      );
    }

    if (longTerm.length) {
      sections.push(
        "",
        `### ${t("card.gmLongTerm")}`,
        ...longTerm.map((point) => `- ${point}`),
      );
    }
  }

  if (gmData.bestMove) {
    sections.push(
      "",
      `## ${localized("Лучший ход", "Best Move")}: \`${gmData.bestMove}\``,
      gmData.bestMoveReason ||
        localized(
          "Этот ход лучше всего совпадает с главной линией движка.",
          "This move best matches the engine's top line.",
        ),
    );
  }

  return sections.join("\n");
};

const buildGMMarkdownFromEngine = (fen, moveHistorySan, result) => {
  const position = new Chess(fen);
  const isWhite = position.turn() === "w";
  const sideToMove = isWhite
    ? localized("белые", "White")
    : localized("чёрные", "Black");
  const overallEval = fmtScore(
    result.scoreCp,
    result.isMate,
    result.mateIn,
    isWhite,
  );
  const lines = result.lines
    .slice(0, 3)
    .map((line, index) => {
      const sanMoves = pvToSan(fen, line.pv || []).slice(0, 6);
      const evalString = line.isMate
        ? localized(
            `мат в ${Math.abs(line.mateIn)}`,
            `Mate in ${Math.abs(line.mateIn)}`,
          )
        : line.scoreCp !== null
          ? `${line.scoreCp >= 0 ? "+" : ""}${(line.scoreCp / 100).toFixed(2)}`
          : "?";

      return {
        label:
          index === 0
            ? localized("лучшая линия", "Best line")
            : localized(`альтернатива ${index}`, `Alternative ${index}`),
        moves: sanMoves,
        evalString,
      };
    })
    .filter((line) => line.moves.length > 0);

  const bestLine = lines[0];
  const bestMove =
    bestLine?.moves[0] || localized("нет допустимого хода", "No legal move");
  const moveHistoryText =
    moveHistorySan.length > 0
      ? moveHistorySan.join(" ")
      : localized("ходов ещё не было", "No moves yet");
  const bestLineText = bestLine
    ? bestLine.moves.join(" ")
    : localized(
        "главная линия недоступна.",
        "No principal variation available.",
      );
  const runnerUp = lines[1];
  const comparison = runnerUp
    ? localized(
        `По сравнению с ${runnerUp.moves[0]} главная линия Stockfish даёт более высокую оценку.`,
        `Compared with ${runnerUp.moves[0]}, Stockfish keeps a stronger evaluation in the main line.`,
      )
    : localized(
        `Главная линия Stockfish: ${bestLineText}.`,
        `Stockfish's main line is ${bestLineText}.`,
      );

  return [
    `# ${t("chat.thinkLikeGm")}`,
    `**${localized("Сыграно", "Moves so far")}:** ${moveHistoryText}`,
    `**FEN:** \`${fen}\``,
    `**${localized("Ход", "Side to move")}:** ${sideToMove}`,
    `**${localized("Оценка", "Evaluation")}:** ${overallEval}`,
    "",
    `## ${localized("План", "Plan")}`,
    localized(
      `Сначала посчитайте форсированные ходы (шахи, взятия, угрозы) за ${isWhite ? "белых" : "чёрных"}, затем сравните их с главным продолжением движка.`,
      `Start by calculating forcing moves for ${sideToMove.toLowerCase()}, then compare them against the engine's top continuation before committing.`,
    ),
    comparison,
    "",
    `## ${localized("Ходы-кандидаты", "Candidate Moves")}`,
    ...lines.map((line) => {
      const [firstMove = localized("нет хода", "No move")] = line.moves;
      return `- **${firstMove}** (${line.label}, ${localized("оценка", "eval")} ${line.evalString}): ${line.moves.join(" ")}`;
    }),
    "",
    `## ${localized("Лучший ход", "Best Move")}: \`${bestMove}\``,
    localized(
      `Играйте ${bestMove}: он ведёт к главному продолжению Stockfish — ${bestLineText}.`,
      `Play ${bestMove} because it leads to Stockfish's top continuation: ${bestLineText}.`,
    ),
    "",
    `## ${localized("Почему", "Why")}`,
    localized(
      "- Ход сохраняет наилучшую оценку движка в позиции.",
      "- It preserves the strongest engine evaluation in the position.",
    ),
    localized(
      "- Он даёт ясный путь для расчёта вместо медленного плана.",
      "- It gives a clear calculation path instead of drifting into a slower plan.",
    ),
    localized(
      "- Он подкреплён самой глубокой главной линией, которую сейчас посчитал движок.",
      "- It is backed by the deepest principal variation currently available from the engine.",
    ),
  ].join("\n");
};

/**
 * Handles all Stockfish/engine analysis interactions:
 * - eval bar updates
 * - live analysis after moves
 * - manual analyze / best-move / hint requests
 * - post-game full analysis
 */
const useEngineCoach = ({
  gameRef,
  setMessages,
  setEvalScore,
  setMoveQuality = null,
  setIsLoading,
  setBestMoveArrows,
  setIsAnalyzing,
  setAnalysisProgress,
  setGameReport,
  setGameReportOpen,
  onAutoExplainMove,
  onAnalysisComplete = null,
  gameEpochRef = null,
}) => {
  const messageSeedReference = useRef(0);
  const isAnalyzingReference = useRef(false);

  // Async engine work started for one game must not touch the next one
  // (New Game / Load bumps the epoch in App).
  const getEpoch = useCallback(
    () => gameEpochRef?.current ?? 0,
    [gameEpochRef],
  );

  // ── Apply White-perspective eval score ──────────────────────────────────
  const applyEvalScore = useCallback(
    (result, fen) => {
      // Stockfish always returns scores from the side-to-move perspective;
      // convert to White's perspective for the eval bar.
      const isBlackToMove = fen.split(" ")[1] === "b";
      if (result.isMate) {
        const whiteMate =
          result.mateIn === null || result.mateIn === undefined
            ? null
            : isBlackToMove
              ? -result.mateIn
              : result.mateIn;
        setEvalScore({ cp: null, mate: whiteMate });
      } else if (result.scoreCp !== null) {
        const whiteCp = isBlackToMove ? -result.scoreCp : result.scoreCp;
        setEvalScore({ cp: whiteCp, mate: null });
      }
    },
    [setEvalScore],
  );

  // ── Lightweight eval bar update after every move ──────────────────────
  const updateEvalBar = useCallback(
    (fen) => {
      const epoch = getEpoch();
      const sf = getStockfishEngine();
      sf.analyze(fen, 10, 1)
        .then((result) => {
          // Drop results for a position that is no longer on the board.
          if (getEpoch() !== epoch) return null;
          if (gameRef?.current && gameRef.current.fen() !== fen) return null;
          applyEvalScore(result, fen);
          return null;
        })
        .catch(() => {
          /* silent */
        });
    },
    [applyEvalScore, gameRef, getEpoch],
  );

  // ── Intelligence: analyze player's move vs Stockfish best ────────────
  const engineLiveAnalyzePlayerMove = useCallback(
    async (preFen, moveSan, postFen) => {
      const epoch = getEpoch();
      const isStale = () => getEpoch() !== epoch;
      const sf = getStockfishEngine();
      const userElo = getElo();
      const seed = messageSeedReference.current++;
      try {
        const preResult = await sf.analyze(preFen, 14, 1);
        const postResult = await sf.analyze(postFen, 10, 1);
        if (isStale()) return;
        const stillOnMovePosition =
          !gameRef?.current || gameRef.current.fen() === postFen;
        if (stillOnMovePosition) {
          applyEvalScore(postResult, postFen);
        }
        const card = buildMyMoveCard(
          preFen,
          moveSan,
          preResult,
          postResult,
          userElo,
          seed,
          postFen,
        );
        if (stillOnMovePosition && card.quality) {
          setMoveQuality?.(card.quality);
        }
        setMessages((previous) => [
          ...previous,
          { role: "assistant", content: card, type: "my-move-analysis" },
        ]);

        // Highlight punishment & missed better move arrows on mistakes/blunders
        if (card.quality === "Blunder" || card.quality === "Mistake") {
          const arrows = [];
          if (card.bestMoveUci?.length >= 4) {
            arrows.push({
              startSquare: card.bestMoveUci.slice(0, 2),
              endSquare: card.bestMoveUci.slice(2, 4),
              color: "#22c55e",
            });
          }
          if (card.punishmentMoveUci?.length >= 4) {
            arrows.push({
              startSquare: card.punishmentMoveUci.slice(0, 2),
              endSquare: card.punishmentMoveUci.slice(2, 4),
              color: "#ef4444",
            });
          }
          if (arrows.length > 0 && stillOnMovePosition) {
            setBestMoveArrows(arrows);
          }

          if (getAutoExplainBlunders() && getActiveApiKey()) {
            onAutoExplainMove?.(card);
          }
        }
      } catch {
        // Engine destroyed (New Game / Load) or the game moved on: keep quiet.
        if (!isStale()) updateEvalBar(postFen);
      }
    },
    [
      applyEvalScore,
      gameRef,
      getEpoch,
      onAutoExplainMove,
      setBestMoveArrows,
      setMessages,
      setMoveQuality,
      updateEvalBar,
    ],
  );

  // ── Intelligence: detect threats after opponent's move ────────────────
  const runThreatDetection = useCallback(
    (game, opponentColor, lastMoveTo, moveSan, moveHistorySans) => {
      const seed = messageSeedReference.current++;
      try {
        const card = buildThreatCard(
          game,
          opponentColor,
          lastMoveTo,
          moveSan,
          seed,
          moveHistorySans,
        );
        if (card) {
          setMessages((previous) => [
            ...previous,
            { role: "assistant", content: card, type: "threat-card" },
          ]);
        }
      } catch {
        /* silent */
      }
    },
    [setMessages],
  );

  // ── Manual: Analyze position ─────────────────────────────────────────
  const pushEngineError = useCallback(
    (error) =>
      setMessages((previous) => [
        ...previous,
        {
          role: "assistant",
          content: t("engine.error", { message: error?.message ?? "" }),
          type: "engine",
        },
      ]),
    [setMessages],
  );

  // ── Manual: Best Move ────────────────────────────────────────────────
  const handleEngineBestMove = useCallback(async () => {
    const epoch = getEpoch();
    setMessages((previous) => [
      ...previous,
      {
        role: "user",
        content: t("engine.queryBestMove"),
        type: "engine-query",
      },
    ]);
    setIsLoading(true);
    try {
      const sf = getStockfishEngine();
      const fen = gameRef.current.fen();
      const { analysisDepth } = getStockfishSettings();
      const result = await sf.analyze(fen, analysisDepth, 1);
      if (getEpoch() !== epoch) return;
      applyEvalScore(result, fen);
      const seed = messageSeedReference.current++;
      const card = buildBestMoveCard(result, fen, seed);
      if (card) {
        setMessages((previous) => [
          ...previous,
          { role: "assistant", content: card, type: "best-move-card" },
        ]);
        // Draw arrows for best move (green = primary, blue = response)
        const arrows = [];
        if (result.pv?.[0]?.length >= 4) {
          arrows.push({
            startSquare: result.pv[0].slice(0, 2),
            endSquare: result.pv[0].slice(2, 4),
            color: "#22c55e",
          });
        }
        if (result.pv?.[1]?.length >= 4) {
          arrows.push({
            startSquare: result.pv[1].slice(0, 2),
            endSquare: result.pv[1].slice(2, 4),
            color: "#3b82f6",
          });
        }
        setBestMoveArrows(arrows);
      } else {
        setMessages((previous) => [
          ...previous,
          {
            role: "assistant",
            content: t("engine.noLegalMoves"),
            type: "engine",
          },
        ]);
      }
    } catch (error) {
      if (getEpoch() === epoch) pushEngineError(error);
    } finally {
      setIsLoading(false);
    }
  }, [
    gameRef,
    applyEvalScore,
    getEpoch,
    pushEngineError,
    setBestMoveArrows,
    setMessages,
    setIsLoading,
  ]);

  // ── Manual: Hint ─────────────────────────────────────────────────────
  const handleEngineHint = useCallback(async () => {
    const epoch = getEpoch();
    setMessages((previous) => [
      ...previous,
      { role: "user", content: t("engine.queryHint"), type: "engine-query" },
    ]);
    setIsLoading(true);
    try {
      const sf = getStockfishEngine();
      const fen = gameRef.current.fen();
      const { analysisDepth } = getStockfishSettings();
      const result = await sf.analyze(fen, Math.max(10, analysisDepth - 3), 1);
      if (getEpoch() !== epoch) return;
      const seed = messageSeedReference.current++;
      const card = buildHintCard(result, fen, seed);
      setMessages((previous) => [
        ...previous,
        { role: "assistant", content: card, type: "hint-card" },
      ]);
    } catch (error) {
      if (getEpoch() === epoch) pushEngineError(error);
    } finally {
      setIsLoading(false);
    }
  }, [gameRef, getEpoch, pushEngineError, setMessages, setIsLoading]);

  // ── Post-game / on-demand: Full analysis + Estimated ELO ──────────────
  const triggerPostGameAnalysis = useCallback(
    async (history, options = {}) => {
      if (isAnalyzingReference.current || (history?.length ?? 0) < 2) return;
      const epoch = getEpoch();
      isAnalyzingReference.current = true;
      setIsAnalyzing(true);
      setAnalysisProgress(0);
      setGameReport(null);
      try {
        const { gameReviewDepth } = getStockfishSettings();
        const report = await analyzeFullGame(
          history,
          gameReviewDepth,
          (done, total) => {
            if (getEpoch() === epoch) {
              setAnalysisProgress(Math.round((done / total) * 100));
            }
          },
          {
            result: options?.result ?? null,
            baselineElo: options?.baselineElo ?? getElo(),
            playerColor: options?.playerColor ?? null,
          },
        );
        // A report for a game that was replaced meanwhile must not pop up.
        if (report && getEpoch() === epoch) {
          setGameReport(report);
          onAnalysisComplete?.(report, history, options);
          if (options?.openDialog !== false) {
            setGameReportOpen(true);
          }
        }
      } catch (error) {
        console.error("Post-game analysis failed:", error);
      } finally {
        if (getEpoch() === epoch) {
          setIsAnalyzing(false);
          isAnalyzingReference.current = false;
        }
      }
    },
    [
      getEpoch,
      onAnalysisComplete,
      setIsAnalyzing,
      setAnalysisProgress,
      setGameReport,
      setGameReportOpen,
    ],
  );

  // ── Live: engine analysis after move (used in live mode) ─────────────
  const engineLiveAnalyze = useCallback(
    (fen, lastMoveSan) => {
      const epoch = getEpoch();
      const sf = getStockfishEngine();
      sf.analyze(fen, 12, 1)
        // eslint-disable-next-line promise/always-return
        .then((result) => {
          if (getEpoch() !== epoch) return;
          applyEvalScore(result, fen);
          const content = buildLiveAnalysisMessage(result, fen, lastMoveSan);
          setMessages((previous) => [
            ...previous,
            { role: "assistant", content, type: "engine", boardFens: [fen] },
          ]);
        })
        .catch(() => {
          /* silent */
        });
    },
    [applyEvalScore, getEpoch, setMessages],
  );

  // ── Think Like a GM ─────────────────────────────────────────────────────
  const handleThinkLikeGM = useCallback(
    async (moveHistorySan = []) => {
      const epoch = getEpoch();
      const isStale = () => getEpoch() !== epoch;
      setMessages((previous) => [
        ...previous,
        {
          role: "user",
          content: t("chat.thinkLikeGm"),
        },
      ]);
      setIsLoading(true);
      try {
        const sf = getStockfishEngine();
        const fen = gameRef.current.fen();
        const { analysisDepth, multiPV } = getStockfishSettings();
        const deepDepth = Math.min(24, Math.max(analysisDepth, analysisDepth + 2));

        // Deep MultiPV analysis using user Stockfish settings
        const result = await sf.analyze(fen, deepDepth, multiPV);
        if (isStale()) return;
        applyEvalScore(result, fen);

        // Enrich each line with SAN moves for the AI prompt
        const enrichedLines = result.lines.map((l) => ({
          ...l,
          sanMoves: pvToSan(fen, l.pv),
        }));

        const provider = getProvider();
        const language = getCoachLanguage();
        const elo = getElo();

        let content = buildGMMarkdownFromEngine(fen, moveHistorySan, result);

        try {
          let gmData = null;
          if (provider === "google" && getGoogleApiKey()) {
            gmData = await getGoogleGMThoughtProcess({
              fen,
              stockfishLines: enrichedLines,
              moveHistorySan,
              elo,
              language,
              apiKey: getGoogleApiKey(),
              model: getGoogleModel(),
            });
          } else if (provider === "claude" && getClaudeApiKey()) {
            gmData = await getClaudeGMThoughtProcess({
              fen,
              stockfishLines: enrichedLines,
              moveHistorySan,
              elo,
              language,
              apiKey: getClaudeApiKey(),
              model: getClaudeModel(),
            });
          } else if (provider === "openai" && getApiKey()) {
            gmData = await getGMThoughtProcess({
              fen,
              stockfishLines: enrichedLines,
              moveHistorySan,
              elo,
              language,
              apiKey: getApiKey(),
              model: getModel(),
            });
          }

          if (gmData) {
            content = buildGMMarkdownFromAI(gmData, fen);
          }
        } catch {
          // Fall back to engine-authored markdown if the AI formatter fails.
        }

        if (isStale()) return;
        const messageId = `gm-${Date.now()}`;
        setMessages((previous) => [
          ...previous,
          {
            id: messageId,
            role: "assistant",
            content,
          },
        ]);

        const tts = getTtsSettings();
        if (tts.enabled && tts.autoSpeak && content) {
          speakText(content, { id: messageId }).catch(() => {});
        }
      } catch (error) {
        if (isStale()) return;
        setMessages((previous) => [
          ...previous,
          {
            role: "assistant",
            content: `# ${t("chat.thinkLikeGm")}\n\n${t("engine.gmUnavailable", { message: error?.message ?? "" })}`,
          },
        ]);
      } finally {
        setIsLoading(false);
      }
    },
    [gameRef, applyEvalScore, getEpoch, setMessages, setIsLoading],
  );

  return {
    applyEvalScore,
    updateEvalBar,
    engineLiveAnalyze,
    engineLiveAnalyzePlayerMove,
    runThreatDetection,
    handleEngineBestMove,
    handleEngineHint,
    handleThinkLikeGM,
    triggerPostGameAnalysis,
    isAnalyzingRef: isAnalyzingReference,
  };
};

export default useEngineCoach;
