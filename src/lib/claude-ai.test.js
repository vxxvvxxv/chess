import { describe, expect, it, vi } from "vitest";

import {
  callClaudeEndpoint,
  getClaudeWalkthrough,
  shouldUseLocalClaudeProxy,
} from "./claude-ai";

const jsonResponse = (status, payload, headers = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { get: (name) => headers[name.toLowerCase()] ?? null },
  json: async () => payload,
});

const DIRECT_URL = "https://api.anthropic.com/v1/messages";

describe("shouldUseLocalClaudeProxy", () => {
  it("uses the local proxy only in dev or when explicitly enabled", () => {
    expect(shouldUseLocalClaudeProxy({ DEV: true })).toBe(true);
    expect(shouldUseLocalClaudeProxy({ DEV: false })).toBe(false);
    expect(
      shouldUseLocalClaudeProxy({
        DEV: false,
        VITE_USE_LOCAL_API_PROXY: "true",
      }),
    ).toBe(true);
  });
});

describe("callClaudeEndpoint", () => {
  it("never sends the key to the hosting origin when the proxy is off (static build)", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, { content: [] }));

    await callClaudeEndpoint({
      apiKey: "sk-test",
      body: {},
      fetchImpl,
      useProxy: false,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][0]).toBe(DIRECT_URL);
  });

  it("does not retry directly when the proxy returns an API error", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(401, { error: { message: "invalid x-api-key" } }),
    );

    await expect(
      callClaudeEndpoint({
        apiKey: "sk-bad",
        body: {},
        fetchImpl,
        useProxy: true,
      }),
    ).rejects.toThrow("invalid x-api-key");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["404 (no proxy route)", () => jsonResponse(404, {})],
    [
      "local API refusal",
      () =>
        jsonResponse(
          403,
          { error: { message: "only this machine" } },
          { "x-chess-local-api": "unavailable" },
        ),
    ],
  ])("falls back to a direct call on %s", async (_label, proxyAnswer) => {
    const fetchImpl = vi
      .fn()
      .mockImplementationOnce(async () => proxyAnswer())
      .mockImplementationOnce(async () => jsonResponse(200, { id: "msg" }));

    await expect(
      callClaudeEndpoint({
        apiKey: "sk-test",
        body: {},
        fetchImpl,
        useProxy: true,
      }),
    ).resolves.toEqual({ id: "msg" });
    expect(fetchImpl.mock.calls[1][0]).toBe(DIRECT_URL);
    expect(
      fetchImpl.mock.calls[1][1].headers[
        "anthropic-dangerous-direct-browser-access"
      ],
    ).toBe("true");
  });

  it("falls back to a direct call when the proxy is unreachable", async () => {
    const fetchImpl = vi
      .fn()
      .mockImplementationOnce(async () => {
        throw new TypeError("Failed to fetch");
      })
      .mockImplementationOnce(async () => jsonResponse(200, { id: "msg" }));

    await expect(
      callClaudeEndpoint({
        apiKey: "sk-test",
        body: {},
        fetchImpl,
        useProxy: true,
      }),
    ).resolves.toEqual({ id: "msg" });
  });
});

describe("getClaudeWalkthrough", () => {
  it("requests structured output via present_chess_walkthrough tool_use and extracts its input", async () => {
    const payload = {
      summary: "Белые атакуют f7.",
      variants: [
        {
          title: "Атака",
          tag: "best",
          lineId: 0,
          steps: [{ ply: 1, say: "Ng5 атакует f7.", focusSquares: ["f7"] }],
        },
      ],
    };
    const fetchImpl = vi.fn(async () =>
      jsonResponse(200, {
        content: [
          {
            type: "tool_use",
            id: "toolu_1",
            name: "present_chess_walkthrough",
            input: payload,
          },
        ],
      }),
    );

    const result = await getClaudeWalkthrough({
      factsPromptText: "FEN: ...",
      apiKey: "sk-test",
      fetchImpl,
      useProxy: false,
    });

    expect(result).toEqual(payload);
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body.tool_choice).toEqual({
      type: "tool",
      name: "present_chess_walkthrough",
    });
  });
});
