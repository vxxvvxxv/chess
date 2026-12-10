// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";

import {
  computeAggregateProgress,
  formatBytes,
  formatEta,
  getVoiceAssetMeta,
  PIPER_RUNTIME_ASSETS,
  PIPER_VOICE_PATHS,
} from "./piper-wasm";
import { resolveEngineChain } from "./tts";

describe("piper-wasm helpers", () => {
  it("formats byte sizes cleanly in Russian and English", () => {
    expect(formatBytes(512 * 1024, "ru")).toBe("512 КБ");
    expect(formatBytes(512 * 1024, "en")).toBe("512 KB");
    expect(formatBytes(14.8 * 1024 * 1024, "ru")).toBe("14.8 МБ");
    expect(formatBytes(60.3 * 1024 * 1024, "en")).toBe("60.3 MB");
  });

  it("formats ETA cleanly in seconds and minutes", () => {
    expect(formatEta(0, "ru")).toBe("");
    expect(formatEta(12, "ru")).toBe("~12 сек");
    expect(formatEta(12, "en")).toBe("~12s");
    expect(formatEta(75, "ru")).toBe("~1 мин 15 сек");
    expect(formatEta(75, "en")).toBe("~1m 15s");
  });

  it("resolves known voice metadata and falls back to default voice", () => {
    const denis = getVoiceAssetMeta("ru_RU-denis-medium");
    expect(denis.voiceId).toBe("ru_RU-denis-medium");
    expect(denis.filename).toBe("ru_RU-denis-medium.onnx");
    expect(denis.url).toContain("huggingface.co");
    expect(denis.configUrl).toBe(`${denis.url}.json`);

    const fallback = getVoiceAssetMeta("unknown-voice");
    expect(fallback.voiceId).toBe("ru_RU-denis-medium");
    expect(Object.keys(PIPER_VOICE_PATHS)).toContain("en_US-lessac-medium");
    expect(PIPER_RUNTIME_ASSETS).toHaveLength(3);
  });

  it("computes aggregate progress, remaining bytes, speed, and ETA without exceeding 100%", () => {
    const files = [
      {
        id: "onnx-wasm",
        status: "cached",
        loadedBytes: 10_000_000,
        totalBytes: 10_000_000,
      },
      {
        id: "piper-wasm",
        status: "done",
        loadedBytes: 2_000_000,
        totalBytes: 2_000_000,
      },
      {
        id: "voice",
        status: "downloading",
        // Simulate compressed CDN header smaller than streamed decompressed bytes
        loadedBytes: 8_000_000,
        totalBytes: 18_000_000,
      },
    ];

    const startedAt = 1_000;
    const now = 6_000; // 5s elapsed, 10 MB downloaded from network (2 + 8)
    const agg = computeAggregateProgress(files, now, startedAt);

    expect(agg.totalBytes).toBe(30_000_000);
    expect(agg.loadedBytes).toBe(20_000_000);
    expect(agg.remainingBytes).toBe(10_000_000);
    expect(agg.percent).toBe(67);
    expect(agg.completedFiles).toBe(2);
    expect(agg.activeFileIndex).toBe(2);
    expect(agg.speedBytesPerSec).toBeCloseTo(2_000_000, -2);
    expect(agg.etaSeconds).toBeCloseTo(5, 1);

    // Overflowing decompressed bytes must never exceed 100%
    const overflow = computeAggregateProgress(
      [
        {
          id: "onnx",
          status: "downloading",
          loadedBytes: 15_000_000,
          totalBytes: 10_000_000,
        },
      ],
      2_000,
      1_000,
    );
    expect(overflow.percent).toBe(100);
    expect(overflow.remainingBytes).toBe(0);
  });

  it("routes piper to local server on localhost and to piper-wasm on static hosts", () => {
    // happy-dom defaults to localhost
    expect(resolveEngineChain("piper")).toEqual(["piper", "edge", "browser"]);
    expect(resolveEngineChain("piper-wasm")).toEqual(["piper-wasm", "browser"]);

    // Simulate GitHub Pages origin
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { hostname: "vxxvvxxv.github.io" },
    });
    try {
      expect(resolveEngineChain("piper")).toEqual(["piper-wasm", "browser"]);
      expect(resolveEngineChain("edge")).toEqual(["browser"]);
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      });
    }
  });
});
