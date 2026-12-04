import { describe, expect, it } from "vitest";

import { buildSpeechSegments, normalizeChessTextForSpeech } from "./tts";

describe("normalizeChessTextForSpeech (Russian)", () => {
  it("expands standard SAN moves and captures into Russian speech", () => {
    const result = normalizeChessTextForSpeech(
      "Лучший ход **Nf3**, а затем Bxe5+ или O-O.",
      "ru",
    );
    expect(result).toContain("конь эф 3");
    expect(result).toContain("слон бьёт е 5 шах");
    expect(result).toContain("короткая рокировка");
    expect(result).not.toContain("**");
  });

  it("expands queenside castling, pawn captures, promotions, and mate", () => {
    const result = normalizeChessTextForSpeech(
      "После O-O-O следует exd5 и e8=Q#.",
      "ru",
    );
    expect(result).toContain("длинная рокировка");
    expect(result).toContain("е бьёт дэ 5");
    expect(result).toContain("е 8 с превращением в ферзя мат");
  });

  it("strips FEN strings and markdown formatting", () => {
    const result = normalizeChessTextForSpeech(
      "# Разбор\n**FEN:** `rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1`\nСыграйте `e4`.",
      "ru",
    );
    expect(result).not.toContain("rnbqkbnr");
    expect(result).not.toContain("FEN");
    expect(result).toContain("е 4");
  });
});

describe("normalizeChessTextForSpeech (Russian prosody fixes)", () => {
  it("separates consecutive moves with commas, also before move numbers", () => {
    const result = normalizeChessTextForSpeech("1. e4 e5 2. Nf3 Nc6", "ru");
    expect(result).toBe("1. е 4, е 5, 2. конь эф 3, конь цэ 6");
  });

  it("does not duplicate the word 'оценка' and uses a decimal comma", () => {
    const result = normalizeChessTextForSpeech("Оценка [+2.35], M3.", "ru");
    expect(result).toBe("Оценка плюс 2,35, мат в 3.");
    expect(normalizeChessTextForSpeech("Позиция [-0.4].", "ru")).toBe(
      "Позиция оценка минус 0,4.",
    );
  });

  it("reads square ranges with a pause and stresses the lone file 'а'", () => {
    const result = normalizeChessTextForSpeech(
      "диагональ a1-h8, пешка a6",
      "ru",
    );
    expect(result).toBe("диагональ а́ 1 — аш 8, пешка а́ 6");
  });
});

describe("normalizeChessTextForSpeech (outline numbers)", () => {
  it("does not read outline numbers and rules, but keeps move numbers", () => {
    const result = normalizeChessTextForSpeech(
      "### 1. Почему ход плохой\nТекст.\n\n---\n\n2) План\n\n1. e4 e5 2. Nf3",
      "ru",
    );
    expect(result).toBe(
      "Почему ход плохой. Текст. План. 1. е 4, е 5, 2. конь эф 3",
    );
  });
});

describe("buildSpeechSegments", () => {
  const cuesFor = (text, moves) =>
    moves.map((move) => ({ offset: text.indexOf(move), run: () => move }));

  it("puts a cue at the start of a bullet line and inside a sentence by fraction", () => {
    const text =
      "### 1. Почему ход плохой\n\nПосле **Nxd5** чёрные отвечают `Qxd5` — конь съеден.\n\n- Bf3 — белые пытаются спасти";
    const segments = buildSpeechSegments(
      text,
      cuesFor(text, ["Nxd5", "Qxd5", "Bf3"]),
      "ru",
    );

    expect(segments.map((segment) => segment.text)).toEqual([
      "Почему ход плохой",
      "После конь бьёт дэ 5 чёрные отвечают ферзь бьёт дэ 5 — конь съеден.",
      "слон эф 3 — белые пытаются спасти",
    ]);
    const [nxd5, qxd5] = segments[1].cues;
    expect(nxd5.run()).toBe("Nxd5");
    expect(nxd5.fraction).toBeGreaterThan(0);
    expect(nxd5.fraction).toBeLessThan(qxd5.fraction);
    expect(segments[2].cues[0].fraction).toBe(0);
  });

  it("speaks sentence by sentence with longer pauses after lines and paragraphs", () => {
    const segments = buildSpeechSegments(
      "## План\nРазвить слона. Сделать рокировку.\n\nПотом атака.",
      [],
      "ru",
    );
    expect(segments.map(({ text, pause }) => [text, pause])).toEqual([
      ["План", 0.55],
      ["Развить слона.", 0.35],
      ["Сделать рокировку.", 0.9],
      ["Потом атака.", 0],
    ]);
  });
});

describe("normalizeChessTextForSpeech (board markers)", () => {
  it("does not read hidden board markers", () => {
    expect(
      normalizeChessTextForSpeech("Слон давит на f7 {{arrow:c4-f7}}.", "ru"),
    ).toBe("Слон давит на эф 7.");
  });
});
