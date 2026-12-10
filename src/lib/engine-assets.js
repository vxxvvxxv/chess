/**
 * Streaming downloader + Cache Storage manager for optional large browser chess
 * engines (`stockfish-full` ~95 MB and `maia3` ~22 MB + ONNX Runtime WASM).
 *
 * Emits real-time byte-level progress (`loadedBytes`, `remainingBytes`, speed,
 * ETA, per-file status) so the UI can show a non-blocking "Safe to play" banner
 * while binaries download in the background.
 */

import ortWasmAssetUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";

import {
  computeAggregateProgress,
  PIPER_WASM_CACHE_NAME,
} from "./piper-wasm.js";

export const ENGINE_CACHE_NAME = "chess-engines-v1";

const ORT_FALLBACK_URL =
  "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort-wasm-simd-threaded.wasm";
const ORT_WASM_URL =
  typeof ortWasmAssetUrl === "string" && ortWasmAssetUrl
    ? ortWasmAssetUrl
    : ORT_FALLBACK_URL;

export const ENGINE_ASSET_MANIFESTS = Object.freeze({
  "stockfish-full": Object.freeze([
    {
      id: "sf-full-js",
      filename: "stockfish-19-single.js",
      url: "https://unpkg.com/stockfish@19.0.1/bin/stockfish-19-single.js",
      expectedBytes: 28_500,
      contentType: "application/javascript",
      labelKey: "engine.asset.sfFullJs",
    },
    {
      id: "sf-full-wasm",
      filename: "stockfish-19-single.wasm",
      url: "https://unpkg.com/stockfish@19.0.1/bin/stockfish-19-single.wasm",
      expectedBytes: 99_169_054,
      contentType: "application/wasm",
      labelKey: "engine.asset.sfFullWasm",
    },
  ]),
  maia3: Object.freeze([
    {
      id: "maia-ort-wasm",
      filename: "ort-wasm-simd-threaded.wasm",
      url: ORT_WASM_URL,
      // Also check Piper WASM cache so ONNX Runtime WASM is never downloaded twice
      altCacheName: PIPER_WASM_CACHE_NAME,
      expectedBytes: 14_848_852,
      contentType: "application/wasm",
      labelKey: "tts.wasmFile.onnx",
    },
    {
      id: "maia3-5m-onnx",
      filename: "maia3_5m.onnx",
      url: "https://huggingface.co/cemoss17/maia3-onnx/resolve/main/maia3_5m.onnx",
      expectedBytes: 22_550_022,
      contentType: "application/octet-stream",
      labelKey: "engine.asset.maia3Model",
    },
  ]),
});

// ── Reactive download state store ────────────────────────────────────────────

const INITIAL_STATE = Object.freeze({
  phase: "idle", // "idle" | "downloading" | "initializing" | "ready" | "error"
  engineId: null,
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

let state = { ...INITIAL_STATE };
const listeners = new Set();
let activeController = null;
let autoHideTimer = null;
const inflightDownloads = new Map();
const blobUrlRegistry = new Map(); // engineId -> string[]

const emit = (next) => {
  state = next;
  for (const fn of listeners) {
    try {
      fn(state);
    } catch {
      /* ignore subscriber errors */
    }
  }
};

export const getEngineDownloadState = () => state;

export const subscribeEngineDownload = (listener) => {
  listeners.add(listener);
  listener(state);
  return () => listeners.delete(listener);
};

export const dismissEngineDownloadBanner = () => {
  clearTimeout(autoHideTimer);
  emit({ ...state, dismissed: true });
};

export const cancelEngineDownload = () => {
  clearTimeout(autoHideTimer);
  if (activeController) {
    activeController.abort();
    activeController = null;
  }
  emit({ ...INITIAL_STATE, dismissed: true });
};

// ── Cache Storage helpers ────────────────────────────────────────────────────

const openCache = async (name = ENGINE_CACHE_NAME) => {
  if (typeof caches === "undefined") return null;
  try {
    return await caches.open(name);
  } catch {
    return null;
  }
};

const readCachedBlob = async (asset) => {
  const main = await openCache(ENGINE_CACHE_NAME);
  if (main) {
    try {
      const hit = await main.match(asset.url);
      if (hit && hit.ok) {
        const blob = await hit.blob();
        if (blob.size > 0) return blob;
      }
    } catch {
      /* ignore */
    }
  }
  if (asset.altCacheName) {
    const alt = await openCache(asset.altCacheName);
    if (alt) {
      try {
        const hit = await alt.match(asset.url);
        if (hit && hit.ok) {
          const blob = await hit.blob();
          if (blob.size > 0) return blob;
        }
      } catch {
        /* ignore */
      }
    }
  }
  return null;
};

const writeCachedBlob = async (asset, blob) => {
  const cache = await openCache(ENGINE_CACHE_NAME);
  if (!cache) return;
  try {
    const headers = new Headers();
    if (asset.contentType) headers.set("Content-Type", asset.contentType);
    headers.set("Content-Length", String(blob.size));
    await cache.put(asset.url, new Response(blob, { status: 200, headers }));
  } catch {
    /* quota or private mode — still works in memory for current session */
  }
};

export const isEngineCached = async (engineId) => {
  const assets = ENGINE_ASSET_MANIFESTS[engineId];
  if (!assets) return true; // built-in engines are always ready
  for (const asset of assets) {
    const blob = await readCachedBlob(asset);
    if (!blob) return false;
  }
  return true;
};

export const listCachedEngines = async () => {
  const cached = [];
  for (const engineId of Object.keys(ENGINE_ASSET_MANIFESTS)) {
    if (await isEngineCached(engineId)) {
      cached.push(engineId);
    }
  }
  return cached;
};

const fetchWithProgress = async (url, { expectedBytes, signal, onChunk }) => {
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
  let lastEmit = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    const now = Date.now();
    if (now - lastEmit >= 100) {
      lastEmit = now;
      onChunk?.(loaded, Math.max(initialTotal, loaded));
    }
  }
  onChunk?.(loaded, Math.max(initialTotal, loaded));
  return new Blob(chunks, {
    type: response.headers.get("Content-Type") || "application/octet-stream",
  });
};

const revokeEngineBlobs = (engineId) => {
  const urls = blobUrlRegistry.get(engineId);
  if (!urls) return;
  for (const url of urls) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* ignore */
    }
  }
  blobUrlRegistry.delete(engineId);
};

