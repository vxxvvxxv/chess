import { DEFAULT_POSITION } from "chess.js";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  getOpenAiWalkthrough,
  sendChatMessage,
  summarizeConversation,
} from "@/lib/ai";
import { parseAiError } from "@/lib/ai-errors";
import { describePositionForAi } from "@/lib/board-annotations";
import { computeStepVisuals } from "@/lib/board-attack-visuals";
import { pvToSan } from "@/lib/chess-helpers";
import {
  getClaudeWalkthrough,
  sendClaudeChatMessage,
  summarizeClaudeConversation,
} from "@/lib/claude-ai";
import {
  buildFallbackWalkthrough,
  extractPositionFacts,
  extractWhatIfMove,
  normalizeWalkthroughPayload,
  shouldRouteToWalkthrough,
} from "@/lib/coach-grounding";
import {
  getGoogleWalkthrough,
  sendGoogleChatMessage,
  summarizeGoogleConversation,
} from "@/lib/google-ai";
import { getLanguage, t, translateQuality } from "@/lib/i18n";
import { formatNumberedLine } from "@/lib/move-links";
import {
  EXPLORER_SOURCES,
  fetchOpeningExplorer,
  formatExplorerContextForAi,
} from "@/lib/opening-explorer";
import { askActiveCoachOnce } from "@/lib/quick-ai";
import {
  getApiKey,
  getClaudeApiKey,
  getClaudeModel,
  getCoachLanguage,
  getElo,
  getGoogleApiKey,
  getGoogleModel,
  getModel,
  getProvider,
  getTtsSettings,
} from "@/lib/settings";
import { getStockfishEngine } from "@/lib/stockfish";
import { speakText } from "@/lib/tts";
import { buildMoveCues, getMovePreviewHandler } from "@/lib/tts-move-cues";
import { walkthroughPlayer } from "@/lib/walkthrough-player";

const NON_CHAT_MESSAGE_TYPES = new Set([
  "engine",
  "engine-query",
  "my-move-analysis",
  "threat-card",
  "best-move-card",
  "hint-card",
  "gm-thought",
  "ai-error",
]);

const SUMMARY_REQUEST_PATTERN =
  /\b(summary|summarize|summarise|recap|recapitulate|what have we discussed|catch me up|итог|резюме|кратко)\b/i;
const DEFAULT_ACTIVE_CONTEXT_TARGET_TOKENS = 6000;
const MAX_RECENT_MESSAGES = 8;
const MIN_RECENT_MESSAGES = 4;
const MAX_SUMMARY_CHARACTERS = 1600;

const getConversationHistory = (messages) =>
  messages
    .filter(
      (message) =>
        typeof message?.content === "string" &&
        (message.role === "user" || message.role === "assistant") &&
        !NON_CHAT_MESSAGE_TYPES.has(message.type),
    )
    .map((message) => ({
      role: message.role,
      content: message.content,
    }));

const estimateTextTokens = (text) =>
  Math.ceil(String(text || "").trim().length / 4);

const estimateConversationTokens = (messages) =>
  messages.reduce((total, message) => {
    if (typeof message?.content !== "string") return total;
    return total + estimateTextTokens(message.content) + 8;
  }, 0);

const trimText = (text, maxLength = 220) => {
  const normalized = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
};

const trimSummary = (summary) => {
  const normalized = String(summary || "").trim();
  if (normalized.length <= MAX_SUMMARY_CHARACTERS) return normalized;
  return `${normalized.slice(0, MAX_SUMMARY_CHARACTERS).trimEnd()}…`;
};

const fallbackSummaryFromMessages = (existingSummary, messages) => {
  const goals = [];
  const ideas = [];
  const questions = [];

  if (existingSummary) {
    ideas.push(trimText(existingSummary, 260));
  }

  for (const message of messages) {
    if (typeof message?.content !== "string") continue;
    const line = trimText(message.content, 180);
    if (!line) continue;

    if (message.role === "user") {
      if (line.includes("?")) questions.push(line);
      else goals.push(line);
    } else {
      ideas.push(line);
    }
  }

  const pick = (items, limit) => [...new Set(items)].slice(-limit);
  const sections = [
    "## Goals",
    ...(pick(goals, 3).length > 0
      ? pick(goals, 3).map((item) => `- ${item}`)
      : ["- Continue helping with the current chess position."]),
    "",
    "## Key Ideas",
    ...(pick(ideas, 4).length > 0
      ? pick(ideas, 4).map((item) => `- ${item}`)
      : ["- No durable ideas captured yet."]),
    "",
    "## Open Questions",
    ...(pick(questions, 3).length > 0
      ? pick(questions, 3).map((item) => `- ${item}`)
      : ["- None."]),
  ];

  return trimSummary(sections.join("\n"));
};

const createTokenStats = () => ({
  activeTokens: 0,
  totalTokens: null,
  targetTokens: DEFAULT_ACTIVE_CONTEXT_TARGET_TOKENS,
  isApproximate: true,
  summaryEnabled: false,
});

const getRecentHistoryEntries = (game, maxPlies = 6) => {
  try {
    const verbose = game.history({ verbose: true });
    if (!Array.isArray(verbose) || verbose.length === 0) return [];
    return verbose.slice(-maxPlies).map((mv) => ({
      before: mv.before,
      after: mv.after,
      label: formatNumberedLine(mv.before, [mv.san]),
    }));
  } catch {
    return [];
  }
};

