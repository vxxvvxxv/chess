import { createTtsService } from "./server/tts/service.js";

// ── Request hardening ───────────────────────────────────────────────────────
// TTS text is capped at 5000 chars; chat payloads are compacted to ~6k tokens.
export const TTS_MAX_BODY_BYTES = 32 * 1024;
export const CLAUDE_MAX_BODY_BYTES = 1024 * 1024;
const CLAUDE_UPSTREAM_TIMEOUT_MS = 120_000;
// Header the client uses to tell "local API refused" from a real API error.
export const LOCAL_API_UNAVAILABLE_HEADER = "x-chess-local-api";

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Read a JSON body with a hard size limit. Requiring `application/json` also
 * forces browsers to send a CORS preflight for cross-site requests, so a
 * random web page cannot fire "simple" no-cors POSTs at the dev server.
 */
export const readJsonBody = (request, maxBytes) =>
  new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      request.removeAllListeners("data");
      request.resume(); // drain and discard the rest of the body
      reject(error);
    };

    const contentType = String(request.headers["content-type"] || "");
    if (!/^application\/json\b/i.test(contentType)) {
      fail(new HttpError(415, "Content-Type must be application/json."));
      return;
    }
    const declaredLength = Number(request.headers["content-length"]);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      fail(new HttpError(413, "Request body is too large."));
      return;
    }

    const chunks = [];
    let received = 0;
    request.on("data", (chunk) => {
      received += chunk.length;
      if (received > maxBytes) {
        fail(new HttpError(413, "Request body is too large."));
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      if (settled) return;
      settled = true;
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new HttpError(400, "Invalid JSON body."));
      }
    });
    request.on("error", (error) => fail(error));
  });

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

const isLoopbackHostname = (hostname) => {
  const host = String(hostname || "").toLowerCase();
  return (
    LOOPBACK_HOSTNAMES.has(host) ||
    host.endsWith(".localhost") ||
    /^127(?:\.\d{1,3}){3}$/.test(host)
  );
};

const isLoopbackAddress = (address) => {
  const value = String(address || "");
  return (
    value === "::1" ||
    /^127(?:\.\d{1,3}){3}$/.test(value) ||
    /^::ffff:127(?:\.\d{1,3}){3}$/.test(value)
  );
};

const hostnameFromHostHeader = (hostHeader) => {
  try {
    return new URL(`http://${hostHeader}`).hostname;
  } catch {
    return "";
  }
};

/**
 * The proxies are meant for the person running `vite` on this machine.
 * Unless CHESS_LOCAL_API_ALLOW_LAN=1 is set, refuse:
 *  - clients that are not on loopback (`vite --host` exposes the server);
 *  - non-loopback Host headers (DNS rebinding);
 *  - cross-origin requests (Origin must match Host).
 */
export const getLocalApiAccessError = (
  request,
  { allowLan = process.env.CHESS_LOCAL_API_ALLOW_LAN === "1" } = {},
) => {
  const hostHeader = String(request.headers.host || "");
  const origin = request.headers.origin;

  if (origin) {
    let originHost = "";
    try {
      originHost = new URL(origin).host;
    } catch {
      return "Invalid Origin header.";
    }
    if (originHost !== hostHeader) return "Cross-origin requests are not allowed.";
  }

  if (allowLan) return null;

  if (!isLoopbackAddress(request.socket?.remoteAddress)) {
    return "The local API only accepts requests from this machine (set CHESS_LOCAL_API_ALLOW_LAN=1 to allow LAN clients).";
  }
  if (!isLoopbackHostname(hostnameFromHostHeader(hostHeader))) {
    return "The local API only accepts loopback Host headers.";
  }
  return null;
};

const sendJsonError = (response, status, message, { unavailable = false } = {}) => {
  if (response.headersSent) {
    response.end();
    return;
  }
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json");
  if (unavailable) response.setHeader(LOCAL_API_UNAVAILABLE_HEADER, "unavailable");
  response.end(JSON.stringify({ error: { message } }));
};

/** AbortController that fires when the client goes away before we answer. */
const abortOnClientClose = (response) => {
  const controller = new AbortController();
  response.on("close", () => {
    if (!response.writableFinished) controller.abort();
  });
  return controller;
};

/** Reject non-local / cross-origin callers before touching the body. */
const guardLocalRequest = (request, response) => {
  const accessError = getLocalApiAccessError(request);
  if (!accessError) return true;
  request.resume();
  sendJsonError(response, 403, accessError, { unavailable: true });
  return false;
};

const sendJson = (response, status, payload) => {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json");
  response.setHeader("Cache-Control", "no-store");
  response.end(JSON.stringify(payload));
};

/**
 * /api/tts — local Piper (default) or Edge, streamed to an `<audio>` element.
 *   POST /api/tts                  {text, engine, voice, rate} → {url, engine, …}
 *   GET  /api/tts/stream/<token>   audio (audio/wav for Piper, audio/mpeg for Edge)
 *   GET  /api/tts/engines[?warmup=piper&voice=…]  which engines/voices can run;
 *                                  optionally preloads a Piper model
 * An engine that cannot run answers 503 {error:{code:"engine_unavailable"}} so
 * the client can fall back to the next engine.
 */
