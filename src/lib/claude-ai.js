// ── Anthropic Claude AI Chess Coach ──────────────────────────────────────────

import { BOARD_MARKER_RULE } from "@/lib/board-annotations";
import {
  buildWalkthroughPrompt,
  createValidatedBoardSession,
  WALKTHROUGH_RESPONSE_SCHEMA,
} from "@/lib/coach-grounding";

export const CLAUDE_MODELS = [
  {
    id: "claude-sonnet-4-6",
    label: "Claude Sonnet 4.6",
    description:
      "Оптимальный баланс скорости и глубины анализа (рекомендуется)",
  },
  {
    id: "claude-haiku-4-5-20251001",
    label: "Claude Haiku 4.5",
    description: "Самый быстрый и экономичный для мгновенных подсказок",
  },
  {
    id: "claude-opus-4-6",
    label: "Claude Opus 4.6",
    description: "Максимальная глубина позиционного и стратегического разбора",
  },
  {
    id: "claude-sonnet-4-5-20250929",
    label: "Claude Sonnet 4.5",
    description: "Предыдущая стабильная версия Sonnet",
  },
];

const buildLanguageRule = (language) =>
  language === "ru"
    ? "ALWAYS respond in clear, natural Russian. Use Russian chess terms (вилка, связка, двойной удар, рокировка, темп, эндшпиль, миттельшпиль, зевок), and keep SAN moves accurate (e.g. Nf3, Bxe5+, O-O)."
    : "Respond in clear, natural English.";

const buildSystemPrompt = ({ fen, elo, language = "ru" }) =>
  `You are a patient, encouraging chess teacher at Grandmaster level working one-on-one with a student.

Core rules:
- ${buildLanguageRule(language)}
- Be concise and structured by default. Go deeper when asked.
- Board tools (set_board_position, make_move, flip_board) safely show a non-destructive preview on the board (never altering the real game) and create separate clickable, voice-ready move cards in the chat. Every move is validated by chess.js.
- When the student asks to explain a concrete continuation, variation, alternative line, or earlier move, demonstrate 2-4 key moves step-by-step using set_board_position (picking an exact FEN from the prompt when revisiting an earlier move) and make_move calls with a concise explanation for each move. Skip board tools for pure rules/definitions/summary questions.
- Never invent or hallucinate tactics that contradict Stockfish lines when Stockfish analysis is provided; always trust the Stockfish calculation as ground truth and explain its logic in human terms.
- When explaining a bad move or blunder, always cover: 1) why the move is bad, 2) what the opponent can play next (punishment), 3) what move was better and what tactic/plan follows.
- Write every chess move in English SAN (never Russian piece letters, never only in words), with its real move number from the current game: a White move as "12. Bf3", a Black move as "11... Qxd5" (lichess style). The chat turns such moves into clickable board previews.
- Never use markdown tables or ASCII art: replies are read aloud and shown in a narrow chat panel. Use short bullet lists instead (e.g. "- 7. Nxf7! — best, wins material").
- Match vocabulary and depth to the student's ELO (~${elo}).
- Encourage the student and frame mistakes as learning opportunities.
${BOARD_MARKER_RULE}

Current board position (FEN): ${fen}
Student ELO: ~${elo}`;

const CLAUDE_CHESS_TOOLS = [
  {
    name: "set_board_position",
    description:
      "Set the chess board to a specific position using FEN notation. Use only when the student explicitly asks to load or demonstrate a position.",
    input_schema: {
      type: "object",
      properties: {
        fen: {
          type: "string",
          description: "Valid FEN string representing the board position",
        },
        explanation: {
          type: "string",
          description:
            "Brief explanation of what position is being set and why",
        },
      },
      required: ["fen", "explanation"],
    },
  },
  {
    name: "make_move",
    description:
      "Play a chess move on the board in Standard Algebraic Notation. Use only when the student explicitly asks to demonstrate a move live.",
    input_schema: {
      type: "object",
      properties: {
        san: {
          type: "string",
          description:
            'Move in Standard Algebraic Notation (e.g. "e4", "Nf3", "O-O")',
        },
        explanation: {
          type: "string",
          description: "The idea or purpose behind this move",
        },
      },
      required: ["san", "explanation"],
    },
  },
  {
    name: "flip_board",
    description: "Flip the chess board orientation to white or black.",
    input_schema: {
      type: "object",
      properties: {
        orientation: {
          type: "string",
          enum: ["white", "black"],
          description: "Which side to show at the bottom of the board",
        },
      },
      required: ["orientation"],
    },
  },
];

