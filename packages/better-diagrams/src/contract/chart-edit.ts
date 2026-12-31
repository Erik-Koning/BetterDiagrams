/**
 * chart-edit.ts — changing a chart: what a box is worth once somebody has
 * moved it, its columns and rows, and a ready-made one to start from.
 *
 * Reading a document goes from values to places (`settleCharts`). An edit on
 * a canvas goes the other way first: a box that was moved takes the value of
 * where it is, and then every box is put on its value. So a drag, a nudge, an
 * alignment and a paste all mean what they look like, and nothing else in the
 * editor has to know what a chart is.
 */
import { reattach } from "./attached";
import { CHART_KIND, bandNamed, isBanded, isChartKind, readCharts, scaleOf, settleCharts, validateAxes, type ChartAt, type ChartAxes, type ChartBand, type ChartUse } from "./charts";
import { fitNodeLabels } from "./fit-labels";
import { roomOnly } from "./insert-on-line";
import { knownRelation } from "./relations";
import { rerouteAfterMove } from "./route-lines";
import { CONTAINER_KINDS, LANE_KINDS, type DiagramNode, type DiagramTemplate } from "./schema";

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * A document after an edit, with every box of a chart on its value again. One
 * the edit moved is worth what its new place says; one whose value the edit
 * changed goes where that is; and a chart that was resized keeps every value.
 * A chart that had to grow moves what is round it along. The same document
 * when it has no charts, or nothing is out of place.
 */
export function followCharts(before: DiagramTemplate | undefined, after: DiagramTemplate, opts: { containerKinds?: readonly string[] } = {}): DiagramTemplate {
  if (!after.nodes.some((n) => isChartKind(n.kind) || n.at)) return after;
  const nodes = settleCharts(readCharts(before?.nodes ?? [], after.nodes));
  return nodes === after.nodes ? after : roomForCharts(after, { ...after, nodes }, opts);
}

/** What stands round a chart that grew, moved along by as much; and the lines of every box that is somewhere else, routed again. */
export function roomForCharts(from: DiagramTemplate, to: DiagramTemplate, opts: { containerKinds?: readonly string[] } = {}): DiagramTemplate {
  const containerKinds = opts.containerKinds ?? CONTAINER_KINDS;
  const was = new Map(from.nodes.map((n) => [n.id, n]));
  const grown = to.nodes.filter((n) => isChartKind(n.kind) && !n.outside && was.has(n.id) && (n.w > was.get(n.id)!.w || n.h > was.get(n.id)!.h));
  let out = to;
  if (grown.length) {
    const containers = new Set(containerKinds);
    // What is in a chart, or on an edge, is placed by that, and in nobody's way.
    const inside = new Set(to.nodes.filter((n) => n.attached || chartHolding(to.nodes, n)).map((n) => n.id));
    const roomy = fitNodeLabels(
      { ...to, nodes: to.nodes.filter((n) => !inside.has(n.id)) },
      roomOnly((kind) => containers.has(kind) && !isChartKind(kind), to.settings?.groupContents === "hide"),
      new Map(grown.map((n) => [n.id, { x: n.x, y: n.y, w: was.get(n.id)!.w, h: was.get(n.id)!.h }])),
    );
    if (roomy) {
      const at = new Map(roomy.nodes.map((n) => [n.id, n]));
      // An event on a step's edge goes where the step went.
      out = reattach({ ...to, ...roomy, nodes: to.nodes.map((n) => at.get(n.id) ?? n) });
    }
  }
  const moved = out.nodes.flatMap((n) => {
    const b = was.get(n.id);
    return b && b.x === n.x && b.y === n.y && b.w === n.w && b.h === n.h ? [] : [n.id];
  });
  return moved.length ? rerouteAfterMove(out, moved, { containerKinds }) : out;
}

/** The chart a box is in, however deep, or undefined. */
export function chartHolding(nodes: readonly DiagramNode[], node: DiagramNode): DiagramNode | undefined {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  for (let at = node.parentId ? byId.get(node.parentId) : undefined; at && !seen.has(at.id); at = at.parentId ? byId.get(at.parentId) : undefined) {
    if (isChartKind(at.kind)) return at;
    seen.add(at.id);
  }
  return undefined;
}

// ─── Putting boxes on ────────────────────────────────────────────────────────

/** What a box is worth in full: what was said, then what it was, then the middle of a scale and the first column or row. */
function worthInFull(axes: ChartAxes, said: ChartAt, was: ChartAt | undefined): ChartAt {
  const one = (which: "x" | "y") => {
    if (said[which] !== undefined) return said[which];
    if (was?.[which] !== undefined) return was[which];
    const { min, max } = scaleOf(axes[which]);
    return isBanded(axes[which]) ? axes[which].bands![0].name : (min + max) / 2;
  };
  const level = said.level ?? was?.level;
  return { x: one("x"), y: one("y"), ...(level === undefined ? {} : { level }) };
}