export const createTtsHandler = ({ service } = {}) => {
  let ttsService = service;
  const getService = () => {
    ttsService ??= createTtsService();
    return ttsService;
  };

  return async (request, response, next) => {
    const url = new URL(request.url || "/", "http://local");
    const pathname = url.pathname.replace(/\/+$/, "") || "/";

    if (request.method === "GET" && pathname === "/engines") {
      if (!guardLocalRequest(request, response)) return;
      const warmup = url.searchParams.get("warmup");
      if (warmup) {
        getService().warmup(warmup, url.searchParams.get("voice") || undefined);
      }
      sendJson(response, 200, getService().status());
      return;
    }

    const streamMatch = /^\/stream\/([a-f0-9]{32})$/.exec(pathname);
    if (request.method === "GET" && streamMatch) {
      if (!guardLocalRequest(request, response)) return;
      const clientAbort = abortOnClientClose(response);
      try {
        await getService().streamJob(streamMatch[1], {
          signal: clientAbort.signal,
          start: (contentType) => {
            response.statusCode = 200;
            response.setHeader("Content-Type", contentType);
            response.setHeader("Cache-Control", "no-store");
          },
          write: (chunk) => {
            if (!response.writableEnded) response.write(chunk);
          },
        });
        if (!response.writableEnded) response.end();
      } catch (error) {
        if (clientAbort.signal.aborted) return;
        if (response.headersSent) {
          // Audio already started: cut the stream so the player reports it.
          console.warn(`[tts] stream failed: ${error?.message || error}`);
          response.destroy(error);
          return;
        }
        sendJsonError(
          response,
          error?.status || 502,
          error instanceof Error ? error.message : "TTS synthesis failed",
        );
      }
      return;
    }

    if (request.method !== "POST" || pathname !== "/") {
      next();
      return;
    }
    if (!guardLocalRequest(request, response)) return;

    try {
      const body = await readJsonBody(request, TTS_MAX_BODY_BYTES);
      const job = getService().prepare({
        text: body.text,
        engine: body.engine,
        voice: body.voice,
        rate: body.rate,
      });
      sendJson(response, 200, {
        url: `/api/tts/stream/${job.token}`,
        engine: job.engine,
        voice: job.voice,
        contentType: job.contentType,
        cached: job.cached,
      });
    } catch (error) {
      if (response.writableEnded) return;
      if (error?.code === "engine_unavailable") {
        response.statusCode = 503;
        response.setHeader("Content-Type", "application/json");
        response.end(
          JSON.stringify({
            error: { code: error.code, message: error.message },
          }),
        );
        return;
      }
      sendJsonError(
        response,
        error?.status || 500,
        error instanceof Error ? error.message : "TTS request failed",
      );
    }
  };
};

export const createClaudeProxyHandler =
  ({ fetchImpl = fetch, timeoutMs = CLAUDE_UPSTREAM_TIMEOUT_MS } = {}) =>
  async (request, response, next) => {
    if (request.method !== "POST") {
      next();
      return;
    }
    if (!guardLocalRequest(request, response)) return;

    const clientAbort = abortOnClientClose(response);
    const timeoutId = setTimeout(() => clientAbort.abort(), timeoutMs);
    try {
      const apiKey = request.headers["x-api-key"];
      if (!apiKey) {
        request.resume();
        sendJsonError(response, 400, "Missing x-api-key header");
        return;
      }
      const anthropicVersion =
        request.headers["anthropic-version"] || "2023-06-01";
      const body = await readJsonBody(request, CLAUDE_MAX_BODY_BYTES);

      const upstream = await fetchImpl("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": String(apiKey),
          "anthropic-version": String(anthropicVersion),
        },
        body: JSON.stringify(body),
        signal: clientAbort.signal,
      });

      const payload = await upstream.text();
      response.statusCode = upstream.status;
      response.setHeader("Content-Type", "application/json");
      response.end(payload);
    } catch (error) {
      if (response.writableEnded) return;
      if (error instanceof HttpError) {
        sendJsonError(response, error.status, error.message);
        return;
      }
      sendJsonError(
        response,
        clientAbort.signal.aborted ? 504 : 502,
        clientAbort.signal.aborted
          ? "Claude proxy timed out or the client disconnected."
          : error instanceof Error
            ? error.message
            : "Claude proxy error",
      );
    } finally {
      clearTimeout(timeoutId);
    }
  };

const attachApiMiddleware = (middlewares) => {
  // ── Local TTS endpoint (Piper via sherpa-onnx, Edge as fallback) ─────────
  middlewares.use("/api/tts", createTtsHandler());

  // ── Anthropic Claude proxy endpoint (avoids browser CORS issues) ──────────
  middlewares.use("/api/claude/messages", createClaudeProxyHandler());
};

export const localApiPlugin = () => ({
  name: "chess-local-api",
  configureServer(server) {
    attachApiMiddleware(server.middlewares);
  },
  configurePreviewServer(server) {
    attachApiMiddleware(server.middlewares);
  },
});
