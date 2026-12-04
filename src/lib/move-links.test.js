import { Chess } from "chess.js";
import ReactMarkdown from "react-markdown";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  findMoveTokens,
  formatNumberedLine,
  linkMovesByLine,
  linkMovesInText,
  parseMoveLinkHref,
  parseSquareLinkHref,
  remarkMoveLinks,
  resolveMoveTokens,
} from "./move-links";

const fenAfter = (sans, fen) => {
  const g = fen ? new Chess(fen) : new Chess();
  for (const san of sans) g.move(san);
  return g.fen();
};

// 1.d4 d5 2.Nf3 Nf6 3.e3 Bg4 4.Be2 Nbd7 — White to move; the player then plays 5.Ng5.
const PRE = fenAfter(["d4", "d5", "Nf3", "Nf6", "e3", "Bg4", "Be2", "Nbd7"]);
const POST = fenAfter(["Ng5"], PRE);

const REPLY = [
  "Хорошо, давай разберём твой ход **Ng5** — он не катастрофа, но есть нюанс.",
  "",
  "1. **Почему ход неточный.** Конь прыгает на g5, но там его легко прогоняют, и он уходит с f3. Слон на g4 сразу бьёт твоего слона e2.",
  "",
  "2. **Что отвечают чёрные.** Stockfish показывает такую линию:",
  "",
  "- **Bxe2** — чёрные сами меняют слона, забирая твоего слона e2",
  "- **Qxe2** — ты вынужден брать ферзём",
  "- **e6** — чёрные укрепляют центр",
  "- **O-O** — ты рокируешься",
].join("\n");

const linked = (text, fens) =>
  linkMovesInText(text, fens)
    .tokens.filter((t) => t.link)
    .map((t) => `${t.san}@${t.link.lineId}.${t.link.step}`);

describe("findMoveTokens", () => {
  it("finds SAN with checks, annotations, castling and promotions", () => {
    const sans = findMoveTokens(
      "Лучше 12...Nxc6! затем Qh5+ и O-O-O, потом e8=Q# или 0-0.",
    ).map((t) => t.san);
    expect(sans).toEqual(["Nxc6", "Qh5", "O-O-O", "e8=Q", "O-O"]);
  });

  it("ignores words that merely contain move-like letters", () => {
    expect(findMoveTokens("Berlin, Nimzo, Re8x, a10, ab3")).toEqual([]);
  });
});

describe("resolveMoveTokens on a coach reply", () => {
  it("chains the punishment line and starts it from the right position", () => {
    const { lines } = linkMovesInText(REPLY, [PRE, POST]);
    // "Ng5" (far above) is the played move from PRE; the Stockfish line
    // further down starts its own line from POST and is chained move by move.
    expect(linked(REPLY, [PRE, POST])).toEqual([
      "Ng5@0.1",
      "Bxe2@1.1",
      "Qxe2@1.2",
      "e6@1.3",
      "O-O@1.4",
    ]);
    expect(lines[0]).toEqual({ startFen: PRE, moves: ["Ng5"] });
    expect(lines[1]).toEqual({
      startFen: POST,
      moves: ["Bxe2", "Qxe2", "e6", "O-O"],
    });
  });

  it("does not link bare squares used as nouns (g5, f3, g4, e2)", () => {
    const { tokens } = linkMovesInText(REPLY, [PRE, POST]);
    const plain = tokens.filter((t) =>
      ["g5", "f3", "g4", "e2"].includes(t.san),
    );
    expect(plain.length).toBeGreaterThan(0);
    expect(plain.every((t) => t.link === null)).toBe(true);
  });

  it("starts a new line from a candidate when the move does not continue", () => {
    const text = "Наказание: Bxe2 Qxe2. А лучше было h3 — нет, лучше Bd3!";
    // Bd3 is White's move from PRE (before Ng5), not a continuation of Black's line.
    expect(linked(text, [PRE, POST])).toEqual([
      "Bxe2@0.1",
      "Qxe2@0.2",
      "Bd3@1.1",
    ]);
  });

  it("links nothing without a valid position and never throws", () => {
    expect(linked(REPLY, [])).toEqual([]);
    expect(linked(REPLY, ["garbage"])).toEqual([]);
    expect(resolveMoveTokens(undefined, [PRE])).toEqual({
      lines: [],
      links: [],
    });
  });
});