/**
 * Put a box on a chart, worth `at`: one that is on it already takes the new
 * value, and one from anywhere else comes to it, with what is in it. What
 * `at` leaves out stays as it was. Null for a box that can't go: a locked
 * one, a mark on another's edge, or one the chart is in.
 */
export function putOnChart(template: DiagramTemplate, nodeId: string, chartId: string, at: ChartAt, opts: { containerKinds?: readonly string[] } = {}): DiagramTemplate | null {
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const [node, chart] = [byId.get(nodeId), byId.get(chartId)];
  if (!node || !chart || !isChartKind(chart.kind) || node.locked || node.attached) return null;
  for (let up: DiagramNode | undefined = chart, seen = 0; up && seen < 100; up = up.parentId ? byId.get(up.parentId) : undefined, seen++) if (up.id === nodeId) return null;
  const { outside: _outside, zoneId: _zone, ...rest } = node;
  const moved = { ...rest, parentId: chartId, at: worthInFull(chart.axes ?? validateAxes(undefined), at, node.parentId === chartId ? node.at : undefined) } as DiagramNode;
  // After the chart, and after what it brings along's own place in the list is kept: a parent is written before its children.
  const others = template.nodes.filter((n) => n.id !== nodeId);
  const where = others.findIndex((n) => n.id === chartId) + 1;
  const already = node.parentId === chartId;
  const nodes = already ? template.nodes.map((n) => (n.id === nodeId ? moved : n)) : [...others.slice(0, where), moved, ...others.slice(where)];
  return followCharts(template, { ...template, nodes }, opts);
}

// ─── Columns and rows ────────────────────────────────────────────────────────

export type BandChange =
  | { type: "add"; /** After this one; absent, at the end. */ after?: number; name?: string }
  | { type: "rename"; index: number; name: string }
  | { type: "move"; index: number; to: number }
  | { type: "remove"; index: number }
  | { type: "set"; index: number; band: Partial<Omit<ChartBand, "name" | "until">> };

/**
 * Change a chart's columns, rows or stages. Its boxes go along: a renamed or
 * a moved one keeps its boxes, and those of one that is removed go to the one
 * beside it. Null when there is nothing to change.
 */
export function changeBands(template: DiagramTemplate, chartId: string, which: "x" | "y", change: BandChange): DiagramTemplate | null {
  const chart = template.nodes.find((n) => n.id === chartId);
  if (!chart || !isChartKind(chart.kind)) return null;
  const axes = chart.axes ?? validateAxes(undefined);
  const bands = axes[which].bands ?? [];
  const banded = !bands.length || isBanded(axes[which]);
  const said = { ...axes[which] };
  const names = new Map<string, string>();
  let next: ChartBand[] = bands.map((b) => ({ ...b }));
  const free = (name: string, but = -1) => {
    const taken = new Set(next.flatMap((b, i) => (i === but ? [] : [b.name.toLowerCase()])));
    let out = name;
    for (let i = 2; taken.has(out.toLowerCase()); i++) out = `${name} ${i}`;
    return out;
  };
  if (change.type === "add") {
    const at = change.after === undefined ? next.length : Math.min(next.length, Math.max(0, change.after + 1));
    const band: ChartBand = { name: free(change.name?.trim() || (which === "x" ? "New column" : "New row")) };
    if (!banded) {
      // A stage of a scale takes half of the one it follows.
      const host = Math.max(0, at - 1);
      const [from, until] = [host ? next[host - 1].until! : (said.min ?? 0), next[host].until ?? said.max ?? 1];
      const middle = (from + until) / 2;
      if (next[host].until !== undefined) band.until = until;
      next[host] = { ...next[host], until: middle };
      next.splice(host + 1, 0, band);
    } else next.splice(at, 0, band);
  } else if (!next[change.index]) return null;
  else if (change.type === "rename") {
    const name = free(change.name.trim(), change.index);
    if (!change.name.trim() || name === next[change.index].name) return null;
    names.set(next[change.index].name, name);
    next[change.index].name = name;
  } else if (change.type === "move") {
    const to = Math.min(next.length - 1, Math.max(0, change.to));
    if (to === change.index) return null;
    if (banded) next.splice(to, 0, ...next.splice(change.index, 1));
    else {
      // On a scale the stages change names, not places: a box's value is a number either way.
      const ends = next.map((b) => b.until);
      next.splice(to, 0, ...next.splice(change.index, 1));
      next = next.map(({ until: _until, ...b }, i) => ({ ...b, ...(ends[i] === undefined ? {} : { until: ends[i] }) }));
    }
  } else if (change.type === "remove") {
    if (next.length < 2) return null;
    const [gone] = next.splice(change.index, 1);
    // The one before it, or after; a row with a curve only when there is no other.
    const beside = [next[change.index - 1], next[change.index]].filter((b): b is ChartBand => !!b);
    const heir = beside.find((b) => !b.curve) ?? beside[0];
    names.set(gone.name, heir.name);
    if (!banded) delete next[next.length - 1].until;
  } else {
    const band: ChartBand = { ...next[change.index], ...change.band };
    for (const key of ["line", "curve", "color"] as const) if (!band[key]) delete band[key];
    if (same(band, next[change.index])) return null;
    next[change.index] = band;
  }
  const changed: ChartAxes = validateAxes({ ...axes, [which]: { ...said, bands: next } });
  const nodes = template.nodes.map((n) => {
    if (n.id === chartId) return { ...n, axes: changed };
    const value = n.at?.[which];
    if (n.parentId !== chartId || !banded || typeof value !== "string") return n;
    const name = names.get(bands[bandNamed(bands, value)]?.name ?? "");
    return name === undefined ? n : { ...n, at: { ...n.at, [which]: name } };
  });
  return followCharts(template, { ...template, nodes });
}

