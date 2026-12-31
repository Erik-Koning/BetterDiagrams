/**
 * csv.ts — one way to write a table as text, for every panel that offers a
 * download: RFC 4180 quoting (a cell with a comma, quote or line break is
 * quoted, quotes doubled) and CRLF line ends, which is what spreadsheets
 * expect. Zero dependencies, like every contract module.
 *
 * A spreadsheet runs a cell that begins like a formula, so a box called
 * `=HYPERLINK(…)` would be one in the hands of whoever opens the file. Such a
 * cell is written with an apostrophe before it, which makes it text there, and
 * `unguarded` takes exactly that one off again when a table is read.
 */

/** Text a spreadsheet would work out rather than show, whatever apostrophes are before it already. */
const FORMULA = /^'*[=+\-@\t\r][\s\S]/;
/** A plain number, which is one to a spreadsheet too: `-3`, `+1.5e3`, `-12%`. */
const NUMBER = /^[+-](\d[\d,]*(\.\d*)?|\.\d+)(e[+-]?\d+)?%?$/i;
const runs = (text: string): boolean => FORMULA.test(text) && !NUMBER.test(text);

/** A cell's text as it may stand in a spreadsheet: see above. */
export const guarded = (text: string): string => (runs(text) ? `'${text}` : text);
/** What `guarded` was given. Any other text is as it was. */
export const unguarded = (text: string): string => (text.startsWith("'") && runs(text.slice(1)) ? text.slice(1) : text);

/** One cell: guarded, and quoted where a comma, or what some spreadsheets have in place of one, would end it. */
export const csvCell = (text: string): string => {
  const safe = guarded(text);
  return /[",;\t\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** A header row and data rows as CSV text, ending in a line break. */
export function csvText(header: readonly string[], rows: ReadonlyArray<readonly string[]>): string {
  const lines = [header.map(csvCell).join(",")];
  for (const row of rows) lines.push(row.map(csvCell).join(","));
  return `${lines.join("\r\n")}\r\n`;
}
