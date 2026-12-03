import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";

export const EDGE_VOICES = new Set([
  "ru-RU-DmitryNeural",
  "ru-RU-SvetlanaNeural",
  "en-US-AndrewNeural",
  "en-US-AvaNeural",
]);
const DEFAULT_EDGE_VOICE = "ru-RU-DmitryNeural";

const CONNECTION_TIMEOUT_MS = 5_000;
// msedge-tts resets this on every audio frame, so it only fires on a stalled socket.
const IDLE_TIMEOUT_MS = 8_000;

export const escapeXml = (value) =>
  String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

export const formatRatePercent = (rate) => {
  const numeric = Math.max(0.75, Math.min(1.5, Number(rate) || 1.0));
  const delta = Math.round((numeric - 1) * 100);
  return `${delta >= 0 ? "+" : ""}${delta}%`;
};

/**
 * The read-aloud endpoint only accepts this exact SSML shape: dropping
 * `pitch`/`volume` or changing `xml:lang` makes it close the socket without
 * `turn.end` ("Stream closed before the synthesis completed"). That is also why
 * msedge-tts's own `toStream()` template does not work. Keep it canonical.
 */
export const buildEdgeSsml = ({ text, voice, rate }) =>
  `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'><voice name='${voice}'><prosody pitch='+0Hz' rate='${formatRatePercent(rate)}' volume='+0%'>${escapeXml(text)}</prosody></voice></speak>`;

export const splitIntoChunks = (text, maxChunkLength = 800) => {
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

/** Stream one chunk; resolves with the number of bytes written. */
const streamChunk = ({ text, voice, rate, signal, write }) => {
  const tts = new MsEdgeTTS({
    connectionTimeoutMs: CONNECTION_TIMEOUT_MS,
    synthesisTimeoutMs: IDLE_TIMEOUT_MS,
  });
  const close = () => {
    try {
      tts.close();
    } catch {
      // ignore close errors
    }
  };

  return new Promise((resolve, reject) => {
    let bytes = 0;
    const onAbort = () => {
      close();
      resolve(bytes);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    const finish = (error) => {
      signal?.removeEventListener("abort", onAbort);
      close();
      if (error) reject(Object.assign(error, { bytesWritten: bytes }));
      else resolve(bytes);
    };

    tts
      .setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3)
      .then(() => {
        if (signal?.aborted) return finish();
        const { audioStream } = tts.rawToStream(
          buildEdgeSsml({ text, voice, rate }),
        );
        audioStream.on("data", (chunk) => {
          if (signal?.aborted) return;
          bytes += chunk.length;
          write(chunk);
        });
        audioStream.on("end", () =>
          bytes > 0 || signal?.aborted
            ? finish()
            : finish(new Error("Received empty audio stream from Edge TTS.")),
        );
        audioStream.on("error", (error) => finish(error));
      })
      .catch((error) => finish(error));
  });
};

/**
 * Edge Neural TTS (unofficial read-aloud endpoint) as a streaming fallback.
 * No 3× retries any more: a chunk gets one quick retry only if it failed
 * before producing any audio; otherwise the error is reported to the client,
 * which falls back to the next engine.
 */
export const createEdgeEngine = ({ streamChunkImpl = streamChunk } = {}) => {
  const resolveVoice = (voice) =>
    EDGE_VOICES.has(voice) ? voice : DEFAULT_EDGE_VOICE;

  const stream = async ({ text, voice, rate, signal, write }) => {
    const voiceId = resolveVoice(voice);
    const chunks = splitIntoChunks(text);
    if (chunks.length === 0) throw new Error("Empty text for TTS.");

    for (const chunk of chunks) {
      for (let attempt = 0; ; attempt += 1) {
        if (signal?.aborted) return { aborted: true };
        try {
          await streamChunkImpl({
            text: chunk,
            voice: voiceId,
            rate,
            signal,
            write,
          });
          break;
        } catch (error) {
          if (attempt >= 1 || error?.bytesWritten > 0) throw error;
        }
      }
    }
    return { aborted: Boolean(signal?.aborted) };
  };

  return {
    id: "edge",
    contentType: "audio/mpeg",
    extension: "mp3",
    resolveVoice,
    unavailableReason: () => null,
    installedVoices: () => [...EDGE_VOICES],
    stream,
  };
};
