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
