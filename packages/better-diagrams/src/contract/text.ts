/**
 * text.ts — approximate text metrics, shared by everything that has to agree
 * about how much room a label needs.
 *
 * Deliberately an approximation by character count rather than a real
 * measurement: `canvas.measureText` doesn't exist in Node or in jsdom, and an
 * SVG export has no DOM to measure against either. A single cheap formula that
 * is *identical* everywhere beats an accurate one that only some backends can
 * run — validation grows a node's height, the canvas lays the text out, and
 * the PNG/SVG export draws it, and all three must reach the same answer or the
 * export disagrees with what the user arranged on screen.
 *
 * Lives in `contract/` rather than next to the renderer because
 * `validateTemplate` needs it and the contract may not import from `react/`.
 */

export type TextFont = "mono" | "sans";

/** Mean glyph width as a fraction of the font size, per family. */
const CHAR_FACTOR: Record<TextFont, number> = { mono: 0.602, sans: 0.52 };

export function approxTextWidth(text: string, size: number, font: TextFont): number {
  return text.length * size * CHAR_FACTOR[font];
}

/**
 * Advance widths in em of printable ASCII (32–126) in a SEMIBOLD system sans
 * — the canvas's card title — measured in Chromium at 11, 13 and 16px and
 * the largest of the three kept: small sizes are set wider (SF Pro switches
 * to its Text cut), so a table read off one large size under-measures.
 */
const TITLE_EM = [
  0.28, 0.35, 0.55, 0.67, 0.67, 1.01, 0.74, 0.34, 0.42, 0.42, 0.49, 0.67, 0.34, 0.49, 0.34, 0.34,
  0.68, 0.51, 0.64, 0.67, 0.68, 0.66, 0.68, 0.62, 0.69, 0.68, 0.34, 0.34, 0.67, 0.67, 0.67, 0.55,
  0.93, 0.72, 0.69, 0.74, 0.75, 0.62, 0.6, 0.77, 0.78, 0.31, 0.59, 0.7, 0.6, 0.91, 0.77, 0.79,
  0.67, 0.79, 0.69, 0.67, 0.66, 0.76, 0.72, 1.01, 0.72, 0.7, 0.68, 0.42, 0.34, 0.42, 0.67, 0.59,
  0.51, 0.59, 0.65, 0.59, 0.65, 0.6, 0.41, 0.64, 0.63, 0.28, 0.28, 0.59, 0.29, 0.92, 0.62, 0.62,
  0.65, 0.65, 0.43, 0.55, 0.41, 0.62, 0.58, 0.83, 0.57, 0.59, 0.57, 0.42, 0.3, 0.42, 0.67,
];

/**
 * How wide a one-line card title can draw, at most: what a box sized to fit
 * its name (`settings.nodeLabels`, see fit-labels.ts) is sized by.
 *
 * `approxTextWidth` is a mean, right for text that wraps and for spacing
 * things out, but a title is ONE line that ellipsises the moment it runs a
 * pixel over: "AWS Lambda" draws a quarter wider than the mean says, "WAF"
 * nearly half. So this sums a per-character table instead, with a little
 * over for fonts other than the one it was measured in — and never comes in
 * under the mean, which is what the picture exporters ellipsise by.
 */
export function titleWidthBound(text: string, size: number): number {
  return Math.ceil(Math.max(titleEm(text) * size * 1.04, approxTextWidth(text, size, "sans")) + 2);
}

/**
 * The same words, each lengthened until `approxTextWidth` measures it as wide
 * as `titleWidthBound` says it draws. What a box sized to WRAP a name is
 * measured with: the shared wrap measurement (`wrappedNodeHeight`) counts in
 * mean characters, and a column one mean too narrow for "Release" breaks it
 * mid-word on the canvas, which wraps by what it draws.
 */
export function lengthenedForMeasure(text: string, size: number): string {
  return text
    .split(/(\s+)/)
    .map((part) =>
      /^\s*$/.test(part) ? part : "x".repeat(Math.max(part.length, Math.ceil(titleWidthBound(part, size) / (size * CHAR_FACTOR.sans)))),
    )
    .join("");
}

/** A title's advance in em, by `TITLE_EM` (see `titleWidthBound`). */
function titleEm(text: string): number {
  let em = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    em +=
      code >= 32 && code < 127
        ? TITLE_EM[code - 32]!
        : code < 0x2e80
          ? 0.8 // accented Latin, Greek, Cyrillic, symbols
          : code > 0xffff
            ? 1.3 // emoji and the astral planes
            : 1.05; // CJK and other full-width
  }
  return em;
}

/**
 * Greedy word wrap, ellipsising the last line when it runs out of `maxLines`.
 *
 * A word longer than `maxWidth` is not broken — it overhangs. Breaking mid-word
 * would be worse for the identifiers these labels are usually made of. With
 * `breakWords` it is broken, at the character that would overrun, as the
 * canvas's `overflow-wrap: anywhere` does: for text inside an outline it must
 * not cross, where an overhang is worse than a split.
 *
 * An explicit newline is a HARD break, not whitespace to collapse: the canvas
 * renders annotations with `white-space: pre-wrap`, so a note typed as three
 * lines is three lines on screen, and flattening it here would reflow it into
 * one paragraph in every image export — the one place the export is supposed
 * to be indistinguishable from the screen.
 */
