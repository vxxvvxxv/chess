import { describe, expect, it, vi } from "vitest";

import { buildMoveCues, setMovePreviewHandler } from "./tts-move-cues";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

describe("buildMoveCues", () => {
  it("creates one cue per linked move that previews the line up to it", () => {
    const onPreviewVariation = vi.fn();
    const text = "Лучше всего **1. e4**, затем e5 и Nf3.";
    const cues = buildMoveCues({
      text,
      fens: [START],
      linkKey: "ai-1",
      onPreviewVariation,
    });

    expect(cues.map((cue) => text.slice(cue.offset, cue.offset + 3))).toEqual([
      "e4*",
      "e5 ",
      "Nf3",
    ]);
    cues[2].run();
    expect(onPreviewVariation).toHaveBeenCalledWith({
      cardKey: "ai-1#speech-0",
      kind: "ai",
      startFen: START,
      moves: ["e4", "e5", "Nf3"],
      step: 3,
    });
  });

  it("uses the registered board handler and returns no cues without one or without positions", () => {
    const handler = vi.fn();
    const unregister = setMovePreviewHandler(handler);
    buildMoveCues({ text: "1. e4", fens: [START], linkKey: "m" })[0].run();
    expect(handler).toHaveBeenCalledTimes(1);
    unregister();

    expect(
      buildMoveCues({ text: "1. e4", fens: [START], linkKey: "m" }),
    ).toEqual([]);
    expect(
      buildMoveCues({
        text: "1. e4",
        fens: [],
        linkKey: "m",
        onPreviewVariation: handler,
      }),
    ).toEqual([]);
  });
});