describe("pawn moves vs. squares", () => {
  const START = new Chess().fen();

  it("links numbered and chained pawn moves", () => {
    expect(linked("1. e4 e5 2. Nf3", [START])).toEqual([
      "e4@0.1",
      "e5@0.2",
      "Nf3@0.3",
    ]);
    expect(linked("Обычно играют e4 e5, а потом Nf3.", [START])).toEqual([
      "e4@0.1",
      "e5@0.2",
      "Nf3@0.3",
    ]);
  });

  it("links a highlighted pawn move but not a lone square noun", () => {
    const md = (text) => {
      const registry = { lines: [] };
      const html = renderToStaticMarkup(
        createElement(ReactMarkdown, {
          remarkPlugins: [remarkMoveLinks({ fens: [START], registry })],
          children: text,
        }),
      );
      return html;
    };
    expect(md("Сыграй **e4**.")).toContain('<a href="#move-link-0-1">e4</a>');
    expect(md("Можно и `d4`.")).toContain(
      '<a href="#move-link-0-1"><code>d4</code></a>',
    );
    // A square noun is not a move — it links to the square instead.
    const square = md("Поле e4 — центр доски.");
    expect(square).not.toContain("#move-link");
    expect(square).toContain('<a href="#square-link--1-0-e4">Поле e4</a>');
  });
});

describe("branches and square links", () => {
  // 1.e4 c5 2.Nc3 Nc6 3.Nf3 e5 4.Nd5 d6 5.c3 Nf6 6.Bc4 h6 — White to move.
  const GAME =
    "r1bqkb1r/pp3pp1/2np1n1p/2pNp3/2B1P3/2P2N2/PP1P1PPP/R1BQK2R w KQkq - 0 7";

  it("links a numbered alternative inside a line already named", () => {
    const text =
      "Ты посчитал: 7. d4 cxd4 8. cxd4 exd4.\n\nПосле 8... exd4 чёрные могут сыграть 8... Nxd5!";
    const { lines, tokens } = linkMovesInText(text, [GAME]);
    const linkOf = (index) => tokens[index].link;

    // The repeated "8... exd4" points at the same step of the first line.
    expect(linkOf(4)).toEqual({ lineId: 0, step: 4 });
    // "8... Nxd5!" branches from the position before 8...exd4.
    const branch = linkOf(5);
    expect(lines[branch.lineId].moves).toEqual(["d4", "cxd4", "cxd4", "Nxd5"]);
    expect(branch.step).toBe(4);
  });

  it("links piece + square phrases to the position the text has reached", () => {
    const registry = { lines: [] };
    const html = renderToStaticMarkup(
      createElement(ReactMarkdown, {
        remarkPlugins: [remarkMoveLinks({ fens: [GAME], registry })],
        children: "После 7. d4 конь на d5 висит, а слон c4 смотрит на f7.",
      }),
    );
    expect(html).toContain('<a href="#move-link-0-1">d4</a>');
    expect(html).toContain('<a href="#square-link-0-1-d5">конь на d5</a>');
    expect(html).toContain('<a href="#square-link-0-1-c4">слон c4</a>');
    expect(html).toContain('<a href="#square-link-0-1-f7">f7</a>');
    expect(registry.baseFen).toBe(GAME);
    expect(parseSquareLinkHref("#square-link--1-0-e4")).toEqual({
      lineId: -1,
      step: 0,
      square: "e4",
    });
  });
});

describe("remarkMoveLinks + react-markdown", () => {
  it("renders legal moves as #move-link hrefs and fills the registry", () => {
    const registry = { lines: [] };
    const html = renderToStaticMarkup(
      createElement(ReactMarkdown, {
        remarkPlugins: [remarkMoveLinks({ fens: [PRE, POST], registry })],
        children: "Ход **Ng5**, затем `Bxe2` и Qxe2. Код:\n\n```\nNf3\n```",
      }),
    );
    expect(html).toContain('<a href="#move-link-0-1">Ng5</a>');
    expect(html).toContain('<a href="#move-link-0-2"><code>Bxe2</code></a>');
    expect(html).toContain('<a href="#move-link-0-3">Qxe2</a>');
    expect(html).toContain("<code>Nf3\n</code>"); // code blocks untouched
    expect(registry.lines[0].moves).toEqual(["Ng5", "Bxe2", "Qxe2"]);
    expect(parseMoveLinkHref("#move-link-0-3")).toEqual({ lineId: 0, step: 3 });
    expect(parseMoveLinkHref("https://example.com")).toBeNull();
  });
});

