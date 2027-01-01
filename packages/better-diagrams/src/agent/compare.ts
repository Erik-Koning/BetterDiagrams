/**
 * compare.ts — one diagram arranged several ways, on one sheet, for an agent
 * to choose between by looking.
 *
 * The layout score finds what is wrong with a picture. It doesn't know what
 * the diagram is about, so between two pictures with little wrong it agrees
 * with readers about three times in four, and readers agree with each other
 * more often than that. Whoever wrote the diagram can see which one says it.
 *
 * Each picture is the arrange tool's own answer to the request beside it, so
 * the one that's picked is the one that's drawn.
 */
import { READABLE_ZOOM, lintLayout } from "../contract/layout-lint";
import { ownVocabulary, type ArrangeMode, type LayoutDirection } from "../contract/schema";
import { arrangeDiagram } from "./arrange";
import { placementOf } from "./check";
import { containerKinds, count, errorsIn, listed, measure, type AgentHost } from "./host";
import { drawDiagram, type Picture, type PictureRequest } from "./render";
import type { StudioMode } from "../react/theme";

/** What the arrange tool is asked for one of these: nothing for the diagram as it stands. */
export interface LayoutPick {
  rows?: string;
  /** With the boxes of each row in the order that crosses fewest lines. */
  untangle?: boolean;
  mode?: ArrangeMode;
  direction?: LayoutDirection;
}

export interface LayoutOption {
  /** What it is called on the sheet: A, B, C… */
  letter: string;
  name: string;
  /** What to ask the arrange tool for to get it; null for the one that is there already. */
  pick: LayoutPick | null;
  /** The file's text arranged so. */
  text: string;
  /** Of 100. */
  score: number;
  /** Boxes covering each other, lines through boxes: the findings that are plainly wrong, each in a sentence. */
  wrong: string[];
  width: number;
  height: number;
  /** How large a box's name comes out in a window that shows the whole picture, in pixels. */
  namePx: number;
  /** For rows: the boxes they leave out, placed beside what they're wired to. */
  left?: string[];
}

export interface LayoutComparison extends Picture {
  options: LayoutOption[];
}

/** What a sheet compares besides the rows it is given and the diagram as it stands. */
const WAYS: ReadonlyArray<{ name: string; pick: LayoutPick }> = [
  { name: "Best fit", pick: { mode: "auto" } },
  { name: "Directed flow, left to right", pick: { mode: "directed", direction: "right" } },
  { name: "Directed flow, top to bottom", pick: { mode: "directed", direction: "down" } },
  { name: "Untangle", pick: { mode: "untangle" } },
];
/** More than this on one sheet and none of them is large enough to judge. */
const MOST = 4;
/** One picture's part of the sheet, the shape of a window, and the line over it that says which it is. */
const CELL = { w: 1000, h: 640, caption: 44, gap: 24 };
const NAME_PX = 13;

const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Where everything is: two arrangements with the same answer are one. */
const placesIn = (doc: { nodes: ReadonlyArray<{ id: string; x: number; y: number; w: number; h: number }> }) => JSON.stringify(doc.nodes.map((n) => [n.id, n.x, n.y, n.w, n.h]));

