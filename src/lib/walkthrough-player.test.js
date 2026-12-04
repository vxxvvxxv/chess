import { describe, expect, it, vi } from "vitest";

import { createWalkthroughPlayer } from "@/lib/walkthrough-player";

const STEPS = [
  { id: "s0", text: "Ход 1: конь идёт на g5." },
  { id: "s1", text: "Ход 2: чёрные отвечают d5." },
  { id: "s2", text: "Ход 3: белые забирают пешку." },
];

describe("walkthrough-player", () => {
  it("plays steps sequentially, updates board on each step, and prefetches next step", async () => {
    const seenSteps = [];
    const prefetchedTexts = [];
    const receivedPrefetch = [];

    const player = createWalkthroughPlayer({
      interStepPauseMs: 0,
      registerStopHandlerImpl: () => () => {},
      stopSpeakingImpl: vi.fn(),
      prefetchSegmentImpl: vi.fn(async (text) => {
        prefetchedTexts.push(text);
        return { engine: "edge", voice: "ru-RU-DmitryNeural", url: `/url/${text}` };
      }),
      playSegmentImpl: vi.fn(async (text, { prefetched, onStart }) => {
        receivedPrefetch.push(prefetched?.url ?? null);
        onStart?.();
        return { status: "played", engine: "edge" };
      }),
    });

    const completed = await player.play(STEPS, {
      walkthroughId: "w1",
      onStepChange: (index, step) => seenSteps.push([index, step.id]),
    });

    expect(completed).toBe(true);
    expect(seenSteps).toEqual([
      [0, "s0"],
      [1, "s1"],
      [2, "s2"],
    ]);
    // Step 0 has no prefetch, steps 1 and 2 received prefetched URLs!
    expect(prefetchedTexts).toEqual([STEPS[1].text, STEPS[2].text]);
    expect(receivedPrefetch).toEqual([
      null,
      `/url/${STEPS[1].text}`,
      `/url/${STEPS[2].text}`,
    ]);
    expect(player.getState().status).toBe("idle");
  });

  it("supports pause and resume from the paused step without restarting at 0", async () => {
    let resolveStep0;
    const playMock = vi
      .fn()
      .mockImplementationOnce(
        async (_text, { onStart }) =>
          new Promise((resolve) => {
            onStart?.();
            resolveStep0 = resolve;
          }),
      )
      .mockImplementation(async (_text, { onStart }) => {
        onStart?.();
        return { status: "played" };
      });

    const visited = [];
    const player = createWalkthroughPlayer({
      interStepPauseMs: 0,
      registerStopHandlerImpl: () => () => {},
      stopSpeakingImpl: vi.fn(),
      prefetchSegmentImpl: vi.fn(async () => null),
      playSegmentImpl: playMock,
    });

    const firstRun = player.play(STEPS, {
      walkthroughId: "w2",
      startIndex: 1,
      onStepChange: (index) => visited.push(index),
    });
    await vi.waitFor(() => expect(player.getState().status).toBe("playing"));

    player.pause();
    resolveStep0({ status: "aborted" });
    await firstRun;

    expect(player.getState()).toMatchObject({
      status: "paused",
      currentIndex: 1,
    });

    await player.resume();
    expect(visited).toEqual([1, 1, 2]);
    expect(player.getState().status).toBe("idle");
  });

  it("jumpTo while playing aborts current audio and prefetch, then continues from target step", async () => {
    let prefetchSignal;
    let resolveFirst;
    const visited = [];
    const playMock = vi
      .fn()
      .mockImplementationOnce(
        async (_text, { onStart }) =>
          new Promise((resolve) => {
            onStart?.();
            resolveFirst = resolve;
          }),
      )
      .mockImplementation(async (_text, { onStart }) => {
        onStart?.();
        return { status: "played" };
      });

    const player = createWalkthroughPlayer({
      interStepPauseMs: 0,
      registerStopHandlerImpl: () => () => {},
      stopSpeakingImpl: vi.fn(),
      prefetchSegmentImpl: vi.fn(async (_text, { signal }) => {
        prefetchSignal = signal;
        return null;
      }),
      playSegmentImpl: playMock,
    });

    const run1 = player.play(STEPS, {
      walkthroughId: "w3",
      onStepChange: (index) => visited.push(index),
    });
    await vi.waitFor(() => expect(player.getState().status).toBe("playing"));

    const jumpRun = player.jumpTo(2);
    expect(prefetchSignal?.aborted).toBe(true);
    resolveFirst({ status: "aborted" });
    await run1;
    await jumpRun;

    expect(visited).toEqual([0, 2, 2]);
    expect(player.getState().status).toBe("idle");
  });

  it("stops cleanly when global stopSpeaking triggers its registered stop handler", async () => {
    let registeredStop = null;
    let resolvePlay;
    const player = createWalkthroughPlayer({
      interStepPauseMs: 0,
      registerStopHandlerImpl: (fn) => {
        registeredStop = fn;
        return () => {};
      },
      stopSpeakingImpl: vi.fn(),
      prefetchSegmentImpl: vi.fn(async () => null),
      playSegmentImpl: vi.fn(
        async (_text, { onStart }) =>
          new Promise((resolve) => {
            onStart?.();
            resolvePlay = resolve;
          }),
      ),
    });

    const run = player.play(STEPS, { walkthroughId: "w4" });
    await vi.waitFor(() => expect(player.getState().status).toBe("playing"));

    registeredStop();
    resolvePlay({ status: "aborted" });
    await run;

    expect(player.getState()).toMatchObject({
      status: "idle",
      currentIndex: -1,
    });
  });
});
