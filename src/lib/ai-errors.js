// ── Friendly AI API error parser (Gemini / Claude / OpenAI / network) ────────

const MAX_SUMMARY_LENGTH = 240;

const safeParseJson = (value) => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(trimmed.slice(start, end + 1));
  } catch {
    return null;
  }
};

/**
 * Format a duration in seconds into natural Russian/English:
 * 74358 → "20 ч 39 мин" / "20h 39m"
 * 45    → "45 сек" / "45s"
 */
export const formatRetryDelay = (seconds, lang = "ru") => {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (!total) return null;
  const isRu = lang === "ru";
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  if (hours > 0) {
    if (minutes > 0) {
      return isRu ? `${hours} ч ${minutes} мин` : `${hours}h ${minutes}m`;
    }
    return isRu ? `${hours} ч` : `${hours}h`;
  }
  if (minutes > 0) {
    if (secs > 0 && minutes < 10) {
      return isRu ? `${minutes} мин ${secs} сек` : `${minutes}m ${secs}s`;
    }
    return isRu ? `${minutes} мин` : `${minutes}m`;
  }
  return isRu ? `${secs} сек` : `${secs}s`;
};

const parseDurationSeconds = (raw) => {
  if (typeof raw !== "string") return null;
  // "74358s" or "12.5s"
  const pureSeconds = /^(\d+(?:\.\d+)?)s$/i.exec(raw.trim());
  if (pureSeconds) return Number(pureSeconds[1]);

  // "20h39m18.69s" or "1m30s"
  const hms =
    /(?:(\d+)h)?(?:(\d+)m)?(\d+(?:\.\d+)?)s/i.exec(raw);
  if (hms && (hms[1] || hms[2] || hms[3])) {
    return (
      (Number(hms[1]) || 0) * 3600 +
      (Number(hms[2]) || 0) * 60 +
      (Number(hms[3]) || 0)
    );
  }
  return null;
};

