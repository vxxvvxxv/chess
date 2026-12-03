import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";

import { float32ToPcm16, wavHeader } from "./audio.js";
import {
  DEFAULT_PIPER_VOICE,
  PIPER_VOICES,
  piperVoiceFiles,
  TTS_MODELS_DIR,
} from "./piper-voices.js";

const require = createRequire(import.meta.url);

export class EngineUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.code = "engine_unavailable";
  }
}

const MISSING_MODEL_HINT = "run `npm run tts:model` to download it";

let sherpaModule;
const loadSherpa = () => {
  if (sherpaModule !== undefined) return sherpaModule;
  try {
    // sherpa-onnx-node is pinned to 1.13.x: 2.x removed the built-in espeak-ng
    // phonemizer, so Piper voices would need an external phonemizer there.
    sherpaModule = require("sherpa-onnx-node");
  } catch (error) {
    sherpaModule = null;
    console.warn(
      `[tts] sherpa-onnx-node is not available: ${error?.message || error}`,
    );
  }
  return sherpaModule;
};

const defaultThreads = () =>
  Math.max(1, Math.min(4, Math.floor((os.availableParallelism?.() || 2) / 2)));

/**
 * Local Piper (VITS) synthesis via sherpa-onnx-node. Models are loaded lazily
 * once per voice; synthesis runs one request at a time and streams one
 * sentence at a time, so the first audio arrives in ~100-200 ms.
 */
export const createPiperEngine = ({
  modelsDir = TTS_MODELS_DIR,
  numThreads = defaultThreads(),
  loadModule = loadSherpa,
} = {}) => {
  const ttsByVoice = new Map();
  let queue = Promise.resolve();

  const resolveVoice = (voice) =>
    PIPER_VOICES[voice] ? voice : DEFAULT_PIPER_VOICE;

  const installedVoices = () =>
    Object.keys(PIPER_VOICES).filter((id) =>
      fs.existsSync(piperVoiceFiles(id, modelsDir).model),
    );

  /** Why Piper cannot speak with `voice` right now, or null if it can. */
  const unavailableReason = (voice) => {
    if (!loadModule()) return "sherpa-onnx-node is not installed";
    const files = piperVoiceFiles(resolveVoice(voice), modelsDir);
    if (!fs.existsSync(files.model) || !fs.existsSync(files.tokens)) {
      return `Piper voice ${resolveVoice(voice)} is missing: ${MISSING_MODEL_HINT}`;
    }
    return null;
  };

  const getTts = (voice) => {
    if (!ttsByVoice.has(voice)) {
      const files = piperVoiceFiles(voice, modelsDir);
      const promise = loadModule()
        .OfflineTts.createAsync({
          model: {
            vits: {
              model: files.model,
              tokens: files.tokens,
              dataDir: files.dataDir,
            },
            numThreads,
            provider: "cpu",
          },
          maxNumSentences: 1, // progress callback per sentence → streaming
        })
        .catch((error) => {
          ttsByVoice.delete(voice);
          throw error;
        });
      ttsByVoice.set(voice, promise);
    }
    return ttsByVoice.get(voice);
  };

  const stream = ({ text, voice, rate, signal, write }) => {
    const voiceId = resolveVoice(voice);
    const reason = unavailableReason(voiceId);
    if (reason) return Promise.reject(new EngineUnavailableError(reason));

    const speed = Math.max(0.75, Math.min(1.5, Number(rate) || 1));
    const run = async () => {
      if (signal?.aborted) return { aborted: true };
      const tts = await getTts(voiceId);
      let wroteAudio = false;
      await tts.generateAsync({
        text,
        sid: 0,
        speed,
        onProgress: ({ samples }) => {
          if (signal?.aborted) return 0; // client stopped: abort synthesis
          if (samples?.length) {
            // Header goes out with the first audio, so a failure before any
            // sound can still be reported as an HTTP error (→ client fallback).
            if (!wroteAudio) write(wavHeader(tts.sampleRate));
            wroteAudio = true;
            write(float32ToPcm16(samples));
          }
          return 1;
        },
      });
      if (!wroteAudio && !signal?.aborted) {
        throw new Error("Piper produced no audio.");
      }
      return { aborted: Boolean(signal?.aborted) };
    };

    // One synthesis at a time keeps CPU usage predictable next to Stockfish.
    const result = queue.then(run, run);
    queue = result.catch(() => {});
    return result;
  };

  /** Load the model ahead of the first request (~0.7 s) so speech starts at once. */
  const warmup = (voice) => {
    const voiceId = resolveVoice(voice);
    if (unavailableReason(voiceId)) return;
    getTts(voiceId).catch(() => {});
  };

  return {
    id: "piper",
    warmup,
    contentType: "audio/wav",
    extension: "wav",
    resolveVoice,
    unavailableReason,
    installedVoices,
    stream,
  };
};
