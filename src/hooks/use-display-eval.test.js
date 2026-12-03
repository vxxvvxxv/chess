// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createEvalCache,
  reachedDepth,
  scoreToWhiteEval,
} from "@/lib/display-eval";

import useDisplayEval from "./use-display-eval";

const REAL = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
const PREVIEW_W =
  "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2";
const PREVIEW_B =
  "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2";

describe("scoreToWhiteEval", () => {
  it("converts side-to-move scores to White's perspective", () => {
    expect(scoreToWhiteEval({ scoreCp: 40 }, PREVIEW_W)).toEqual({
      cp: 40,
      mate: null,
    });
    expect(scoreToWhiteEval({ scoreCp: 40 }, PREVIEW_B)).toEqual({
      cp: -40,
      mate: null,
    });
    expect(scoreToWhiteEval({ isMate: true, mateIn: 3 }, PREVIEW_B)).toEqual({
      cp: null,
      mate: -3,
    });
    expect(scoreToWhiteEval(null, PREVIEW_W)).toBeNull();
  });

  it("only treats full-depth searches as final", () => {
    expect(reachedDepth({ lines: [{ depth: 14 }] }, 14)).toBe(true);
    expect(reachedDepth({ lines: [{ depth: 6 }] }, 14)).toBe(false);
    expect(reachedDepth({}, 14)).toBe(false);
  });

  it("evicts the oldest entries beyond the limit", () => {
    const cache = createEvalCache(2);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("c", 3);
    expect(cache.has("a")).toBe(false);
    expect(cache.get("c")).toBe(3);
    expect(cache.size).toBe(2);
  });
});

describe("useDisplayEval", () => {
  let analyze;
  let cache;
  const realEval = { cp: 30, mate: null };

  beforeEach(() => {
    vi.useFakeTimers();
    cache = createEvalCache();
    analyze = vi.fn(async (fen) => ({
      scoreCp: fen === PREVIEW_W ? 55 : 20,
      lines: [{ depth: 14 }],
    }));
  });
  afterEach(() => vi.useRealTimers());

  const render = (props) =>
    renderHook((p) => useDisplayEval(p), {
      initialProps: {
        displayFen: REAL,
        realFen: REAL,
        realEval,
        canAnalyze: true,
        getEngine: () => ({ analyze }),
        cache,
        ...props,
      },
    });

  it("shows the real eval while the board shows the real game", () => {
    const { result } = render();
    expect(result.current).toBe(realEval);
    expect(analyze).not.toHaveBeenCalled();
  });

  it("evaluates a previewed position, then serves it from the cache", async () => {
    const { result, rerender } = render({ displayFen: PREVIEW_W });
    expect(result.current).toBeNull(); // "—" until known, never the real eval
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(analyze).toHaveBeenCalledWith(PREVIEW_W, 14, 1);
    expect(result.current).toEqual({ cp: 55, mate: null });

    // Back to the game and to the same preview again: no new search.
    rerender({
      displayFen: REAL,
      realFen: REAL,
      realEval,
      canAnalyze: true,
      getEngine: () => ({ analyze }),
      cache,
    });
    expect(result.current).toBe(realEval);
    rerender({
      displayFen: PREVIEW_W,
      realFen: REAL,
      realEval,
      canAnalyze: true,
      getEngine: () => ({ analyze }),
      cache,
    });
    expect(result.current).toEqual({ cp: 55, mate: null });
    expect(analyze).toHaveBeenCalledTimes(1);
  });

  it("waits while the engine is busy (opponent thinking)", async () => {
    const { rerender } = render({ displayFen: PREVIEW_B, canAnalyze: false });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(analyze).not.toHaveBeenCalled();
    rerender({
      displayFen: PREVIEW_B,
      realFen: REAL,
      realEval,
      canAnalyze: true,
      getEngine: () => ({ analyze }),
      cache,
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(analyze).toHaveBeenCalledTimes(1);
  });

  it("does not cache a preempted shallow search", async () => {
    analyze = vi.fn(async () => ({ scoreCp: 10, lines: [{ depth: 5 }] }));
    const { result } = render({ displayFen: PREVIEW_B });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(result.current).toBeNull();
    expect(cache.has(PREVIEW_B)).toBe(false);
  });

  it("debounces fast stepping: only the last position is searched", async () => {
    const { rerender } = render({ displayFen: PREVIEW_W });
    rerender({
      displayFen: PREVIEW_B,
      realFen: REAL,
      realEval,
      canAnalyze: true,
      getEngine: () => ({ analyze }),
      cache,
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(analyze).toHaveBeenCalledTimes(1);
    expect(analyze).toHaveBeenCalledWith(PREVIEW_B, 14, 1);
  });
});
