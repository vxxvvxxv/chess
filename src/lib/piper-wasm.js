/**
 * Browser-side Piper neural TTS powered by WebAssembly + ONNX Runtime Web.
 *
 * Works 100% client-side on static hosting (e.g. GitHub Pages, no backend,
 * no COOP/COEP headers required — onnxruntime-web automatically runs single-
 * threaded when `!self.crossOriginIsolated`).
 *
 * Every binary asset is streamed with real byte-level progress and persisted in
 * browser Cache Storage / OPFS so subsequent sessions start offline with 0 bytes
 * downloaded:
 *   1. ort-wasm-simd-threaded.wasm  (~14.2 MB, ONNX Runtime Web WASM)
 *   2. piper_phonemize.wasm         (~1.2 MB, eSpeak-NG phonemizer WASM)
 *   3. piper_phonemize.data         (~5.5 MB, eSpeak-NG phoneme dictionary)
 *   4. <voiceId>.onnx (+ .json)     (~60.3 MB, Piper neural voice model)
 */

import ortWasmAssetUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";

export const PIPER_WASM_CACHE_NAME = "chess-piper-wasm-v1";

const ORT_VERSION = "1.31.1";
const HF_BASE =
  "https://huggingface.co/diffusionstudio/piper-voices/resolve/main";
const ORT_WASM_URL =
  typeof ortWasmAssetUrl === "string" && ortWasmAssetUrl
    ? ortWasmAssetUrl
    : `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/ort-wasm-simd-threaded.wasm`;
const PIPER_WASM_BASE =
  "https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize";

export const PIPER_VOICE_PATHS = Object.freeze({
  "ru_RU-denis-medium": "ru/ru_RU/denis/medium/ru_RU-denis-medium.onnx",
  "ru_RU-dmitri-medium": "ru/ru_RU/dmitri/medium/ru_RU-dmitri-medium.onnx",
  "en_US-lessac-medium": "en/en_US/lessac/medium/en_US-lessac-medium.onnx",
});

export const PIPER_RUNTIME_ASSETS = Object.freeze([
  {
    id: "onnx-wasm",
    filename: "ort-wasm-simd-threaded.wasm",
    url: ORT_WASM_URL,
    expectedBytes: 14_848_852,
    contentType: "application/wasm",
    labelKey: "tts.wasmFile.onnx",
  },
  {
    id: "piper-wasm",
    filename: "piper_phonemize.wasm",
    url: `${PIPER_WASM_BASE}.wasm`,
    expectedBytes: 635_000,
    contentType: "application/wasm",
    labelKey: "tts.wasmFile.phonemizer",
  },
  {
    id: "piper-data",
    filename: "piper_phonemize.data",
    url: `${PIPER_WASM_BASE}.data`,
    expectedBytes: 18_050_000,
    contentType: "application/octet-stream",
    labelKey: "tts.wasmFile.espeakData",
  },
]);

export const getVoiceAssetMeta = (voiceId) => {
  const relPath =
    PIPER_VOICE_PATHS[voiceId] || PIPER_VOICE_PATHS["ru_RU-denis-medium"];
  const resolvedId = PIPER_VOICE_PATHS[voiceId]
    ? voiceId
    : "ru_RU-denis-medium";
  return {
    id: `voice-${resolvedId}`,
    voiceId: resolvedId,
    filename: `${resolvedId}.onnx`,
    url: `${HF_BASE}/${relPath}`,
    configUrl: `${HF_BASE}/${relPath}.json`,
    expectedBytes: 63_201_294,
    contentType: "application/octet-stream",
    labelKey: "tts.wasmFile.voiceModel",
  };
};

// ── Pure formatting & progress math (unit-tested) ────────────────────────────

export const formatBytes = (bytes, lang = "ru") => {
  const value = Math.max(0, Number(bytes) || 0);
  const mbUnit = lang === "ru" ? "МБ" : "MB";
  const kbUnit = lang === "ru" ? "КБ" : "KB";
  if (value >= 1024 * 1024) {
    return `${(value / (1024 * 1024)).toFixed(1)} ${mbUnit}`;
  }
  return `${Math.max(1, Math.round(value / 1024))} ${kbUnit}`;
};

export const formatEta = (seconds, lang = "ru") => {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  const rounded = Math.max(1, Math.round(seconds));
  if (rounded < 60) {
    return lang === "ru" ? `~${rounded} сек` : `~${rounded}s`;
  }
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  if (lang === "ru") {
    return secs > 0 ? `~${mins} мин ${secs} сек` : `~${mins} мин`;
  }
  return secs > 0 ? `~${mins}m ${secs}s` : `~${mins}m`;
};

