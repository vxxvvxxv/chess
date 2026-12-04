#!/usr/bin/env node
/**
 * Generates `docs/ai-token-usage.md` (Mermaid flowchart + token usage table)
 * from `docs/ai-usage-catalog.json`.
 *
 * Usage:
 *   node scripts/generate-ai-diagram.mjs          # regenerate markdown
 *   node scripts/generate-ai-diagram.mjs --check  # verify file is up to date & paths exist
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CATALOG_PATH = path.join(ROOT, "docs", "ai-usage-catalog.json");
const OUTPUT_PATH = path.join(ROOT, "docs", "ai-token-usage.md");

const escapeMermaidLabel = (value) =>
  String(value || "")
    .replaceAll('"', "'")
    .replaceAll("\n", " ");

const COST_BADGES = {
  low: "🟢 Низкий",
  medium: "🟡 Средний",
  high: "🔴 Повышенный (авто)",
};

export const validateCatalog = (catalog, rootDir = ROOT) => {
  const errors = [];
  if (!catalog || !Array.isArray(catalog.triggers)) {
    return ["Catalog must contain a `triggers` array."];
  }
  const providerIds = new Set(
    (catalog.providers || []).map((provider) => provider.id),
  );
  const triggerIds = new Set();

  for (const trigger of catalog.triggers) {
    if (!trigger.id || triggerIds.has(trigger.id)) {
      errors.push(`Duplicate or missing trigger id: ${trigger.id}`);
    }
    triggerIds.add(trigger.id);

    if (!providerIds.has(trigger.provider)) {
      errors.push(
        `Trigger "${trigger.id}" references unknown provider "${trigger.provider}".`,
      );
    }
    if (trigger.file) {
      const fullPath = path.join(rootDir, trigger.file);
      if (!fs.existsSync(fullPath)) {
        errors.push(
          `Trigger "${trigger.id}" references missing file: ${trigger.file}`,
        );
      }
    }
  }
  return errors;
};

export const renderAiUsageMarkdown = (catalog) => {
  const manual = catalog.triggers.filter((t) => t.mode === "manual");
  const auto = catalog.triggers.filter((t) => t.mode === "auto");
  const providersById = new Map(
    (catalog.providers || []).map((p) => [p.id, p]),
  );

  const mermaidLines = [
    "flowchart LR",
    '  subgraph MANUAL["По клику пользователя (Manual)"]',
    ...manual.map(
      (item) =>
        `    ${item.id}["${escapeMermaidLabel(item.label)}"]`,
    ),
    "  end",
    "",
    '  subgraph AUTO["Автоматически / в фоне (Auto)"]',
    ...auto.map(
      (item) =>
        `    ${item.id}["${escapeMermaidLabel(item.label)}"]`,
    ),
    "  end",
    "",
    '  SF["Stockfish 18 WASM + chess.js (локально, 0 токенов)"]',
    "",
    '  subgraph PROVIDERS["Запросы к LLM API (тратят токены)"]',
    ...(catalog.providers || []).map(
      (p) => `    ${p.id}["${escapeMermaidLabel(p.label)}"]`,
    ),
    "  end",
    "",
  ];

  // Edges from triggers -> Stockfish (if grounded) -> Provider
  for (const item of catalog.triggers) {
    if (item.usesStockfishFirst) {
      mermaidLines.push(`  ${item.id} -->|расчёт линий| SF`);
    }
    mermaidLines.push(`  ${item.id} -->|токены| ${item.provider}`);
  }
  mermaidLines.push("  SF -.->|факты и PV| chat_api");
  mermaidLines.push("  SF -.->|топ-3 линии| walkthrough_api");
  mermaidLines.push("  SF -.->|топ-3 линии| gm_api");

  // Highlight automatic token-spending triggers visually
  if (auto.length > 0) {
    mermaidLines.push("");
    mermaidLines.push(
      "  classDef autoNode fill:#451a03,stroke:#f59e0b,color:#fef3c7",
    );
    mermaidLines.push(
      "  classDef localNode fill:#082f49,stroke:#38bdf8,color:#e0f2fe",
    );
    mermaidLines.push(
      "  classDef apiNode fill:#1e1b4b,stroke:#818cf8,color:#e0e7ff",
    );
    mermaidLines.push(`  class ${auto.map((t) => t.id).join(",")} autoNode`);
    mermaidLines.push("  class SF localNode");
    mermaidLines.push(
      `  class ${(catalog.providers || []).map((p) => p.id).join(",")} apiNode`,
    );
  }

  const tableRows = catalog.triggers.map((item) => {
    const modeLabel = item.mode === "auto" ? "⚡ Авто" : "👆 Вручную";
    const sfLabel = item.usesStockfishFirst ? "Да" : "Нет";
    const providerLabel =
      providersById.get(item.provider)?.label || item.provider;
    const costLabel = COST_BADGES[item.costLevel] || item.costLevel;
    const codeLink = `[\`${item.file}\`](../${item.file})`;
    return `| **${item.label}** | ${modeLabel} | ${sfLabel} | ${providerLabel} | ${costLabel} (${item.requestsPerTrigger}) | ${item.disableHint} | ${codeLink} (\`${item.handler}\`) |`;
  });

  const localRows = (catalog.localZeroToken || []).map(
    (entry) => `| ${entry.label} | ${entry.engine} | **0 токенов** |`,
  );

  const lines = [
    "<!-- AUTO-GENERATED FILE: DO NOT EDIT MANUALLY. -->",
    "<!-- Edit `docs/ai-usage-catalog.json` and run `npm run docs:ai-diagram`. -->",
    "",
    `# ${catalog.title}`,
    "",
    catalog.description,
    "",
    "## Диаграмма вызовов ИИ",
    "",
    "```mermaid",
    ...mermaidLines,
    "```",
    "",
    "## Подробная таблица расхода токенов",
    "",
    "| Событие / функция | Режим | Stockfish до ИИ | API-эндпоинт | Расход | Как контролировать / отключить | Где в коде |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...tableRows,
    "",
    "## Что работает локально (0 токенов ИИ)",
    "",
    "| Функция | Чем выполняется | Токены ИИ |",
    "| --- | --- | --- |",
    ...localRows,
    "",
    "## Как обновить диаграмму при добавлении новой ИИ-функции",
    "",
    "1. Добавьте или отредактируйте запись в [`docs/ai-usage-catalog.json`](./ai-usage-catalog.json).",
    "2. Запустите перегенерацию:",
    "",
    "```bash",
    "npm run docs:ai-diagram",
    "```",
    "",
    "Скрипт проверит, что все указанные файлы в `src/` существуют, и автоматически обновит Mermaid-диаграмму и таблицу в этом документе. Тест `src/lib/ai-usage-docs.test.js` следит, чтобы документация не расходилась с каталогом.",
    "",
  ];

  return lines.join("\n");
};

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const checkOnly = process.argv.includes("--check");
  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));
  const errors = validateCatalog(catalog, ROOT);
  if (errors.length > 0) {
    console.error("Invalid AI usage catalog:\n- " + errors.join("\n- "));
    process.exit(1);
  }

  const nextMarkdown = renderAiUsageMarkdown(catalog);
  if (checkOnly) {
    const current = fs.existsSync(OUTPUT_PATH)
      ? fs.readFileSync(OUTPUT_PATH, "utf8")
      : "";
    if (current !== nextMarkdown) {
      console.error(
        "docs/ai-token-usage.md is out of date. Run `npm run docs:ai-diagram`.",
      );
      process.exit(1);
    }
    console.log("docs/ai-token-usage.md is up to date.");
  } else {
    fs.writeFileSync(OUTPUT_PATH, nextMarkdown, "utf8");
    console.log(
      `Generated ${path.relative(ROOT, OUTPUT_PATH)} (${catalog.triggers.length} AI triggers).`,
    );
  }
}
