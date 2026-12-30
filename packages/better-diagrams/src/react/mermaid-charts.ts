/**
 * mermaid-charts.ts — a chart as Mermaid writes one.
 *
 * Mermaid has a form of its own for three of the charts: `quadrantChart`,
 * `journey` and `wardley-beta`. A document that is one of them, and nothing
 * else, exports as that; any other chart (a service blueprint, one with
 * columns of its own) stays a flowchart, its rows as subgraphs. What Mermaid's
 * form has no place for goes in as a comment, so nothing said is lost.
 */
import { alongScale, bandNamed, chartBoxes, isBanded, isChartKind, scaleOf, type ChartAxis } from "../contract/charts";
import type { DiagramNode, DiagramTemplate } from "../contract/schema";

export const oneLine = (text: string) => String(text).replace(/\s+/g, " ").trim();
/** The words that open a statement in one of the forms, and in the text of an axis. */
const OPENS = /^(title|acctitle|accdescr|x-axis|y-axis|quadrant|classdef|size|anchor|component|evolve|evolution|pipeline|note|annotations?|accelerator|deaccelerator|label|inertia|build|buy|outsource|market)\b/i;
/** In a pair of double quotes when it is anything but plain words. "#2;" inside them would be read as a character's number, and go. */
const word = (text: string) => {
  const said = oneLine(text).replace(/"/g, "'").replace(/#(?=\w+;)/g, "no. ");
  return /^[A-Za-z][A-Za-z0-9 ]*$/.test(said) && !OPENS.test(said) ? said : `"${said}"`;
};
/** Mermaid's journey has no quotes: a colon, a semicolon or a hash would end the name. */
const bare = (text: string) => oneLine(text).replace(/\s*[:;]\s*/g, ", ").replace(/#/g, "no. ").trim() || " ";
export const mermaidComment = (text: string) => `%% ${oneLine(text).replace(/[{}]/g, "")}`;

/** Where a value is along a scale, from 0 to 1; the middle for one that says nothing the scale has. */
const shareOf = (axis: ChartAxis, value: number | string | undefined): number => alongScale(axis, value) ?? 0.5;

const comment = mermaidComment;

const round = (n: number) => String(Math.round(n * 100) / 100);
/** A Wardley map's numbers have a decimal point, or its grammar won't have them. */
const place = (n: number) => (Math.round(n * 1000) / 1000).toFixed(3).replace(/0{1,2}$/, "");

/** The chart that is all there is to see at the top of the document, if it is one. */
function onlyChart(template: DiagramTemplate, visible: ReadonlySet<string>): { chart: DiagramNode; boxes: DiagramNode[]; notes: DiagramNode[] } | undefined {
  const seen = template.nodes.filter((n) => visible.has(n.id));
  const top = seen.filter((n) => !n.parentId);
  const charts = top.filter((n) => isChartKind(n.kind) && n.axes);
  const notes = seen.filter((n) => n.kind === "text");
  if (charts.length !== 1 || top.some((n) => n !== charts[0] && n.kind !== "text")) return undefined;
  const chart = charts[0]!;
  const boxes = chartBoxes(seen, chart.id).filter((n) => n.kind !== "text");
  // A group on a chart, with boxes in it, is more than a point: a flowchart keeps it whole.
  if (seen.some((n) => n.parentId && n.parentId !== chart.id && n.kind !== "text")) return undefined;
  return { chart, boxes, notes };
}

/** A document that is one quadrant, Wardley map or journey, as Mermaid writes it; undefined for any other. */
export function chartToMermaid(template: DiagramTemplate, visible: { nodes: ReadonlySet<string>; edges: ReadonlySet<string> }): string | undefined {
  const only = onlyChart(template, visible.nodes);
  if (!only) return undefined;
  const { chart, boxes, notes } = only;
  const axes = chart.axes!;
  const edges = template.edges.filter((e) => visible.edges.has(e.id));
  const name = new Map(template.nodes.map((n) => [n.id, oneLine(n.label) || n.id]));
  const left = [
    ...notes.map((n) => comment(n.label)),
    ...boxes.filter((n) => n.description).map((n) => comment(`${n.label}: ${n.description}`)),
  ];
  const lineWords = () => edges.map((e) => comment(`${name.get(e.source)} -> ${name.get(e.target)}${e.label ? `: ${e.label}` : ""}`));
  const title = oneLine(chart.label);

  if (axes.use === "wardley" && !isBanded(axes.x) && !isBanded(axes.y)) return wardley(title, axes.x, axes.y, boxes, edges, left);
  if (!isBanded(axes.x) && !isBanded(axes.y) && !axes.x.bands && !axes.y.bands) {
    const ends = (axis: ChartAxis, which: string) => {
      const [from, to] = [axis.from, axis.to].map((end) => (axis.label ? `${end ?? ""} ${end ? axis.label.toLowerCase() : ""}`.trim() : (end ?? "")));
      if (from && to) return [`    ${which} ${word(from)} --> ${word(to)}`];
      return from || to || axis.label ? [`    ${which} ${word(from || to || axis.label!)}`] : [];
    };
    const [topLeft, topRight, bottomLeft, bottomRight] = axes.quadrants ?? [];
    const corners = [topRight, topLeft, bottomLeft, bottomRight].flatMap((said, i) => (said ? [`    quadrant-${i + 1} ${word(said)}`] : []));
    return [
      "quadrantChart",
      ...(title ? [`    title ${bare(title)}`] : []),
      ...ends(axes.x, "x-axis"),
      ...ends(axes.y, "y-axis"),
      ...corners,
      ...boxes.map((n) => `    ${word(name.get(n.id)!)}: [${round(shareOf(axes.x, n.at?.x))}, ${round(shareOf(axes.y, n.at?.y))}]`),
      ...[...left, ...lineWords()].map((l) => `    ${l}`),
    ].join("\n");
  }
  const rows = axes.y.bands ?? [];
  const curve = rows.findIndex((r) => r.curve);
  if (isBanded(axes.x) && isBanded(axes.y) && curve >= 0) return journey(title, axes.x, axes.y, curve, boxes, [...left, ...lineWords()]);
  return undefined;
}

/** A journey map: a section per stage, what is done there as its tasks, each scored by how it feels. */
function journey(title: string, x: ChartAxis, y: ChartAxis, curve: number, boxes: readonly DiagramNode[], left: readonly string[]): string {
  const rowOf = (n: DiagramNode) => Math.max(0, bandNamed(y.bands, n.at?.y));
  const done = rowOf(boxes.find((n) => rowOf(n) !== curve) ?? boxes[0] ?? ({ at: { y: y.bands![0]!.name } } as DiagramNode));
  // The first row that isn't the curve is what is done.
  const doing = y.bands!.findIndex((_, i) => i !== curve);
  const tasksRow = boxes.some((n) => rowOf(n) === doing) ? doing : done;
  // Mermaid's has no rows: what ours are called, and which of them is a curve, is for reading it back.
  const lines = ["journey", ...(title ? [`    title ${bare(title)}`] : []), `    ${comment(`rows: ${y.bands!.map((b) => `${oneLine(b.name).replace(/;/g, ",")}${b.curve ? " ~" : ""}`).join("; ")}`)}`];
  for (const [i, stage] of x.bands!.entries()) {
    const here = boxes.filter((n) => Math.max(0, bandNamed(x.bands, n.at?.x)) === i);
    if (!here.length) continue;
    const felt = here.filter((n) => rowOf(n) === curve);
    const level = felt.length ? felt.reduce((sum, n) => sum + (n.at?.level ?? 0.5), 0) / felt.length : 0.5;
    const score = (n: number) => 1 + Math.round(n * 4);
    const tasks = here.filter((n) => rowOf(n) === tasksRow && tasksRow !== curve);
    lines.push(`    section ${bare(stage.name)}`);
    if (tasks.length) {
      lines.push(...tasks.map((n) => `      ${bare(n.label)}: ${score(level)}`));
      lines.push(...felt.map((n) => `      ${comment(`${y.bands![curve]!.name}: ${n.label}`)}`));
    } else if (felt.length) lines.push(`      ${comment(`as ${y.bands![curve]!.name}`)}`, ...felt.map((n) => `      ${bare(n.label)}: ${score(n.at?.level ?? 0.5)}`));
    lines.push(...here.filter((n) => rowOf(n) !== tasksRow && rowOf(n) !== curve).map((n) => `      ${comment(`${y.bands![rowOf(n)]!.name}: ${n.label}`)}`));
  }
  return [...lines, ...left.map((l) => `    ${l}`)].join("\n");
}

/** A Wardley map: how visible a part is, then how evolved, as that notation writes its places. */
function wardley(title: string, x: ChartAxis, y: ChartAxis, boxes: readonly DiagramNode[], edges: DiagramTemplate["edges"], left: readonly string[]): string {
  const byId = new Map(boxes.map((n) => [n.id, n]));
  const moves = edges.filter((e) => e.relation === "wardley-evolves" && byId.has(e.source) && byId.has(e.target));
  // Where a part is going is said of the part: its second circle is that arrow's end, unless something else hangs on it.
  const goal = new Set(moves.map((e) => e.target).filter((id) => !edges.some((e) => e.relation !== "wardley-evolves" && (e.source === id || e.target === id))));
  // Names are what its lines go by, so each has its own.
  const taken = new Set<string>();
  const called = new Map<string, string>();
  for (const n of boxes) {
    if (goal.has(n.id)) continue;
    const base = oneLine(n.label) || n.id;
    let said = base;
    for (let i = 2; taken.has(said.toLowerCase()); i++) said = `${base} ${i}`;
    taken.add(said.toLowerCase());
    called.set(n.id, word(said));
  }
  const { min, max } = scaleOf(x);
  // Mermaid's own stages are a quarter each: said with where each ends, a part stands in the stage it stands in here.
  const ends = (x.bands ?? []).map((s) => `${word(s.name)}@${place(((s.until ?? max) - min) / (max - min || 1))}`);
  return [
    "wardley-beta",
    ...(title ? [`    title ${bare(title)}`] : []),
    ...(ends.length > 1 ? [`    evolution ${ends.join(" -> ")}`] : []),
    ...boxes.flatMap((n) => (goal.has(n.id) ? [] : [`    ${n.kind === "wardley-anchor" ? "anchor" : "component"} ${called.get(n.id)} [${place(shareOf(y, n.at?.y))}, ${place(shareOf(x, n.at?.x))}]`])),
    ...edges.flatMap((e) => {
      const [from, to] = [called.get(e.source), called.get(e.target)];
      if (moves.includes(e)) return from ? [`    evolve ${from} ${place(shareOf(x, byId.get(e.target)!.at?.x))}`] : [];
      return from && to ? [`    ${from} -> ${to}${e.label ? `; ${oneLine(e.label).replace(/;/g, ",")}` : ""}`] : [];
    }),
    ...left.map((l) => `    ${l}`),
  ].join("\n");
}
