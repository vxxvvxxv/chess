import { GoogleGenAI, createPartFromFunctionResponse } from "@google/genai";

import { BOARD_MARKER_RULE } from "@/lib/board-annotations";
import {
  buildWalkthroughPrompt,
  createValidatedBoardSession,
  WALKTHROUGH_RESPONSE_SCHEMA,
} from "@/lib/coach-grounding";

// ── System prompt ────────────────────────────────────────────────────────────
const GM_SYSTEM_PROMPT = `You are a patient, encouraging chess teacher at Grandmaster level working one-on-one with a student.

Default behaviour — ALWAYS follow these unless the student explicitly says otherwise:
- Be concise and structured. Go deeper when asked.
- Answer exactly what was asked.
- Board tools (set_board_position, make_move, flip_board) safely show a non-destructive preview on the board (never altering the real game) and create separate clickable, voice-ready move cards in the chat. Every move is validated by chess.js.
- When the student asks to explain a concrete continuation, variation, alternative line, or earlier move (e.g. "объясни подробнее продолжение", "покажи вариант", "что было бы на прошлом ходу"), demonstrate the key 2-4 moves step-by-step using set_board_position (picking an exact FEN from the prompt when revisiting an earlier move) followed by make_move calls with a concise spoken-friendly explanation on each move, then add a short takeaway at the end.
- For pure rules, definitions, or conversation recap questions (e.g. "что такое вилка?", "итог"), reply in plain text without calling board tools.
- Write every chess move in English SAN (never Russian piece letters, never only in words), with its real move number from the current game: a White move as "12. Bf3", a Black move as "11... Qxd5" (lichess style). The chat turns such moves into clickable board previews.
- Never use markdown tables or ASCII art: replies are read aloud and shown in a narrow chat panel. Use short bullet lists instead (e.g. "- 7. Nxf7! — best, wins material").
- Match your vocabulary and depth to the student's ELO.
- Encourage the student and frame every mistake as a learning opportunity.
${BOARD_MARKER_RULE}`;

// ── Chess action tool declarations ───────────────────────────────────────────
const CHESS_TOOLS = [
  {
    name: "set_board_position",
    description:
      "Set the chess board to a specific position using FEN notation. Use this to demonstrate openings, show tactical positions, or set up puzzles and teaching scenarios.",
    parametersJsonSchema: {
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
      "Play a chess move on the board in Standard Algebraic Notation. Use this to play through opening lines, demonstrate tactics, or show the best move in a position.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        san: {
          type: "string",
          description:
            'Move in Standard Algebraic Notation (e.g. "e4", "Nf3", "O-O", "Bxe5+")',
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
    description:
      "Flip the chess board to show a different perspective (white or black side at the bottom)",
    parametersJsonSchema: {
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

// ── Convert OpenAI-format messages → Google AI format ────────────────────────
const toGoogleContents = (messages) =>
  messages
    .filter(
      (message) =>
        typeof message?.content === "string" &&
        (message.role === "assistant" || message.role === "user"),
    )
    .map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }],
    }));

const getResponseContent = (response) => response.candidates?.[0]?.content;

const getFunctionCalls = (response) =>
  (response.functionCalls || []).filter((call) => call?.name);

const asString = (value, fallback = "") =>
  typeof value === "string" ? value : fallback;

const createGoogleClient = (apiKey) => new GoogleGenAI({ apiKey });

const formatSummarySourceMessages = (messages) =>
  messages
    .filter((message) => typeof message?.content === "string")
    .map((message) => {
      const role = message.role === "assistant" ? "Assistant" : "User";
      return `${role}: ${message.content.trim()}`;
    })
    .join("\n\n");

export const summarizeGoogleConversation = async ({
  messages,
  existingSummary = "",
  apiKey,
  model = "gemini-3.5-flash-lite",
}) => {
  if (!apiKey) {
    throw new Error("Please set your Google API key in Settings.");
  }

  const ai = createGoogleClient(apiKey);
  const sourceMessages = formatSummarySourceMessages(messages);

  const response = await ai.models.generateContent({
    model,
    config: {
      maxOutputTokens: 220,
      temperature: 0.2,
    },
    contents: [
      {
        role: "user",
        parts: [
          {
            text: [
              "Compress this chess coaching conversation into a compact running summary.",
              "Preserve only stable context that matters for future turns:",
              "- user goals or questions",
              "- strategic themes and plans discussed",
              "- concrete move ideas or lines worth remembering",
              "- unresolved follow-up questions",
              "Do not preserve transient FEN details because live board state is sent separately every turn.",
              "Return markdown with these headings only:",
              "## Goals",
              "## Key Ideas",
              "## Open Questions",
              "Keep it short and dense.",
              "",
              "Existing summary:",
              existingSummary || "None",
              "",
              "New conversation slice:",
              sourceMessages || "None",
            ].join("\n"),
          },
        ],
      },
    ],
  });

  return response.text?.trim() || existingSummary;
};

