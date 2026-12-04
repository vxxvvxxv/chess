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
    expect(onPreviewVariation).toHaveBeenCalledWith(
      expect.objectContaining({
        cardKey: "ai-1#speech-0",
        kind: "ai",
        startFen: START,
        moves: ["e4", "e5", "Nf3"],
        step: 3,
        overlayStep: 3,
        overlayArrows: expect.arrayContaining([
          expect.objectContaining({ startSquare: "f3", endSquare: "e5" }),
        ]),
        overlaySquares: expect.arrayContaining(["e5"]),
      }),
    );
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

describe("buildMoveCues: board overlays", () => {
  const ITALIAN =
    "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3";

  it("turns AI markers into overlays on the position reached so far", () => {
    const onPreviewVariation = vi.fn();
    const text =
      "После 3...Nf6 слон давит на f7 {{arrow:c4-f7}}. Важны поля d5 и e4 {{mark:d5,e4}}.";
    const cues = buildMoveCues({
      text,
      fens: [ITALIAN],
      linkKey: "ai-2",
      onPreviewVariation,
    });
    for (const cue of cues) cue.run();

    const calls = onPreviewVariation.mock.calls.map(([call]) => call);
    expect(calls).toHaveLength(3);
    expect(calls[0]).toMatchObject({ moves: ["Nf6"], step: 1 });
    expect(calls[1]).toMatchObject({
      cardKey: "ai-2#speech-overlay",
      moves: ["Nf6"],
      step: 1,
      overlayArrows: [
        expect.objectContaining({ startSquare: "c4", endSquare: "f7" }),
      ],
      overlaySquares: [],
    });
    expect(calls[2]).toMatchObject({ overlaySquares: ["d5", "e4"] });
    // Squares inside markers are not guessed as extra cues.
    expect(cues).toHaveLength(3);
  });

  it("without markers: outlines named squares and guesses a unique attacker arrow", () => {
    const onPreviewVariation = vi.fn();
    const text = "Слон давит на f7. Пешка e5 и поле d4 важны.";
    const cues = buildMoveCues({
      text,
      fens: [ITALIAN],
      linkKey: "ai-3",
      onPreviewVariation,
    });
    for (const cue of cues) cue.run();

    const calls = onPreviewVariation.mock.calls.map(([call]) => call);
    expect(calls[0]).toMatchObject({
      startFen: ITALIAN,
      moves: [],
      step: 0,
      overlayArrows: [
        expect.objectContaining({ startSquare: "c4", endSquare: "f7" }),
      ],
    });
    // Squares accumulate within a sentence and reset on the next one.
    expect(calls.slice(1).map((call) => call.overlaySquares)).toEqual([
      ["e5"],
      ["e5", "d4"],
    ]);
  });
});

describe("buildMoveCues: square mentions vs moves", () => {
  it("does not jump back to a bare pawn 'move' that is really a square mention", () => {
    const onPreviewVariation = vi.fn();
    const text =
      "После 1.e4 e5 2.Nf3 Nc6 3.Bc4 слон давит на f7 {{arrow:c4-f7}}. Важны поля d5 и e4 {{mark:d5,e4}}.";
    const cues = buildMoveCues({
      text,
      fens: [START],
      linkKey: "ai-4",
      onPreviewVariation,
    });
    for (const cue of cues) cue.run();
    const last = onPreviewVariation.mock.calls.at(-1)[0];
    expect(last).toMatchObject({
      moves: ["e4", "e5", "Nf3", "Nc6", "Bc4"],
      step: 5,
      overlaySquares: ["d5", "e4"],
    });
    expect(onPreviewVariation.mock.calls.map(([call]) => call.step)).toEqual([
      1, 2, 3, 4, 5, 5, 5,
    ]);
  });
});

describe("buildMoveCues: {{line}} markers", () => {
  it("plays a coach line move by move with growing delays", () => {
    const onPreviewVariation = vi.fn();
    const text = "Смотри: {{line:1. e4 e5 2. Nf3}} белые занимают центр.";
    const cues = buildMoveCues({
      text,
      fens: [START],
      linkKey: "ai-9",
      onPreviewVariation,
    });
    const lineCues = cues.filter((cue) => cue.delay !== undefined);
    expect(lineCues.map((cue) => cue.delay)).toEqual([0, 1.1, 2.2]);
    for (const cue of lineCues) cue.run();
    expect(onPreviewVariation.mock.calls.map(([call]) => call.step)).toEqual([
      1, 2, 3,
    ]);
    expect(onPreviewVariation.mock.calls[0][0]).toMatchObject({
      cardKey: "ai-9#ai-line-0",
      moves: ["e4", "e5", "Nf3"],
    });
  });
});
