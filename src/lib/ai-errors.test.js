import { describe, expect, it } from "vitest";

import {
  formatRetryDelay,
  parseAiError,
  parseLegacyAiErrorMessage,
} from "@/lib/ai-errors";

const GEMINI_429_RAW = JSON.stringify({
  error: {
    code: 429,
    message:
      "You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://ai.dev/rate-limit. \n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-3-flash, description: Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.\nPlease retry in 20h39m18.693876383s.",
    status: "RESOURCE_EXHAUSTED",
    details: [
      {
        "@type": "type.googleapis.com/google.rpc.Help",
        links: [
          {
            description: "Learn more about Gemini API quotas",
            url: "https://aistudio.google.com/docs/rate-limits",
          },
        ],
      },
      {
        "@type": "type.googleapis.com/google.rpc.QuotaFailure",
        violations: [
          {
            description:
              "Generate content requests per day limit exceeded on Free Tier.",
            quotaMetric:
              "generativelanguage.googleapis.com/generate_content_free_tier_requests",
            quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier",
            quotaDimensions: { location: "global", model: "gemini-3-flash" },
            quotaValue: "20",
          },
        ],
      },
      {
        "@type": "type.googleapis.com/google.rpc.RetryInfo",
        retryDelay: "74358s",
      },
    ],
  },
});

describe("ai-errors", () => {
  it("formats retry delays cleanly in Russian and English", () => {
    expect(formatRetryDelay(74358, "ru")).toBe("20 ч 39 мин");
    expect(formatRetryDelay(74358, "en")).toBe("20h 39m");
    expect(formatRetryDelay(45, "ru")).toBe("45 сек");
    expect(formatRetryDelay(135, "ru")).toBe("2 мин 15 сек");
  });

  it("parses Gemini 429 daily Free Tier quota JSON into a friendly Russian summary with pretty details", () => {
    const parsed = parseAiError(new Error(GEMINI_429_RAW), "ru");

    expect(parsed.kind).toBe("quota");
    expect(parsed.code).toBe(429);
    expect(parsed.title).toBe("Дневной лимит запросов ИИ исчерпан");
    expect(parsed.model).toBe("gemini-3-flash");
    expect(parsed.limit).toBe("20");
    expect(parsed.retryAfter).toBe("20 ч 39 мин");
    expect(parsed.summary).toContain("gemini-3-flash");
    expect(parsed.summary).toContain("20 запросов в день");
    expect(parsed.hint).toContain("20 ч 39 мин");
    expect(parsed.links.map((l) => l.url)).toContain(
      "https://aistudio.google.com/docs/rate-limits",
    );
    expect(parsed.links.map((l) => l.url)).toContain(
      "https://ai.dev/rate-limit",
    );
    expect(parsed.rawDetails).toContain('"RESOURCE_EXHAUSTED"');
    expect(parsed.rawDetails).toContain("\n"); // pretty-printed JSON
  });

  it("parses auth, deprecated model, overload, and network errors cleanly", () => {
    expect(
      parseAiError(new Error('{"error":{"code":401,"message":"API key not valid"}}'), "ru"),
    ).toMatchObject({ kind: "auth", code: 401 });

    expect(
      parseAiError(
        new Error('{"error":{"code":404,"message":"models/gemini-2.5-flash is no longer available","status":"NOT_FOUND"}}'),
        "ru",
      ),
    ).toMatchObject({ kind: "model_not_found", code: 404, model: "gemini-2.5-flash" });

    expect(
      parseAiError(new Error('{"error":{"code":503,"status":"UNAVAILABLE","message":"Overloaded"}}'), "en"),
    ).toMatchObject({ kind: "overloaded", code: 503 });

    expect(parseAiError(new TypeError("Failed to fetch"), "ru")).toMatchObject({
      kind: "network",
    });
  });

  it("detects legacy persisted 'Ошибка ИИ: {...}' messages for backward compatibility", () => {
    const legacy = parseLegacyAiErrorMessage(`Ошибка ИИ: ${GEMINI_429_RAW}`, "ru");
    expect(legacy).not.toBeNull();
    expect(legacy.kind).toBe("quota");
    expect(legacy.code).toBe(429);

    expect(parseLegacyAiErrorMessage("Обычный ответ тренера", "ru")).toBeNull();
  });
});