const buildPositionAwarePrompt = (
  game,
  userMessage,
  {
    conversationSummary = "",
    isSummaryRequest = false,
    fenOverride = null,
    stockfishSummary = "",
  } = {},
) => {
  const moveHistorySan = game.history();
  const activeFen = fenOverride || game.fen();
  const recentEntries = getRecentHistoryEntries(game, 6);
  const sideToMove =
    (activeFen.split(" ")[1] || game.turn()) === "w" ? "White" : "Black";
  const lastMove = moveHistorySan.at(-1) || "None";
  const status = [];

  if (!fenOverride) {
    if (game.isCheckmate()) {
      status.push("The position is checkmate.");
    } else if (game.isDraw()) {
      status.push("The position is a draw.");
    } else if (game.inCheck()) {
      status.push(`${sideToMove} is in check.`);
    }
  }

  status.push(`${sideToMove} to move.`);

  const promptSections = [];

  if (conversationSummary) {
    promptSections.push(
      "Conversation summary from earlier turns:",
      conversationSummary,
      "If the summary conflicts with the live board state below, trust the live board state.",
      "",
    );
  }

  if (isSummaryRequest) {
    promptSections.push(
      "The user is asking for a recap or summary.",
      "Use the saved conversation summary plus the recent turns to answer directly and concisely.",
      "",
    );
  }

  promptSections.push(
    "Live chess position:",
    `FEN: ${activeFen}`,
    `Moves so far: ${moveHistorySan.length > 0 ? moveHistorySan.join(" ") : "No moves yet"}`,
    `Last move: ${lastMove}`,
    `Board status: ${status.join(" ")}`,
    // Pieces and legal moves spelled out: the model reads them far more
    // reliably than the FEN and stops inventing moves like "Nxf7".
    describePositionForAi(activeFen),
    ...(stockfishSummary
      ? [
          "",
          "Stockfish top lines for this position (ground truth):",
          stockfishSummary,
        ]
      : []),
    ...(recentEntries.length > 0
      ? [
          "",
          "Recent move FENs (use an exact FEN below with set_board_position if demonstrating an earlier move or alternative):",
          ...recentEntries.map(
            (entry) => `- Before ${entry.label}: ${entry.before}`,
          ),
        ]
      : []),
    "",
    "User request:",
    userMessage,
    "",
    "Use the live chess position above as the source of truth for your answer.",
  );

  return promptSections.join("\n");
};

const actionToMessage = (action) => {
  const isRu = getLanguage() === "ru";
  if (action.type === "SET_POSITION") {
    return `\u{1F4CD} *${isRu ? "Позиция установлена" : "Position set"}* — ${action.explanation}`;
  }
  if (action.type === "MAKE_MOVE") {
    return `\u{265F} *${action.san}* — ${action.explanation}`;
  }
  if (action.type === "FLIP_BOARD") {
    return `\u{21C4} *${isRu ? "Доска перевёрнута" : "Board flipped"}* (${action.orientation}).`;
  }
  return "";
};

const MOVE_RATING_PROMPT = (lastMove) =>
  `Rate the last move "${lastMove}" as one of: Excellent, Good, Inaccuracy, Mistake, or Blunder. Respond with ONLY the rating word on the first line, then a brief explanation on the next line.`;

const maybeAutoSpeak = (text, messageId, boardFens) => {
  const tts = getTtsSettings();
  if (tts.enabled && tts.autoSpeak && text) {
    // Moves are shown on the board as the voice reaches them.
    const cues = buildMoveCues({ text, fens: boardFens, linkKey: messageId });
    speakText(text, { id: messageId, cues }).catch(() => {});
  }
};

/**
 * Handles all AI chat interactions across Gemini, Claude, and OpenAI,
 * with Stockfish-grounded blunder explanation, opening coaching, and TTS voiceover.
 */
const getGroundedStockfishLines = async (fen, autoAnalysis, depth = 13) => {
  if (
    autoAnalysis?.status === "ready" &&
    autoAnalysis.fen === fen &&
    Array.isArray(autoAnalysis.result?.lines) &&
    autoAnalysis.result.lines.length > 0
  ) {
    return autoAnalysis.result.lines;
  }
  try {
    const sf = getStockfishEngine();
    const result = await sf.analyze(fen, depth, 3);
    if (Array.isArray(result?.lines) && result.lines.length > 0) {
      return result.lines;
    }
    if (Array.isArray(result?.pv) && result.pv.length > 0) {
      return [result];
    }
  } catch {
    // Stockfish busy or unavailable — proceed gracefully
  }
  return [];
};

