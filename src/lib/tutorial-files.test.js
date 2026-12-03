// Plays every opening / tactics lesson in public/tutorial and
// public/tutorial-ru from the start position, so a typo in a step's SAN
// (which leaves the lesson stuck on that step in the app) fails here.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";

import { normalizeSan } from "./opening-tutorials";

const DIRS = ["tutorial", "tutorial-ru"];

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

const lessonsOf = (dir) => {
  const base = path.resolve(process.cwd(), "public", dir);
  return readdirSync(base)
    .filter((file) => file.endsWith(".json") && file !== "index.json")
    .sort()
    .map((file) => ({ dir, file, lesson: readJson(path.join(base, file)) }));
};

const LESSONS = DIRS.flatMap(lessonsOf);

/** Replays the steps; returns the played moves or the first illegal step. */
const replay = (lesson) => {
  const game = new Chess();
  const moves = [];
  for (const [index, step] of lesson.steps.entries()) {
    try {
      moves.push(game.move(normalizeSan(step.san)));
    } catch {
      return {
        moves,
        illegal: `step ${index + 1}/${lesson.steps.length} "${step.san}" is illegal in ${game.fen()}`,
      };
    }
  }
  return { moves, illegal: null };
};

/** SAN moves of a "1.e4 e5 2.Nf3 ..." line, without move numbers. */
const lineMoves = (line) =>
  line
    .replace(/\d+\.(\.\.)?/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(normalizeSan);

describe("tutorial lessons", () => {
  it("finds the lessons of both languages", () => {
    const count = (dir) => LESSONS.filter((item) => item.dir === dir).length;
    expect(count("tutorial")).toBeGreaterThan(0);
    expect(count("tutorial-ru")).toBe(count("tutorial"));
  });

  describe.each(LESSONS)("$dir/$file", ({ lesson }) => {
    const { moves, illegal } = replay(lesson);

    it("plays every step legally from the start position", () => {
      expect(illegal).toBeNull();
    });

    it("gives the player the side the lesson is for", () => {
      const playerColor = lesson.side === "black" ? "b" : "w";
      moves.forEach((move, index) => {
        expect(lesson.steps[index].actor, `step ${index + 1} ${move.san}`).toBe(
          move.color === playerColor ? "player" : "opponent",
        );
      });
    });

    it("draws the player's arrow along the move", () => {
      moves.forEach((move, index) => {
        const arrow = lesson.steps[index].arrows?.[0];
        if (lesson.steps[index].actor !== "player" || !arrow) return;
        expect(
          `${arrow.from}-${arrow.to}`,
          `step ${index + 1} ${move.san}`,
        ).toBe(`${move.from}-${move.to}`);
      });
    });

    it("has a line that matches its steps", () => {
      const line = lineMoves(lesson.line);
      expect(line.length).toBeGreaterThan(0);
      expect(line).toEqual(
        lesson.steps
          .slice(0, line.length)
          .map((step) => normalizeSan(step.san)),
      );
    });
  });

  it.each(LESSONS.filter(({ dir }) => dir === "tutorial-ru"))(
    "$file has the same moves in EN and RU",
    ({ file, lesson }) => {
      const en = LESSONS.find(
        (item) => item.dir === "tutorial" && item.file === file,
      );
      expect(en, `public/tutorial/${file}`).toBeDefined();
      expect(lesson.steps.map((step) => step.san)).toEqual(
        en.lesson.steps.map((step) => step.san),
      );
    },
  );

  it.each(DIRS)("%s/index.json step counts match the lessons", (dir) => {
    const base = path.resolve(process.cwd(), "public", dir);
    for (const item of readJson(path.join(base, "index.json")).items) {
      const lesson = readJson(path.join(base, path.basename(item.file)));
      expect(item.stepCount, item.id).toBe(lesson.steps.length);
    }
  });
});