describe("engine analysis lines", () => {
  // Position after 1.e4 e5 — the "Анализ позиции" message from the engine.
  const FEN = fenAfter(["e4", "e5"]);
  const ANALYSIS = [
    "🔍 Анализ позиции",
    "",
    "Оценка: +0.41 (небольшой перевес у белых)",
    "",
    "Лучшие линии:",
    "① Nf3 Nf6 Nxe5 d6 +0.4",
    "② Nc3 Nf6 Nf3 Nc6 +0.1",
    "③ d4 exd4 Nf3 Bb4+ +0.1",
  ].join("\n");

  it("links every line separately from the analysed position", () => {
    const rows = linkMovesByLine(ANALYSIS, [FEN]);
    const linkedRows = rows
      .filter((row) => row.lines.length > 0)
      .map((row) => ({
        startFen: row.lines[0].startFen,
        moves: row.lines[0].moves,
        steps: row.tokens.map((t) => t.link?.step ?? null),
      }));
    expect(linkedRows).toEqual([
      {
        startFen: FEN,
        moves: ["Nf3", "Nf6", "Nxe5", "d6"],
        steps: [1, 2, 3, 4],
      },
      {
        startFen: FEN,
        moves: ["Nc3", "Nf6", "Nf3", "Nc6"],
        steps: [1, 2, 3, 4],
      },
      {
        startFen: FEN,
        moves: ["d4", "exd4", "Nf3", "Bb4+"],
        steps: [1, 2, 3, 4],
      },
    ]);
    expect(rows.map((row) => row.text).join("\n")).toBe(ANALYSIS);
  });
});

