import { describe, expect, it } from "vitest";

import {
  buildFallbackWalkthrough,
  extractPositionFacts,
  formatLineEval,
  normalizeWalkthroughPayload,
  shouldRouteToWalkthrough,
} from "@/lib/coach-grounding";

// Italian Game after 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6 (White to move, Ng5 attacks f7)
const ITALIAN_FEN =
  "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4";

// Knight fork setup: White knight can play Nc7+ forking King on e8 and Rook on a8
const FORK_FEN = "r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1";

// Pin setup: after d6 is played (d7 vacated), White Bb5 pins Nc6 to Ke8
const PIN_FEN = "r1bqkbnr/ppp2ppp/2np4/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R w KQkq - 0 4";

describe("coach-grounding", () => {
  it("extracts grounded lines, white-perspective evals, and tactical facts", () => {
    const facts = extractPositionFacts(ITALIAN_FEN, [
      { pv: ["f3g5", "d7d5", "e4d5"], scoreCp: 45, isMate: false, mateIn: null },
      { pv: ["d2d3", "f8c5"], scoreCp: 20, isMate: false, mateIn: null },
    ]);

    expect(facts.lines).toHaveLength(2);
    expect(facts.lines[0].moves).toEqual(["Ng5", "d5", "exd5"]);
    expect(facts.lines[0].evalLabel).toBe("+0.45");
    expect(facts.lines[0].plies[0].attacks.some((a) => a.square === "f7")).toBe(
      true,
    );
    expect(facts.promptText).toContain("lineId=0");
    expect(facts.promptText).toContain("Ng5");
    expect(facts.compactSummary).toContain("+0.45");
  });

  it("detects forks and pins deterministically regardless of side to move", () => {
    const forkFacts = extractPositionFacts(FORK_FEN, [
      { pv: ["d5c7", "e8d8", "c7a8"], scoreCp: 500, isMate: false, mateIn: null },
    ]);
    expect(forkFacts.lines[0].plies[0].isCheck).toBe(true);
    expect(forkFacts.lines[0].plies[0].forkTargets.map((t) => t.square).sort()).toEqual([
      "a8",
      "e8",
    ]);

    const pinFacts = extractPositionFacts(PIN_FEN, [
      { pv: ["f1b5", "a7a6"], scoreCp: 35, isMate: false, mateIn: null },
    ]);
    expect(pinFacts.lines[0].plies[0].pins).toHaveLength(1);
    expect(pinFacts.lines[0].plies[0].pins[0].pinnedSquare).toBe("c6");
    expect(pinFacts.lines[0].plies[0].pins[0].pinnedAgainstSquare).toBe("e8");
  });

  it("converts black-to-move scores to White perspective", () => {
    const blackFen =
      "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
    expect(formatLineEval({ scoreCp: 120, isMate: false }, blackFen)).toBe(
      "-1.20",
    );
    expect(
      formatLineEval({ scoreCp: null, isMate: true, mateIn: 2 }, blackFen),
    ).toBe("#-2");
  });

  it("validates structured walkthrough against Stockfish lineId and drops invalid squares/arrows", () => {
    const facts = extractPositionFacts(ITALIAN_FEN, [
      { pv: ["f3g5", "d7d5", "e4d5"], scoreCp: 45, isMate: false, mateIn: null },
    ]);

    const normalized = normalizeWalkthroughPayload(
      {
        summary: "Белые давят на пункт f7.",
        variants: [
          {
            title: "Атака на f7",
            tag: "best",
            lineId: 0,
            steps: [
              {
                ply: 1,
                say: "Ходим конём на g5 и атакуем f7.",
                focusSquares: ["f7", "z9", "F7"],
                extraArrows: [
                  ["c4", "f7"],
                  ["a1", "a1"],
                  ["bad", "e4"],
                ],
                showAttacks: true,
              },
              {
                ply: 99, // clamped to line length 3
                say: "После d5 забираем пешку.",
                focusSquares: ["d5"],
              },
            ],
          },
          {
            title: "Пользовательская ветка с ошибкой в хвосте",
            tag: "alternative",
            customMoves: ["d3", "Bc5", "ILLEGAL_MOVE", "Qh8"],
            steps: [{ ply: 2, say: "Спокойное развитие." }],
          },
        ],
      },
      { fen: ITALIAN_FEN, groundedLines: facts.lines, language: "ru" },
    );

    expect(normalized.isFallback).toBe(false);
    expect(normalized.variants).toHaveLength(2);
    expect(normalized.variants[0].moves).toEqual(["Ng5", "d5", "exd5"]);
    expect(normalized.variants[0].steps[0].focusSquares).toEqual(["f7"]);
    expect(normalized.variants[0].steps[0].extraArrows).toEqual([["c4", "f7"]]);
    expect(normalized.variants[0].steps[1].ply).toBe(3);

    // Illegal tail truncated cleanly, legal prefix preserved
    expect(normalized.variants[1].moves).toEqual(["d3", "Bc5"]);
    expect(normalized.variants[1].steps[0].ply).toBe(2);
  });

  it("falls back cleanly to Stockfish walkthrough when AI returns malformed JSON", () => {
    const facts = extractPositionFacts(ITALIAN_FEN, [
      { pv: ["f3g5", "d7d5"], scoreCp: 45, isMate: false, mateIn: null },
    ]);
    const fallback = normalizeWalkthroughPayload("not-valid-json{{{", {
      fen: ITALIAN_FEN,
      groundedLines: facts.lines,
      language: "ru",
    });

    expect(fallback.isFallback).toBe(true);
    expect(fallback.variants).toHaveLength(1);
    expect(fallback.variants[0].moves).toEqual(["Ng5", "d5"]);
    expect(fallback.variants[0].steps.length).toBeGreaterThan(0);

    const direct = buildFallbackWalkthrough(ITALIAN_FEN, facts.lines, "en");
    expect(direct.summary).toContain("Ng5");
  });

  it("routes position-help questions to walkthrough and keeps general/meta questions in plain chat", () => {
    for (const q of [
      "Что делать дальше?",
      "Помоги",
      "Куда лучше походить?",
      "Какие есть варианты?",
      "Подскажи ход",
      "Как защититься от этой угрозы?",
      "Разбери позицию",
      "What should I do next?",
      "Show me the best variations",
      "Help me here",
    ]) {
      expect(shouldRouteToWalkthrough(q), q).toBe(true);
    }

    for (const q of [
      "Что такое вилка?",
      "Как ходит конь?",
      "Сделай краткое резюме разговора",
      "Переверни доску",
      "What is en passant?",
      "Give me a summary of our chat",
    ]) {
      expect(shouldRouteToWalkthrough(q), q).toBe(false);
    }
  });
});