const toClaudeMessages = (messages) => {
  const normalized = [];
  for (const message of messages) {
    if (
      typeof message?.content !== "string" ||
      (message.role !== "user" && message.role !== "assistant")
    ) {
      continue;
    }
    const text = message.content.trim();
    if (!text) continue;
    const previous = normalized.at(-1);
    if (previous && previous.role === message.role) {
      previous.content = `${previous.content}\n\n${text}`;
    } else {
      normalized.push({ role: message.role, content: text });
    }
  }
  if (normalized.length > 0 && normalized[0].role !== "user") {
    normalized.shift();
  }
  return normalized;
};

// Mounted at the server root by vite-local-api-plugin.js (dev / preview).
const LOCAL_CLAUDE_PROXY_PATH = "/api/claude/messages";

const toClaudeApiError = async (response) => {
  const payload = await response.json().catch(() => ({}));
  return new Error(
    payload.error?.message || `Claude API error: ${response.status}`,
  );
};

/**
 * The local Vite proxy (/api/claude/messages) exists only in `vite dev` /
 * `vite preview`. A static build (GitHub Pages) must never send the API key to
 * its hosting origin, so the proxy is used only when the app runs in dev mode
 * or `VITE_USE_LOCAL_API_PROXY=true` is set explicitly.
 */
// Read individual fields: referencing `import.meta.env` as a whole object
// would make Vite inline every VITE_* variable (including keys) into the bundle.
export const shouldUseLocalClaudeProxy = (
  env = {
    DEV: import.meta.env.DEV,
    VITE_USE_LOCAL_API_PROXY: import.meta.env.VITE_USE_LOCAL_API_PROXY,
  },
) => Boolean(env?.DEV) || env?.VITE_USE_LOCAL_API_PROXY === "true";

