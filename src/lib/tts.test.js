import { describe, expect, it } from "vitest";

import { normalizeChessTextForSpeech } from "./tts";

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