/**
 * Download (or read from Cache Storage) all binary assets for `engineId`
 * ("stockfish-full" or "maia3") with live progress telemetry.
 */
export const ensureEngineAssets = async (engineId) => {
  const assets = ENGINE_ASSET_MANIFESTS[engineId];
  if (!assets) {
    throw new Error(`No downloadable manifest for engine "${engineId}"`);
  }

  if (inflightDownloads.has(engineId)) {
    return inflightDownloads.get(engineId);
  }

  if (activeController) {
    activeController.abort();
  }
  clearTimeout(autoHideTimer);

  const controller = new AbortController();
  activeController = controller;

  const task = (async () => {
    const manifest = assets.map((a) => ({
      ...a,
      status: "pending",
      loadedBytes: 0,
      totalBytes: a.expectedBytes,
    }));

    const startedAt = Date.now();
    const publish = (phase, extra = {}) => {
      const agg = computeAggregateProgress(manifest, Date.now(), startedAt);
      emit({
        ...state,
        phase,
        engineId,
        files: manifest.map((f) => ({ ...f })),
        ...agg,
        error: null,
        dismissed: false,
        ...extra,
      });
    };

    const blobs = new Map();
    let needsNetwork = false;

    for (const item of manifest) {
      const hit = await readCachedBlob(item);
      if (hit) {
        blobs.set(item.id, hit);
        item.status = "cached";
        item.loadedBytes = hit.size;
        item.totalBytes = hit.size;
      } else {
        needsNetwork = true;
      }
    }

    if (needsNetwork) {
      publish("downloading");
    }

    for (const item of manifest) {
      if (controller.signal.aborted) {
        throw Object.assign(new Error("Download cancelled"), {
          name: "AbortError",
        });
      }
      if (blobs.has(item.id)) continue;

      item.status = "downloading";
      publish("downloading");

      const blob = await fetchWithProgress(item.url, {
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
      blobs.set(item.id, blob);
      await writeCachedBlob(item, blob);
      publish("downloading");
    }

    if (needsNetwork) {
      publish("ready");
      autoHideTimer = setTimeout(() => {
        if (state.phase === "ready" && state.engineId === engineId) {
          emit({ ...state, dismissed: true });
        }
      }, 4500);
    }

    if (engineId === "stockfish-full") {
      revokeEngineBlobs("stockfish-full");
      const jsBlob = new Blob([blobs.get("sf-full-js")], {
        type: "application/javascript",
      });
      const wasmBlob = new Blob([blobs.get("sf-full-wasm")], {
        type: "application/wasm",
      });
      const jsUrl = URL.createObjectURL(jsBlob);
      const wasmUrl = URL.createObjectURL(wasmBlob);
      blobUrlRegistry.set("stockfish-full", [jsUrl, wasmUrl]);
      return {
        workerUrl: `${jsUrl}#${encodeURIComponent(wasmUrl)}`,
      };
    }

    if (engineId === "maia3") {
      revokeEngineBlobs("maia3");
      const ortWasmBlob = new Blob([blobs.get("maia-ort-wasm")], {
        type: "application/wasm",
      });
      const ortWasmUrl = URL.createObjectURL(ortWasmBlob);
      blobUrlRegistry.set("maia3", [ortWasmUrl]);
      const modelBytes = await blobs.get("maia3-5m-onnx").arrayBuffer();
      return { ortWasmUrl, modelBytes };
    }

    return { blobs };
  })()
    .catch((error) => {
      if (error?.name === "AbortError") {
        emit({ ...INITIAL_STATE, dismissed: true });
      } else {
        emit({
          ...state,
          phase: "error",
          engineId,
          error: error?.message || "Download failed",
          dismissed: false,
        });
      }
      throw error;
    })
    .finally(() => {
      inflightDownloads.delete(engineId);
      if (activeController === controller) {
        activeController = null;
      }
    });

  inflightDownloads.set(engineId, task);
  return task;
};

/** Remove a specific engine's cached assets from Cache Storage. */
export const clearEngineCache = async (engineId) => {
  const assets = ENGINE_ASSET_MANIFESTS[engineId];
  if (!assets) return;
  revokeEngineBlobs(engineId);
  const cache = await openCache(ENGINE_CACHE_NAME);
  if (cache) {
    for (const asset of assets) {
      try {
        await cache.delete(asset.url);
      } catch {
        /* ignore */
      }
    }
  }
  if (state.engineId === engineId) {
    emit({ ...INITIAL_STATE, dismissed: true });
  }
};