export const callClaudeEndpoint = async ({
  apiKey,
  body,
  fetchImpl = fetch,
  useProxy = shouldUseLocalClaudeProxy(),
}) => {
  const headers = {
    "Content-Type": "application/json",
    "x-api-key": apiKey,
    "anthropic-version": "2023-06-01",
  };

  if (useProxy) {
    let proxyResponse = null;
    try {
      proxyResponse = await fetchImpl(LOCAL_CLAUDE_PROXY_PATH, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
    } catch {
      proxyResponse = null; // proxy unreachable — fall back to a direct call
    }

    // 404/405 or an explicit "local API unavailable" refusal (non-loopback
    // client) mean "no proxy here"; anything else is the real API answer and
    // must not be retried (no duplicate requests, original error preserved).
    const proxyUnavailable =
      !proxyResponse ||
      proxyResponse.status === 404 ||
      proxyResponse.status === 405 ||
      proxyResponse.headers?.get?.("x-chess-local-api") === "unavailable";
    if (!proxyUnavailable) {
      if (!proxyResponse.ok) throw await toClaudeApiError(proxyResponse);
      return proxyResponse.json();
    }
  }

  // Direct browser call supported by Anthropic header
  const directResponse = await fetchImpl(
    "https://api.anthropic.com/v1/messages",
    {
      method: "POST",
      headers: {
        ...headers,
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify(body),
    },
  );

  if (!directResponse.ok) throw await toClaudeApiError(directResponse);

  return directResponse.json();
};

const extractTextBlocks = (content = []) =>
  content
    .filter((block) => block?.type === "text" && typeof block.text === "string")
    .map((block) => block.text)
    .join("\n")
    .trim();

export const sendClaudeChatMessage = async ({
  messages,
  fen,
  elo = 1000,
  language = "ru",
  apiKey,
  model = "claude-sonnet-4-6",
  onAction,
}) => {
  if (!apiKey) {
    throw new Error(
      language === "ru"
        ? "Укажите ваш API-ключ Anthropic Claude в Настройках."
        : "Please set your Anthropic Claude API key in Settings.",
    );
  }

  const system = buildSystemPrompt({ fen, elo, language });
  let apiMessages = toClaudeMessages(messages);
  const actions = [];
  const boardSession = createValidatedBoardSession(fen);
  let toolTurns = 0;

  let data = await callClaudeEndpoint({
    apiKey,
    body: {
      model,
      max_tokens: 1024,
      system,
      tools: CLAUDE_CHESS_TOOLS,
      messages: apiMessages,
    },
  });

  while (toolTurns < 8 && data.stop_reason === "tool_use") {
    const toolUses = (data.content || []).filter(
      (block) => block?.type === "tool_use",
    );
    if (toolUses.length === 0) break;

    const toolResults = [];
    for (const call of toolUses) {
      const { name, input = {}, id } = call;
      let resultText = "Action executed.";
      let isError = false;

      if (name === "set_board_position") {
        const checked = boardSession.applySetPosition(
          typeof input.fen === "string" ? input.fen : "",
        );
        if (checked.ok) {
          const action = {
            type: "SET_POSITION",
            fen: checked.fen,
            explanation:
              typeof input.explanation === "string"
                ? input.explanation
                : "Position loaded.",
          };
          actions.push(action);
          onAction?.(action);
          resultText = `Position loaded: ${action.fen}`;
        } else {
          isError = true;
          resultText = checked.error;
        }
      } else if (name === "make_move") {
        const checked = boardSession.applyMakeMove(
          typeof input.san === "string" ? input.san : "",
        );
        if (checked.ok) {
          const action = {
            type: "MAKE_MOVE",
            san: checked.san,
            fenBefore: checked.fenBefore,
            fenAfter: checked.fenAfter,
            explanation:
              typeof input.explanation === "string"
                ? input.explanation
                : "Demonstration move played.",
          };
          actions.push(action);
          onAction?.(action);
          resultText = `Move ${action.san} played on the board. New FEN: ${action.fenAfter}`;
        } else {
          isError = true;
          resultText = checked.error;
        }
      } else if (name === "flip_board") {
        const action = {
          type: "FLIP_BOARD",
          orientation: input.orientation === "black" ? "black" : "white",
        };
        actions.push(action);
        onAction?.(action);
        resultText = `Board flipped to ${action.orientation}.`;
      } else {
        isError = true;
        resultText = `Unknown tool: ${name}`;
      }

      toolResults.push({
        type: "tool_result",
        tool_use_id: id,
        content: resultText,
        ...(isError ? { is_error: true } : {}),
      });
    }

    apiMessages = [
      ...apiMessages,
      { role: "assistant", content: data.content },
      { role: "user", content: toolResults },
    ];

    data = await callClaudeEndpoint({
      apiKey,
      body: {
        model,
        max_tokens: 1024,
        system,
        tools: CLAUDE_CHESS_TOOLS,
        messages: apiMessages,
      },
    });

    toolTurns += 1;
  }

  return {
    text: extractTextBlocks(data.content),
    actions,
    usageMetadata: data.usage
      ? {
          promptTokenCount: data.usage.input_tokens,
          totalTokenCount:
            (data.usage.input_tokens || 0) + (data.usage.output_tokens || 0),
        }
      : null,
  };
};

export const summarizeClaudeConversation = async ({
  messages,
  existingSummary = "",
  apiKey,
  model = "claude-haiku-4-5-20251001",
}) => {
  if (!apiKey) return existingSummary;

  const sourceMessages = messages
    .filter((m) => typeof m?.content === "string")
    .map(
      (m) =>
        `${m.role === "assistant" ? "Assistant" : "User"}: ${m.content.trim()}`,
    )
    .join("\n\n");

  const data = await callClaudeEndpoint({
    apiKey,
    body: {
      model,
      max_tokens: 260,
      temperature: 0.2,
      system:
        "Compress a chess coaching conversation into compact markdown with headings ## Goals, ## Key Ideas, ## Open Questions. Omit transient FEN strings.",
      messages: [
        {
          role: "user",
          content: `Existing summary:\n${existingSummary || "None"}\n\nNew turns:\n${sourceMessages || "None"}`,
        },
      ],
    },
  });

  return extractTextBlocks(data.content) || existingSummary;
};

export const getClaudeGMThoughtProcess = async ({
  fen,
  stockfishLines,
  moveHistorySan = [],
  elo = 1000,
  language = "ru",
  apiKey,
  model = "claude-sonnet-4-6",
}) => {
  if (!apiKey) {
    throw new Error("Claude API key is required.");
  }

  const linesText = stockfishLines
    .map((l, index) => {
      const evalString = l.isMate
        ? `M${Math.abs(l.mateIn)}`
        : l.scoreCp !== null
          ? l.scoreCp >= 0
            ? `+${(l.scoreCp / 100).toFixed(2)}`
            : (l.scoreCp / 100).toFixed(2)
          : "?";
      const movesText = l.sanMoves?.slice(0, 6).join(" ") || "";
      return `${index + 1}. ${movesText}  [eval: ${evalString}]`;
    })
    .join("\n");

  const langPrompt =
    language === "ru"
      ? "Write ALL titles, explanations, verdicts, and plans in clear, natural Russian. Keep chess moves in SAN notation (e.g. Nf3, Bxe5+)."
      : "Write all text in clear English.";

  const prompt = `You are a Grandmaster chess teacher explaining your thought process to a student (~${elo} ELO).
${langPrompt}

FEN: ${fen}
Moves so far: ${moveHistorySan.length > 0 ? moveHistorySan.join(" ") : "Start position"}

Stockfish top 3 candidate lines:
${linesText}

Return ONLY valid raw JSON (no markdown fences, no commentary outside JSON):
{
  "positionLabel": "short label",
  "step1": {
    "title": "${language === "ru" ? "Что происходит на доске?" : "What's Happening?"}",
    "points": ["point 1", "point 2", "point 3"]
  },
  "step2": {
    "title": "${language === "ru" ? "Ходы-кандидаты" : "Candidate Moves"}",
    "moves": [
      { "move": "SAN", "idea": "concise idea", "verdict": "best" },
      { "move": "SAN", "idea": "concise idea", "verdict": "good" },
      { "move": "SAN", "idea": "concise idea", "verdict": "risky" }
    ]
  },
  "step3": {
    "title": "${language === "ru" ? "Расчёт вариантов" : "Calculation"}",
    "lines": [
      { "sequence": ["m1", "m2", "m3"], "eval": "+0.8", "verdict": "${language === "ru" ? "Лучший вариант" : "Best line"}" }
    ]
  },
  "step4": {
    "title": "${language === "ru" ? "План игры" : "The Plan"}",
    "immediate": ["immediate tactical goal"],
    "longTerm": ["strategic plan"]
  },
  "bestMove": "first move of line 1",
  "bestMoveReason": "clear 1-2 sentence explanation"
}`;

  const data = await callClaudeEndpoint({
    apiKey,
    body: {
      model,
      max_tokens: 1400,
      temperature: 0.3,
      system:
        "You are a Grandmaster chess coach. Output strictly valid raw JSON only.",
      messages: [{ role: "user", content: prompt }],
    },
  });

  const raw = extractTextBlocks(data.content)
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  return JSON.parse(raw);
};

export const getClaudeWalkthrough = async ({
  factsPromptText,
  userQuestion = "",
  elo = 1000,
  language = "ru",
  apiKey,
  model = "claude-sonnet-4-6",
  fetchImpl = fetch,
  useProxy = shouldUseLocalClaudeProxy(),
}) => {
  if (!apiKey) {
    throw new Error(
      language === "ru"
        ? "Укажите ваш API-ключ Anthropic Claude в Настройках."
        : "Please set your Anthropic Claude API key in Settings.",
    );
  }

  const prompt = buildWalkthroughPrompt({
    factsPromptText,
    userQuestion,
    elo,
    language,
  });

  const data = await callClaudeEndpoint({
    apiKey,
    fetchImpl,
    useProxy,
    body: {
      model,
      max_tokens: 1600,
      temperature: 0.3,
      system:
        "You are a Grandmaster chess coach. Always deliver the structured walkthrough using the present_chess_walkthrough tool.",
      tools: [
        {
          name: "present_chess_walkthrough",
          description:
            "Return a structured step-by-step chess walkthrough grounded in Stockfish lines.",
          input_schema: WALKTHROUGH_RESPONSE_SCHEMA,
        },
      ],
      tool_choice: { type: "tool", name: "present_chess_walkthrough" },
      messages: [{ role: "user", content: prompt }],
    },
  });

  const toolBlock = (data.content || []).find(
    (block) =>
      block?.type === "tool_use" && block.name === "present_chess_walkthrough",
  );
  if (toolBlock?.input && typeof toolBlock.input === "object") {
    return toolBlock.input;
  }

  return extractTextBlocks(data.content);
};
