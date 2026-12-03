import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { finalizeStreamedWav, float32ToPcm16, wavHeader } from "./audio.js";
import { buildEdgeSsml, createEdgeEngine } from "./edge.js";
import { createPiperEngine } from "./piper.js";
import { createTtsService } from "./service.js";

const makeEngine = (overrides = {}) => ({
  id: "fake",
  contentType: "audio/wav",
  extension: "wav",
  resolveVoice: (voice) => voice || "v1",
  unavailableReason: () => null,
  installedVoices: () => ["v1"],
  stream: vi.fn(async ({ write }) => {
    write(wavHeader(16000));
    write(Buffer.alloc(320));
    return { aborted: false };
  }),
  ...overrides,
});

const collect = () => {
  const sink = { contentType: null, chunks: [] };
  sink.start = (contentType) => {
    sink.contentType = contentType;
  };
  sink.write = (chunk) => sink.chunks.push(chunk);
  return sink;
};

describe("createTtsService", () => {
  let cacheDir;

  beforeEach(() => {
    cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "chess-tts-"));
  });

  afterEach(() => {
    fs.rmSync(cacheDir, { recursive: true, force: true });
  });

  it("streams a job and serves the second identical request from the disk cache", async () => {
    const piper = makeEngine();
    const service = createTtsService({ engines: { piper }, cacheDir });

    const first = service.prepare({ text: "Привет", engine: "piper" });
    expect(first.cached).toBe(false);
    const sink = collect();
    await expect(service.streamJob(first.token, sink)).resolves.toMatchObject({
      source: "synth",
    });
    expect(sink.contentType).toBe("audio/wav");

    const second = service.prepare({ text: "Привет", engine: "piper" });
    expect(second.cached).toBe(true);
    const cachedSink = collect();
    await expect(
      service.streamJob(second.token, cachedSink),
    ).resolves.toMatchObject({ source: "cache" });
    expect(piper.stream).toHaveBeenCalledTimes(1);

    // The cached WAV has real sizes instead of the streaming placeholder.
    const cached = Buffer.concat(cachedSink.chunks);
    expect(cached.readUInt32LE(40)).toBe(320);
    expect(cached.readUInt32LE(4)).toBe(cached.length - 8);
  });

  it("does not cache an aborted synthesis", async () => {
    const piper = makeEngine({
      stream: vi.fn(async ({ write }) => {
        write(Buffer.alloc(10));
        return { aborted: true };
      }),
    });
    const service = createTtsService({ engines: { piper }, cacheDir });
    const job = service.prepare({ text: "x", engine: "piper" });
    await service.streamJob(job.token, collect());

    expect(service.prepare({ text: "x", engine: "piper" }).cached).toBe(false);
  });

  it("refuses an unavailable engine with 503 engine_unavailable", () => {
    const service = createTtsService({
      engines: {
        piper: makeEngine({ unavailableReason: () => "model is missing" }),
      },
      cacheDir,
    });

    expect(() => service.prepare({ text: "x", engine: "piper" })).toThrow(
      expect.objectContaining({ status: 503, code: "engine_unavailable" }),
    );
  });

  it("validates text, engine and token", async () => {
    const service = createTtsService({
      engines: { piper: makeEngine() },
      cacheDir,
    });

    expect(() => service.prepare({ text: "  ", engine: "piper" })).toThrow(
      expect.objectContaining({ status: 400 }),
    );
    expect(() => service.prepare({ text: "x", engine: "nope" })).toThrow(
      expect.objectContaining({ status: 400 }),
    );
    await expect(
      service.streamJob("f".repeat(32), collect()),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("expires stream tokens", async () => {
    let now = 0;
    const service = createTtsService({
      engines: { piper: makeEngine() },
      cacheDir,
      tokenTtlMs: 1000,
      now: () => now,
    });
    const job = service.prepare({ text: "x", engine: "piper" });
    now = 5000;

    await expect(service.streamJob(job.token, collect())).rejects.toMatchObject(
      { status: 404 },
    );
  });
});

describe("Edge engine", () => {
  it("keeps the canonical SSML the read-aloud endpoint accepts", () => {
    const ssml = buildEdgeSsml({
      text: "Конь эф 3 & <шах>",
      voice: "ru-RU-DmitryNeural",
      rate: 1.05,
    });

    expect(ssml).toContain("xml:lang='en-US'");
    expect(ssml).toContain("<prosody pitch='+0Hz' rate='+5%' volume='+0%'>");
    expect(ssml).toContain("Конь эф 3 &amp; &lt;шах&gt;");
  });

  it("retries a chunk once only if it failed before any audio", async () => {
    const streamChunkImpl = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error("closed"), { bytesWritten: 0 }),
      )
      .mockResolvedValueOnce(100);
    const engine = createEdgeEngine({ streamChunkImpl });

    await expect(
      engine.stream({ text: "Привет", voice: "x", rate: 1, write: vi.fn() }),
    ).resolves.toMatchObject({ aborted: false });
    expect(streamChunkImpl).toHaveBeenCalledTimes(2);
    expect(streamChunkImpl.mock.calls[0][0].voice).toBe("ru-RU-DmitryNeural");
  });

  it("does not retry after audio was already sent, and gives up after one retry", async () => {
    const midStream = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error("cut"), { bytesWritten: 50 }));
    await expect(
      createEdgeEngine({ streamChunkImpl: midStream }).stream({
        text: "x",
        write: vi.fn(),
      }),
    ).rejects.toThrow("cut");
    expect(midStream).toHaveBeenCalledTimes(1);

    const alwaysFails = vi.fn().mockRejectedValue(new Error("403"));
    await expect(
      createEdgeEngine({ streamChunkImpl: alwaysFails }).stream({
        text: "x",
        write: vi.fn(),
      }),
    ).rejects.toThrow("403");
    expect(alwaysFails).toHaveBeenCalledTimes(2);
  });
});

