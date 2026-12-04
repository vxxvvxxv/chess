import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  renderAiUsageMarkdown,
  validateCatalog,
} from "../../scripts/generate-ai-diagram.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

describe("AI token usage diagram docs", () => {
  it("catalog references valid source files and docs/ai-token-usage.md is in sync", () => {
    const catalog = JSON.parse(
      fs.readFileSync(path.join(ROOT, "docs/ai-usage-catalog.json"), "utf8"),
    );
    expect(validateCatalog(catalog, ROOT)).toEqual([]);

    const actual = fs.readFileSync(
      path.join(ROOT, "docs/ai-token-usage.md"),
      "utf8",
    );
    expect(actual).toBe(renderAiUsageMarkdown(catalog));
  });
});