/**
 * Compute aggregate download telemetry across all assets.
 * Only counts network-fetched bytes in speed/ETA while reporting total progress
 * cleanly (never exceeding 100% even when CDNs stream compressed chunks).
 */
export const computeAggregateProgress = (
  files = [],
  nowMs = Date.now(),
  startedAtMs = nowMs,
) => {
  let loadedBytes = 0;
  let totalBytes = 0;
  let networkLoadedBytes = 0;
  let completedFiles = 0;
  let activeFileIndex = -1;

  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    const effectiveTotal = Math.max(
      Number(file.totalBytes) || Number(file.expectedBytes) || 1,
      Number(file.loadedBytes) || 0,
    );
    const isDone = file.status === "done" || file.status === "cached";
    const loaded = isDone
      ? effectiveTotal
      : Math.min(effectiveTotal, Math.max(0, Number(file.loadedBytes) || 0));

    totalBytes += effectiveTotal;
    loadedBytes += loaded;

    if (file.status !== "cached") {
      networkLoadedBytes += loaded;
    }
    if (isDone) {
      completedFiles += 1;
    } else if (activeFileIndex === -1 && file.status === "downloading") {
      activeFileIndex = i;
    }
  }

  if (activeFileIndex === -1) {
    activeFileIndex = files.findIndex((f) => f.status === "pending");
  }

  const remainingBytes = Math.max(0, totalBytes - loadedBytes);
  const percent =
    totalBytes > 0
      ? Math.min(100, Math.max(0, Math.round((loadedBytes / totalBytes) * 100)))
      : 0;

  const elapsedSec = Math.max(0, (nowMs - startedAtMs) / 1000);
  const speedBytesPerSec =
    elapsedSec >= 0.4 && networkLoadedBytes > 0
      ? networkLoadedBytes / elapsedSec
      : 0;
  const etaSeconds =
    speedBytesPerSec > 0 && remainingBytes > 0
      ? remainingBytes / speedBytesPerSec
      : null;

  const activeRaw = activeFileIndex >= 0 ? files[activeFileIndex] : null;
  const activeFile = activeRaw
    ? {
        ...activeRaw,
        percent:
          activeRaw.totalBytes > 0
            ? Math.min(
                100,
                Math.round(
                  ((activeRaw.loadedBytes || 0) /
                    Math.max(activeRaw.totalBytes, activeRaw.loadedBytes || 1)) *
                    100,
                ),
              )
            : 0,
      }
    : null;

  return {
    loadedBytes,
    totalBytes,
    remainingBytes,
    percent,
    speedBytesPerSec,
    etaSeconds,
    completedFiles,
    totalFiles: files.length,
    activeFileIndex,
    activeFile,
  };
};

// ── Reactive download state store ────────────────────────────────────────────

const INITIAL_STATE = Object.freeze({
  phase: "idle", // "idle" | "downloading" | "initializing" | "ready" | "error"
  voiceId: null,
  files: [],
  loadedBytes: 0,
  totalBytes: 0,
  remainingBytes: 0,
  percent: 0,
  speedBytesPerSec: 0,
  etaSeconds: null,
  completedFiles: 0,
  totalFiles: 0,
  activeFileIndex: -1,
  activeFile: null,
  error: null,
  dismissed: false,
});

let downloadState = { ...INITIAL_STATE };
const listeners = new Set();
let activeAbortController = null;
let autoHideTimer = null;

const emitState = (next) => {
  downloadState = next;
  for (const listener of listeners) {
    try {
      listener(downloadState);
    } catch {
      /* ignore subscriber errors */
    }
  }
};

export const getPiperDownloadState = () => downloadState;

export const subscribePiperDownload = (listener) => {
  listeners.add(listener);
  listener(downloadState);
  return () => listeners.delete(listener);
};

export const dismissPiperDownloadBanner = () => {
  clearTimeout(autoHideTimer);
  emitState({ ...downloadState, dismissed: true });
};

export const cancelPiperDownload = () => {
  clearTimeout(autoHideTimer);
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
  emitState({ ...INITIAL_STATE, dismissed: true });
};

// ── Browser Cache Storage & OPFS helpers ─────────────────────────────────────

export const isBrowserPiperSupported = () =>
  typeof window !== "undefined" &&
  typeof WebAssembly === "object" &&
  typeof fetch === "function";

const openAssetCache = async () => {
  if (typeof caches === "undefined") return null;
  try {
    return await caches.open(PIPER_WASM_CACHE_NAME);
  } catch {
    return null;
  }
};

