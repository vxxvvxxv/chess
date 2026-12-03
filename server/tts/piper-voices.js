import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

/** Where `npm run tts:model` puts the models and where the server caches audio. */
export const TTS_MODELS_DIR =
  process.env.CHESS_TTS_MODELS_DIR ||
  path.join(projectRoot, ".cache", "tts-models");
export const TTS_AUDIO_CACHE_DIR =
  process.env.CHESS_TTS_CACHE_DIR || path.join(projectRoot, ".cache", "tts");

/**
 * Piper voices packaged by k2-fsa/sherpa-onnx (int8, ~21 MB each).
 * https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models
 */
export const PIPER_VOICES = {
  "ru_RU-denis-medium": {
    lang: "ru",
    archive: "vits-piper-ru_RU-denis-medium-int8",
    license: "CC0",
    default: true,
  },
  "ru_RU-dmitri-medium": {
    lang: "ru",
    archive: "vits-piper-ru_RU-dmitri-medium-int8",
    license: "CC0",
  },
  "en_US-lessac-medium": {
    lang: "en",
    archive: "vits-piper-en_US-lessac-medium-int8",
    license: "see MODEL_CARD",
  },
};

export const DEFAULT_PIPER_VOICE = "ru_RU-denis-medium";

export const piperVoiceFiles = (voiceId, modelsDir = TTS_MODELS_DIR) => {
  const voice = PIPER_VOICES[voiceId];
  if (!voice) return null;
  const dir = path.join(modelsDir, voice.archive);
  return {
    dir,
    model: path.join(dir, `${voiceId}.onnx`),
    tokens: path.join(dir, "tokens.txt"),
    dataDir: path.join(dir, "espeak-ng-data"),
  };
};