// ─── To start from ───────────────────────────────────────────────────────────

/** What each ready-made chart is called, for a menu, and what it is for. */
export const CHART_STARTERS: ReadonlyArray<{ use: ChartUse; label: string; hint: string; axes: ChartAxes }> = /* @__PURE__ */ (() => [
  {
    use: "quadrant" as const,
    label: "Quadrant",
    hint: "Two scales and four corners: effort and value, reach and risk",
    axes: validateAxes({ use: "quadrant", x: { label: "Effort", from: "Low", to: "High" }, y: { label: "Value", from: "Low", to: "High" }, quadrants: ["Do first", "Plan", "Fill in", "Leave"] }),
  },
  { use: "wardley" as const, label: "Wardley map", hint: "What users need, and how evolved each part it stands on is", axes: validateAxes("wardley") },
  { use: "journey" as const, label: "Journey map", hint: "What someone does, thinks and feels at each stage", axes: validateAxes("journey") },
  { use: "blueprint" as const, label: "Service blueprint", hint: "What a customer meets, and the work behind it, step by step", axes: validateAxes("blueprint") },
])();

// ─── A Wardley map drawn with lanes ──────────────────────────────────────────

const WARDLEY_STAGES = [/genesis|novel/i, /custom/i, /product|rental/i, /commodity|utility/i];

/** The four lanes a Wardley map was drawn with before charts, by stage; or undefined. */
export function wardleyLanes(template: DiagramTemplate): DiagramNode[] | undefined {
  const lanes = template.nodes.filter((n) => LANE_KINDS.includes(n.kind as string));
  const stages = WARDLEY_STAGES.map((word) => lanes.find((lane) => word.test(lane.label)));
  if (lanes.length !== 4 || new Set(stages).size !== 4 || !stages.every((s): s is DiagramNode => !!s)) return undefined;
  return new Set(stages.map((s) => s.parentId ?? null)).size === 1 ? stages : undefined;
}

/** That map as a chart: each component as evolved and as visible as where it stands in its lane says. Null when it isn't one. */
export function chartFromLanes(template: DiagramTemplate): DiagramTemplate | null {
  const lanes = wardleyLanes(template);
  if (!lanes) return null;
  const axes = validateAxes("wardley");
  const bands = axes.x.bands!;
  const stage = new Map(lanes.map((lane, i) => [lane.id, i]));
  const [x, y] = [Math.min(...lanes.map((l) => l.x)), Math.min(...lanes.map((l) => l.y))];
  const [w, h] = [Math.max(...lanes.map((l) => l.x + l.w)) - x, Math.max(...lanes.map((l) => l.y + l.h)) - y];
  const ids = new Set(template.nodes.map((n) => n.id));
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  let id = "map";
  for (let i = 2; ids.has(id); i++) id = `map-${i}`;
  const chart: DiagramNode = {
    ...lanes[0],
    id,
    label: "",
    kind: CHART_KIND,
    description: "",
    icon: "none",
    axes,
    x,
    y,
    w: Math.max(w, 960),
    h: Math.max(h, 560),
  };
  const nodes = template.nodes.flatMap((n): DiagramNode[] => {
    const at = stage.get(n.id);
    if (at !== undefined) return n.id === lanes[0].id ? [chart] : [];
    const lane = n.parentId ? stage.get(n.parentId) : undefined;
    if (lane === undefined || n.attached) return [n.parentId && stage.has(n.parentId) ? { ...n, parentId: id } : n];
    const [from, until] = [lane ? bands[lane - 1].until! : 0, bands[lane].until ?? 1];
    const share = (v: number) => Math.min(0.96, Math.max(0.04, v));
    const along = share((n.x + n.w / 2) / lanes[lane].w);
    const up = share(1 - (n.y + n.h / 2) / lanes[lane].h);
    return [{ ...n, parentId: id, at: { x: Math.round((from + along * (until - from)) * 1000) / 1000, y: Math.round(up * 1000) / 1000 } }];
  });
  return followCharts(undefined, { ...template, nodes, edges: template.edges.map(({ points: _points, start: _start, end: _end, ...e }) => {
    // On a chart a line goes straight from one place to the other, as that notation draws it.
    const both = [e.source, e.target].every((end) => stage.has(byId.get(end)?.parentId ?? ""));
    const routing = both ? knownRelation(e.relation ?? "")?.routing : undefined;
    return routing && !e.routing ? { ...e, routing } : e;
  }) });
}
