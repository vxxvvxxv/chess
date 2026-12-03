import { describe, expect, it } from "vitest";

import {
  buildOpeningStudyUrl,
  findTutorialsForOpening,
  openingFamily,
  parseStudyRequest,
} from "./study-link";

const CATALOG_RU = [
  {
    id: "sicilian-defense-open",
    title: "Сицилианская защита: открытый вариант",
    eco: "B32",
    tags: ["Sicilian", "Open"],
  },
  {
    id: "sicilian-najdorf",
    title: "Сицилианская защита: вариант Найдорфа",
    eco: "B90",
    tags: ["Sicilian", "Najdorf"],
  },
  {
    id: "caro-kann-defense",
    title: "Защита Каро-Канн: классический вариант",
    eco: "B10",
    tags: ["Caro-Kann", "solid"],
  },
  { id: "fork", title: "Тактика: двойной удар", eco: "", tags: ["fork"] },
];

describe("opening study links", () => {
  it("builds a study URL on top of the current page, keeping the base path", () => {
    const url = buildOpeningStudyUrl(
      { name: "Sicilian Defense", eco: "B20" },
      "https://example.com/chess/?foo=1#x",
    );
    expect(url).toBe(
      "https://example.com/chess/?study=opening&eco=B20&name=Sicilian+Defense",
    );
    expect(parseStudyRequest(new URL(url).search)).toEqual({
      type: "opening",
      eco: "B20",
      name: "Sicilian Defense",
    });
  });

  it("ignores unrelated or empty query strings", () => {
    expect(parseStudyRequest("")).toBeNull();
    expect(parseStudyRequest("?foo=1")).toBeNull();
    expect(parseStudyRequest("?study=opening")).toBeNull();
  });

  it("finds the tutorial by exact ECO, else by opening family", () => {
    expect(
      findTutorialsForOpening(CATALOG_RU, {
        eco: "B10",
        name: "Caro-Kann Defense",
      }).map((t) => t.id),
    ).toEqual(["caro-kann-defense"]);
    expect(
      findTutorialsForOpening(CATALOG_RU, {
        eco: "B20",
        name: "Sicilian Defense",
      }).map((t) => t.id),
    ).toEqual(["sicilian-defense-open", "sicilian-najdorf"]);
    expect(
      findTutorialsForOpening(CATALOG_RU, {
        eco: "C00",
        name: "French Defense",
      }),
    ).toEqual([]);
    expect(openingFamily("Queen's Gambit Declined")).toBe("Queen's");
  });
});
