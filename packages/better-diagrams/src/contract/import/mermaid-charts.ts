/**
 * import/mermaid-charts.ts — Mermaid's charts whose boxes stand where a value
 * says, read as charts here: `quadrantChart`, `journey` and `wardley-beta`.
 */
import { CHART_PRESETS, type ChartAxes, type ChartBand } from "../charts";
import { METHOD_RELATION_KINDS } from "../methods";
import { relationDressing } from "../relations";
import type { DiagramTemplate } from "../schema";
import { cssColor } from "./css-colors";
import { Ids, counted, slug, type ImportedDiagram } from "./imported";
import { cssOf, madeOf, mermaidWords, readComments, type MermaidText } from "./mermaid-text";

const CHART_ID = "chart";

/** The document a chart is: its frame, what stands on it, and the lines between. */
function chartDoc(text: MermaidText, title: string | undefined, axes: ChartAxes | string, nodes: unknown[], edges: unknown[] = []): DiagramTemplate {
  return madeOf({ ...text, ...(title ? { title } : {}) }, { nodes: [{ id: CHART_ID, label: title ?? "", kind: "chart", axes, parentId: null }, ...nodes], edges });
}

/** "Low effort" and "High effort" are a low and a high of one thing: what both end with is the axis's name. */
function axisOf(from: string, to: string | undefined) {
  if (to === undefined) return { from };
  const [a, b] = [from.split(" "), to.split(" ")];
  let same = 0;
  while (same < Math.min(a.length, b.length) - 1 && a[a.length - 1 - same]!.toLowerCase() === b[b.length - 1 - same]!.toLowerCase()) same += 1;
  if (!same) return { from, to };
  return { label: b.slice(-same).join(" ").replace(/^./, (c) => c.toUpperCase()), from: a.slice(0, -same).join(" "), to: b.slice(0, -same).join(" ") };
}

/** What a comment of ours said of a box, and joined to another. */
function withComments<T extends { id: string; label: string }>(text: MermaidText, nodes: T[]) {
  const byName = new Map<string, string>();
  for (const n of [...nodes].reverse()) byName.set(n.label, n.id);
  const own = readComments(text, byName);
  const about = new Map(own.said.map((s) => [s.id, s.words]));
  return {
    nodes: nodes.map((n) => (about.has(n.id) ? { ...n, description: about.get(n.id) } : n)),
    edges: own.joined.map((j, i) => ({ id: `e${i + 1}`, ...j })),
    left: own.left,
  };
}

/** Read an opened `quadrantChart`. */
export function readQuadrant(text: MermaidText): ImportedDiagram {
  const { notes } = text;
  let title = text.title;
  const axes: ChartAxes = { use: "quadrant", x: {}, y: {} };
  const corners: string[] = [];
  const classes = new Map<string, Record<string, string>>();
  const ids = new Ids();
  ids.take(CHART_ID);
  const points: Array<{ id: string; label: string; kind: string; parentId: string; at: { x: number; y: number }; look: Record<string, string>; worn?: string }> = [];
  for (const { text: row, line } of text.rows) {
    let m = /^([xy])-axis\s+(.+?)(?:\s*-->\s*(.*))?$/i.exec(row);
    if (m) {
      axes[m[1]!.toLowerCase() as "x" | "y"] = axisOf(mermaidWords(m[2]!), m[3]?.trim() ? mermaidWords(m[3]) : undefined);
      continue;
    }
    m = /^quadrant-([1-4])\s+(.+)$/i.exec(row);
    if (m) {
      // There, counted against the clock from the top right; here, read as a page is.
      corners[[1, 0, 2, 3][Number(m[1]) - 1]!] = mermaidWords(m[2]!);
      continue;
    }
    m = /^("[^"]*"|[^:]+?)\s*(?::::([\w-]+))?\s*:\s*\[\s*([\d.]+)\s*,\s*([\d.]+)\s*\]\s*(.*)$/.exec(row);
    if (m) {
      const label = mermaidWords(m[1]!);
      points.push({ id: ids.take(slug(label)), label, kind: "chart-point", parentId: CHART_ID, at: { x: Number(m[3]), y: Number(m[4]) }, look: cssOf(m[5]!), ...(m[2] ? { worn: m[2] } : {}) });
      continue;
    }
    m = /^classDef\s+([\w-]+)\s+(.+)$/.exec(row);
    if (m) classes.set(m[1]!, cssOf(m[2]!));
    else if (/^title\b/i.test(row)) title = mermaidWords(row.slice(5));
    else notes.add(`Couldn't read "${row.slice(0, 60)}"`, line);
  }
  if (corners.length) axes.quadrants = [0, 1, 2, 3].map((i) => corners[i] ?? "") as unknown as ChartAxes["quadrants"];
  const { nodes, edges } = withComments(text, points.map(({ look, worn, ...p }) => {
    const color = cssColor(look.color ?? (worn ? classes.get(worn)?.color : undefined));
    return { ...p, ...(color ? { color } : {}) };
  }));
  return { kind: "architecture", doc: chartDoc(text, title, axes, nodes, edges), what: "Mermaid quadrant chart", said: points.length ? counted(["point", points.length]) : "no points yet", notes: notes.list };
}

