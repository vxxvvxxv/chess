import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { finalizeStreamedWav } from "./audio.js";
import { createEdgeEngine } from "./edge.js";
import { createPiperEngine } from "./piper.js";
import { TTS_AUDIO_CACHE_DIR } from "./piper-voices.js";

export const TTS_MAX_TEXT_CHARS = 5000;
const TOKEN_TTL_MS = 2 * 60_000;
const MAX_CACHE_FILES = 400;
const MAX_CACHED_AUDIO_BYTES = 20 * 1024 * 1024;

export class TtsError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Two-step TTS so the browser can stream audio with a plain `<audio src>`:
 *  1. POST /api/tts (JSON → CSRF-safe) validates the request, checks that the
 *     engine can run and returns a short-lived stream URL;
 *  2. GET  /api/tts/stream/<token> streams audio while it is synthesized and
 *     stores the finished file in a disk cache keyed by engine/voice/rate/text.
 */
export const createTtsService = ({
  engines = { piper: createPiperEngine(), edge: createEdgeEngine() },
  cacheDir = TTS_AUDIO_CACHE_DIR,
  tokenTtlMs = TOKEN_TTL_MS,
  now = () => Date.now(),
} = {}) => {
  const jobs = new Map();

  const cachePath = (job) =>
    path.join(cacheDir, `${job.key}.${engines[job.engine].extension}`);

  const pruneJobs = () => {
    const current = now();
    for (const [token, job] of jobs) {
      if (job.expiresAt <= current) jobs.delete(token);
    }
  };

  const pruneCache = async () => {
    try {
      const entries = await fs.promises.readdir(cacheDir);
      if (entries.length <= MAX_CACHE_FILES) return;
      const stats = await Promise.all(
        entries.map(async (name) => {
          const file = path.join(cacheDir, name);
          const { mtimeMs } = await fs.promises.stat(file);
          return { file, mtimeMs };
        }),
      );
      stats.sort((a, b) => a.mtimeMs - b.mtimeMs);
      await Promise.all(
        stats
          .slice(0, stats.length - MAX_CACHE_FILES)
          .map(({ file }) => fs.promises.rm(file, { force: true })),
      );
    } catch {
      // cache housekeeping is best-effort
    }
  };

  const writeCache = async (job, chunks) => {
    try {
      let audio = Buffer.concat(chunks);
      if (engines[job.engine].extension === "wav") {
        audio = finalizeStreamedWav(audio);
      }
      await fs.promises.mkdir(cacheDir, { recursive: true });
      const target = cachePath(job);
      const temporary = `${target}.${process.pid}.tmp`;
      await fs.promises.writeFile(temporary, audio);
      await fs.promises.rename(temporary, target);
      await pruneCache();
    } catch (error) {
      console.warn(`[tts] could not write cache: ${error?.message || error}`);
    }
  };

  const status = () =>
    Object.fromEntries(
      Object.entries(engines).map(([id, engine]) => {
        const reason = engine.unavailableReason();
        return [
          id,
          {
            available: !reason,
            reason,
            voices: engine.installedVoices(),
          },
        ];
      }),
    );

  /** Step 1: validate and register a job. Returns `{ token, cached, ... }`. */
  const prepare = ({ text, engine: engineId = "piper", voice, rate } = {}) => {
    const engine = engines[engineId];
    if (!engine) throw new TtsError(400, `Unknown TTS engine "${engineId}".`);
    const cleanText = String(text || "")
      .slice(0, TTS_MAX_TEXT_CHARS)
      .trim();
    if (!cleanText) throw new TtsError(400, "Empty text for TTS.");

    const voiceId = engine.resolveVoice(voice);
    const numericRate = Math.max(0.75, Math.min(1.5, Number(rate) || 1));
    const key = crypto
      .createHash("sha1")
      .update(`${engineId}|${voiceId}|${numericRate}|${cleanText}`)
      .digest("hex");
    const job = {
      engine: engineId,
      voice: voiceId,
      rate: numericRate,
      text: cleanText,
      key,
    };
    const cached = fs.existsSync(cachePath(job));

    if (!cached) {
      const reason = engine.unavailableReason(voiceId);
      if (reason) throw new TtsError(503, reason, "engine_unavailable");
    }

    pruneJobs();
    const token = crypto.randomBytes(16).toString("hex");
    // Reusable until it expires: browsers may re-request a media URL.
    jobs.set(token, { ...job, expiresAt: now() + tokenTtlMs });
    return {
      token,
      cached,
      engine: engineId,
      voice: voiceId,
      contentType: engine.contentType,
    };
  };

  /**
   * Step 2: stream the job's audio. `sink` = { start(contentType), write(buf) }.
   * Resolves with { source: "cache" | "synth", aborted }.
   */
  const streamJob = async (token, { signal, start, write }) => {
    pruneJobs();
    const job = jobs.get(token);
    if (!job) throw new TtsError(404, "Unknown or expired TTS stream.");
    const engine = engines[job.engine];

    const cachedFile = cachePath(job);
    if (fs.existsSync(cachedFile)) {
      start(engine.contentType);
      write(await fs.promises.readFile(cachedFile));
      return { source: "cache", aborted: false };
    }

    let started = false;
    const chunks = [];
    let bytes = 0;
    const result = await engine.stream({
      text: job.text,
      voice: job.voice,
      rate: job.rate,
      signal,
      write: (chunk) => {
        if (!started) {
          started = true;
          start(engine.contentType);
        }
        bytes += chunk.length;
        if (bytes <= MAX_CACHED_AUDIO_BYTES) chunks.push(chunk);
        write(chunk);
      },
    });

    const aborted = Boolean(result?.aborted || signal?.aborted);
    if (!aborted && started && bytes <= MAX_CACHED_AUDIO_BYTES) {
      await writeCache(job, chunks);
    }
    return { source: "synth", aborted, started };
  };

  const warmup = (engineId, voice) => {
    engines[engineId]?.warmup?.(voice);
  };

  return { prepare, streamJob, status, warmup };
};
