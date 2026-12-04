import { describe, expect, it, vi } from "vitest";

import {
  isTableSeparator,
  tableLineForSpeech,
  tablesForSpeech,
  tablesToLists,
} from "./markdown-tables";

// The table from the user's screenshot.
const REPLY = [
  "**Итого — что играть?**",
  "| Ход | Оценка |",
  "|---|---|",
  "| **7. Nxf7!** | 🏆 Лучший — выигрываем материал |",
  "| 7. O-O | ✅ Нормально, но теряем тактическую возможность |",
  "| 7. d4 | ⚠️ Сложно, есть тонкости |",
  "**7. Nxf7!** — сыграй это!",
].join("\n");

describe("markdown tables in AI replies", () => {
  it("turns a table into a list of its rows for display", () => {
    expect(tablesToLists(REPLY)).toBe(
      [
        "**Итого — что играть?**",
        "",
        "- **7. Nxf7!** — 🏆 Лучший — выигрываем материал",
        "- 7\\. O-O — ✅ Нормально, но теряем тактическую возможность",
        "- 7\\. d4 — ⚠️ Сложно, есть тонкости",
        "",
        "**7. Nxf7!** — сыграй это!",
      ].join("\n"),
    );
  });

  it("leaves text without tables (and lone pipes) alone", () => {
    expect(tablesToLists("Нет таблиц тут")).toBe("Нет таблиц тут");
    expect(tablesToLists("a | b без разделителя")).toBe(
      "a | b без разделителя",
    );
    expect(tablesToLists(null)).toBeNull();
    expect(tablesToLists("x | y\n---\nдальше")).toBe("x | y\n---\nдальше");
  });

  it("reads table lines without pipes, line by line", () => {
    expect(tableLineForSpeech("|---|---|")).toBe("");
    expect(tableLineForSpeech("| :--- | ---: |")).toBe("");
    expect(tableLineForSpeech("| 7. d4 | ⚠️ Сложно |")).toBe(
      "7. d4 — ⚠️ Сложно",
    );
    expect(tableLineForSpeech("Обычная строка — с тире")).toBe(
      "Обычная строка — с тире",
    );
    expect(tablesForSpeech(REPLY)).not.toContain("|");
    expect(isTableSeparator("---")).toBe(true); // a rule line: also not spoken
  });
});

describe("speech of a reply with a table", () => {
  it("reads rows without pipes or separator lines", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    });
    const { normalizeChessTextForSpeech } = await import("./tts");
    const spoken = normalizeChessTextForSpeech(REPLY, "ru");
    expect(spoken).not.toMatch(/[|]|-{3}/);
    expect(spoken).toContain("Лучший");
    expect(spoken).toContain("Сложно, есть тонкости");
  });
});