/** What a journey's rows are called when it is this package's own: "%% rows: Doing; Feeling ~", the wave after the one that is a curve. */
export const ROWS_COMMENT = "rows: ";

/** Read an opened `journey`. */
export function readJourney(text: MermaidText): ImportedDiagram {
  const { notes } = text;
  let title = text.title;
  const preset = CHART_PRESETS.journey.y.bands!;
  const given = text.comments.find((c) => c.text.startsWith(ROWS_COMMENT))?.text.slice(ROWS_COMMENT.length).split(";").map((s) => s.trim()).filter(Boolean);
  const rows: ChartBand[] = given
    ? given.map((name) => {
        const [bare, curve] = [name.replace(/\s*~$/, ""), name.endsWith("~")];
        return preset.find((b) => b.name === bare) ?? { name: bare, ...(curve ? { curve: true } : {}) };
      })
    : [preset[0]!, preset.find((b) => b.curve)!];
  const curve = rows.find((b) => b.curve)?.name ?? "";
  const doing = rows.find((b) => !b.curve)?.name ?? curve;

  interface Stage {
    name: string;
    tasks: Array<{ label: string; score: number; who: string }>;
    said: Array<{ row: string; label: string }>;
    felt?: boolean;
  }
  const stages: Stage[] = [];
  const stage = () => stages[stages.length - 1] ?? stages[stages.push({ name: "", tasks: [], said: [] }) - 1]!;
  const comments = given ? text.comments.map((c) => ({ text: c.text, line: c.line, own: true })) : [];
  for (const { text: row, line, own } of [...text.rows.map((r) => ({ ...r, own: false })), ...comments].sort((a, b) => a.line - b.line)) {
    if (own) {
      if (!stages.length || row.startsWith(ROWS_COMMENT)) continue;
      if (row === `as ${curve}`) stage().felt = true;
      const said = rows.find((b) => row.startsWith(`${b.name}: `));
      if (said) stage().said.push({ row: said.name, label: row.slice(said.name.length + 2) });
      continue;
    }
    if (/^title\b/i.test(row)) title = mermaidWords(row.slice(5));
    else if (/^section\b/i.test(row)) {
      let name = mermaidWords(row.slice(7));
      for (let n = 2; stages.some((s) => s.name.toLowerCase() === name.toLowerCase()); n++) name = `${name.replace(/ \d+$/, "")} ${n}`;
      stages.push({ name, tasks: [], said: [] });
    } else {
      const m = /^(.+?)\s*:\s*(\d+(?:\.\d+)?)\s*(?::\s*(.*))?$/.exec(row);
      if (!m) notes.add(`Couldn't read "${row.slice(0, 60)}"`, line);
      else stage().tasks.push({ label: mermaidWords(m[1]!), score: Math.min(5, Math.max(1, Number(m[2]))), who: (m[3] ?? "").split(",").map((s) => s.trim()).filter(Boolean).join(", ") });
    }
  }
  const ids = new Ids();
  ids.take(CHART_ID);
  const level = (score: number) => (score - 1) / 4;
  const nodes: unknown[] = [];
  const put = (kind: string, label: string, at: Record<string, unknown>, description = "") =>
    nodes.push({ id: ids.take(slug(label || "feeling")), label, kind, parentId: CHART_ID, at, ...(description ? { description } : {}), ...(kind === "chart-note" ? { wrap: true } : {}) });
  for (const s of stages) {
    const felt = s.said.filter((c) => c.row === curve);
    if (s.felt) for (const t of s.tasks) put("chart-point", t.label, { x: s.name, y: curve, level: level(t.score) }, t.who);
    else {
      for (const t of s.tasks) put("chart-note", t.label, { x: s.name, y: doing }, t.who);
      // A score for every task; what was felt has words of its own only when a comment gives them.
      if (curve) {
        if (given) for (const [i, f] of felt.entries()) put("chart-point", f.label, { x: s.name, y: curve, level: level((s.tasks[i] ?? s.tasks[s.tasks.length - 1])?.score ?? 3) });
        else for (const t of s.tasks) put("chart-point", "", { x: s.name, y: curve, level: level(t.score) });
      }
    }
    for (const c of s.said) if (c.row !== curve) put("chart-note", c.label, { x: s.name, y: c.row });
  }
  const axes: ChartAxes = { use: "journey", x: { bands: stages.map((s) => ({ name: s.name || "Journey" })) }, y: { bands: rows } };
  if (stages[0] && !stages[0].name) for (const n of nodes as Array<{ at: { x: string } }>) if (!n.at.x) n.at.x = "Journey";
  const tasks = stages.reduce((sum, s) => sum + s.tasks.length, 0);
  return { kind: "architecture", doc: chartDoc(text, title, axes, nodes), what: "Mermaid user journey", said: counted(["stage", stages.length], ["task", tasks]), notes: notes.list };
}