/** `text`, the file `name`, arranged several ways, and a sheet of them; a report instead when it can't be. */
export async function compareLayouts(
  host: AgentHost,
  name: string,
  text: string,
  request: { rows?: string; format?: (doc: unknown) => string | Promise<string> } & Pick<PictureRequest, "theme" | "look"> = {},
): Promise<LayoutComparison | { report: string }> {
  const look: StudioMode = request.look ?? "marketing";
  const arranged = (pick: LayoutPick) => arrangeDiagram(host, name, text, { scope: "all", presentation: look, ...pick }, request.format);
  const found: Array<Omit<LayoutOption, "letter"> & { cost: number; order: number }> = [];
  const places = new Set<string>();
  const add = (title: string, pick: LayoutPick | null, said: string, order: number, left?: string[]) => {
    const raw = JSON.parse(said);
    const own = ownVocabulary(raw, host.VALIDATE);
    const doc = host.validateDoc("architecture", raw, own.options);
    if (!pick && placementOf(doc, raw).none) return;
    const key = placesIn(doc);
    if (places.has(key)) return;
    places.add(key);
    const report = measure(host, doc, own);
    // The size is the top level's, which is what the sheet shows.
    const { width, height, zoom } = lintLayout(doc, { frames: "root", containerKinds: containerKinds(host, own) }).metrics;
    found.push({ name: title, pick, text: said, score: report.score, wrong: errorsIn(report).map((finding) => finding.message), width: Math.round(width), height: Math.round(height), namePx: Math.round(zoom * NAME_PX), ...(left?.length ? { left } : {}), cost: report.cost, order });
  };

  if (request.rows) {
    const pick = { rows: request.rows };
    const own = await arranged(pick);
    if (!own.scope) return { report: own.report };
    add("Your rows", pick, own.text ?? text, 0, own.left);
    // The same rows, each in the order that crosses fewest lines: no picture of its own where that changes nothing.
    const untangled = await arranged({ ...pick, untangle: true });
    if (untangled.scope) add("Your rows, untangled", { ...pick, untangle: true }, untangled.text ?? text, 0.5, untangled.left);
  }
  const first = await arranged(WAYS[0]!.pick);
  if (!first.scope) return { report: first.report };
  add("As it is now", null, text, 1);
  // Beside an arrangement that measures well, Best fit is that arrangement, polished: the last thing worth a picture.
  add(first.kept ? "As it is now, polished" : WAYS[0]!.name, WAYS[0]!.pick, first.text ?? text, first.kept ? 3 : 2);
  for (const way of WAYS.slice(1)) {
    const done = await arranged(way.pick);
    if (done.scope) add(way.name, way.pick, done.text ?? text, 2);
  }

  const options = found
    .sort((a, b) => a.order - b.order || a.cost - b.cost)
    .slice(0, MOST)
    .map(({ cost: _cost, order: _order, ...option }, i): LayoutOption => ({ letter: "ABCDEFGH"[i]!, ...option }));

  const dark = request.theme === "dark";
  const [paper, ink, dim, rule] = dark ? ["#0b1120", "#e2e8f0", "#94a3b8", "#334155"] : ["#ffffff", "#0f172a", "#475569", "#cbd5e1"];
  const columns = options.length > 1 ? 2 : 1;
  const rows = Math.ceil(options.length / columns);
  const width = columns * CELL.w + (columns + 1) * CELL.gap;
  const height = rows * (CELL.h + CELL.caption) + (rows + 1) * CELL.gap;
  const cells: string[] = [];
  for (const [i, option] of options.entries()) {
    const picture = drawDiagram(host, name, option.text, { theme: request.theme, look, idPrefix: `option-${option.letter}` });
    if ("report" in picture) return picture;
    const x = CELL.gap + (i % columns) * (CELL.w + CELL.gap);
    const y = CELL.gap + Math.floor(i / columns) * (CELL.h + CELL.caption + CELL.gap);
    // Fitted, never enlarged: how small its words come out is part of what is being compared.
    const scale = Math.min(1, CELL.w / picture.width, CELL.h / picture.height);
    const [w, h] = [picture.width * scale, picture.height * scale];
    const at = { x: x + (CELL.w - w) / 2, y: y + CELL.caption + (CELL.h - h) / 2 };
    cells.push(
      `<text x="${x}" y="${y + 28}" font-family="sans-serif" fill="${ink}"><tspan font-size="26" font-weight="700">${option.letter}</tspan><tspan font-size="20" font-weight="600" dx="12">${esc(option.name)}</tspan><tspan font-size="16" dx="12" fill="${dim}">${option.width} × ${option.height}, score ${option.score}</tspan></text>`,
      `<rect x="${x - 0.5}" y="${y + CELL.caption - 0.5}" width="${CELL.w + 1}" height="${CELL.h + 1}" fill="none" stroke="${rule}"/>`,
      picture.svg.replace(/^<svg ([^>]*?)width="[^"]*" height="[^"]*"/, `<svg $1x="${at.x.toFixed(1)}" y="${at.y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"`),
    );
  }
  return {
    svg: [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`, `<rect width="${width}" height="${height}" fill="${paper}"/>`, ...cells, "</svg>"].join("\n"),
    width,
    height,
    notes: [],
    options,
  };
}

/** One line on each option, with `how` saying how to get it, and under the rows what is wrong with them. */
export const optionLines = (options: readonly LayoutOption[], how: (option: LayoutOption) => string): string[] =>
  options.flatMap((option) => {
    const wrong = option.wrong.length ? `, ${count(option.wrong.length, "thing")} plainly wrong` : "";
    const size = option.namePx < NAME_PX ? `, names about ${option.namePx}px tall in a window that shows it all${option.namePx < READABLE_ZOOM * NAME_PX ? ", too small to read" : ""}` : "";
    const line = `${option.letter}. ${option.name}: ${option.width} × ${option.height}, score ${option.score}${wrong}${size}. ${how(option)}`;
    if (!option.pick?.rows) return [line];
    return [
      line,
      ...(option.left ? [`   The rows leave out ${listed(option.left)}, placed beside what ${option.left.length === 1 ? "it is" : "they are"} wired to.`] : []),
      ...option.wrong.slice(0, 5).map((message) => `   - ${message}`),
      ...(option.wrong.length > 5 ? [`   - …and ${option.wrong.length - 5} more`] : []),
    ];
  });
