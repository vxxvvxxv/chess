import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";

const ALLOWED_VOICES = new Set([
  "ru-RU-DmitryNeural",
  "ru-RU-SvetlanaNeural",
  "en-US-AndrewNeural",
  "en-US-AvaNeural",
]);

const escapeXml = (value) =>
  String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

// ── Request hardening ───────────────────────────────────────────────────────
// TTS text is capped at 3000 chars; chat payloads are compacted to ~6k tokens.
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

const formatRatePercent = (rate) => {
  const numeric = Math.max(0.75, Math.min(1.5, Number(rate) || 1.0));
  const delta = Math.round((numeric - 1) * 100);
  return `${delta >= 0 ? "+" : ""}${delta}%`;
};

const splitIntoChunks = (text, maxChunkLength = 800) => {
  const clean = String(text || "").trim();
  if (clean.length <= maxChunkLength) return clean ? [clean] : [];
  const sentences = clean.match(/[^.!?]+[.!?]*\s*/g) || [clean];
  const chunks = [];
  let current = "";
  for (const sentence of sentences) {
    if ((current + sentence).length > maxChunkLength && current.trim()) {
      chunks.push(current.trim());
      current = sentence;
    } else {
      current += sentence;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
};

const synthesizeChunk = async ({ text, voice, rate }) => {
  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 10_000,
    synthesisTimeoutMs: 25_000,
  });

  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const ssml = `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'><voice name='${voice}'><prosody pitch='+0Hz' rate='${formatRatePercent(rate)}' volume='+0%'>${escapeXml(text)}</prosody></voice></speak>`;
    const { audioStream } = tts.rawToStream(ssml);

    const audioChunks = [];
    await new Promise((resolve, reject) => {
      audioStream.on("data", (chunk) => audioChunks.push(chunk));
      audioStream.on("end", resolve);
      audioStream.on("error", reject);
    });

    const buffer = Buffer.concat(audioChunks);
    if (buffer.length === 0) {
      throw new Error("Received empty audio stream from Edge TTS.");
    }
    return buffer;
  } finally {
    try {
      tts.close();
    } catch {
      // ignore close errors
    }
  }
};

export const synthesizeEdgeTts = async ({ text, voice, rate, signal }) => {
  const safeVoice = ALLOWED_VOICES.has(voice) ? voice : "ru-RU-DmitryNeural";
  const chunks = splitIntoChunks(String(text || "").slice(0, 3000));
  if (chunks.length === 0) {
    throw new Error("Empty text for TTS.");
  }

  const buffers = [];
  for (const chunk of chunks) {
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      // Client went away (speech stopped / new text): stop synthesizing.
      if (signal?.aborted) throw new Error("TTS request aborted by client.");
      try {
        buffers.push(
          await synthesizeChunk({ text: chunk, voice: safeVoice, rate }),
        );
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
      }
    }
    if (lastError) throw lastError;
  }

  return Buffer.concat(buffers);
};

/** Reject non-local / cross-origin callers before touching the body. */
const guardLocalRequest = (request, response) => {
  const accessError = getLocalApiAccessError(request);
  if (!accessError) return true;
  request.resume();
  sendJsonError(response, 403, accessError, { unavailable: true });
  return false;
};

export const createTtsHandler =
  ({ synthesize = synthesizeEdgeTts } = {}) =>
  async (request, response, next) => {
    if (request.method !== "POST") {
      next();
      return;
    }
    if (!guardLocalRequest(request, response)) return;

    const clientAbort = abortOnClientClose(response);
    try {
      const body = await readJsonBody(request, TTS_MAX_BODY_BYTES);
      const audioBuffer = await synthesize({
        text: body.text,
        voice: body.voice,
        rate: body.rate,
        signal: clientAbort.signal,
      });
      if (clientAbort.signal.aborted) return;

      response.statusCode = 200;
      response.setHeader("Content-Type", "audio/mpeg");
      response.setHeader("Cache-Control", "no-store");
      response.end(audioBuffer);
    } catch (error) {
      if (clientAbort.signal.aborted) return;
      sendJsonError(
        response,
        error instanceof HttpError ? error.status : 500,
        error instanceof Error ? error.message : "TTS synthesis failed",
      );
    }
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
  // ── Edge Neural TTS endpoint ──────────────────────────────────────────────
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