const readFromCache = async (url) => {
  const cache = await openAssetCache();
  if (!cache) return null;
  try {
    const match = await cache.match(url);
    if (!match || !match.ok) return null;
    return await match.blob();
  } catch {
    return null;
  }
};

const writeToCache = async (url, blob, contentType) => {
  const cache = await openAssetCache();
  if (!cache) return;
  try {
    const headers = new Headers();
    if (contentType) headers.set("Content-Type", contentType);
    headers.set("Content-Length", String(blob.size));
    await cache.put(url, new Response(blob, { status: 200, headers }));
  } catch {
    /* quota or private browsing — still usable in memory for this session */
  }
};

const readFromOpfs = async (filename) => {
  if (typeof navigator === "undefined" || !navigator.storage?.getDirectory) {
    return null;
  }
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("piper");
    const handle = await dir.getFileHandle(filename);
    const file = await handle.getFile();
    return file.size > 0 ? file : null;
  } catch {
    return null;
  }
};

const writeToOpfs = async (filename, blob) => {
  if (typeof navigator === "undefined" || !navigator.storage?.getDirectory) {
    return false;
  }
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("piper", { create: true });
    const handle = await dir.getFileHandle(filename, { create: true });
    if (typeof handle.createWritable !== "function") return false;
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    return true;
  } catch {
    return false;
  }
};

export const isPiperVoiceCached = async (voiceId) => {
  const voiceMeta = getVoiceAssetMeta(voiceId);
  const cache = await openAssetCache();
  if (!cache) {
    const opfsFile = await readFromOpfs(voiceMeta.filename);
    return Boolean(opfsFile);
  }
  try {
    for (const asset of PIPER_RUNTIME_ASSETS) {
      const hit = await cache.match(asset.url);
      if (!hit) return false;
    }
    const opfsHit = await readFromOpfs(voiceMeta.filename);
    if (opfsHit) return true;
    const cacheHit = await cache.match(voiceMeta.url);
    return Boolean(cacheHit);
  } catch {
    return false;
  }
};

export const listCachedPiperVoices = async () => {
  const cached = [];
  for (const voiceId of Object.keys(PIPER_VOICE_PATHS)) {
    if (await isPiperVoiceCached(voiceId)) {
      cached.push(voiceId);
    }
  }
  return cached;
};

// ── Streaming fetch with real byte progress ──────────────────────────────────

