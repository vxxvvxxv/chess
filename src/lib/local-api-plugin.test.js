import { EventEmitter } from "node:events";
import { Readable } from "node:stream";

import { describe, expect, it, vi } from "vitest";

import {
  CLAUDE_MAX_BODY_BYTES,
  createClaudeProxyHandler,
  createTtsHandler,
  getLocalApiAccessError,
  readJsonBody,
  TTS_MAX_BODY_BYTES,
} from "../../vite-local-api-plugin.js";

const makeRequest = ({
  body = "",
  method = "POST",
  headers = {},
  remoteAddress = "127.0.0.1",
} = {}) => {
  const request = Readable.from(body ? [Buffer.from(body)] : []);
  request.method = method;
  request.headers = {
    host: "localhost:5173",
    "content-type": "application/json",
    ...headers,
  };
  request.socket = { remoteAddress };
  return request;
};

const makeResponse = () => {
  const response = new EventEmitter();
  response.statusCode = 200;
  response.headers = {};
  response.headersSent = false;
  response.writableEnded = false;
  response.writableFinished = false;
  response.body = null;
  response.setHeader = (name, value) => {
    response.headers[name.toLowerCase()] = value;
  };
  response.end = (payload) => {
    response.body = payload ?? null;
    response.headersSent = true;
    response.writableEnded = true;
    response.writableFinished = true;
    response.emit("close");
  };
  return response;
};

const jsonOf = (response) => JSON.parse(String(response.body));

describe("readJsonBody", () => {
  it("parses a JSON body within the limit", async () => {
    await expect(
      readJsonBody(makeRequest({ body: '{"text":"e4"}' }), 1024),
    ).resolves.toEqual({ text: "e4" });
  });

  it("rejects non-JSON content types (forces a CORS preflight)", async () => {
    const request = makeRequest({
      body: '{"text":"e4"}',
      headers: { "content-type": "text/plain" },
    });
    await expect(readJsonBody(request, 1024)).rejects.toMatchObject({
      status: 415,
    });
  });

  it("rejects bodies over the limit", async () => {
    const request = makeRequest({ body: JSON.stringify({ t: "x".repeat(64) }) });
    await expect(readJsonBody(request, 16)).rejects.toMatchObject({
      status: 413,
    });
  });

  it("rejects invalid JSON with 400", async () => {
    await expect(
      readJsonBody(makeRequest({ body: "{oops" }), 1024),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("getLocalApiAccessError", () => {
  it("allows same-origin loopback requests", () => {
    const request = makeRequest({
      headers: { origin: "http://localhost:5173" },
    });
    expect(getLocalApiAccessError(request, { allowLan: false })).toBeNull();
  });

  it("refuses LAN clients unless explicitly allowed", () => {
    const request = makeRequest({
      remoteAddress: "192.168.1.20",
      headers: { host: "192.168.1.10:5173" },
    });
    expect(getLocalApiAccessError(request, { allowLan: false })).toMatch(
      /this machine/,
    );
    expect(getLocalApiAccessError(request, { allowLan: true })).toBeNull();
  });

  it("refuses cross-origin and DNS-rebinding requests", () => {
    expect(
      getLocalApiAccessError(
        makeRequest({ headers: { origin: "https://evil.example" } }),
        { allowLan: false },
      ),
    ).toMatch(/Cross-origin/);
    expect(
      getLocalApiAccessError(
        makeRequest({
          headers: {
            host: "evil.example:5173",
            origin: "http://evil.example:5173",
          },
        }),
        { allowLan: false },
      ),
    ).toMatch(/loopback Host/);
  });
});

describe("createClaudeProxyHandler", () => {
  it("forwards the request and returns the upstream answer", async () => {
    const fetchImpl = vi.fn(async () => ({
      status: 200,
      text: async () => '{"content":[]}',
    }));
    const handler = createClaudeProxyHandler({ fetchImpl });
    const response = makeResponse();

    await handler(
      makeRequest({
        body: '{"model":"m"}',
        headers: { "x-api-key": "sk-test" },
      }),
      response,
      vi.fn(),
    );

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('{"content":[]}');
    const [, init] = fetchImpl.mock.calls[0];
    expect(init.headers["x-api-key"]).toBe("sk-test");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("refuses non-local clients with the 'unavailable' marker header", async () => {
    const fetchImpl = vi.fn();
    const handler = createClaudeProxyHandler({ fetchImpl });
    const response = makeResponse();

    await handler(
      makeRequest({
        body: "{}",
        remoteAddress: "10.0.0.5",
        headers: { "x-api-key": "sk-test", host: "10.0.0.2:5173" },
      }),
      response,
      vi.fn(),
    );

    expect(response.statusCode).toBe(403);
    expect(response.headers["x-chess-local-api"]).toBe("unavailable");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns 413 for oversized payloads without calling upstream", async () => {
    const fetchImpl = vi.fn();
    const handler = createClaudeProxyHandler({ fetchImpl });
    const response = makeResponse();

    await handler(
      makeRequest({
        body: JSON.stringify({ t: "x".repeat(CLAUDE_MAX_BODY_BYTES) }),
        headers: { "x-api-key": "sk-test" },
      }),
      response,
      vi.fn(),
    );

    expect(response.statusCode).toBe(413);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("passes non-POST requests to the next middleware", async () => {
    const next = vi.fn();
    await createClaudeProxyHandler()(
      makeRequest({ method: "GET" }),
      makeResponse(),
      next,
    );
    expect(next).toHaveBeenCalled();
  });
});

describe("createTtsHandler", () => {
  it("returns synthesized audio", async () => {
    const synthesize = vi.fn(async () => Buffer.from("mp3"));
    const response = makeResponse();

    await createTtsHandler({ synthesize })(
      makeRequest({ body: '{"text":"Привет","voice":"ru-RU-DmitryNeural"}' }),
      response,
      vi.fn(),
    );

    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toBe("audio/mpeg");
    expect(synthesize.mock.calls[0][0]).toMatchObject({ text: "Привет" });
    expect(synthesize.mock.calls[0][0].signal).toBeInstanceOf(AbortSignal);
  });

  it("rejects text/plain bodies (no-cors CSRF) and oversized bodies", async () => {
    const synthesize = vi.fn();
    const plain = makeResponse();
    await createTtsHandler({ synthesize })(
      makeRequest({
        body: '{"text":"x"}',
        headers: { "content-type": "text/plain" },
      }),
      plain,
      vi.fn(),
    );
    expect(plain.statusCode).toBe(415);

    const big = makeResponse();
    await createTtsHandler({ synthesize })(
      makeRequest({
        body: JSON.stringify({ text: "x".repeat(TTS_MAX_BODY_BYTES) }),
      }),
      big,
      vi.fn(),
    );
    expect(big.statusCode).toBe(413);
    expect(synthesize).not.toHaveBeenCalled();
    expect(jsonOf(big).error.message).toMatch(/too large/);
  });
});
