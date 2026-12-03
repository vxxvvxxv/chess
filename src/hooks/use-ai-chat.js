import { useCallback, useEffect, useState } from "react";

import { sendChatMessage, evaluateMove, summarizeConversation } from "@/lib/ai";
import {
  sendClaudeChatMessage,
  summarizeClaudeConversation,
} from "@/lib/claude-ai";
import {
  sendGoogleChatMessage,
  summarizeGoogleConversation,
} from "@/lib/google-ai";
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
import { speakText } from "@/lib/tts";

// Re-export helpers for backwards compatibility
export {
  getProvider,
  getApiKey,
  getGoogleApiKey,
  getGoogleModel,
  getClaudeApiKey,
  getClaudeModel,
  getModel,
  getElo,
};

const NON_CHAT_MESSAGE_TYPES = new Set([
  "engine",
  "engine-query",
  "my-move-analysis",
  "threat-card",
  "best-move-card",
  "hint-card",
  "gm-thought",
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

const buildPositionAwarePrompt = (
  game,
  userMessage,
  {
    conversationSummary = "",
    isSummaryRequest = false,
    fenOverride = null,
  } = {},
) => {
  const moveHistorySan = game.history();
  const activeFen = fenOverride || game.fen();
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
    "",
    "User request:",
    userMessage,
    "",
    "Use the live chess position above as the source of truth for your answer.",
  );

  return promptSections.join("\n");
};

const actionToMessage = (action) => {
  if (action.type === "SET_POSITION") {
    return `\u{1F4CD} *Позиция установлена* — ${action.explanation}`;
  }
  if (action.type === "MAKE_MOVE") {
    return `\u{265F} *${action.san}* — ${action.explanation}`;
  }
  if (action.type === "FLIP_BOARD") {
    return `\u{21C4} *Доска перевёрнута* (${action.orientation}).`;
  }
  return "";
};

const maybeAutoSpeak = (text, messageId) => {
  const tts = getTtsSettings();
  if (tts.enabled && tts.autoSpeak && text) {
    speakText(text, { id: messageId }).catch(() => {});
  }
};

/**
 * Handles all AI chat interactions across Gemini, Claude, and OpenAI,
 * with Stockfish-grounded blunder explanation, opening coaching, and TTS voiceover.
 */
const useAiChat = ({
  gameRef,
  messages,
  setMessages,
  setIsLoading,
  setMoveQuality,
  setCoachMode,
  boardActions,
}) => {
  const [conversationSummary, setConversationSummary] = useState("");
  const [tokenStats, setTokenStats] = useState(createTokenStats);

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
    async ({ provider, apiKey, model, rawUserMessage, fenOverride = null }) => {
      const history = getConversationHistory(messages);
      const isSummaryRequest = SUMMARY_REQUEST_PATTERN.test(rawUserMessage);

      let nextSummary = conversationSummary;
      let recentHistory = [...history];

      const buildPromptWithSummary = (summaryText) =>
        buildPositionAwarePrompt(gameRef.current, rawUserMessage, {
          conversationSummary: summaryText,
          isSummaryRequest,
          fenOverride,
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
          setConversationSummary(nextSummary);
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
    (action, pendingActionMessages) => {
      if (action.type === "SET_POSITION" && boardActions?.setPosition) {
        boardActions.setPosition(action.fen);
      } else if (action.type === "MAKE_MOVE" && boardActions?.makeMove) {
        boardActions.makeMove(action.san);
      } else if (action.type === "FLIP_BOARD" && boardActions?.flipBoard) {
        boardActions.flipBoard(action.orientation);
      }
      pendingActionMessages.push({
        role: "assistant",
        content: actionToMessage(action),
        isAction: true,
      });
    },
    [boardActions],
  );

  // ── Unified AI dispatch (Gemini / Claude / OpenAI) ────────────────────────
  const dispatchToProvider = useCallback(
    async (userMessageContent, promptOverride, { fenOverride = null } = {}) => {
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
            role: "assistant",
            content:
              language === "ru"
                ? `Укажите ваш API-ключ для ${providerLabel} в Настройках (иконка шестерёнки сверху), чтобы включить ИИ-тренера.`
                : `Please set your ${providerLabel} API key in Settings (gear icon) to start chatting.`,
          },
        ]);
        return null;
      }

      setIsLoading(true);

      try {
        const { recentHistory, prompt, estimatedTokens, summaryEnabled } =
          await compactConversation({
            provider,
            apiKey,
            model,
            rawUserMessage,
            fenOverride,
          });
        const allMessages = [
          ...recentHistory,
          { role: "user", content: prompt },
        ];

        const activeFen = fenOverride || gameRef.current.fen();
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
              executeBoardAction(action, pendingActionMessages),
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
              executeBoardAction(action, pendingActionMessages),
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
        setMessages((previous) => [
          ...previous,
          ...pendingActionMessages,
          ...(replyText
            ? [{ id: messageId, role: "assistant", content: replyText }]
            : []),
        ]);

        if (replyText) {
          maybeAutoSpeak(replyText, messageId);
        }

        return replyText;
      } catch (error) {
        setMessages((previous) => [
          ...previous,
          { role: "assistant", content: `Ошибка ИИ: ${error.message}` },
        ]);
        return null;
      } finally {
        setIsLoading(false);
      }
    },
    [
      compactConversation,
      executeBoardAction,
      gameRef,
      setIsLoading,
      setMessages,
    ],
  );

  // ── Public: send a user chat message ──────────────────────────────────────
  const handleSendMessage = useCallback(
    async (text) => {
      const userMessage = { role: "user", content: text };
      setMessages((previous) => [...previous, userMessage]);
      await dispatchToProvider(text);
    },
    [setMessages, dispatchToProvider],
  );

  // ── Evaluate last move quality (OpenAI fast path) ─────────────────────────
  const evaluateLastMove = useCallback(
    async (lastMove, currentFen) => {
      const apiKey = getApiKey();
      if (!apiKey) return;
      try {
        const result = await evaluateMove({
          fen: currentFen,
          lastMove,
          apiKey,
          model: getModel(),
        });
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
        // silently ignore evaluation errors
      }
    },
    [setMoveQuality],
  );

  // ── Stockfish-grounded blunder / mistake explanation ──────────────────────
  const handleExplainMoveError = useCallback(
    async (card) => {
      if (!card) return;
      const language = getCoachLanguage();
      const elo = getElo();

      setCoachMode("ai");

      const qualityRuMap = {
        Blunder: "зевок",
        Mistake: "ошибка",
        Inaccuracy: "неточность",
        Good: "неплохой ход",
        Excellent: "сильный ход",
        Brilliant: "блестящий ход",
      };

      const punishment = card.punishmentLine?.length
        ? card.punishmentLine.join(" ")
        : "не определена";
      const bestLine = card.bestLine?.length
        ? card.bestLine.join(" ")
        : card.suggestion?.bestMove || "не определён";
      const bestMove = card.suggestion?.bestMove || card.bestLine?.[0] || "—";

      const userLabel =
        language === "ru"
          ? `🔍 Разобрать ход ${card.moveSan} (${qualityRuMap[card.quality] || card.quality})`
          : `🔍 Explain move ${card.moveSan} (${card.quality})`;

      const prompt =
        language === "ru"
          ? [
              `Ученик (~${elo} ELO) сыграл ход ${card.moveSan}. Stockfish оценил этот ход как "${qualityRuMap[card.quality] || card.quality}" (потеря ${card.cpLost ?? "?"} сантипешек, оценка после хода: ${card.evalAfter || "?"}).`,
              `Позиция ДО хода (FEN): ${card.preFen || gameRef.current.fen()}`,
              `Позиция ПОСЛЕ хода (FEN): ${card.postFen || gameRef.current.fen()}`,
              `Линия наказания соперника по Stockfish после ${card.moveSan}: ${punishment}`,
              `Лучший альтернативный ход по Stockfish: ${bestMove}`,
              `Полная лучшая линия Stockfish вместо ошибки: ${bestLine}`,
              "",
              "Объясни ученику на понятном русском языке, опираясь строго на расчёт Stockfish, в 3 коротких пунктах:",
              "1. **Почему ход плохой:** какую конкретную слабость, потерю фигуры или угрозу он допустил.",
              "2. **Что последует за ним:** разбери на словах линию наказания соперника.",
              "3. **Какой ход был лучше и какая тактика дальше:** объясни идею лучшего хода и дальнейший план/тактику.",
              "Пиши живо и понятно для озвучки голосом (без лишних технических терминов вроде FEN и сантипешек).",
            ].join("\n")
          : [
              `Student (~${elo} ELO) played ${card.moveSan}, rated as ${card.quality} (loss: ${card.cpLost ?? "?"} cp, eval after: ${card.evalAfter || "?"}).`,
              `FEN before move: ${card.preFen || gameRef.current.fen()}`,
              `FEN after move: ${card.postFen || gameRef.current.fen()}`,
              `Stockfish punishment line after ${card.moveSan}: ${punishment}`,
              `Stockfish best alternative: ${bestMove} (line: ${bestLine})`,
              "",
              "Explain clearly in 3 concise sections: 1) Why the move is bad, 2) What the opponent can do next, 3) What move was better and what tactic/plan follows.",
            ].join("\n");

      setMessages((previous) => [
        ...previous,
        { role: "user", content: userLabel },
      ]);

      await dispatchToProvider(userLabel, prompt, {
        fenOverride: card.preFen || gameRef.current.fen(),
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

  return {
    handleSendMessage,
    evaluateLastMove,
    handleAskAI,
    handleLearnWithAI,
    handleExplainMoveError,
    handleExplainOpening,
    tokenStats,
  };
};

export default useAiChat;
