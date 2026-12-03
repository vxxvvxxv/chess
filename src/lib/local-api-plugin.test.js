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
    const request = makeRequest({
      body: JSON.stringify({ t: "x".repeat(64) }),
    });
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
  const makeService = (overrides = {}) => ({
    prepare: vi.fn(() => ({
      token: "a".repeat(32),
      engine: "piper",
      voice: "ru_RU-denis-medium",
      contentType: "audio/wav",
      cached: false,
    })),
    streamJob: vi.fn(async (_token, { start, write }) => {
      start("audio/wav");
      write(Buffer.from("RIFF"));
      return { source: "synth", aborted: false };
    }),
    status: vi.fn(() => ({
      piper: { available: true },
      edge: { available: true },
    })),
    warmup: vi.fn(),
    ...overrides,
  });

  const makeStreamingResponse = () => {
    const response = makeResponse();
    response.chunks = [];
    response.write = (chunk) => {
      response.chunks.push(chunk);
      response.headersSent = true;
      return true;
    };
    response.destroy = vi.fn();
    return response;
  };

  it("POST registers a job and returns a stream URL", async () => {
    const service = makeService();
    const response = makeResponse();

    await createTtsHandler({ service })(
      makeRequest({
        body: '{"text":"Привет","engine":"piper","voice":"ru_RU-denis-medium","rate":1.05}',
      }),
      response,
      vi.fn(),
    );

    expect(response.statusCode).toBe(200);
    expect(jsonOf(response)).toMatchObject({
      url: `/api/tts/stream/${"a".repeat(32)}`,
      engine: "piper",
    });
    expect(service.prepare).toHaveBeenCalledWith({
      text: "Привет",
      engine: "piper",
      voice: "ru_RU-denis-medium",
      rate: 1.05,
    });
  });

  it("answers 503 engine_unavailable so the client can fall back", async () => {
    const service = makeService({
      prepare: vi.fn(() => {
        throw Object.assign(new Error("Piper voice is missing"), {
          status: 503,
          code: "engine_unavailable",
        });
      }),
    });
    const response = makeResponse();

    await createTtsHandler({ service })(
      makeRequest({ body: '{"text":"x","engine":"piper"}' }),
      response,
      vi.fn(),
    );

    expect(response.statusCode).toBe(503);
    expect(jsonOf(response).error.code).toBe("engine_unavailable");
  });

  it("GET /stream/<token> streams audio and passes an abort signal", async () => {
    const service = makeService();
    const response = makeStreamingResponse();
    const request = makeRequest({ method: "GET" });
    request.url = `/stream/${"a".repeat(32)}`;

    await createTtsHandler({ service })(request, response, vi.fn());

    expect(response.headers["content-type"]).toBe("audio/wav");
    expect(Buffer.concat(response.chunks).toString()).toBe("RIFF");
    expect(response.writableEnded).toBe(true);
    expect(service.streamJob.mock.calls[0][1].signal).toBeInstanceOf(
      AbortSignal,
    );
  });

  it("GET /stream returns JSON 404 for unknown tokens before any audio", async () => {
    const service = makeService({
      streamJob: vi.fn(async () => {
        throw Object.assign(new Error("Unknown or expired TTS stream."), {
          status: 404,
        });
      }),
    });
    const response = makeStreamingResponse();
    const request = makeRequest({ method: "GET" });
    request.url = `/stream/${"b".repeat(32)}`;

    await createTtsHandler({ service })(request, response, vi.fn());

    expect(response.statusCode).toBe(404);
    expect(jsonOf(response).error.message).toMatch(/expired/);
  });

  it("GET /engines reports status and can warm up Piper", async () => {
    const service = makeService();
    const response = makeResponse();
    const request = makeRequest({ method: "GET" });
    request.url = "/engines?warmup=piper&voice=ru_RU-dmitri-medium";

    await createTtsHandler({ service })(request, response, vi.fn());

    expect(jsonOf(response).piper.available).toBe(true);
    expect(service.warmup).toHaveBeenCalledWith("piper", "ru_RU-dmitri-medium");
  });

  it("rejects text/plain bodies (no-cors CSRF) and oversized bodies", async () => {
    const service = makeService();
    const plain = makeResponse();
    await createTtsHandler({ service })(
      makeRequest({
        body: '{"text":"x"}',
        headers: { "content-type": "text/plain" },
      }),
      plain,
      vi.fn(),
    );
    expect(plain.statusCode).toBe(415);

    const big = makeResponse();
    await createTtsHandler({ service })(
      makeRequest({
        body: JSON.stringify({ text: "x".repeat(TTS_MAX_BODY_BYTES) }),
      }),
      big,
      vi.fn(),
    );
    expect(big.statusCode).toBe(413);
    expect(service.prepare).not.toHaveBeenCalled();
    expect(jsonOf(big).error.message).toMatch(/too large/);
  });

  it("refuses non-local clients on the stream endpoint too", async () => {
    const service = makeService();
    const response = makeResponse();
    const request = makeRequest({
      method: "GET",
      remoteAddress: "192.168.1.5",
    });
    request.url = `/stream/${"a".repeat(32)}`;

    await createTtsHandler({ service })(request, response, vi.fn());

    expect(response.statusCode).toBe(403);
    expect(service.streamJob).not.toHaveBeenCalled();
  });
});
