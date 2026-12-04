/**
 * Markdown tables in AI replies.
 *
 * The chat renders markdown without GFM tables, and replies are also read
 * aloud — a raw table shows up as "| Ход | Оценка |" and the voice reads the
 * pipes. So:
 *  - for display, a table becomes a list: one item per row, cells joined by
 *    " — " (fits the narrow chat panel; moves in the cells stay links);
 *  - for speech, each table line is handled on its own (speech is cleaned
 *    line by line): separator lines disappear, a row becomes "a — b — c".
 */

const SEPARATOR_LINE = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;

export const isTableSeparator = (line) =>
  typeof line === "string" && line.includes("-") && SEPARATOR_LINE.test(line);

export const isTableRow = (line) =>
  typeof line === "string" && TABLE_ROW.test(line) && !isTableSeparator(line);

/** Cells of a table row, without the outer pipes and empty cells. */
export const tableCells = (line) =>
  String(line)
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim())
    .filter(Boolean);

/**
 * Replace every GFM table (header row + separator + rows) with a markdown
 * list of its data rows. The header row is dropped: in a two-column
 * "Ход | Оценка" table it carries no information of its own.
 */
export const tablesToLists = (markdown) => {
  if (typeof markdown !== "string" || !markdown.includes("|")) {
    return markdown;
  }
  const lines = markdown.split("\n");
  const out = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const next = lines[index + 1];
    // A table needs pipes in its separator too ("|---|---|"); a lone "---"
    // after a line with a pipe is a horizontal rule, not a table.
    if (line.includes("|") && next?.includes("|") && isTableSeparator(next)) {
      let row = index + 2;
      const items = [];
      while (row < lines.length && isTableRow(lines[row])) {
        const cells = tableCells(lines[row]);
        // "- 5. d4 …" would become a nested ordered list starting at 5 and
        // lose the move number: escape it ("5\. d4").
        const text = cells.join(" — ").replace(/^(\d+)\.(\s)/, "$1\\.$2");
        if (cells.length > 0) items.push(`- ${text}`);
        row += 1;
      }
      // Blank lines around the list so markdown parses it as a list.
      if (out.length > 0 && out.at(-1).trim() !== "") out.push("");
      out.push(...items);
      if (row < lines.length && lines[row].trim() !== "") out.push("");
      index = row - 1;
      continue;
    }
    out.push(line);
  }
  return out.join("\n");
};

/**
 * Speech version of one line: table separators are dropped and table rows
 * become "a — b — c"; any other line is returned unchanged.
 */
export const tableLineForSpeech = (line) => {
  if (isTableSeparator(line)) return "";
  if (isTableRow(line)) return tableCells(line).join(" — ");
  return line;
};

/** Apply tableLineForSpeech to every line of a text. */
export const tablesForSpeech = (text) =>
  typeof text === "string" && text.includes("|")
    ? text.split("\n").map(tableLineForSpeech).join("\n")
    : text;
