import { describe, expect, it } from "vitest";

import {
  buildFallbackWalkthrough,
  createValidatedBoardSession,
  extractPositionFacts,
  extractWhatIfMove,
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
      "А если бы я пошёл конём на g5? Что было бы тогда?",
      "Что будет если сыграть d4?",
      "What should I do next?",
      "What if I play Ng5?",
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

  it("extracts hypothetical moves from Russian and English what-if questions", () => {
    // Position after 1. e4 c6 2. Nf3 d5 3. c3 dxe4 (White to move 4.)
    const caroKannFen =
      "rnbqkbnr/pp2pppp/2p5/8/4p3/2P2N2/PP1P1PPP/RNBQKB1R w KQkq - 0 4";

    const ng5 = extractWhatIfMove(
      "А если бы я пошёл конём на g5? Что было бы тогда?",
      caroKannFen,
    );
    expect(ng5).toMatchObject({ san: "Ng5", uci: "f3g5", from: "f3", to: "g5" });

    const qa4 = extractWhatIfMove("What if I play Qa4?", caroKannFen);
    expect(qa4).toMatchObject({ san: "Qa4", uci: "d1a4" });

    const nonWhatIf = extractWhatIfMove("Конь на g5 стоит активно", caroKannFen);
    expect(nonWhatIf).toBeNull();
  });

  it("validates AI board tool calls and rejects illegal moves like Qb7", () => {
    const caroKannFen =
      "rnbqkbnr/pp2pppp/2p5/8/4p3/2P2N2/PP1P1PPP/RNBQKB1R w KQkq - 0 4";
    const session = createValidatedBoardSession(caroKannFen);

    const m1 = session.applyMakeMove("Ng5");
    expect(m1.ok).toBe(true);
    expect(m1.san).toBe("Ng5");
    expect(m1.fenBefore).toBe(caroKannFen);

    const m2 = session.applyMakeMove("Nf6");
    expect(m2.ok).toBe(true);

    // Illegal hallucinated move Qb7 must be rejected without corrupting state
    const bad = session.applyMakeMove("Qb7");
    expect(bad.ok).toBe(false);
    expect(bad.error).toContain("Illegal move");
    expect(session.getFen()).toBe(m2.fenAfter);
  });
});