export function wrapText(
  text: string,
  size: number,
  font: TextFont,
  maxWidth: number,
  maxLines: number,
  breakWords = false,
): string[] {
  const paragraphs = String(text).split(/\r\n|\r|\n/);
  const lines: string[] = [];
  let line = "";
  let full = false;

  for (const [p, paragraph] of paragraphs.entries()) {
    if (full) break;
    // A newline ends the current line even mid-paragraph-fill.
    if (p > 0) {
      if (line) {
        lines.push(line);
        line = "";
        if (lines.length === maxLines) {
          full = true;
          break;
        }
      } else if (paragraph.trim() === "") {
        // A deliberate blank line between paragraphs.
        lines.push("");
        if (lines.length === maxLines) {
          full = true;
          break;
        }
        continue;
      }
    }
    const words = paragraph.split(/\s+/).filter(Boolean);
    for (const word of breakWords ? words.flatMap((w) => breakWord(w, size, font, maxWidth)) : words) {
      // A broken word's pieces each fill a line, so no two of them ever
      // share one — the space this join would put between them never shows.
      const candidate = line ? `${line} ${word}` : word;
      if (approxTextWidth(candidate, size, font) > maxWidth && line) {
        lines.push(line);
        line = word;
        if (lines.length === maxLines) {
          full = true;
          break;
        }
      } else {
        line = candidate;
      }
    }
  }
  if (!lines.length && !line) return [];
  if (lines.length < maxLines && line) lines.push(line);
  if (lines.length === maxLines && line && lines[maxLines - 1] !== line) {
    // Out of room — ellipsise what we kept.
    let last = lines[maxLines - 1];
    while (last.length > 1 && approxTextWidth(`${last}…`, size, font) > maxWidth) last = last.slice(0, -1);
    lines[maxLines - 1] = `${last}…`;
  }
  return lines.slice(0, maxLines);
}

/**
 * How much of a line a broken word's piece takes. The widths here are a mean,
 * which a line of several words comes close to; a dozen letters of one name
 * can draw a tenth wider.
 */
const PIECE_FILL = 0.88;
const pieceLength = (maxWidth: number, unit: number) => Math.max(1, Math.floor((maxWidth * PIECE_FILL) / unit));

/** A word cut into pieces no wider than `maxWidth`, at least a character each. */
function breakWord(word: string, size: number, font: TextFont, maxWidth: number): string[] {
  const pieces: string[] = [];
  let rest = word;
  while (approxTextWidth(rest, size, font) > maxWidth) {
    const fit = pieceLength(maxWidth, approxTextWidth("m", size, font));
    pieces.push(rest.slice(0, fit));
    rest = rest.slice(fit);
  }
  if (rest) pieces.push(rest);
  return pieces;
}

export function ellipsise(text: string, size: number, font: TextFont, maxWidth: number): string {
  // Room for the "…" is only wanted by text that needs one.
  if (approxTextWidth(text, size, font) <= maxWidth) return text;
  let s = text;
  while (s.length > 1 && approxTextWidth(`${s}…`, size, font) > maxWidth) s = s.slice(0, -1);
  return s === text ? text : `${s}…`;
}

/**
 * How many lines a wrapped label needs, with no line cap.
 *
 * This is the measurement `validateTemplate` grows a node's height by, so it
 * must not impose a maximum of its own — the whole point of `wrap` is that
 * nothing is hidden.
 */
export function wrappedLineCount(
  text: string,
  size: number,
  font: TextFont,
  maxWidth: number,
  breakWords = false,
): number {
  if (maxWidth <= 0) return 1;
  return Math.max(1, countWrappedLines(text, size, font, maxWidth, breakWords));
}

/**
 * `wrapText(…).length` with no line cap, counted in characters rather than
 * built as strings — every width is length × size × factor, so the count
 * needs nothing else. A wrapped diamond tries dozens of column widths for its
 * fit on every keystroke, and building each line it only wanted to count
 * made typing lag.
 */
function countWrappedLines(text: string, size: number, font: TextFont, maxWidth: number, breakWords: boolean): number {
  const unit = size * CHAR_FACTOR[font];
  const perPiece = pieceLength(maxWidth, unit);
  let lines = 0;
  let line = 0;
  for (const [p, paragraph] of String(text).split(/\r\n|\r|\n/).entries()) {
    if (p > 0) {
      if (line) {
        lines++;
        line = 0;
      } else if (paragraph.trim() === "") {
        lines++;
        continue;
      }
    }
    for (const word of paragraph.split(/\s+/)) {
      if (!word) continue;
      // A broken word's pieces, as `breakWord` cuts them.
      let rest = word.length;
      while (breakWords && rest * unit > maxWidth) {
        if (line) lines++;
        lines++;
        line = 0;
        rest -= perPiece;
      }
      // The last piece is the line's start only if the word was broken.
      if (breakWords && rest !== word.length) {
        line = rest;
        continue;
      }
      const candidate = line ? line + 1 + rest : rest;
      if (candidate * unit > maxWidth && line) {
        lines++;
        line = rest;
      } else {
        line = candidate;
      }
    }
  }
  return lines + (line ? 1 : 0);
}