const useAiChat = ({
  gameRef,
  messages,
  setMessages,
  setIsLoading,
  setMoveQuality,
  setCoachMode,
  boardActions,
  gameEpochRef = null,
  autoAnalysis = null,
  onPreviewVariation = null,
}) => {
  const [conversationSummary, setConversationSummary] = useState("");
  const [tokenStats, setTokenStats] = useState(createTokenStats);
  // Replies that arrive after New Game / Load / Clear chat (epoch bump) are
  // dropped. Concurrent requests share one spinner via a counter.
  const activeRequestsReference = useRef(0);
  const getEpoch = useCallback(
    () => gameEpochRef?.current ?? 0,
    [gameEpochRef],
  );
  const beginRequest = useCallback(() => {
    activeRequestsReference.current += 1;
    setIsLoading(true);
  }, [setIsLoading]);
  const endRequest = useCallback(() => {
    activeRequestsReference.current = Math.max(
      0,
      activeRequestsReference.current - 1,
    );
    if (activeRequestsReference.current === 0) setIsLoading(false);
  }, [setIsLoading]);

  useEffect(() => {
    if (messages.length === 0) {
      setConversationSummary("");
      setTokenStats(createTokenStats());
    }
  }, [messages.length]);

  const summarizeForContext = useCallback(
    async (provider, apiKey, model, slice) => {
      if (slice.length === 0) return conversationSummary;

      try {
        let summary;
        if (provider === "google") {
          summary = await summarizeGoogleConversation({
            messages: slice,
            existingSummary: conversationSummary,
            apiKey,
            model,
          });
        } else if (provider === "claude") {
          summary = await summarizeClaudeConversation({
            messages: slice,
            existingSummary: conversationSummary,
            apiKey,
            model,
          });
        } else {
          summary = await summarizeConversation({
            messages: slice,
            existingSummary: conversationSummary,
            apiKey,
            model,
          });
        }

        return trimSummary(summary);
      } catch {
        return fallbackSummaryFromMessages(conversationSummary, slice);
      }
    },
    [conversationSummary],
  );

  const compactConversation = useCallback(
    async ({
      provider,
      apiKey,
      model,
      rawUserMessage,
      fenOverride = null,
      stockfishSummary = "",
      isStale = () => false,
    }) => {
      const history = getConversationHistory(messages);
      const isSummaryRequest = SUMMARY_REQUEST_PATTERN.test(rawUserMessage);

      let nextSummary = conversationSummary;
      let recentHistory = [...history];

      const buildPromptWithSummary = (summaryText) =>
        buildPositionAwarePrompt(gameRef.current, rawUserMessage, {
          conversationSummary: summaryText,
          isSummaryRequest,
          fenOverride,
          stockfishSummary,
        });

      let prompt = buildPromptWithSummary(nextSummary);
      let estimatedTokens =
        estimateConversationTokens(recentHistory) + estimateTextTokens(prompt);

      const shouldCompact =
        recentHistory.length > MAX_RECENT_MESSAGES ||
        estimatedTokens > DEFAULT_ACTIVE_CONTEXT_TARGET_TOKENS;

      if (shouldCompact && recentHistory.length > MIN_RECENT_MESSAGES) {
        const olderSlice = recentHistory.slice(0, -MAX_RECENT_MESSAGES);
        recentHistory = recentHistory.slice(-MAX_RECENT_MESSAGES);

        if (olderSlice.length > 0) {
          nextSummary = await summarizeForContext(
            provider,
            apiKey,
            model,
            olderSlice,
          );
          if (!isStale()) setConversationSummary(nextSummary);
          prompt = buildPromptWithSummary(nextSummary);
          estimatedTokens =
            estimateConversationTokens(recentHistory) +
            estimateTextTokens(prompt);
        }
      }

      while (
        estimatedTokens > DEFAULT_ACTIVE_CONTEXT_TARGET_TOKENS &&
        recentHistory.length > MIN_RECENT_MESSAGES
      ) {
        recentHistory = recentHistory.slice(1);
        prompt = buildPromptWithSummary(nextSummary);
        estimatedTokens =
          estimateConversationTokens(recentHistory) +
          estimateTextTokens(prompt);
      }

      if (
        estimatedTokens > DEFAULT_ACTIVE_CONTEXT_TARGET_TOKENS &&
        nextSummary.length > 900
      ) {
        nextSummary = trimSummary(
          nextSummary.slice(0, Math.floor(nextSummary.length * 0.75)),
        );
        setConversationSummary(nextSummary);
        prompt = buildPromptWithSummary(nextSummary);
        estimatedTokens =
          estimateConversationTokens(recentHistory) +
          estimateTextTokens(prompt);
      }

      return {
        recentHistory,
        prompt,
        estimatedTokens,
        summaryEnabled: Boolean(nextSummary),
      };
    },
    [conversationSummary, gameRef, messages, summarizeForContext],
  );

  const executeBoardAction = useCallback(
    (action, pendingActionMessages, activeFen = null) => {
      if (action.type === "SET_POSITION" && boardActions?.setPosition) {
        boardActions.setPosition(action.fen);
      } else if (action.type === "MAKE_MOVE" && boardActions?.makeMove) {
        boardActions.makeMove(action.san);
      } else if (action.type === "FLIP_BOARD" && boardActions?.flipBoard) {
        boardActions.flipBoard(action.orientation);
      }
      const uniqueFens = (list) =>
        list.filter((f, idx, all) => typeof f === "string" && f && all.indexOf(f) === idx);
      let actionBoardFen = null;
      let actionBoardFens = [];
      if (action.type === "SET_POSITION" && action.fen) {
        actionBoardFen = action.fen;
        actionBoardFens = uniqueFens([action.fen, activeFen]);
      } else if (action.type === "MAKE_MOVE") {
        actionBoardFen = action.fenAfter || action.fenBefore || activeFen;
        actionBoardFens = uniqueFens([
          action.fenBefore,
          action.fenAfter,
          activeFen,
        ]);
      } else if (activeFen) {
        actionBoardFens = [activeFen];
      }
      pendingActionMessages.push({
        role: "assistant",
        content: actionToMessage(action),
        isAction: true,
        ...(actionBoardFen ? { boardFen: actionBoardFen } : {}),
        ...(actionBoardFens.length > 0 ? { boardFens: actionBoardFens } : {}),
      });
    },
    [boardActions],
  );

  // ── Unified AI dispatch (Gemini / Claude / OpenAI) ────────────────────────
  const dispatchToProvider = useCallback(
    async (
      userMessageContent,
      promptOverride,
      { fenOverride = null, messageFields = {}, contextFens = [] } = {},
    ) => {
      const epoch = getEpoch();
      const isStale = () => getEpoch() !== epoch;
      const provider = getProvider();
      const language = getCoachLanguage();
      const elo = getElo();
      const rawUserMessage = promptOverride || userMessageContent;

      const apiKey =
        provider === "google"
          ? getGoogleApiKey()
          : provider === "claude"
            ? getClaudeApiKey()
            : getApiKey();

      const model =
        provider === "google"
          ? getGoogleModel()
          : provider === "claude"
            ? getClaudeModel()
            : getModel();

      if (!apiKey) {
        const providerLabel =
          provider === "google"
            ? "Google Gemini"
            : provider === "claude"
              ? "Anthropic Claude"
              : "OpenAI";
        setMessages((previous) => [
          ...previous,
          {
            ...messageFields,
            role: "assistant",
            content:
              language === "ru"
                ? `Укажите ваш API-ключ для ${providerLabel} в Настройках (иконка шестерёнки сверху), чтобы включить ИИ-тренера.`
                : `Please set your ${providerLabel} API key in Settings (gear icon) to start chatting.`,
          },
        ]);
        return null;
      }

      beginRequest();

      // Board actions requested by the model only apply to the game the
      // request was made for.
      const onAction = (action, pendingActionMessages, currentFen) => {
        if (!isStale()) {
          executeBoardAction(action, pendingActionMessages, currentFen);
        }
      };

      try {
        const activeFen = fenOverride || gameRef.current.fen();
        // Ground free-form AI chat with Stockfish MultiPV lines to avoid
        // hallucinated variations.
        let stockfishSummary = "";
        if (!promptOverride) {
          const sfLines = await getGroundedStockfishLines(
            activeFen,
            autoAnalysis,
            11,
          );
          if (isStale()) return null;
          if (sfLines.length > 0) {
            stockfishSummary = extractPositionFacts(
              activeFen,
              sfLines,
            ).compactSummary;
          }
        }
        const { recentHistory, prompt, estimatedTokens, summaryEnabled } =
          await compactConversation({
            provider,
            apiKey,
            model,
            rawUserMessage,
            fenOverride,
            stockfishSummary,
            isStale,
          });
        if (isStale()) return null;
        const allMessages = [
          ...recentHistory,
          { role: "user", content: prompt },
        ];

        const pendingActionMessages = [];
        let replyText = "";
        let usageMetadata = null;

        if (provider === "google") {
          const result = await sendGoogleChatMessage({
            messages: allMessages,
            fen: activeFen,
            elo,
            language,
            apiKey,
            model,
            onAction: (action) =>
              onAction(action, pendingActionMessages, activeFen),
          });
          replyText = result.text;
          usageMetadata = result.usageMetadata;
        } else if (provider === "claude") {
          const result = await sendClaudeChatMessage({
            messages: allMessages,
            fen: activeFen,
            elo,
            language,
            apiKey,
            model,
            onAction: (action) =>
              onAction(action, pendingActionMessages, activeFen),
          });
          replyText = result.text;
          usageMetadata = result.usageMetadata;
        } else {
          replyText = await sendChatMessage({
            messages: allMessages,
            fen: activeFen,
            language,
            apiKey,
            model,
          });
        }

        // New Game / Load / Clear chat happened while waiting: drop the reply.
        if (isStale()) return null;

        setTokenStats({
          activeTokens: usageMetadata?.promptTokenCount || estimatedTokens,
          totalTokens:
            usageMetadata?.totalTokenCount ||
            estimatedTokens + estimateTextTokens(replyText),
          targetTokens: DEFAULT_ACTIVE_CONTEXT_TARGET_TOKENS,
          isApproximate: !usageMetadata?.promptTokenCount,
          summaryEnabled,
        });

        const messageId = `ai-${Date.now()}`;
        const recentHistoryFens = getRecentHistoryEntries(gameRef.current, 6)
          .reverse()
          .map((entry) => entry.before);
        // Positions the reply talks about, so moves in its text can be
        // linked to the board: positions the AI set up, then the request's
        // position, then extra context, then recent game positions (so past
        // alternatives like "3. Nc3" also link to their exact move).
        const boardFens = [
          ...pendingActionMessages.map((m) => m.boardFen).filter(Boolean),
          activeFen,
          ...contextFens,
          ...recentHistoryFens,
        ].filter((fen, index, all) => fen && all.indexOf(fen) === index);
        setMessages((previous) => [
          ...previous,
          ...pendingActionMessages,
          ...(replyText
            ? [
                {
                  ...messageFields,
                  id: messageId,
                  role: "assistant",
                  content: replyText,
                  boardFens,
                },
              ]
            : []),
        ]);

        if (replyText) {
          maybeAutoSpeak(replyText, messageId, boardFens);
        }

        return replyText;
      } catch (error) {
        if (isStale()) return null;
        const parsedError = parseAiError(error, language);
        setMessages((previous) => [
          ...previous,
          {
            ...messageFields,
            id: `ai-err-${Date.now()}`,
            role: "assistant",
            type: "ai-error",
            content: parsedError.title,
            aiError: parsedError,
          },
        ]);
        return null;
      } finally {
        endRequest();
      }
    },
    [
      autoAnalysis,
      beginRequest,
      compactConversation,
      endRequest,
      executeBoardAction,
      gameRef,
      getEpoch,
      setMessages,
    ],
  );

  // ── Evaluate last move quality (active provider: Gemini / Claude / OpenAI) ─
  const evaluateLastMove = useCallback(
    async (lastMove, currentFen) => {
      const epoch = getEpoch();
      try {
        const result = await askActiveCoachOnce({
          fen: currentFen,
          prompt: MOVE_RATING_PROMPT(lastMove),
        });
        if (getEpoch() !== epoch || typeof result !== "string") return;
        const firstLine = result.split("\n")[0].trim();
        const quality = firstLine.replace(/[^A-Za-z]/g, "");
        const validQualities = [
          "Excellent",
          "Good",
          "Inaccuracy",
          "Mistake",
          "Blunder",
        ];
        const matched = validQualities.find(
          (q) => q.toLowerCase() === quality.toLowerCase(),
        );
        if (matched) setMoveQuality(matched);
      } catch {
        // silently ignore evaluation errors (including a missing API key)
      }
    },
    [getEpoch, setMoveQuality],
  );

  // ── Stockfish-grounded blunder / mistake explanation ──────────────────────
  // `auto: true` (auto-explain after a blunder in live engine mode) keeps the
  // current coach mode, so live engine analysis keeps running; the exchange is
  // marked `showInEngine` so it is visible on the engine tab too.
  const handleExplainMoveError = useCallback(
    async (card, { auto = false } = {}) => {
      if (!card) return;
      const language = getCoachLanguage();
      const isRu = language === "ru";
      const elo = getElo();
      const messageFields = auto ? { showInEngine: true } : {};

      if (!auto) setCoachMode("ai");

      const qualityLabel = isRu
        ? String(translateQuality(card.quality, "ru") ?? "").toLowerCase()
        : card.quality;
      const unknown = isRu ? "не определена" : "n/a";

      // Lines are given with real move numbers ("11... Qxd5 12. Bf3"): the
      // model quotes them as is, and the chat turns every numbered move into
      // a link to the exact position (number + side) — see lib/move-links.
      const numbered = (fen, sans) =>
        fen ? formatNumberedLine(fen, sans) : sans.join(" ");
      const playedMove = card.preFen
        ? formatNumberedLine(card.preFen, [card.moveSan])
        : card.moveSan;
      const punishment = card.punishmentLine?.length
        ? numbered(card.postFen, card.punishmentLine)
        : unknown;
      const bestLine = card.bestLine?.length
        ? numbered(card.preFen, card.bestLine)
        : card.suggestion?.bestMove || unknown;
      const bestMove = card.bestLine?.length
        ? numbered(card.preFen, card.bestLine.slice(0, 1))
        : card.suggestion?.bestMove || "—";

      const userLabel = isRu
        ? `🔍 Разобрать ход ${card.moveSan} (${qualityLabel})`
        : `🔍 Explain move ${card.moveSan} (${card.quality})`;

      const prompt =
        language === "ru"
          ? [
              `Ученик (~${elo} ELO) сыграл ход ${playedMove}. Stockfish оценил этот ход как "${qualityLabel}" (потеря ${card.cpLost ?? "?"} сантипешек, оценка после хода: ${card.evalAfter || "?"}).`,
              `Позиция ДО хода (FEN): ${card.preFen || gameRef.current.fen()}`,
              `Позиция ПОСЛЕ хода (FEN): ${card.postFen || gameRef.current.fen()}`,
              `Линия наказания соперника по Stockfish после ${playedMove}: ${punishment}`,
              `Лучший альтернативный ход по Stockfish: ${bestMove}`,
              `Полная лучшая линия Stockfish вместо ошибки: ${bestLine}`,
              "",
              "Объясни ученику на понятном русском языке, опираясь строго на расчёт Stockfish, в 3 коротких пунктах:",
              "1. **Почему ход плохой:** какую конкретную слабость, потерю фигуры или угрозу он допустил.",
              "2. **Что последует за ним:** разбери на словах линию наказания соперника.",
              "3. **Какой ход был лучше и какая тактика дальше:** объясни идею лучшего хода и дальнейший план/тактику.",
              "Пиши живо и понятно для озвучки голосом (без лишних технических терминов вроде FEN и сантипешек). Не используй таблицы — только короткие списки.",
              "Ходы пиши только английской шахматной нотацией (SAN) и всегда с номером хода, как в линиях выше: ход белых — «12. Bf3», ход чёрных — «11... Qxd5». Не пиши ходы словами («конь бьёт на d5») и русскими буквами (Кf3).",
            ].join("\n")
          : [
              `Student (~${elo} ELO) played ${playedMove}, rated as ${card.quality} (loss: ${card.cpLost ?? "?"} cp, eval after: ${card.evalAfter || "?"}).`,
              `FEN before move: ${card.preFen || gameRef.current.fen()}`,
              `FEN after move: ${card.postFen || gameRef.current.fen()}`,
              `Stockfish punishment line after ${playedMove}: ${punishment}`,
              `Stockfish best alternative: ${bestMove} (line: ${bestLine})`,
              "",
              "Explain clearly in 3 concise sections: 1) Why the move is bad, 2) What the opponent can do next, 3) What move was better and what tactic/plan follows. No tables — short lists only (the reply is read aloud).",
              'Write moves only in English SAN, always with the move number as in the lines above: a White move as "12. Bf3", a Black move as "11... Qxd5". Never describe a move in words instead of notation.',
            ].join("\n");

      setMessages((previous) => [
        ...previous,
        { ...messageFields, role: "user", content: userLabel },
      ]);

      await dispatchToProvider(userLabel, prompt, {
        fenOverride: card.preFen || gameRef.current.fen(),
        messageFields,
        contextFens: [card.preFen, card.postFen],
      });
    },
    [dispatchToProvider, gameRef, setCoachMode, setMessages],
  );

  // ── Opening tutorial / drill explanation ──────────────────────────────────
  const handleExplainOpening = useCallback(
    async ({
      name,
      eco,
      line,
      fen,
      side,
      stepSan,
      stepTitle,
      coaching,
      plans = [],
      commonMistakes = [],
    }) => {
      const language = getCoachLanguage();
      const elo = getElo();
      const userLabel =
        language === "ru"
          ? `📚 Объяснить дебют: ${name}${stepSan ? ` (ход ${stepSan})` : ""}`
          : `📚 Explain opening: ${name}${stepSan ? ` (${stepSan})` : ""}`;

      const prompt =
        language === "ru"
          ? [
              `Ученик (~${elo} ELO) изучает дебют "${name}"${eco ? ` (${eco})` : ""}${side ? ` за ${side === "black" || side === "b" ? "чёрных" : "белых"}` : ""}.`,
              line ? `Основная линия: ${line}` : "",
              fen ? `Текущая позиция (FEN): ${fen}` : "",
              stepSan
                ? `Текущий изучаемый ход: ${stepSan}${stepTitle ? ` — ${stepTitle}` : ""}`
                : "",
              coaching ? `Заметка урока: ${coaching}` : "",
              plans.length > 0 ? `Планы: ${plans.join("; ")}` : "",
              commonMistakes.length > 0
                ? `Типичные ошибки: ${commonMistakes.join("; ")}`
                : "",
              "",
              "Объясни ученику на понятном, живом русском языке (удобном для голосовой озвучки):",
              "1. **Главная идея дебюта и текущего хода** — зачем именно так играть.",
              "2. **План игры дальше** — куда развивать фигуры и на что давить.",
              "3. **Чего опасаться** — главная ловушка или типичный зевок в этой позиции.",
            ]
              .filter(Boolean)
              .join("\n")
          : [
              `Student (~${elo} ELO) is studying "${name}" (${eco || ""}).`,
              line ? `Line: ${line}` : "",
              stepSan ? `Current move: ${stepSan}` : "",
              coaching ? `Note: ${coaching}` : "",
              "Explain: 1) Core idea of the opening and current move, 2) Main plan going forward, 3) Key trap or common mistake to avoid.",
            ]
              .filter(Boolean)
              .join("\n");

      setMessages((previous) => [
        ...previous,
        { role: "user", content: userLabel },
      ]);

      return dispatchToProvider(userLabel, prompt, {
        fenOverride: fen || null,
        // The AI writes the opening line from move 1 ("1.e4 c6 2.d4 d5"), so
        // moves can be linked from the initial position too.
        contextFens: [DEFAULT_POSITION],
      });
    },
    [dispatchToProvider, setMessages],
  );

  // ── Ask AI to explain a tactical threat ───────────────────────────────────
  const handleAskAI = useCallback(
    async (threatCard) => {
      const language = getCoachLanguage();
      const threatName = threatCard?.primaryThreat?.name || "this threat";
      const moveSan = threatCard?.opponentMoveSan || "the last move";

      setCoachMode("ai");
      const userLabel =
        language === "ru"
          ? `Объясни угрозу: ${threatName} после ${moveSan}`
          : `Explain: ${threatName} after ${moveSan}`;
      setMessages((previous) => [
        ...previous,
        { role: "user", content: userLabel },
      ]);

      const prompt =
        language === "ru"
          ? `Соперник только что сыграл ${moveSan}, создав угрозу (${threatName}). Позиция (FEN): ${gameRef.current.fen()}. Коротко и понятно на русском объясни, что именно грозит и какие у меня лучшие способы защиты.`
          : `My opponent just played ${moveSan}, creating a ${threatName}. Position (FEN): ${gameRef.current.fen()}. Briefly explain this threat and my best defensive options.`;

      await dispatchToProvider(userLabel, prompt);
    },
    [dispatchToProvider, gameRef, setCoachMode, setMessages],
  );

  // ── Deep learning mode ────────────────────────────────────────────────────
  const handleLearnWithAI = useCallback(
    async (card) => {
      const language = getCoachLanguage();
      const userElo = getElo();
      const pattern = card.knownPattern;
      const moveSan = card.opponentMoveSan;
      const currentFen = gameRef.current.fen();

      setCoachMode("ai");

      let prompt = "";
      let userLabel = "";

      if (pattern?.type === "opening") {
        userLabel =
          language === "ru"
            ? `\u{1F4DA} Изучить дебют: ${pattern.name}`
            : `\u{1F4DA} Learn: ${pattern.name}`;
        prompt =
          language === "ru"
            ? `Я учусь играть в шахматы (~${userElo} ELO). Соперник сыграл ${moveSan} — это теоретический ход в дебюте "${pattern.name}" (ECO ${pattern.eco}). Позиция FEN: ${currentFen}. Объясни на русском: 1) В чём суть этого дебюта? 2) Главные идеи за обе стороны? 3) Как мне лучше отвечать? 4) Какую важную ловушку или тактический приём запомнить?`
            : `I'm learning chess (rated ~${userElo}). My opponent just played ${moveSan}, a theoretical move in the ${pattern.name} (ECO ${pattern.eco}). Position FEN: ${currentFen}. Teach me: 1) What is the ${pattern.name} and why is it popular? 2) Key ideas for both sides? 3) How should I respond? 4) One important trap or pattern to remember.`;
      } else if (pattern?.type === "tactical") {
        userLabel =
          language === "ru"
            ? `\u{1F4DA} Изучить приём: ${pattern.name}`
            : `\u{1F4DA} Learn: ${pattern.name}`;
        prompt =
          language === "ru"
            ? `Я учусь играть (~${userElo} ELO). Соперник сыграл ${moveSan}, применив тактический приём "${pattern.name}". Позиция FEN: ${currentFen}. Объясни на русском: 1) Как работает этот приём? 2) Что сейчас под угрозой? 3) Как лучше защититься? 4) Как замечать такую тактику заранее?`
            : `I'm learning chess (rated ~${userElo}). My opponent played ${moveSan} creating a ${pattern.name}. Position FEN: ${currentFen}. Teach me: 1) What is a ${pattern.name}? 2) What's being attacked here and why is it hard to defend? 3) My best options right now? 4) How to spot this pattern in future games?`;
      } else {
        userLabel =
          language === "ru"
            ? `\u{1F4DA} Разобрать ход: ${moveSan}`
            : `\u{1F4DA} Learn: ${moveSan}`;
        prompt =
          language === "ru"
            ? `Я учусь играть (~${userElo} ELO). Соперник сыграл ${moveSan}. Позиция FEN: ${currentFen}. Объясни на русском, что изменилось на доске и на чём мне сосредоточиться.`
            : `I'm learning chess (rated ~${userElo}). My opponent played ${moveSan}. Position FEN: ${currentFen}. Explain what happened and what I should focus on next.`;
      }

      setMessages((previous) => [
        ...previous,
        { role: "user", content: userLabel },
      ]);

      await dispatchToProvider(userLabel, prompt);
    },
    [dispatchToProvider, gameRef, setCoachMode, setMessages],
  );

  // ── Stockfish-grounded structured AI walkthrough (variants + synced voice) ─
  const handleRequestWalkthrough = useCallback(
    async (userQuestion = "") => {
      const epoch = getEpoch();
      const isStale = () => getEpoch() !== epoch;
      const language = getCoachLanguage();
      const isRu = language === "ru";
      const elo = getElo();
      const provider = getProvider();
      const activeFen = gameRef.current.fen();

      setCoachMode("ai");

      const userLabel = userQuestion.trim()
        ? userQuestion.trim()
        : isRu
          ? "✨ Подскажи варианты ходов (Stockfish + ИИ)"
          : "✨ Show candidate variations (Stockfish + AI)";

      setMessages((previous) => [
        ...previous,
        { role: "user", content: userLabel },
      ]);

      const apiKey =
        provider === "google"
          ? getGoogleApiKey()
          : provider === "claude"
            ? getClaudeApiKey()
            : getApiKey();
      const model =
        provider === "google"
          ? getGoogleModel()
          : provider === "claude"
            ? getClaudeModel()
            : getModel();

      beginRequest();
      try {
        const whatIf = extractWhatIfMove(userQuestion, activeFen);
        const baseSfLines = await getGroundedStockfishLines(
          activeFen,
          autoAnalysis,
          13,
        );
        if (isStale()) return null;

        let combinedSfLines = baseSfLines;
        let effectiveQuestion = userQuestion;
        if (whatIf) {
          let afterResult = null;
          try {
            afterResult = await getStockfishEngine().analyze(
              whatIf.fenAfter,
              13,
              1,
            );
          } catch {
            afterResult = null;
          }
          if (isStale()) return null;

          const whatIfLine = {
            pv: [whatIf.uci, ...(afterResult?.pv || [])],
            scoreCp:
              afterResult?.scoreCp !== null &&
              afterResult?.scoreCp !== undefined
                ? -afterResult.scoreCp
                : null,
            isMate: Boolean(afterResult?.isMate),
            mateIn:
              afterResult?.mateIn !== null && afterResult?.mateIn !== undefined
                ? -afterResult.mateIn
                : null,
          };
          const otherLines = baseSfLines.filter(
            (line) => line?.pv?.[0] !== whatIf.uci,
          );
          combinedSfLines = [whatIfLine, ...otherLines.slice(0, 2)];
          effectiveQuestion = isRu
            ? `${userQuestion}\nВАЖНО: ученик спрашивает конкретно про ход ${whatIf.san} (он указан как lineId=0 с реальным ответом Stockfish). Сначала разбери lineId=0 (хорош ли ход ${whatIf.san} или это ошибка и как соперник отвечает по Stockfish), а затем сравни с лучшим ходом движка (lineId=1).`
            : `${userQuestion}\nIMPORTANT: the student specifically asked about ${whatIf.san} (provided as lineId=0 with Stockfish's exact reply). Explain lineId=0 first (whether ${whatIf.san} is good or flawed and how the opponent responds), then compare with Stockfish's top alternative (lineId=1).`;
        }

        const facts = extractPositionFacts(activeFen, combinedSfLines, {
          maxLines: 3,
          maxPlies: 6,
        });

        let walkthrough;
        let notice = null;
        let aiError = null;

        if (!apiKey) {
          walkthrough = buildFallbackWalkthrough(
            activeFen,
            facts.lines,
            language,
          );
          notice = isRu
            ? "Показаны варианты Stockfish (укажите API-ключ ИИ в Настройках для подробных объяснений)."
            : "Showing Stockfish lines (add an AI API key in Settings for rich coaching explanations).";
        } else {
          try {
            let raw;
            if (provider === "google") {
              raw = await getGoogleWalkthrough({
                factsPromptText: facts.promptText,
                userQuestion: effectiveQuestion,
                elo,
                language,
                apiKey,
                model,
              });
            } else if (provider === "claude") {
              raw = await getClaudeWalkthrough({
                factsPromptText: facts.promptText,
                userQuestion: effectiveQuestion,
                elo,
                language,
                apiKey,
                model,
              });
            } else {
              raw = await getOpenAiWalkthrough({
                factsPromptText: facts.promptText,
                userQuestion: effectiveQuestion,
                elo,
                language,
                apiKey,
                model,
              });
            }
            if (isStale()) return null;
            walkthrough = normalizeWalkthroughPayload(raw, {
              fen: activeFen,
              groundedLines: facts.lines,
              language,
            });
          } catch (error) {
            if (isStale()) return null;
            walkthrough = buildFallbackWalkthrough(
              activeFen,
              facts.lines,
              language,
            );
            aiError = parseAiError(error, language);
          }
        }

        const messageId = `walkthrough-${Date.now()}`;
        setMessages((previous) => [
          ...previous,
          {
            id: messageId,
            role: "assistant",
            type: "ai-walkthrough",
            content: walkthrough.summary,
            walkthrough,
            notice,
            aiError,
            boardFens: [activeFen],
          },
        ]);

        // Auto-start synced voice & board walkthrough when auto-speak is on.
        const tts = getTtsSettings();
        const firstVariant = walkthrough.variants?.[0];
        if (
          tts.enabled &&
          tts.autoSpeak &&
          firstVariant &&
          firstVariant.steps.length > 0
        ) {
          const playSteps = [
            ...(walkthrough.summary
              ? [
                  {
                    id: `${messageId}-summary`,
                    text: walkthrough.summary,
                    ply: 0,
                    focusSquares: firstVariant.steps[0]?.focusSquares || [],
                    extraArrows: [],
                    showAttacks: true,
                  },
                ]
              : []),
            ...firstVariant.steps.map((step, index) => ({
              id: `${messageId}-v0-s${index}`,
              text: step.say,
              ply: step.ply,
              focusSquares: step.focusSquares || [],
              extraArrows: step.extraArrows || [],
              showAttacks: step.showAttacks !== false,
            })),
          ];
          walkthroughPlayer
            .play(playSteps, {
              walkthroughId: `${messageId}:${firstVariant.id}`,
              startIndex: 0,
              onStepChange: (_idx, step) => {
                const preview = onPreviewVariation || getMovePreviewHandler();
                if (typeof preview !== "function") return;
                const visuals = computeStepVisuals({
                  startFen: walkthrough.fen,
                  moves: firstVariant.moves,
                  ply: step.ply,
                  focusSquares: step.focusSquares,
                  extraArrows: step.extraArrows,
                  showAttacks: step.showAttacks,
                  kind: firstVariant.tag === "trap" ? "punishment" : "best",
                });
                preview({
                  cardKey: `${messageId}#${firstVariant.id}`,
                  kind: firstVariant.tag === "trap" ? "punishment" : "ai",
                  startFen: walkthrough.fen,
                  moves: firstVariant.moves,
                  step: step.ply,
                  overlayStep: step.ply,
                  overlayArrows: visuals.overlayArrows,
                  overlaySquares: visuals.highlightSquares,
                });
              },
            })
            .catch(() => {});
        }

        return walkthrough;
      } finally {
        endRequest();
      }
    },
    [
      autoAnalysis,
      beginRequest,
      endRequest,
      gameRef,
      getEpoch,
      onPreviewVariation,
      setCoachMode,
      setMessages,
    ],
  );

  // ── Explain the strategic/tactical idea of a previewed variation position ─
  // Runs Stockfish 6–8 plies deeper from the previewed FEN + checks Lichess
  // Masters (best-effort) so the AI sees the concrete payoff of moves like 7. Na3.
  const handleExplainPreviewPosition = useCallback(
    async ({
      targetFen,
      startFen = null,
      movesUpToStep = [],
      lastMoveLabel = null,
    } = {}) => {
      if (!targetFen) return;
      const epoch = getEpoch();
      const isStale = () => getEpoch() !== epoch;
      const language = getCoachLanguage();
      const isRu = language === "ru";
      const elo = getElo();

      setCoachMode("ai");

      const variationText =
        startFen && Array.isArray(movesUpToStep) && movesUpToStep.length > 0
          ? formatNumberedLine(startFen, movesUpToStep)
          : "";
      const userLabel = isRu
        ? lastMoveLabel
          ? `✨ Объяснить идею позиции после ${lastMoveLabel}`
          : "✨ Объяснить идею этой позиции"
        : lastMoveLabel
          ? `✨ Explain the idea after ${lastMoveLabel}`
          : "✨ Explain the idea of this position";

      setMessages((previous) => [
        ...previous,
        { role: "user", content: userLabel },
      ]);

      let stockfishBlock = "";
      let explorerBlock = "";
      beginRequest();
      try {
        const [sfResult, explorerData] = await Promise.all([
          getStockfishEngine()
            .analyze(targetFen, 14, 2)
            .catch(() => null),
          fetchOpeningExplorer(targetFen, {
            source: EXPLORER_SOURCES.MASTERS,
            moves: 4,
            topGames: 0,
            timeoutMs: 1500,
          }).catch(() => null),
        ]);
        if (isStale()) return;

        const lines = Array.isArray(sfResult?.lines) ? sfResult.lines : [];
        const sideSign = targetFen.split(" ")[1] === "b" ? -1 : 1;
        const formattedLines = lines
          .slice(0, 2)
          .map((line, index) => {
            const sans = pvToSan(targetFen, (line.pv || []).slice(0, 8));
            if (sans.length === 0) return null;
            const numbered = formatNumberedLine(targetFen, sans);
            let evalStr = "";
            if (line.isMate && line.mateIn !== null) {
              evalStr = ` (#${sideSign * line.mateIn})`;
            } else if (line.scoreCp !== null && line.scoreCp !== undefined) {
              const score = (sideSign * line.scoreCp) / 100;
              evalStr = ` (${score >= 0 ? `+${score.toFixed(2)}` : score.toFixed(2)})`;
            }
            return `${index + 1}) ${numbered}${evalStr}`;
          })
          .filter(Boolean);

        if (formattedLines.length > 0) {
          stockfishBlock = formattedLines.join("\n");
        }
        explorerBlock = formatExplorerContextForAi(explorerData, language);
      } finally {
        endRequest();
      }

      if (isStale()) return;

      const prompt = isRu
        ? [
            `Ученик (~${elo} ELO) изучает вариант на доске и хочет понять стратегический и тактический замысел этой позиции.`,
            variationText ? `Рассматриваемый вариант: ${variationText}` : "",
            lastMoveLabel ? `Последний ход в варианте: ${lastMoveLabel}` : "",
            `Текущая позиция варианта (FEN): ${targetFen}`,
            stockfishBlock
              ? `Дальнейшее продолжение по Stockfish (следующие 6–8 полуходов от этой позиции):\n${stockfishBlock}`
              : "",
            explorerBlock,
            "",
            "Объясни на понятном, живом русском языке (удобном для озвучки голосом, без таблиц и лишних терминов вроде FEN и сантипешек), в 3 коротких пунктах:",
            lastMoveLabel
              ? `1. **В чём идея хода ${lastMoveLabel}:** какую конкретную задачу он решает (например, перевод фигуры по маршруту, защита ключевого поля, подготовка прорыва или ловушка).`
              : "1. **Главная идея позиции:** в чём ключевой стратегический или тактический смысл расстановки.",
            "2. **Дальнейшая развязка:** объясни словами следующие 2–4 хода из расчёта Stockfish, чтобы было понятно, куда ведут фигуры.",
            "3. **Планы обеих сторон:** к чему стремятся белые и как лучше реагировать чёрным.",
            "Ходы пиши только английской нотацией SAN и всегда с номером хода, как в линиях выше (белые: «8. cxd4», чёрные: «7... cxd4»). Не используй русские буквы для фигур.",
          ]
            .filter(Boolean)
            .join("\n")
        : [
            `Student (~${elo} ELO) is exploring a variation on the board and wants to understand the strategic and tactical idea behind this position.`,
            variationText ? `Variation explored: ${variationText}` : "",
            lastMoveLabel ? `Last move in variation: ${lastMoveLabel}` : "",
            `Position FEN: ${targetFen}`,
            stockfishBlock
              ? `Stockfish continuation (next 6–8 plies from this position):\n${stockfishBlock}`
              : "",
            explorerBlock,
            "",
            "Explain clearly in 3 concise sections (no tables — short lists suitable for voice playback):",
            lastMoveLabel
              ? `1. **Idea behind ${lastMoveLabel}:** what concrete strategic or tactical purpose it serves (e.g., piece rerouting, overprotection, pawn break).`
              : "1. **Core idea of the position:** what is the main strategic/tactical theme.",
            "2. **How the line unfolds:** walk through the next 2–4 moves from Stockfish's continuation so the payoff is clear.",
            "3. **Plans for both sides:** what White and Black should aim for next.",
            'Write moves only in English SAN with move numbers as above (e.g., "8. cxd4", "7... cxd4").',
          ]
            .filter(Boolean)
            .join("\n");

      await dispatchToProvider(userLabel, prompt, {
        fenOverride: targetFen,
        contextFens: [startFen, targetFen].filter(Boolean),
      });
    },
    [beginRequest, dispatchToProvider, endRequest, getEpoch, setCoachMode, setMessages],
  );

  // ── Public: send a user chat message ──────────────────────────────────────
  // Help/next-move questions automatically produce a Stockfish-grounded
  // WalkthroughCard with clickable variations, attack lines, and synced voice.
  const handleSendMessage = useCallback(
    async (text) => {
      if (shouldRouteToWalkthrough(text)) {
        await handleRequestWalkthrough(text);
        return;
      }
      const userMessage = { role: "user", content: text };
      setMessages((previous) => [...previous, userMessage]);
      await dispatchToProvider(text);
    },
    [dispatchToProvider, handleRequestWalkthrough, setMessages],
  );

  return {
    handleSendMessage,
    handleRequestWalkthrough,
    handleExplainPreviewPosition,
    evaluateLastMove,
    handleAskAI,
    handleLearnWithAI,
    handleExplainMoveError,
    handleExplainOpening,
    tokenStats,
  };
};

export default useAiChat;
