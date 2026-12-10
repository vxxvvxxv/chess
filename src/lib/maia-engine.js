/**
 * Maia 3 (Chessformer ONNX) human-like opponent engine running 100% client-side
 * via `maia3-js/web` + `onnxruntime-web`.
 *
 * Used exclusively as a Play / Sparring opponent so Stockfish 19 continues to
 * provide exact tactical evaluation, Eval Bar, blunder detection, and AI Coach
 * grounding in the background.
 */

import { ensureEngineAssets } from "./engine-assets.js";

let activeMaia = null;
let loadPromise = null;
let predictChain = Promise.resolve();

const ensureMaiaLoaded = async () => {
  if (activeMaia) return activeMaia;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const { ortWasmUrl, modelBytes } = await ensureEngineAssets("maia3");
    const { Maia3 } = await import("maia3-js/web");
    const maia = new Maia3({
      variant: "5m",
      modelBytes,
      wasmPaths: { wasm: ortWasmUrl },
      numThreads: 1,
      topK: 0,
    });
    await maia.load();
    activeMaia = maia;
    return maia;
  })().finally(() => {
    loadPromise = null;
  });

  return loadPromise;
};

/** Pre-download and initialize Maia 3 model (used by Settings pre-download button). */
export const predownloadMaia3 = async () => {
  await ensureMaiaLoaded();
};

/**
 * Compute a human-like UCI move (e.g. "e2e4") at the requested rating tier.
 * @param {string} fen
 * @param {{ selfElo?: number, oppoElo?: number }} [options]
 * @returns {Promise<string|null>}
 */
export const getMaiaMove = async (
  fen,
  { selfElo = 1500, oppoElo = selfElo } = {},
) => {
  const clampedSelf = Math.max(600, Math.min(2600, Math.round(selfElo || 1500)));
  const clampedOppo = Math.max(600, Math.min(2600, Math.round(oppoElo || clampedSelf)));

  const task = predictChain.then(async () => {
    const maia = await ensureMaiaLoaded();
    const res = await maia.predict({
      fen,
      selfElo: clampedSelf,
      oppoElo: clampedOppo,
      temperature: 0.25,
      topP: 0.9,
      topK: 0,
    });
    return res?.bestMove || null;
  });

  predictChain = task.catch(() => {});
  return task;
};

export const destroyMaiaEngine = async () => {
  if (activeMaia) {
    try {
      await activeMaia.close?.();
    } catch {
      /* ignore */
    }
    activeMaia = null;
  }
  loadPromise = null;
};
