// Stores a `fen` (picture position) for every lesson / quiz in the catalog
// indexes, so the lists can show board thumbnails without loading every
// file. Run after adding or changing lessons or quizzes:
//
//   node scripts/build-catalog-fens.mjs
//
// The edit is textual (a "fen" line after each "file" line), so the rest of
// each index keeps its hand-made formatting. src/lib/catalog-fens.test.js
// fails when an index is out of date.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  quizThumbnailFen,
  tutorialThumbnailFen,
} from "../src/lib/board-thumbnail.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const CATALOGS = [
  { dir: "tutorial", fenOf: tutorialThumbnailFen },
  { dir: "tutorial-ru", fenOf: tutorialThumbnailFen },
  { dir: "quiz", fenOf: quizThumbnailFen },
  { dir: "quiz-ru", fenOf: quizThumbnailFen },
];

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

/** Index text with an up-to-date "fen" line after every "file" line. */
export const withCatalogFens = (indexText, fenForFile) =>
  indexText.replace(
    /^(\s*)"file": ("[^"]+")(,\s*\n\s*"fen": "[^"]*")?/gm,
    (_match, indent, fileLiteral) => {
      const fen = fenForFile(JSON.parse(fileLiteral));
      return `${indent}"file": ${fileLiteral},\n${indent}"fen": ${JSON.stringify(fen)}`;
    },
  );

const run = () => {
  for (const { dir, fenOf } of CATALOGS) {
    const indexPath = path.join(root, "public", dir, "index.json");
    const text = readFileSync(indexPath, "utf8");
    const next = withCatalogFens(text, (file) =>
      fenOf(readJson(path.join(root, "public", dir, path.basename(file)))),
    );
    // Formatting must stay valid JSON.
    JSON.parse(next);
    if (next !== text) writeFileSync(indexPath, next);
    console.log(
      `${dir}/index.json: ${next === text ? "up to date" : "updated"}`,
    );
  }
};

if (process.argv[1] === fileURLToPath(import.meta.url)) run();
