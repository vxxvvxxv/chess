#!/usr/bin/env node
// Downloads Piper voices (int8 builds from the official k2-fsa/sherpa-onnx
// releases) into .cache/tts-models/ for the local /api/tts endpoint.
//
//   npm run tts:model                  # default Russian voice (denis)
//   npm run tts:model -- --all         # denis + dmitri + English (lessac)
//   npm run tts:model -- ru_RU-dmitri-medium en_US-lessac-medium
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import {
  DEFAULT_PIPER_VOICE,
  PIPER_VOICES,
  piperVoiceFiles,
  TTS_MODELS_DIR,
} from "../server/tts/piper-voices.js";

const RELEASE_URL =
  "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models";

const args = process.argv.slice(2);
const force = args.includes("--force");
const requested = args.includes("--all")
  ? Object.keys(PIPER_VOICES)
  : args.filter((arg) => !arg.startsWith("--"));
const voices = requested.length > 0 ? requested : [DEFAULT_PIPER_VOICE];

const unknown = voices.filter((id) => !PIPER_VOICES[id]);
if (unknown.length > 0) {
  console.error(
    `Unknown voice(s): ${unknown.join(", ")}\nAvailable: ${Object.keys(PIPER_VOICES).join(", ")}`,
  );
  process.exit(1);
}

fs.mkdirSync(TTS_MODELS_DIR, { recursive: true });

for (const voiceId of voices) {
  const files = piperVoiceFiles(voiceId);
  if (!force && fs.existsSync(files.model) && fs.existsSync(files.tokens)) {
    console.log(`✓ ${voiceId} already installed (${files.dir})`);
    continue;
  }

  const archiveName = `${PIPER_VOICES[voiceId].archive}.tar.bz2`;
  const archivePath = path.join(TTS_MODELS_DIR, archiveName);
  const url = `${RELEASE_URL}/${archiveName}`;
  console.log(`↓ ${voiceId}: ${url}`);

  const response = await fetch(url);
  if (!response.ok || !response.body) {
    console.error(`✗ download failed: HTTP ${response.status}`);
    process.exit(1);
  }
  await pipeline(
    Readable.fromWeb(response.body),
    fs.createWriteStream(archivePath),
  );

  const extracted = spawnSync(
    "tar",
    ["-xjf", archivePath, "-C", TTS_MODELS_DIR],
    {
      stdio: "inherit",
    },
  );
  fs.rmSync(archivePath, { force: true });
  if (extracted.status !== 0 || !fs.existsSync(files.model)) {
    console.error(`✗ could not extract ${archiveName} (needs tar with bzip2)`);
    process.exit(1);
  }
  const sizeMb = (fs.statSync(files.model).size / 1024 / 1024).toFixed(1);
  console.log(
    `✓ ${voiceId} installed (${sizeMb} MB, ${PIPER_VOICES[voiceId].license})`,
  );
}

console.log("Done. Restart `npm run dev` if it is running.");
