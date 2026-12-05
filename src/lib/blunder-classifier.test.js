import { describe, expect, it } from "vitest";

import {
  BLUNDER_THEMES,
  classifyBlunder,
  detectGamePhase,
  GAME_PHASES,
} from "./blunder-classifier.js";

describe("blunder-classifier", () => {
  it("detects opening, middlegame, and endgame phases accurately", () => {
    expect(
      detectGamePhase(
        "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
        1,
      ),
    ).toBe(GAME_PHASES.OPENING);

    expect(
      detectGamePhase(
        "r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P4/2NBPN2/PPP2PPP/R1BQ1RK1 w - - 4 15",
        15,
      ),
    ).toBe(GAME_PHASES.MIDDLEGAME);

    expect(detectGamePhase("8/5pk1/6p1/8/3R4/6P1/5P1K/4r3 w - - 0 40", 40)).toBe(
      GAME_PHASES.ENDGAME,
    );
  });

  it("classifies allowed mate and missed mate", () => {
    const allowed = classifyBlunder({
      preFen: "rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR w KQkq - 0 2",
      san: "h3",
      bestSan: "Nh3",
      side: "w",
      moveNum: 2,
      cpLost: 1000,
      isMateBefore: false,
      isMateAfter: true,
      mateInAfter: 1,
      punishmentLine: ["Qh4#"],
    });
    expect(allowed.primaryTheme).toBe(BLUNDER_THEMES.ALLOWED_MATE);
    expect(allowed.shortReasonRu).toContain("мат");

    const missed = classifyBlunder({
      preFen: "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 30",
      san: "Kf1",
      bestSan: "Re8#",
      side: "w",
      moveNum: 30,
      cpLost: 1000,
      isMateBefore: true,
      mateInBefore: 1,
      isMateAfter: false,
    });
    expect(missed.primaryTheme).toBe(BLUNDER_THEMES.MISSED_MATE);
  });

  it("classifies hanging piece blunders deterministically", () => {
    // White Queen moves to h5 undefended where Black's Knight on f6 takes it
    const res = classifyBlunder({
      preFen: "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/3P4/PPP2PPP/RNBQK1NR w KQkq - 0 4",
      san: "Qh5",
      bestSan: "Nf3",
      side: "w",
      moveNum: 4,
      cpLost: 850,
      punishmentLine: ["Nxh5"],
    });
    expect(res.primaryTheme).toBe(BLUNDER_THEMES.HANGING_PIECE);
    expect(res.shortReasonRu).toContain("h5");
  });

  it("classifies fork allowed in punishment line", () => {
    // Black can play Nxc2+ forking King on e1 and Rook on a1
    const res = classifyBlunder({
      preFen: "r1bqkbnr/pppp1ppp/8/4p3/1n2P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 4",
      san: "a3",
      bestSan: "Na3",
      side: "w",
      moveNum: 4,
      cpLost: 450,
      punishmentLine: ["Nxc2+"],
    });
    expect(res.primaryTheme).toBe(BLUNDER_THEMES.FORK_ALLOWED);
  });

  it("classifies endgame blunders when in endgame", () => {
    const res = classifyBlunder({
      preFen: "8/5pk1/6p1/8/8/6P1/5P1K/8 w - - 0 42",
      san: "Kg1",
      bestSan: "Kg2",
      side: "w",
      moveNum: 42,
      cpLost: 180,
      punishmentLine: ["Kf6"],
    });
    expect(res.phase).toBe(GAME_PHASES.ENDGAME);
    expect(res.primaryTheme).toBe(BLUNDER_THEMES.ENDGAME_BLUNDER);
  });
});