const PLACED = /^("[^"]*"|[^[]+?)\s*\[\s*([\d.]+)\s*,\s*([\d.]+)\s*\]\s*(.*)$/;

/** Read an opened `wardley-beta`. */
export function readWardley(text: MermaidText): ImportedDiagram {
  const { notes } = text;
  let title = text.title;
  const preset = CHART_PRESETS.wardley;
  let axes: ChartAxes = preset;
  const ids = new Ids();
  ids.take(CHART_ID);
  const nodes: Array<{ id: string; label: string; kind: string; parentId: string; at: { x: number; y: number }; status?: string; description?: string }> = [];
  const byName = new Map<string, string>();
  const edges: unknown[] = [];
  const join = (source: string, target: string, relation: string, label = "") => {
    const { startLabel: _s, endLabel: _e, ...dress } = relationDressing(METHOD_RELATION_KINDS[relation]!);
    edges.push({ id: `n${edges.length + 1}`, source, target, label, relation, ...dress });
  };
  for (const { text: row, line } of text.rows) {
    const word = /^([\w-]+)/.exec(row)?.[1]?.toLowerCase() ?? "";
    const rest = row.slice(word.length).trim();
    if (word === "title") title = mermaidWords(rest);
    else if (word === "size") continue;
    else if (word === "evolution") {
      const bands = rest.split(/\s*->\s*/).map((part) => {
        const m = /^("[^"]*"|.+?)(?:@([\d.]+))?$/.exec(part.trim())!;
        return { name: mermaidWords(m[1]!), ...(m[2] ? { until: Number(m[2]) } : {}) };
      });
      const { until: _until, ...last } = bands[bands.length - 1]!;
      const own = [...bands.slice(0, -1), last];
      const said = JSON.stringify(own.map((b) => [b.name, "until" in b ? b.until : null]));
      if (said !== JSON.stringify(preset.x.bands!.map((b) => [b.name, b.until ?? null]))) axes = { ...preset, x: { ...preset.x, bands: own } };
    } else if (word === "anchor" || word === "component" || word === "note") {
      const m = PLACED.exec(rest);
      if (!m) {
        notes.add(`Couldn't read "${row.slice(0, 60)}"`, line);
        continue;
      }
      const label = mermaidWords(m[1]!);
      const id = ids.take(slug(label));
      byName.set(label.toLowerCase(), id);
      const said = [...m[4]!.matchAll(/\((\w+)\)|\b(inertia)\b/g)].map((s) => s[1] ?? s[2]!);
      nodes.push({ id, label, kind: word === "anchor" ? "wardley-anchor" : word === "note" ? "chart-note" : "wardley-component", parentId: CHART_ID, at: { x: Number(m[3]), y: Number(m[2]) }, ...(said.length ? { description: said.join(", ") } : {}) });
    } else if (word === "evolve") {
      const m = /^("[^"]*"|.+?)\s+([\d.]+)/.exec(rest);
      const from = m && nodes.find((n) => n.id === byName.get(mermaidWords(m[1]!).toLowerCase()));
      if (!from) notes.add(`Couldn't read "${row.slice(0, 60)}"`, line);
      else {
        const id = ids.take(`${from.id}-next`);
        nodes.push({ id, label: from.label, kind: "wardley-component", parentId: CHART_ID, at: { x: Number(m![2]), y: from.at.y }, status: "planned" });
        join(from.id, id, "wardley-evolves");
      }
    } else {
      const m = /^("[^"]*"|.+?)\s*(?:-\.->|->|--)\s*("[^"]*"|[^;]+?)\s*(?:;\s*(.*))?$/.exec(row);
      const [from, to] = m ? [m[1]!, m[2]!].map((name) => byName.get(mermaidWords(name).toLowerCase())) : [];
      if (from && to) join(from, to, "wardley-needs", mermaidWords(m![3] ?? ""));
      else notes.add(`Couldn't read "${row.slice(0, 60)}"`, line);
    }
  }
  const own = withComments(text, nodes);
  return { kind: "architecture", doc: chartDoc(text, title, axes, own.nodes, edges), what: "Mermaid Wardley map", said: counted(["component", nodes.length], ["line", edges.length]), notes: notes.list };
}
