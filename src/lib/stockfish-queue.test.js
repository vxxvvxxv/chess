import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StockfishEngine } from "@/lib/stockfish";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const AFTER_E4_FEN =
  "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";

/**
 * Worker that behaves like Stockfish with respect to timing: searches finish
 * asynchronously, `stop` ends the running search early, and a `go` received
 * while searching waits for the current search to finish.
 */
class AsyncEngineWorker {
  static instances = [];

  constructor() {
    this.messages = [];
    this.fen = "";
    this.queue = [];
    this.timer = null;
    this.current = null;
    this.onmessage = null;
    this.onerror = null;
    this.terminated = false;
    AsyncEngineWorker.instances.push(this);
  }

  emit(line) {
    this.onmessage?.({ data: line });
  }

  postMessage(message) {
    this.messages.push(message);
    if (message === "uci") {
      setTimeout(() => this.emit("uciok"), 0);
    } else if (message === "isready") {
      setTimeout(() => this.emit("readyok"), 0);
    } else if (message.startsWith("position fen ")) {
      this.fen = message.slice("position fen ".length);
    } else if (message === "stop") {
      if (this.timer) {
        clearTimeout(this.timer);
        this.finish();
      }
    } else if (message.startsWith("go")) {
      this.queue.push(this.fen);
      if (!this.current) this.next();
    }
  }

  next() {
    const fen = this.queue.shift();
    if (!fen) return;
    this.current = fen.includes(" w ") ? "e2e4" : "e7e5";
    this.timer = setTimeout(() => this.finish(), 20);
  }

  finish() {
    this.timer = null;
    const move = this.current;
    this.current = null;
    this.emit(`info depth 12 multipv 1 score cp 25 pv ${move}`);
    this.emit(`bestmove ${move}`);
    this.next();
  }

  terminate() {
    this.terminated = true;
    clearTimeout(this.timer);
  }
}

describe("StockfishEngine request queue", () => {
  beforeEach(() => {
    AsyncEngineWorker.instances = [];
    vi.stubGlobal("Worker", AsyncEngineWorker);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("resolves two analyses started in the same tick, each with its own position", async () => {
    const engine = new StockfishEngine();

    const [pre, post] = await Promise.all([
      engine.analyze(START_FEN, 12, 1),
      engine.analyze(AFTER_E4_FEN, 12, 1),
    ]);

    expect(pre.bestMove).toBe("e2e4");
    expect(post.bestMove).toBe("e7e5");
    engine.destroy();
  });

  it("preempts a running search with stop instead of orphaning it", async () => {
    const engine = new StockfishEngine();
    await engine.init();

    const first = engine.analyze(START_FEN, 20, 1);
    // Let the first search actually start.
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = engine.analyze(AFTER_E4_FEN, 12, 1);

    await expect(first).resolves.toMatchObject({ bestMove: "e2e4" });
    await expect(second).resolves.toMatchObject({ bestMove: "e7e5" });
    expect(AsyncEngineWorker.instances[0].messages).toContain("stop");
    engine.destroy();
  });

  it("rejects queued requests after destroy without spawning a new worker", async () => {
    const engine = new StockfishEngine();
    await engine.init();

    const running = engine.analyze(START_FEN, 12, 1);
    const queued = engine.analyze(AFTER_E4_FEN, 12, 1);
    engine.destroy();

    await expect(running).rejects.toThrow("Engine destroyed");
    await expect(queued).rejects.toThrow("Engine destroyed");
    await expect(engine.getMove(START_FEN)).rejects.toThrow("Engine destroyed");
    expect(AsyncEngineWorker.instances).toHaveLength(1);
  });
});