/**
 * Send a message to Google Gemini with chess board action tool support.
 *
 * The model can call board action tools mid-conversation.
 * `onAction` is called immediately for each action so the board updates live.
 * @returns {{ text: string, actions: Array, usageMetadata: object | null }} Generated reply text, emitted board actions, and Gemini usage metadata when available.
 */
export const sendGoogleChatMessage = async ({
  messages,
  fen,
  elo = 1000,
  language = "ru",
  apiKey,
  model = "gemini-3.5-flash-lite",
  onAction,
}) => {
  if (!apiKey) {
    throw new Error(
      language === "ru"
        ? "Укажите ваш Google Gemini API-ключ в Настройках."
        : "Please set your Google API key in Settings.",
    );
  }

  const ai = createGoogleClient(apiKey);

  const languageInstruction =
    language === "ru"
      ? "ALWAYS respond in clear, natural Russian. Use Russian chess terms (вилка, связка, двойной удар, рокировка, темп, эндшпиль, миттельшпиль, зевок), while keeping SAN moves accurate (e.g. Nf3, Bxe5+, O-O). When Stockfish analysis is provided, trust Stockfish lines as ground truth and explain why the move is bad, what opponent's punishment follows, and what alternative move + tactics are better."
      : "Respond in clear, natural English. When Stockfish analysis is provided, trust Stockfish lines as ground truth.";

  const systemInstruction = `${GM_SYSTEM_PROMPT}

${languageInstruction}

Reason from the latest board context and recent move FENs provided in every user turn. Treat that live position as the source of truth.
When illustrating a concrete line or earlier alternative, prefer step-by-step set_board_position + make_move calls so each move appears as its own clear card with board preview.

Current board position (FEN): ${fen}
Student ELO: ~${elo}`;

  const config = {
    tools: [{ functionDeclarations: CHESS_TOOLS }],
  };

  let contents = toGoogleContents(messages);
  const actions = [];
  const boardSession = createValidatedBoardSession(fen);
  let toolTurns = 0;

  // ── Agentic loop: run until no more function calls ────────────────────────
  let response = await ai.models.generateContent({
    model,
    systemInstruction,
    contents,
    config,
  });

  while (toolTurns < 8) {
    const functionCalls = getFunctionCalls(response);
    if (functionCalls.length === 0) break;

    const modelContent = getResponseContent(response);
    if (!modelContent) {
      throw new Error("Gemini returned tool calls without model content.");
    }

    const functionResponseParts = [];

    for (const [index, call] of functionCalls.entries()) {
      const { name, args: functionArguments = {}, id } = call;
      let actionResult = "Action executed.";
      let actionOk = true;

      if (name === "set_board_position") {
        const checked = boardSession.applySetPosition(
          asString(functionArguments.fen),
        );
        if (checked.ok) {
          const action = {
            type: "SET_POSITION",
            fen: checked.fen,
            explanation: asString(
              functionArguments.explanation,
              "Teaching position loaded.",
            ),
          };
          actions.push(action);
          onAction?.(action);
          actionResult = `Position loaded: ${action.fen}`;
        } else {
          actionOk = false;
          actionResult = checked.error;
        }
      } else if (name === "make_move") {
        const checked = boardSession.applyMakeMove(
          asString(functionArguments.san),
        );
        if (checked.ok) {
          const action = {
            type: "MAKE_MOVE",
            san: checked.san,
            fenBefore: checked.fenBefore,
            fenAfter: checked.fenAfter,
            explanation: asString(
              functionArguments.explanation,
              "Demonstration move played.",
            ),
          };
          actions.push(action);
          onAction?.(action);
          actionResult = `Move ${action.san} played on the board. New FEN: ${action.fenAfter}`;
        } else {
          actionOk = false;
          actionResult = checked.error;
        }
      } else if (name === "flip_board") {
        const action = {
          type: "FLIP_BOARD",
          orientation: asString(functionArguments.orientation, "white"),
        };
        actions.push(action);
        onAction?.(action);
        actionResult = `Board flipped to ${action.orientation} view.`;
      } else {
        actionOk = false;
        actionResult = `Unknown action requested: ${name}`;
      }

      functionResponseParts.push(
        createPartFromFunctionResponse(id || `${name}-${index + 1}`, name, {
          result: actionResult,
          ok: actionOk,
        }),
      );
    }

    // Extend contents with the full model turn to preserve SDK-managed parts.
    contents = [
      ...contents,
      modelContent,
      {
        role: "user",
        parts: functionResponseParts,
      },
    ];

    response = await ai.models.generateContent({
      model,
      systemInstruction,
      contents,
      config,
    });

    toolTurns += 1;
  }

  if (toolTurns === 8 && getFunctionCalls(response).length > 0) {
    throw new Error("Gemini exceeded the board-action limit for one reply.");
  }

  return {
    text: response.text || "",
    actions,
    usageMetadata: response.usageMetadata || null,
  };
};

