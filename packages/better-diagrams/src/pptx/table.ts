/**
 * table.ts — a list as slides of the deck: a title and a PowerPoint table, one
 * that can be sorted, filled in and restyled there like any other, on as many
 * slides as its rows need, each with the headings again.
 *
 * PowerPoint grows a row to its words and never shrinks one, so each row is
 * given the height its words are measured to take: that is what decides how
 * many fit.
 */
import type { DeckSlide } from "./assemble";
import { BASE_CX, boxWidth, createKit, slideXml, titleEl, type KitPalette, type SlideLink } from "./kit";
import { cellBody, type Run } from "./text";
import { attrs, EMU_PER_INCH, EMU_PER_PT, emu, esc, parseColor, solidFill, type Rgba } from "./xml";

export interface TableColumn {
  head: string;
  /** Its share of the table's width: the columns' add up to 1. */
  share: number;
}

export interface TableCell {
  text: string;
  bold?: boolean;
  color?: string;
}

export interface TableSlidesInput {
  size: { cx: number; cy: number };
  palette: KitPalette & { text: string; textDim: string; surface: string; border: string };
  title: string;
  /** Where a click on the title goes. */
  back?: SlideLink;
  columns: readonly TableColumn[];
  rows: ReadonlyArray<readonly TableCell[]>;
}

const CELL_PT = 12;
const LINE = 1.22;
/** Inside a cell: left and right, then top and bottom, in points. */
const PAD_X = 6;
const PAD_Y = 4;

/** How many lines `text` runs to in a cell `width` points wide. */
function linesOf(text: string, pt: number, bold: boolean, width: number): number {
  const wide = (s: string) => boxWidth(s, pt, "sans", bold);
  return text.split("\n").reduce((sum, said) => {
    let lines = 1;
    let line = "";
    for (const word of said.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (wide(next) <= width) {
        line = next;
        continue;
      }
      if (line) lines += 1;
      // A word longer than the cell is broken across lines.
      lines += Math.max(0, Math.ceil(wide(word) / width) - 1);
      line = word;
    }
    return sum + lines;
  }, 0);
}

export function tableSlides(input: TableSlidesInput): DeckSlide[] {
  const { size, palette, columns } = input;
  const u = size.cx / BASE_CX;
  const pt = CELL_PT * u;
  const margin = 0.5 * EMU_PER_INCH * u;
  const top = 0.75 * EMU_PER_INCH * u;
  const width = size.cx - 2 * margin;
  const ink = parseColor(palette.text);
  const dim = parseColor(palette.textDim);
  const widths = columns.map((c) => Math.round(width * c.share));
  const heightOf = (cells: readonly TableCell[]) =>
    Math.max(...cells.map((cell, i) => linesOf(cell.text, pt, !!cell.bold, widths[i]! / EMU_PER_PT - 2 * PAD_X * u))) * pt * LINE * EMU_PER_PT + 2 * PAD_Y * u * EMU_PER_PT;
  const head: TableCell[] = columns.map((c) => ({ text: c.head, bold: true }));
  const headH = heightOf(head);
  const room = size.cy - top - margin - headH;

  const pages: Array<Array<{ cells: readonly TableCell[]; h: number }>> = [[]];
  let used = 0;
  for (const cells of input.rows) {
    const h = heightOf(cells);
    if (used + h > room && pages.at(-1)!.length) {
      pages.push([]);
      used = 0;
    }
    pages.at(-1)!.push({ cells, h });
    used += h;
  }

  const rule = (tag: string, color: Rgba | null, w: number) => (color ? `<a:${tag} w="${emu(w * EMU_PER_PT)}">${solidFill(color)}</a:${tag}>` : `<a:${tag} w="0"><a:noFill/></a:${tag}>`);
  const line = parseColor(palette.border);
  const cellXml = (cell: TableCell, fill: string, isHead: boolean) => {
    const run: Run = { text: cell.text, size: pt, bold: cell.bold, color: (cell.color ? parseColor(cell.color) : null) ?? (isHead ? dim : ink) };
    const pad = { marL: emu(PAD_X * u * EMU_PER_PT), marR: emu(PAD_X * u * EMU_PER_PT), marT: emu(PAD_Y * u * EMU_PER_PT), marB: emu(PAD_Y * u * EMU_PER_PT) };
    return `<a:tc>${cellBody([{ runs: cell.text ? [run] : [{ ...run, text: " " }] }])}<a:tcPr${attrs({ ...pad, anchor: "t" })}>${rule("lnL", null, 0)}${rule("lnR", null, 0)}${rule("lnT", null, 0)}${rule("lnB", line, isHead ? 1.5 * u : 0.75 * u)}${fill}</a:tcPr></a:tc>`;
  };
  const rowXml = (cells: readonly TableCell[], h: number, isHead: boolean) =>
    `<a:tr h="${emu(h)}">${cells.map((cell) => cellXml(cell, isHead ? solidFill(parseColor(palette.surface)) : "<a:noFill/>", isHead)).join("")}</a:tr>`;

  return pages.map((rows, page) => {
    const kit = createKit({ k: 1, ox: 0, oy: 0, px0: 0, py0: 0 }, palette);
    const name = pages.length > 1 ? `${input.title} (${page + 1} of ${pages.length})` : input.title;
    const xml =
      `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${kit.newId()}" name="${esc(input.title)}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
      `<p:xfrm><a:off x="${emu(margin)}" y="${emu(top)}"/><a:ext cx="${emu(widths.reduce((a, b) => a + b, 0))}" cy="${emu(headH + rows.reduce((a, r) => a + r.h, 0))}"/></p:xfrm>` +
      `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${widths.map((w) => `<a:gridCol w="${emu(w)}"/>`).join("")}</a:tblGrid>` +
      `${rowXml(head, headH, true)}${rows.map((r) => rowXml(r.cells, r.h, false)).join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
    const title = titleEl(kit, { crumbs: [], current: name, ...(input.back ? { back: input.back } : {}) }, size, palette);
    return { xml: slideXml(name, kit.bg, [title, { xml, box: null }]), rels: kit.rels, notes: [] };
  });
}