const extractSafeLinks = (details = [], message = "") => {
  const seen = new Set();
  const links = [];
  const push = (url, label) => {
    if (typeof url !== "string") return;
    const clean = url.replace(/[.,);]+$/, "");
    if (!/^https:\/\//i.test(clean) || seen.has(clean)) return;
    seen.add(clean);
    links.push({ url: clean, label: label || clean.replace(/^https:\/\//i, "") });
  };

  for (const item of Array.isArray(details) ? details : []) {
    if (Array.isArray(item?.links)) {
      for (const link of item.links) {
        push(link?.url, link?.description);
      }
    }
  }

  for (const match of String(message || "").matchAll(/https:\/\/[^\s)"'<>]+/gi)) {
    push(match[0]);
  }
  return links.slice(0, 3);
};

const firstCleanSentence = (text) => {
  const clean = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "";
  if (clean.length <= MAX_SUMMARY_LENGTH) return clean;
  return `${clean.slice(0, MAX_SUMMARY_LENGTH - 1).trimEnd()}…`;
};

/**
 * Parse a raw AI SDK / HTTP / network error into a user-friendly structured
 * object plus pretty-printed raw details for an expandable details panel.
 */
export const parseAiError = (error, lang = "ru") => {
  const isRu = lang === "ru";
  const rawMessage =
    typeof error === "string"
      ? error
      : typeof error?.message === "string"
        ? error.message
        : String(error ?? "");

  const parsedJson =
    (error && typeof error === "object" && error.error ? error : null) ||
    safeParseJson(rawMessage);

  const apiError = parsedJson?.error || parsedJson || null;
  const code =
    Number.isInteger(apiError?.code)
      ? apiError.code
      : Number.isInteger(error?.status)
        ? error.status
        : null;
  const statusText = String(apiError?.status || apiError?.type || "").toUpperCase();
  const innerMessage =
    typeof apiError?.message === "string" ? apiError.message : rawMessage;
  const details = Array.isArray(apiError?.details) ? apiError.details : [];

  // Extract Google RPC structured metadata (QuotaFailure, RetryInfo, Help)
  const quotaFailure = details.find((d) =>
    String(d?.["@type"] || "").includes("QuotaFailure"),
  );
  const firstViolation = Array.isArray(quotaFailure?.violations)
    ? quotaFailure.violations[0]
    : null;
  const retryInfo = details.find((d) =>
    String(d?.["@type"] || "").includes("RetryInfo"),
  );

  const model =
    firstViolation?.quotaDimensions?.model ||
    /model:\s*([a-z0-9._-]+)/i.exec(innerMessage)?.[1] ||
    /models\/([a-z0-9._-]+)/i.exec(innerMessage)?.[1] ||
    null;

  const limit =
    firstViolation?.quotaValue ||
    /limit:\s*(\d+)/i.exec(innerMessage)?.[1] ||
    null;

  const retrySeconds =
    parseDurationSeconds(retryInfo?.retryDelay) ||
    parseDurationSeconds(
      /retry\s+in\s+([0-9hms.]+)/i.exec(innerMessage)?.[1] || "",
    );
  const retryAfter = formatRetryDelay(retrySeconds, lang);

  const links = extractSafeLinks(details, innerMessage);

  const rawDetails = parsedJson
    ? JSON.stringify(parsedJson, null, 2)
    : rawMessage || (isRu ? "Нет дополнительных сведений." : "No extra details.");

  const lowerMsg = innerMessage.toLowerCase();
  const quotaId = String(firstViolation?.quotaId || "");
  const isFreeTier =
    /free[\s_-]?tier/i.test(quotaId) || /free tier/i.test(innerMessage);
  const isDailyLimit =
    /perday|per\s+day/i.test(quotaId) || /per day/i.test(innerMessage);
  const isMinuteLimit =
    /perminute|per\s+minute/i.test(quotaId) || /per minute/i.test(innerMessage);

  // 1. Quota / Rate limit (429 / RESOURCE_EXHAUSTED)
  if (
    code === 429 ||
    statusText === "RESOURCE_EXHAUSTED" ||
    statusText === "RATE_LIMIT_ERROR" ||
    lowerMsg.includes("quota") ||
    lowerMsg.includes("rate limit")
  ) {
    const kind = isDailyLimit ? "quota" : "rate_limit";
    const title = isDailyLimit
      ? isRu
        ? "Дневной лимит запросов ИИ исчерпан"
        : "Daily AI request quota exceeded"
      : isRu
        ? "Превышен лимит запросов к ИИ"
        : "AI rate limit exceeded";

    const parts = [];
    if (isRu) {
      if (isFreeTier) parts.push("На бесплатном тарифе");
      if (model) parts.push(`для модели ${model}`);
      if (limit && isDailyLimit) {
        parts.push(`закончился дневной лимит (${limit} запросов в день).`);
      } else if (limit && isMinuteLimit) {
        parts.push(`превышен минутный лимит (${limit} запросов в минуту).`);
      } else {
        parts.push("исчерпана текущая квота API.");
      }
    } else {
      if (isFreeTier) parts.push("On the Free Tier");
      if (model) parts.push(`for ${model}`);
      if (limit && isDailyLimit) {
        parts.push(`the daily quota (${limit} requests/day) has been reached.`);
      } else if (limit && isMinuteLimit) {
        parts.push(`the per-minute rate limit (${limit} requests/min) was exceeded.`);
      } else {
        parts.push("the current API quota has been exceeded.");
      }
    }

    const hint = isRu
      ? retryAfter
        ? `Лимит обновится примерно через ${retryAfter}. Можно переключить модель в Настройках (шестерёнка) или использовать другой API-ключ.`
        : "Подождите немного, переключите модель в Настройках (шестерёнка) или проверьте лимиты вашего API-ключа."
      : retryAfter
        ? `Quota resets in about ${retryAfter}. You can switch to another model in Settings or use a different API key.`
        : "Wait briefly, switch to another model in Settings, or check your API key plan.";

    return {
      kind,
      code: code || 429,
      title,
      summary: parts.join(" "),
      hint,
      retryAfter,
      model,
      limit,
      links,
      rawDetails,
    };
  }

  // 2. Authentication / API Key errors (401 / 403)
  if (
    code === 401 ||
    code === 403 ||
    statusText === "UNAUTHENTICATED" ||
    statusText === "PERMISSION_DENIED" ||
    lowerMsg.includes("api key") ||
    lowerMsg.includes("invalid x-api-key") ||
    lowerMsg.includes("unauthorized")
  ) {
    return {
      kind: "auth",
      code: code || 401,
      title: isRu ? "Проблема с API-ключом ИИ" : "AI API key error",
      summary: isRu
        ? "Сервер отклонил текущий API-ключ или у него нет доступа к выбранной модели."
        : "The provider rejected your API key or it lacks permission for this model.",
      hint: isRu
        ? "Проверьте ключ в Настройках (шестерёнка) или в файле .env."
        : "Check your API key in Settings (gear icon) or in your .env file.",
      retryAfter: null,
      model,
      limit: null,
      links,
      rawDetails,
    };
  }

  // 3. Model not found / deprecated (404)
  if (
    code === 404 ||
    statusText === "NOT_FOUND" ||
    lowerMsg.includes("no longer available") ||
    lowerMsg.includes("model not found")
  ) {
    return {
      kind: "model_not_found",
      code: code || 404,
      title: isRu ? "Выбранная модель ИИ недоступна" : "Selected AI model is unavailable",
      summary: isRu
        ? model
          ? `Модель ${model} больше не поддерживается или недоступна для этого ключа.`
          : "Выбранная модель больше не поддерживается API."
        : model
          ? `Model ${model} is no longer supported or unavailable for this key.`
          : "The selected model is no longer supported by the API.",
      hint: isRu
        ? "Выберите актуальную модель в Настройках (например, Gemini 3.5 Flash-Lite)."
        : "Pick a current model in Settings (e.g. Gemini 3.5 Flash-Lite).",
      retryAfter: null,
      model,
      limit: null,
      links,
      rawDetails,
    };
  }

  // 4. Server overloaded / unavailable (500 / 502 / 503 / 504)
  if (
    (code && code >= 500) ||
    statusText === "UNAVAILABLE" ||
    statusText === "OVERLOADED_ERROR" ||
    lowerMsg.includes("overloaded") ||
    lowerMsg.includes("service unavailable")
  ) {
    return {
      kind: "overloaded",
      code: code || 503,
      title: isRu ? "Сервер ИИ временно перегружен" : "AI service temporarily unavailable",
      summary: isRu
        ? "Провайдер ИИ временно не смог обработать запрос."
        : "The AI provider could not handle the request right now.",
      hint: isRu
        ? "Попробуйте повторить запрос через несколько секунд."
        : "Please try again in a few seconds.",
      retryAfter,
      model,
      limit: null,
      links,
      rawDetails,
    };
  }

  // 5. Network error
  if (
    lowerMsg.includes("failed to fetch") ||
    lowerMsg.includes("networkerror") ||
    lowerMsg.includes("network error") ||
    lowerMsg.includes("timed out")
  ) {
    return {
      kind: "network",
      code: null,
      title: isRu ? "Нет связи с сервером ИИ" : "Could not reach AI server",
      summary: isRu
        ? "Запрос к API не прошёл из-за сетевой ошибки или таймаута."
        : "The API request failed due to a network error or timeout.",
      hint: isRu
        ? "Проверьте подключение к интернету, VPN или настройки прокси."
        : "Check your internet connection, VPN, or proxy settings.",
      retryAfter: null,
      model,
      limit: null,
      links,
      rawDetails,
    };
  }

  // 6. Generic fallback
  return {
    kind: "unknown",
    code,
    title: isRu ? "Не удалось получить ответ от ИИ" : "AI request failed",
    summary:
      firstCleanSentence(innerMessage) ||
      (isRu ? "Произошла непредвиденная ошибка API." : "An unexpected API error occurred."),
    hint: isRu
      ? "Попробуйте повторить запрос или откройте детали ошибки ниже."
      : "Try again or expand the error details below.",
    retryAfter,
    model,
    limit,
    links,
    rawDetails,
  };
};

/**
 * Detect legacy persisted plain-text error messages (e.g. "Ошибка ИИ: {\"error\":...}")
 * so already-saved chat messages also render as clean AiErrorCards.
 */
export const parseLegacyAiErrorMessage = (content, lang = "ru") => {
  if (typeof content !== "string") return null;
  const match = /^(?:Ошибка ИИ|AI error)\s*:\s*([\s\S]+)$/i.exec(content.trim());
  if (!match) return null;
  const body = match[1].trim();
  if (!body.startsWith("{") && !body.includes('"error"')) return null;
  return parseAiError(body, lang);
};
