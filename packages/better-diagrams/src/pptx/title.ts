/**
 * title.ts — the deck's first slide: what the diagram is called, what it is
 * about, and where each of its levels is.
 *
 * The title is the document's `meta.title`, the line under it its
 * `meta.description` (or `meta.subtitle`), and a small line of facts closes
 * the block (how many levels, the version tag the pictures wear in a corner
 * and the slides leave out). Beside it, when the deck has more than one slide
 * after it, a contents list: each level, indented under the one it is inside,
 * a click away. The title itself leads to the first slide after it; nothing
 * leads back here — the levels already lead up to the overview.
 *
 * Everything is in the export palette's colours and the theme's font, so the
 * title slide is the same deck as the slides after it, light or dark.
 */
import { BASE_CX, boxWidth, createKit, slideXml, type El } from "./kit";
import type { Relationship } from "./package";
import { prstGeomXml } from "./presets";
import { txBody, type Run } from "./text";
import { EMU_PER_INCH, EMU_PER_PT, parseColor, solidFill, type Rgba } from "./xml";

export interface TitleSlideInput {
  size: { cx: number; cy: number };
  palette: { bg: string; surface: string; text: string; textDim: string; textFaint?: string };
  /** The rule under the title: the deck's first accent. */
  accent: Rgba;
  title: string;
  subtitle?: string;
  /** Small facts, joined with a middle dot. */
  facts: string[];
  /** The slides after this one, as the contents list names them. */
  contents: Array<{ label: string; depth: number; slide: number }>;
  /** Where a click on the title goes. */
  first: number;
}

export interface BuiltTitleSlide {
  xml: string;
  rels: Relationship[];
}

/** The most rows one column of the contents holds before it adds a column, and the most columns. */
const ROWS = 14;
const MAX_COLUMNS = 3;

export function buildTitleSlide(input: TitleSlideInput): BuiltTitleSlide {
  const { size, palette } = input;
  // The kit writes in EMU here: a fit of 1, nothing drawn from a picture.
  const kit = createKit({ k: 1, ox: 0, oy: 0, px0: 0, py0: 0 }, palette);
  const u = size.cx / BASE_CX;
  const ink = parseColor(palette.text);
  const dim = parseColor(palette.textDim);
  const faint = parseColor(palette.textFaint) ?? dim;
  const noLine = "<a:ln><a:noFill/></a:ln>";
  const margin = 0.9 * EMU_PER_INCH * u;
  const withContents = input.contents.length > 1;
  const textW = (withContents ? size.cx * 0.56 : size.cx - margin) - margin;
  const rule = 0.52 * size.cy;
  const shapes: Array<El | null> = [];

  const textShape = (name: string, box: { x: number; y: number; w: number; h: number }, runs: Run[][], anchor: "t" | "b", link?: { slide: number; tooltip: string }) =>
    kit.sp({
      name,
      txBox: true,
      link,
      box,
      geom: prstGeomXml({ prst: "rect" }),
      fill: "<a:noFill/>",
      line: noLine,
      text: txBody(
        runs.map((r) => ({ runs: r })),
        { wrap: true, inset: { l: 0, t: 0, r: 0, b: 0 }, anchor, autofit: "norm" },
      ),
    });

  // The title, standing on the rule; the line about it hanging under it.
  const titlePt = 40 * u;
  shapes.push(
    textShape(
      "Title",
      { x: margin, y: rule - 0.36 * size.cy, w: textW, h: 0.36 * size.cy - 0.12 * EMU_PER_INCH * u },
      [[{ text: input.title, size: titlePt, bold: true, color: ink }]],
      "b",
      { slide: input.first, tooltip: "Start" },
    ),
  );
  shapes.push(
    kit.sp({
      name: "Rule",
      box: { x: margin, y: rule, w: 0.9 * EMU_PER_INCH * u, h: 0.05 * EMU_PER_INCH * u },
      geom: prstGeomXml({ prst: "rect" }),
      fill: solidFill(input.accent),
      line: noLine,
    }),
  );
  if (input.subtitle?.trim()) {
    shapes.push(
      textShape(
        "Subtitle",
        { x: margin, y: rule + 0.22 * EMU_PER_INCH * u, w: textW, h: size.cy - margin - 0.5 * EMU_PER_INCH * u - (rule + 0.22 * EMU_PER_INCH * u) },
        [[{ text: input.subtitle.trim(), size: 20 * u, color: dim }]],
        "t",
      ),
    );
  }
  if (input.facts.length) {
    shapes.push(
      textShape(
        "Facts",
        { x: margin, y: size.cy - margin - 0.3 * EMU_PER_INCH * u, w: textW, h: 0.3 * EMU_PER_INCH * u },
        [[{ text: input.facts.join("  ·  "), size: 12 * u, color: faint }]],
        "b",
      ),
    );
  }

  // The contents: a line a level, each one a link to its slide.
  if (withContents) {
    const left = size.cx * 0.6;
    const right = size.cx - margin * 0.8;
    const top = margin;
    const headPt = 12 * u;
    shapes.push(textShape("Contents", { x: left, y: top, w: right - left, h: headPt * EMU_PER_PT * 1.6 }, [[{ text: "CONTENTS", size: headPt, bold: true, color: faint }]], "t"));
    const listTop = top + headPt * EMU_PER_PT * 2.4;
    const availH = size.cy - margin - listTop;
    const count = input.contents.length;
    const columns = Math.min(MAX_COLUMNS, Math.ceil(count / ROWS));
    const rows = Math.ceil(count / columns);
    const lineH = Math.min(0.4 * EMU_PER_INCH * u, availH / rows);
    const linePt = Math.max(8, Math.min(16 * u, (lineH / EMU_PER_PT) * 0.62));
    const gutter = 0.2 * EMU_PER_INCH * u;
    const colW = (right - left - gutter * (columns - 1)) / columns;
    const indent = 0.22 * EMU_PER_INCH * u;
    input.contents.forEach((entry, i) => {
      const col = Math.floor(i / rows);
      const row = i % rows;
      const shift = Math.min(entry.depth, 4) * indent;
      const w = Math.max(colW - shift, colW * 0.4);
      const label = fitLine(entry.label, linePt, entry.depth === 0, w);
      shapes.push(
        kit.sp({
          name: `Contents: ${entry.label}`,
          txBox: true,
          link: { slide: entry.slide, tooltip: `Go to ${entry.label}` },
          box: { x: left + col * (colW + gutter) + shift, y: listTop + row * lineH, w, h: lineH },
          geom: prstGeomXml({ prst: "rect" }),
          fill: "<a:noFill/>",
          line: noLine,
          text: txBody([{ runs: [{ text: label, size: linePt, bold: entry.depth === 0, color: entry.depth === 0 ? ink : dim }] }], {
            wrap: false,
            inset: { l: 0, t: 0, r: 0, b: 0 },
            anchor: "ctr",
            autofit: "norm",
          }),
        }),
      );
    });
  }

  return { xml: slideXml("Title", kit.bg, shapes), rels: kit.rels };
}

/** A label cut short with an ellipsis where one line of `width` EMU would not hold it at `pt`. */
function fitLine(label: string, pt: number, bold: boolean, width: number): string {
  const fits = (text: string) => boxWidth(text, pt, "sans", bold) * EMU_PER_PT <= width;
  if (fits(label)) return label;
  let n = label.length;
  while (n > 1 && !fits(`${label.slice(0, n).trimEnd()}…`)) n--;
  return `${label.slice(0, n).trimEnd()}…`;
}
