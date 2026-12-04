// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import useAutoAnalysis from "./use-auto-analysis";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const AFTER_E4_E5_FEN =
  "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2";

const resultFor = (fen) =>
  fen === START_FEN
    ? { lines: [{ pv: ["e2e4", "e7e5"], scoreCp: 30 }], scoreCp: 30 }
    : { lines: [{ pv: ["g1f3", "b8c6"], scoreCp: 25 }], scoreCp: 25 };

describe("useAutoAnalysis", () => {
  let analyze;
  let setBestMoveArrows;
  let gameRef;

  beforeEach(() => {
    vi.useFakeTimers();
    analyze = vi.fn(async (fen) => resultFor(fen));
    setBestMoveArrows = vi.fn();
    gameRef = { current: { fen: () => START_FEN } };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const render = (props) =>
    renderHook((p) => useAutoAnalysis(p), {
      initialProps: {
        enabled: true,
        fen: START_FEN,
        canAnalyze: true,
        gameRef,
        setBestMoveArrows,
        getEngine: () => ({ analyze }),
        ...props,
      },
    });

  it("analyses the position and draws arrows when enabled", async () => {
    const { result } = render();
    expect(result.current.status).toBe("running");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    expect(analyze).toHaveBeenCalledWith(START_FEN, 15, 3);
    expect(result.current.status).toBe("ready");
    expect(result.current.analysis.fen).toBe(START_FEN);
    expect(setBestMoveArrows).toHaveBeenLastCalledWith([
      expect.objectContaining({ startSquare: "e2", endSquare: "e4" }),
      expect.objectContaining({ startSquare: "e7", endSquare: "e5" }),
    ]);
  });

  it("re-analyses after every move", async () => {
    const { result, rerender } = render();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    gameRef.current = { fen: () => AFTER_E4_E5_FEN };
    rerender({
      enabled: true,
      fen: AFTER_E4_E5_FEN,
      canAnalyze: true,
      gameRef,
      setBestMoveArrows,
      getEngine: () => ({ analyze }),
    });
    expect(result.current.status).toBe("running");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    expect(analyze).toHaveBeenLastCalledWith(AFTER_E4_E5_FEN, 15, 3);
    expect(result.current.analysis.fen).toBe(AFTER_E4_E5_FEN);
    expect(setBestMoveArrows).toHaveBeenLastCalledWith([
      expect.objectContaining({ startSquare: "g1", endSquare: "f3" }),
      expect.objectContaining({ startSquare: "b8", endSquare: "c6" }),
    ]);
  });

  it("drops a result for a position that is no longer on the board", async () => {
    render();
    gameRef.current = { fen: () => AFTER_E4_E5_FEN }; // a move happened meanwhile
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(setBestMoveArrows).not.toHaveBeenCalled();
  });

  it("waits (no engine call) while it is the opponent's turn, and is off when disabled", async () => {
    const waiting = render({ canAnalyze: false });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(waiting.result.current.status).toBe("waiting");
    expect(analyze).not.toHaveBeenCalled();

    const off = render({ enabled: false });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(off.result.current.status).toBe("off");
    expect(off.result.current.analysis).toBeNull();
    expect(analyze).not.toHaveBeenCalled();
  });
});
