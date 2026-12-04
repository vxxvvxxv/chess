import {
  playTtsSegment,
  prefetchTtsSegment,
  registerExternalStopHandler,
  stopSpeaking,
} from "@/lib/tts";

/**
 * Step-synchronized voice walkthrough player.
 *
 * Plays an ordered array of steps (`{ id, text, ... }`) one audio segment per
 * step on any configured TTS engine (Piper, Edge, Browser):
 *  - immediately calls `onStepChange(index, step)` as each step begins;
 *  - prefetches step `i + 1` in the background while step `i` is playing;
 *  - supports pause / resume / stop / jumpTo(index) with instant cancellation.
 */
export const createWalkthroughPlayer = ({
  playSegmentImpl = playTtsSegment,
  prefetchSegmentImpl = prefetchTtsSegment,
  stopSpeakingImpl = stopSpeaking,
  registerStopHandlerImpl = registerExternalStopHandler,
  interStepPauseMs = 250,
} = {}) => {
  let state = {
    status: "idle", // "idle" | "loading" | "playing" | "paused"
    walkthroughId: null,
    currentIndex: -1,
    total: 0,
  };
  let activeSteps = [];
  let activeOnStepChange = null;
  let runSeq = 0;
  let prefetchAbort = null;
  let pauseTimer = null;
  const listeners = new Set();

  const emit = () => {
    const snap = { ...state };
    for (const listener of listeners) listener(snap);
  };

  const setState = (patch) => {
    state = { ...state, ...patch };
    emit();
  };

  const cancelPrefetch = () => {
    if (prefetchAbort) {
      prefetchAbort.abort();
      prefetchAbort = null;
    }
  };

  const clearPauseTimer = () => {
    if (pauseTimer) {
      clearTimeout(pauseTimer);
      pauseTimer = null;
    }
  };

  const waitGap = (seq) =>
    new Promise((resolve) => {
      if (interStepPauseMs <= 0 || seq !== runSeq) {
        resolve();
        return;
      }
      pauseTimer = setTimeout(() => {
        pauseTimer = null;
        resolve();
      }, interStepPauseMs);
    });

  const stopInternal = ({ resetPosition = true, silenceTts = true } = {}) => {
    runSeq += 1;
    cancelPrefetch();
    clearPauseTimer();
    if (silenceTts) {
      stopSpeakingImpl({ notifyExternal: false });
    }
    if (resetPosition) {
      activeSteps = [];
      activeOnStepChange = null;
      setState({
        status: "idle",
        walkthroughId: null,
        currentIndex: -1,
        total: 0,
      });
    }
  };

  const unregisterStop = registerStopHandlerImpl(() => {
    if (state.status !== "idle") {
      stopInternal({ resetPosition: true, silenceTts: false });
    }
  });

  const runFrom = async (startIndex, seq) => {
    let nextPrefetchPromise = null;
    let nextPrefetchIndex = -1;

    const startPrefetch = (index) => {
      cancelPrefetch();
      const target = activeSteps[index];
      if (!target?.text) {
        nextPrefetchPromise = null;
        nextPrefetchIndex = -1;
        return;
      }
      const controller = new AbortController();
      prefetchAbort = controller;
      nextPrefetchIndex = index;
      nextPrefetchPromise = Promise.resolve()
        .then(() =>
          prefetchSegmentImpl(target.text, { signal: controller.signal }),
        )
        .catch(() => null);
    };

    for (let index = startIndex; index < activeSteps.length; index += 1) {
      if (seq !== runSeq) return false;
      const step = activeSteps[index];

      setState({
        status: "loading",
        currentIndex: index,
        total: activeSteps.length,
      });
      try {
        activeOnStepChange?.(index, step);
      } catch (error) {
        console.warn("[walkthrough] onStepChange failed", error);
      }

      let prefetched = null;
      if (nextPrefetchPromise && nextPrefetchIndex === index) {
        prefetched = await nextPrefetchPromise;
      }
      nextPrefetchPromise = null;
      nextPrefetchIndex = -1;
      if (seq !== runSeq) return false;

      // Kick off prefetch of step i + 1 in the background while step i plays.
      if (index + 1 < activeSteps.length) {
        startPrefetch(index + 1);
      } else {
        cancelPrefetch();
      }

      const result = await playSegmentImpl(step.text || "", {
        id: `${state.walkthroughId || "walkthrough"}-step-${index}`,
        prefetched,
        onStart: () => {
          if (seq === runSeq) {
            setState({ status: "playing", currentIndex: index });
          }
        },
      });

      if (seq !== runSeq) return false;
      if (result?.status !== "played") {
        stopInternal({ resetPosition: true, silenceTts: false });
        return false;
      }

      if (index + 1 < activeSteps.length) {
        await waitGap(seq);
      }
    }

    if (seq === runSeq) {
      cancelPrefetch();
      setState({ status: "idle" });
      return true;
    }
    return false;
  };

  const play = (
    steps,
    { walkthroughId = "walkthrough", startIndex = 0, onStepChange = null } = {},
  ) => {
    const list = Array.isArray(steps) ? steps : [];
    if (list.length === 0) return Promise.resolve(false);
    const clampedStart = Math.max(0, Math.min(list.length - 1, startIndex));

    stopInternal({ resetPosition: false, silenceTts: true });
    activeSteps = list;
    activeOnStepChange = onStepChange;
    const seq = runSeq;
    setState({
      status: "loading",
      walkthroughId,
      currentIndex: clampedStart,
      total: list.length,
    });
    return runFrom(clampedStart, seq);
  };

  const pause = () => {
    if (state.status !== "playing" && state.status !== "loading") return;
    stopInternal({ resetPosition: false, silenceTts: true });
    setState({ status: "paused" });
  };

  const resume = () => {
    if (state.status !== "paused" || activeSteps.length === 0) {
      return Promise.resolve(false);
    }
    const startIndex = Math.max(
      0,
      Math.min(activeSteps.length - 1, state.currentIndex),
    );
    runSeq += 1;
    const seq = runSeq;
    setState({ status: "loading", currentIndex: startIndex });
    return runFrom(startIndex, seq);
  };

  const jumpTo = (index) => {
    if (activeSteps.length === 0) return Promise.resolve(false);
    const clamped = Math.max(0, Math.min(activeSteps.length - 1, index));
    const wasActive =
      state.status === "playing" || state.status === "loading";

    stopInternal({ resetPosition: false, silenceTts: true });
    setState({
      status: wasActive ? "loading" : state.status,
      currentIndex: clamped,
    });
    try {
      activeOnStepChange?.(clamped, activeSteps[clamped]);
    } catch {
      // ignore
    }
    if (!wasActive) return Promise.resolve(true);

    const seq = runSeq;
    return runFrom(clamped, seq);
  };

  const stop = () => stopInternal({ resetPosition: true, silenceTts: true });

  const subscribe = (listener) => {
    listeners.add(listener);
    listener({ ...state });
    return () => listeners.delete(listener);
  };

  const getState = () => ({ ...state });

  const destroy = () => {
    stop();
    unregisterStop();
    listeners.clear();
  };

  return {
    play,
    pause,
    resume,
    jumpTo,
    stop,
    subscribe,
    getState,
    destroy,
  };
};

// Shared singleton instance used by WalkthroughCard components so only one
// walkthrough plays at a time.
export const walkthroughPlayer = createWalkthroughPlayer();