const fetchBlobWithProgress = async (
  url,
  { expectedBytes = 0, signal, onChunk } = {},
) => {
  const response = await fetch(url, { signal, mode: "cors" });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} (${url.split("/").at(-1)})`);
  }
  const headerLen = Number(response.headers.get("Content-Length") || 0);
  const initialTotal = headerLen > 0 ? headerLen : expectedBytes;

  if (!response.body || typeof response.body.getReader !== "function") {
    const blob = await response.blob();
    onChunk?.(blob.size, Math.max(initialTotal, blob.size));
    return blob;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let loaded = 0;
  let lastReport = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    const now = Date.now();
    if (now - lastReport >= 100) {
      lastReport = now;
      onChunk?.(loaded, Math.max(initialTotal, loaded));
    }
  }
  onChunk?.(loaded, Math.max(initialTotal, loaded));
  return new Blob(chunks, {
    type: response.headers.get("Content-Type") || "application/octet-stream",
  });
};

// ── Persistent runtime + session management ──────────────────────────────────

let activeSession = null;
let activeSessionVoiceId = null;
let activeInitPromise = null;
let activeInitVoiceId = null;
let runtimeBlobUrls = null; // { onnxWasm, piperWasm, piperData }
let inferenceChain = Promise.resolve();

const revokeRuntimeBlobUrls = () => {
  if (!runtimeBlobUrls) return;
  try {
    if (runtimeBlobUrls.onnxWasm) URL.revokeObjectURL(runtimeBlobUrls.onnxWasm);
    if (runtimeBlobUrls.piperWasm) URL.revokeObjectURL(runtimeBlobUrls.piperWasm);
    if (runtimeBlobUrls.piperData) URL.revokeObjectURL(runtimeBlobUrls.piperData);
  } catch {
    /* ignore */
  }
  runtimeBlobUrls = null;
};

/**
 * Download (if not cached) all WASM runtime binaries + the requested Piper voice
 * model, emitting real-time progress events, then initialize the ONNX session.
 */
export const ensurePiperVoiceReady = async (
  voiceId = "ru_RU-denis-medium",
  { signal = null } = {},
) => {
  if (!isBrowserPiperSupported()) {
    throw new Error("WebAssembly is not supported in this browser");
  }

  const voiceMeta = getVoiceAssetMeta(voiceId);
  const resolvedVoice = voiceMeta.voiceId;

  if (activeSession && activeSessionVoiceId === resolvedVoice) {
    return activeSession;
  }

  if (activeInitPromise && activeInitVoiceId === resolvedVoice) {
    return activeInitPromise;
  }

  // Cancel any previous in-flight download for a different voice
  if (activeAbortController) {
    activeAbortController.abort();
  }
  clearTimeout(autoHideTimer);

  const controller = new AbortController();
  activeAbortController = controller;
  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener("abort", () => controller.abort(), { once: true });
    }
  }

  activeInitVoiceId = resolvedVoice;
  const runPromise = (async () => {
    const manifest = [
      ...PIPER_RUNTIME_ASSETS.map((a) => ({
        ...a,
        status: "pending",
        loadedBytes: 0,
        totalBytes: a.expectedBytes,
      })),
      {
        ...voiceMeta,
        status: "pending",
        loadedBytes: 0,
        totalBytes: voiceMeta.expectedBytes,
      },
    ];

    const startedAt = Date.now();
    const publish = (phase, extra = {}) => {
      const agg = computeAggregateProgress(manifest, Date.now(), startedAt);
      emitState({
        ...downloadState,
        phase,
        voiceId: resolvedVoice,
        files: manifest.map((f) => ({ ...f })),
        ...agg,
        error: null,
        dismissed: false,
        ...extra,
      });
    };

    // Quick cache pre-check so cached files immediately show as cached
    const cachedBlobs = new Map();
    let needsNetwork = false;
    for (let i = 0; i < manifest.length; i += 1) {
      const item = manifest[i];
      let hit = null;
      if (i === manifest.length - 1) {
        hit =
          (await readFromOpfs(item.filename)) || (await readFromCache(item.url));
      } else {
        hit = await readFromCache(item.url);
      }
      if (hit && hit.size > 0) {
        cachedBlobs.set(item.id, hit);
        item.status = "cached";
        item.totalBytes = hit.size;
        item.loadedBytes = hit.size;
      } else {
        needsNetwork = true;
      }
    }

    if (needsNetwork) {
      publish("downloading");
    }

    // Download missing assets sequentially so the progress bar clearly tells
    // the user which exact WASM/model file is downloading and what remains.
    for (let i = 0; i < manifest.length; i += 1) {
      if (controller.signal.aborted) {
        throw Object.assign(new Error("Download cancelled"), {
          name: "AbortError",
        });
      }
      const item = manifest[i];
      if (cachedBlobs.has(item.id)) continue;

      item.status = "downloading";
      publish("downloading");

      const blob = await fetchBlobWithProgress(item.url, {
        expectedBytes: item.expectedBytes,
        signal: controller.signal,
        onChunk: (loaded, total) => {
          item.loadedBytes = loaded;
          item.totalBytes = total;
          publish("downloading");
        },
      });

      item.loadedBytes = blob.size;
      item.totalBytes = blob.size;
      item.status = "done";
      cachedBlobs.set(item.id, blob);

      if (i === manifest.length - 1) {
        // Persist voice model in OPFS (what TtsSession reads) + Cache fallback
        const savedOpfs = await writeToOpfs(item.filename, blob);
        if (!savedOpfs) {
          await writeToCache(item.url, blob, item.contentType);
        }
        // Also fetch & cache the tiny (~5 KB) .onnx.json config file
        const existingCfg = await readFromOpfs(`${item.filename}.json`);
        if (!existingCfg) {
          const cfgBlob = await fetchBlobWithProgress(item.configUrl, {
            expectedBytes: 6000,
            signal: controller.signal,
          });
          const savedCfg = await writeToOpfs(`${item.filename}.json`, cfgBlob);
          if (!savedCfg) {
            await writeToCache(item.configUrl, cfgBlob, "application/json");
          }
        }
      } else {
        await writeToCache(item.url, blob, item.contentType);
      }
      publish("downloading");
    }

    if (controller.signal.aborted) {
      throw Object.assign(new Error("Download cancelled"), {
        name: "AbortError",
      });
    }

    // Create blob URLs for the 3 cached WASM/data runtime files
    if (!runtimeBlobUrls) {
      const onnxBlob = cachedBlobs.get("onnx-wasm");
      const piperWasmBlob = cachedBlobs.get("piper-wasm");
      const piperDataBlob = cachedBlobs.get("piper-data");
      runtimeBlobUrls = {
        onnxWasm: URL.createObjectURL(
          new Blob([onnxBlob], { type: "application/wasm" }),
        ),
        piperWasm: URL.createObjectURL(
          new Blob([piperWasmBlob], { type: "application/wasm" }),
        ),
        piperData: URL.createObjectURL(piperDataBlob),
      };
    }

    if (needsNetwork) {
      publish("initializing");
    }

    const piperMod = await import("@mintplex-labs/piper-tts-web");
    const { TtsSession } = piperMod;

    // Reset singleton so switching between RU/EN voices loads the new ONNX model
    if (TtsSession._instance && TtsSession._instance.voiceId !== resolvedVoice) {
      TtsSession._instance = null;
    }

    const session = await TtsSession.create({
      voiceId: resolvedVoice,
      wasmPaths: {
        // onnxruntime-web@1.31.1 accepts `{ wasm: blobUrl }` and uses its
        // embedded JS loader with zero extra network calls.
        onnxWasm: { wasm: runtimeBlobUrls.onnxWasm },
        piperWasm: runtimeBlobUrls.piperWasm,
        piperData: runtimeBlobUrls.piperData,
      },
      progress: (evt) => {
        // Fallback progress hook in case OPFS wasn't writable and TtsSession
        // had to fetch the voice model itself.
        if (!evt || evt.url === piperMod.INFERENCE_PROGRESS_URL) return;
        const voiceItem = manifest[manifest.length - 1];
        if (voiceItem && evt.loaded > 0) {
          voiceItem.status = "downloading";
          voiceItem.loadedBytes = evt.loaded;
          voiceItem.totalBytes = Math.max(
            evt.total || voiceItem.expectedBytes,
            evt.loaded,
          );
          publish("downloading");
        }
      },
    });

    activeSession = session;
    activeSessionVoiceId = resolvedVoice;

    if (needsNetwork) {
      publish("ready");
      autoHideTimer = setTimeout(() => {
        if (downloadState.phase === "ready") {
          emitState({ ...downloadState, dismissed: true });
        }
      }, 4500);
    } else {
      emitState({
        ...INITIAL_STATE,
        phase: "ready",
        voiceId: resolvedVoice,
        percent: 100,
        dismissed: true,
      });
    }

    return session;
  })().catch((error) => {
    if (error?.name === "AbortError") {
      emitState({ ...INITIAL_STATE, dismissed: true });
    } else {
      emitState({
        ...downloadState,
        phase: "error",
        voiceId: resolvedVoice,
        error: error?.message || "Failed to load Piper WASM",
        dismissed: false,
      });
    }
    throw error;
  }).finally(() => {
    if (activeAbortController === controller) {
      activeAbortController = null;
    }
    if (activeInitPromise === runPromise) {
      activeInitPromise = null;
      activeInitVoiceId = null;
    }
  });

  activeInitPromise = runPromise;
  return runPromise;
};

/**
 * Synthesize a short sentence into a WAV Blob using Browser Piper WASM.
 * Calls are strictly serialized because the Emscripten phonemizer module is not
 * safe for overlapping invocations.
 */
export const synthesizeWithPiperWasm = async ({
  text,
  voiceId = "ru_RU-denis-medium",
  signal = null,
}) => {
  const cleanText = String(text || "").trim();
  if (!cleanText) return null;

  const session = await ensurePiperVoiceReady(voiceId, { signal });
  if (signal?.aborted) {
    throw Object.assign(new Error("Synthesis aborted"), { name: "AbortError" });
  }

  const task = inferenceChain.then(async () => {
    if (signal?.aborted) {
      throw Object.assign(new Error("Synthesis aborted"), {
        name: "AbortError",
      });
    }
    return await session.predict(cleanText);
  });
  inferenceChain = task.catch(() => {});
  return task;
};

/** Clear all cached WASM binaries and OPFS voice models to free disk space. */
export const clearPiperWasmCache = async () => {
  cancelPiperDownload();
  activeSession = null;
  activeSessionVoiceId = null;
  revokeRuntimeBlobUrls();

  try {
    const piperMod = await import("@mintplex-labs/piper-tts-web");
    if (piperMod.TtsSession) {
      piperMod.TtsSession._instance = null;
    }
    await piperMod.flush?.();
  } catch {
    /* ignore */
  }

  if (typeof caches !== "undefined") {
    try {
      await caches.delete(PIPER_WASM_CACHE_NAME);
    } catch {
      /* ignore */
    }
  }
  emitState({ ...INITIAL_STATE, dismissed: true });
};
