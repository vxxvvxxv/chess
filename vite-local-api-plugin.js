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

const readJsonBody = (request) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch (error) {
        reject(error);
      }
    });
    request.on("error", reject);
  });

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

export const synthesizeEdgeTts = async ({ text, voice, rate }) => {
  const safeVoice = ALLOWED_VOICES.has(voice) ? voice : "ru-RU-DmitryNeural";
  const chunks = splitIntoChunks(String(text || "").slice(0, 3000));
  if (chunks.length === 0) {
    throw new Error("Empty text for TTS.");
  }

  const buffers = [];
  for (const chunk of chunks) {
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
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

const attachApiMiddleware = (middlewares) => {
  // ── Edge Neural TTS endpoint ──────────────────────────────────────────────
  middlewares.use("/api/tts", async (request, response, next) => {
    if (request.method !== "POST") {
      next();
      return;
    }

    try {
      const body = await readJsonBody(request);
      const audioBuffer = await synthesizeEdgeTts({
        text: body.text,
        voice: body.voice,
        rate: body.rate,
      });

      response.statusCode = 200;
      response.setHeader("Content-Type", "audio/mpeg");
      response.setHeader("Cache-Control", "no-store");
      response.end(audioBuffer);
    } catch (error) {
      response.statusCode = 500;
      response.setHeader("Content-Type", "application/json");
      response.end(
        JSON.stringify({
          error: error instanceof Error ? error.message : "TTS synthesis failed",
        }),
      );
    }
  });

  // ── Anthropic Claude proxy endpoint (avoids browser CORS issues) ──────────
  middlewares.use("/api/claude/messages", async (request, response, next) => {
    if (request.method !== "POST") {
      next();
      return;
    }

    try {
      const body = await readJsonBody(request);
      const apiKey = request.headers["x-api-key"];
      const anthropicVersion =
        request.headers["anthropic-version"] || "2023-06-01";

      if (!apiKey) {
        response.statusCode = 400;
        response.setHeader("Content-Type", "application/json");
        response.end(
          JSON.stringify({ error: { message: "Missing x-api-key header" } }),
        );
        return;
      }

      const upstream = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": String(apiKey),
          "anthropic-version": String(anthropicVersion),
        },
        body: JSON.stringify(body),
      });

      const payload = await upstream.text();
      response.statusCode = upstream.status;
      response.setHeader("Content-Type", "application/json");
      response.end(payload);
    } catch (error) {
      response.statusCode = 502;
      response.setHeader("Content-Type", "application/json");
      response.end(
        JSON.stringify({
          error: {
            message:
              error instanceof Error ? error.message : "Claude proxy error",
          },
        }),
      );
    }
  });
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
