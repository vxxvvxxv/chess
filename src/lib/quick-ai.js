import { sendChatMessage } from "@/lib/ai";
import { sendClaudeChatMessage } from "@/lib/claude-ai";
import { sendGoogleChatMessage } from "@/lib/google-ai";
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
} from "@/lib/settings";

/**
 * Single-turn helper for modal overlays (BlunderReviewMode, OpeningDrillMode)
 * using whichever provider (Gemini / Claude / OpenAI) is active in Settings.
 */
export const askActiveCoachOnce = async ({ fen, prompt }) => {
  const provider = getProvider();
  const language = getCoachLanguage();
  const elo = getElo();
  const messages = [{ role: "user", content: prompt }];

  if (provider === "google") {
    const apiKey = getGoogleApiKey();
    if (!apiKey) {
      throw new Error(
        language === "ru"
          ? "Укажите API-ключ Gemini в Настройках (шестерёнка)."
          : "Please set your Gemini API key in Settings.",
      );
    }
    const { text } = await sendGoogleChatMessage({
      messages,
      fen,
      elo,
      language,
      apiKey,
      model: getGoogleModel(),
    });
    return text;
  }

  if (provider === "claude") {
    const apiKey = getClaudeApiKey();
    if (!apiKey) {
      throw new Error(
        language === "ru"
          ? "Укажите API-ключ Claude в Настройках (шестерёнка)."
          : "Please set your Claude API key in Settings.",
      );
    }
    const { text } = await sendClaudeChatMessage({
      messages,
      fen,
      elo,
      language,
      apiKey,
      model: getClaudeModel(),
    });
    return text;
  }

  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error(
      language === "ru"
        ? "Укажите API-ключ OpenAI в Настройках (шестерёнка)."
        : "Please set your OpenAI API key in Settings.",
    );
  }
  return sendChatMessage({
    messages,
    fen,
    language,
    apiKey,
    model: getModel(),
  });
};