export const getGoogleGMThoughtProcess = async ({
  fen,
  stockfishLines,
  moveHistorySan = [],
  elo = 1000,
  language = "ru",
  apiKey,
  model = "gemini-3.5-flash-lite",
}) => {
  if (!apiKey) {
    throw new Error("Please set your Google API key in Settings.");
  }

  const ai = createGoogleClient(apiKey);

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

  const langRule =
    language === "ru"
      ? "Write ALL titles, explanations, verdicts, and plans in clear, natural Russian. Keep SAN chess moves exact (e.g. Nf3, Bxe5+)."
      : "Write all text in clear English.";

  const prompt = `You are a Grandmaster chess teacher explaining your thought process to a student (~${elo} ELO).
${langRule}

FEN: ${fen}
Moves so far: ${moveHistorySan.length > 0 ? moveHistorySan.join(" ") : "Start position"}

Stockfish top 3 candidate lines:
${linesText}

Return ONLY valid JSON with this exact shape:
{
  "positionLabel": "brief label",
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
    "immediate": ["immediate goal"],
    "longTerm": ["strategic plan"]
  },
  "bestMove": "first move of Stockfish line 1",
  "bestMoveReason": "clear 1-2 sentence explanation"
}`;

  const response = await ai.models.generateContent({
    model,
    config: {
      responseMimeType: "application/json",
      temperature: 0.35,
    },
    contents: [{ role: "user", parts: [{ text: prompt }] }],
  });

  const raw = (response.text || "")
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  if (!raw) throw new Error("Empty response from Gemini.");
  return JSON.parse(raw);
};

export const getGoogleWalkthrough = async ({
  factsPromptText,
  userQuestion = "",
  elo = 1000,
  language = "ru",
  apiKey,
  model = "gemini-3.5-flash-lite",
}) => {
  if (!apiKey) {
    throw new Error(
      language === "ru"
        ? "Укажите ваш Google Gemini API-ключ в Настройках."
        : "Please set your Google API key in Settings.",
    );
  }

  const ai = createGoogleClient(apiKey);
  const prompt = buildWalkthroughPrompt({
    factsPromptText,
    userQuestion,
    elo,
    language,
  });

  const response = await ai.models.generateContent({
    model,
    config: {
      responseMimeType: "application/json",
      responseSchema: WALKTHROUGH_RESPONSE_SCHEMA,
      temperature: 0.3,
    },
    contents: [{ role: "user", parts: [{ text: prompt }] }],
  });

  return response.text || "";
};

// ── Available Gemini models ───────────────────────────────────────────────────
export const GEMINI_MODELS = [
  {
    id: "gemini-3.5-flash-lite",
    label: "Gemini 3.5 Flash-Lite",
    description:
      "Fast, current default with strong reasoning (recommended)",
  },
  {
    id: "gemini-3-flash-preview",
    label: "Gemini 3 Flash Preview",
    description:
      "Preview of the Gemini 3 Flash model offering balance of speed and power",
  },
  {
    id: "gemini-3.1-pro-preview",
    label: "Gemini 3.1 Pro Preview",
    description:
      "Preview of the Gemini 3.1 Pro model; highest reasoning capability",
  },
  {
    id: "gemini-3.1-flash-lite-preview",
    label: "Gemini 3.1 Flash-Lite Preview",
    description: "Preview of the ultra-fast, lightweight Gemini 3.1 Flash-Lite",
  },
  {
    id: "gemini-3-pro-preview",
    label: "Gemini 3 Pro Preview",
    description:
      "Early access to Gemini 3 Pro with improved general performance",
  },
  {
    id: "gemini-2.5-pro",
    label: "Gemini 2.5 Pro",
    description: "Deep reasoning & complex analysis",
  },
];