describe("Piper engine availability", () => {
  it("reports a missing sherpa-onnx-node module", () => {
    const engine = createPiperEngine({ loadModule: () => null });
    expect(engine.unavailableReason("ru_RU-denis-medium")).toMatch(
      /sherpa-onnx-node/,
    );
  });

  it("reports a missing model with the download command", async () => {
    const modelsDir = fs.mkdtempSync(path.join(os.tmpdir(), "chess-models-"));
    const engine = createPiperEngine({ modelsDir, loadModule: () => ({}) });

    expect(engine.unavailableReason("ru_RU-denis-medium")).toMatch(
      /npm run tts:model/,
    );
    expect(engine.installedVoices()).toEqual([]);
    await expect(
      engine.stream({ text: "x", voice: "ru_RU-denis-medium", write: vi.fn() }),
    ).rejects.toMatchObject({ code: "engine_unavailable" });
    fs.rmSync(modelsDir, { recursive: true, force: true });
  });
});

describe("audio helpers", () => {
  it("converts float samples to clamped PCM16", () => {
    const pcm = float32ToPcm16(new Float32Array([0, 1, -1, 2]));
    expect(pcm.readInt16LE(0)).toBe(0);
    expect(pcm.readInt16LE(2)).toBe(32767);
    expect(pcm.readInt16LE(4)).toBe(-32767);
    expect(pcm.readInt16LE(6)).toBe(32767);
  });

  it("finalizes a streamed WAV header", () => {
    const wav = Buffer.concat([wavHeader(22050), Buffer.alloc(100)]);
    expect(wav.readUInt32LE(40)).toBe(0xffffffff);
    const fixed = finalizeStreamedWav(wav);
    expect(fixed.readUInt32LE(40)).toBe(100);
    expect(fixed.readUInt32LE(24)).toBe(22050);
  });
});