describe("side-to-move ambiguity (user report: Qxd5 shown as White's move)", () => {
  // … 10.exd5 cxd5 — White to move; the player then blunders 11.Nxd5.
  const PRE11 = fenAfter([
    "e4",
    "e5",
    "Nf3",
    "Nc6",
    "Nc3",
    "Nf6",
    "Be2",
    "Bd6",
    "d4",
    "exd4",
    "Nxd4",
    "O-O",
    "O-O",
    "Be5",
    "Nxc6",
    "bxc6",
    "Bg5",
    "d5",
    "exd5",
    "cxd5",
  ]);
  const POST11 = fenAfter(["Nxd5"], PRE11);
  const md = (text, fens) => {
    const registry = { lines: [] };
    const html = renderToStaticMarkup(
      createElement(ReactMarkdown, {
        remarkPlugins: [remarkMoveLinks({ fens, registry })],
        children: text,
      }),
    );
    const links = [
      ...html.matchAll(/<a href="#move-link-(\d+)-(\d+)">(?:<[^>]+>)*([^<]+)/g),
    ].map((m) => `${m[3]}@${m[1]}.${m[2]}`);
    return { links, lines: registry.lines };
  };
  const REPLY11 = [
    "Но давай разберём, почему **Nxd5** оказался ошибкой.",
    "",
    "Конь прыгнул на d5, надеясь выиграть пешку. После Nxd5 чёрные немедленно отвечают Qxd5 — и конь просто съеден. Связки на коня f6 через слона g5 больше нет, потому что конь c3 ушёл.",
    "",
    "Вот как чёрные наказывают:",
    "",
    "- **Qxd5** — чёрный ферзь бьёт коня, получая фигуру бесплатно",
    "- **Bf3** — белые пытаются хоть что-то спасти, атакуя ферзя",
    "- **Qxd1** — но чёрные меняют ферзей, и белые теряют ещё и качество на d1",
    "- **Raxd1** — белые берут ладьёй",
    "- **Rb8** — чёрные активизируют ладью",
    "- **Rfe1** — белые судорожно защищаются",
    "",
    "**3. Какой ход был лучше: Bxf6!**",
    "",
    "Правильный план — сначала Bxf6, и вот почему:",
    "",
    "- Слон g5 бьёт коня f6, убирая защитника короля чёрных",
    "- Чёрные вынуждены отвечать **Qxf6**",
    "- Теперь Nxd5 — уже законный ход!",
  ].join("\n");

  it("links the whole punishment list from the position after the move", () => {
    const { links, lines } = md(REPLY11, [PRE11, PRE11, POST11]);
    const named = lines.map((line) => [
      line.startFen === PRE11 ? "PRE" : "POST",
      line.moves.join(" "),
    ]);
    expect(named).toEqual([
      // "почему **Nxd5** … После Nxd5 чёрные отвечают Qxd5" (Nxd5 twice = one
      // move), then the list "Вот как чёрные наказывают: Qxd5 — чёрный ферзь…"
      // re-mentions that Black Qxd5 and continues it — never White's Qxd5.
      ["PRE", "Nxd5 Qxd5 Bf3 Qxd1 Raxd1 Rb8 Rfe1"],
      // "Bxf6! … сначала Bxf6 … Чёрные вынуждены отвечать Qxf6 … Теперь Nxd5"
      ["PRE", "Bxf6 Qxf6 Nxd5"],
    ]);
    // Both mentions of Nxd5 / Bxf6 open the same move.
    expect(links.filter((l) => l.startsWith("Nxd5@0."))).toEqual([
      "Nxd5@0.1",
      "Nxd5@0.1",
    ]);
    // Squares used as nouns are not links.
    expect(links.some((l) => /^(d5|f6|g5|c3|d1)@/.test(l))).toBe(false);
  });

  it("uses move numbers to pick the exact position", () => {
    const text =
      "Наказание: 11...Qxd5 12.Bf3 Qxd1 13.Raxd1. А лучше 11.Bxf6 Qxf6 12.Nxd5.";
    const { lines } = linkMovesInText(text, [PRE11, POST11]);
    expect(lines).toEqual([
      { startFen: POST11, moves: ["Qxd5", "Bf3", "Qxd1", "Raxd1"] },
      { startFen: PRE11, moves: ["Bxf6", "Qxf6", "Nxd5"] },
    ]);
  });

  it("formats numbered lines for prompts", () => {
    expect(formatNumberedLine(POST11, ["Qxd5", "Bf3", "Qxd1", "Raxd1"])).toBe(
      "11... Qxd5 12. Bf3 Qxd1 13. Raxd1",
    );
    expect(formatNumberedLine(PRE11, ["Bxf6", "Qxf6", "Nxd5"])).toBe(
      "11. Bxf6 Qxf6 12. Nxd5",
    );
    expect(formatNumberedLine(PRE11, [])).toBe("");
  });

  it("understands Russian piece letters", () => {
    const start = new Chess().fen();
    expect(
      linked("1. e4 e5 2. Кf3 Кc6 3. Сc4 Сc5 4. О-О", [start]).slice(0, 7),
    ).toEqual(["e4@0.1", "e5@0.2", "Nf3@0.3", "Nc6@0.4", "Bc4@0.5", "Bc5@0.6"]);
  });

  it("links numbered moves inside inline code and earlier game positions", () => {
    const before3 = fenAfter(["e4", "c6", "Nf3", "d5"]);
    const after3 = fenAfter(["c3", "dxe4"], before3);
    const md =
      "Если бы мы сыграли **3. Nc3**, черные бьют `3... dxe4`, ответ белых: `4. Nxe4`.";
    const registry = { lines: [] };
    const html = renderToStaticMarkup(
      createElement(
        ReactMarkdown,
        { remarkPlugins: [remarkMoveLinks({ fens: [after3, before3], registry })] },
        md,
      ),
    );
    expect(html).toContain('href="#move-link-0-1"');
    expect(html).toContain('href="#move-link-0-2"');
    expect(html).toContain('href="#move-link-0-3"');
    expect(registry.lines[0]).toEqual({
      startFen: before3,
      moves: ["Nc3", "dxe4", "Nxe4"],
    });
  });
});
