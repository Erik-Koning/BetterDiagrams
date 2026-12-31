/**
 * mermaid.ts — an architecture document as Mermaid, in the one of its types
 * that is made for what the document says: a flow chart, an ER or a class
 * diagram, states, a Gantt chart, a mind map, a quadrant, a journey.
 *
 * An editor loads this when an export asks for it.
 */
import { cardKindOf } from "../contract/open-frames";
import { POINT_KINDS, processReads, visibleElements, type DiagramEdge, type DiagramNode, type DiagramTemplate } from "../contract/schema";
import { cardinalityMarker, type CardinalityMarker } from "../contract/geometry";
import { formatDiagramDate } from "../contract/timeline";
import { CLOUD_NODE_KINDS } from "./cloud-kinds";
import { METHOD_NODE_KINDS } from "./method-kinds";
import { chartToMermaid } from "./mermaid-charts";
import { planToMermaid } from "./mermaid-gantt";
import { treeToMermaid } from "./mermaid-trees";
import { PERSON_KIND } from "../contract/trees";
import { isStateMachine, statesToMermaid } from "./mermaid-states";
import { withFacts } from "../contract/export/mermaid-facts";
import { GATEWAY_MARK } from "../contract/import/mermaid-shapes";
import { bandNamed, chartBoxes, isBanded, isChartKind } from "../contract/charts";
import { isFrameKind, oneLine, quoted, rootLevelProjection, uniqueAliases } from "./text-level";

/** The document's own title and description, where Mermaid keeps them for a screen reader: the picture doesn't change. */
const accessible = (template: DiagramTemplate): string[] => {
  const said = (text: unknown) => (typeof text === "string" ? oneLine(text) : "");
  const [title, description] = [said(template.meta?.title), said(template.meta?.description)];
  return [...(title ? [`accTitle: ${title}`] : []), ...(description ? [`accDescr: ${description}`] : [])];
};

/** The two ends Mermaid draws beside an arrowhead: a ring and a cross. */
const FLOW_HEADS: Readonly<Record<string, string>> = { circle: "o", bar: "x" };

/** A flow chart's line, by whether it is broken and what is at its ends. */
const flowArrow = (edge: DiagramEdge): string => {
  const broken = edge.style === "dashed" || edge.style === "dotted";
  // A relation's own marks go with the relation, which is written beside the chart.
  const [first, last] = edge.relation ? [] : [FLOW_HEADS[edge.startHead ?? ""], FLOW_HEADS[edge.endHead ?? ""]];
  if (last && (!first || first === last)) return `${first ? `${first}` : ""}${broken ? "-.-" : "--"}${last}`;
  if (edge.direction === "none") return broken ? "-.-" : "---";
  if (edge.direction === "both") return broken ? "<-.->" : "<-->";
  return broken ? "-.->" : "-->";
};

/** What a line says: its place in the order the story is told in, then its words. */
export const lineWords = (edge: DiagramEdge): string => [edge.seq ? `${edge.seq}:` : "", edge.label].filter(Boolean).join(" ");

/**
 * Mermaid keywords that cannot stand as a node id. `end` is the one that
 * actually bites — a terminator node called "end" is the obvious thing to
 * write, and it closes whatever subgraph is open instead of declaring a node.
 */
const MERMAID_KEYWORDS: ReadonlySet<string> = new Set([
  "end",
  "graph",
  "flowchart",
  "subgraph",
  "class",
  "classdef",
  "click",
  "style",
  "linkstyle",
  "direction",
  "default",
]);

/**
 * Mermaid's glyph for each cardinality, per end — read through the SAME parser
 * the canvas draws its crow's feet from, so the exported notation and the
 * on-screen symbol can never disagree. Mermaid requires a cardinality on every
 * relationship, so text that isn't one falls back to "exactly one" here rather
 * than to no marker.
 */
const ER_GLYPH: Record<CardinalityMarker, { left: string; right: string }> = {
  one: { left: "||", right: "||" },
  "zero-one": { left: "|o", right: "o|" },
  "one-many": { left: "}|", right: "|{" },
  "zero-many": { left: "}o", right: "o{" },
};

export const erCardinality = (raw: string | undefined, side: "left" | "right") =>
  ER_GLYPH[cardinalityMarker(raw) ?? "one"][side];

/** "customer_id → id": the columns a line joins, as their tables call them. */
export function joinedColumns({ nodes }: Pick<DiagramTemplate, "nodes">, { source, target, startField, endField }: DiagramTemplate["edges"][number]): string {
  if (!startField || !endField) return "";
  const called = (of: string, field: string) => nodes.find((n) => n.id === of)?.fields?.find((f) => f.id === field)?.name || field;
  return `${called(source, startField)} → ${called(target, endField)}`;
}

/**
 * An ER diagram, when the document IS one — every visible box carries rows.
 * A mixed document stays a flowchart: half the entities having no columns
 * would make an `erDiagram` claim something false about them.
 */
function renderTemplateToMermaidEr(template: DiagramTemplate, safe: (id: string) => string): string {
  const visible = visibleElements(template);
  const lines = ["erDiagram", ...accessible(template).map((l) => `  ${l}`)];
  // Mermaid attribute types are single tokens; a name with spaces or a stray
  // quote would break the block rather than render oddly.
  // A size of two numbers can't be said in one: "numeric(10,2)" is "numeric", and not "numeric(102)".
  const token = (text: string) => text.trim().replace(/\([^()]*,[^()]*\)/g, "").trim().replace(/\s+/g, "_").replace(/[^A-Za-z0-9_()[\]]/g, "");

  for (const n of template.nodes) {
    if (!visible.nodes.has(n.id) || !n.fields?.length) continue;
    const name = quoted(n.label);
    lines.push(`  ${safe(n.id)}${name && name !== safe(n.id) ? `["${name}"]` : ""} {`);
    for (const field of n.fields) {
      // Mermaid wants `type name KEYS "comment"`: a comma list of PK, FK,
      // UK — so a `pfk` is "PK, FK" and a unique column adds UK — and one
      // quoted comment, which is where "required", "derived" and the row's
      // tags go, since the grammar has no marker for any of them.
      const roles = [
        ...(field.key === "pk" || field.key === "pfk" ? ["PK"] : []),
        ...(field.key === "fk" || field.key === "pfk" ? ["FK"] : []),
        ...(field.unique ? ["UK"] : []),
      ];
      const key = roles.length ? ` ${roles.join(", ")}` : "";
      const notes = [...(field.required ? ["required"] : []), ...(field.derived ? ["derived"] : []), ...[...(field.tags ?? []), ...(field.description ? [field.description] : [])].map((said) => oneLine(said).replace(/"/g, "'"))];
      const note = notes.length ? ` "${notes.join(", ")}"` : "";
      lines.push(`    ${token(field.type || "string")} ${token(field.name) || "column"}${key}${note}`);
    }
    lines.push("  }");
  }

  const pointIds = new Set(
    template.nodes.filter((n) => POINT_KINDS.includes(n.kind as string)).map((n) => n.id),
  );
  for (const e of template.edges) {
    if (!visible.edges.has(e.id)) continue;
    // An ER diagram has no dangling relationships — Mermaid would conjure an
    // empty entity for the unknown id, which reads as a data-model mistake.
    if (pointIds.has(e.source) || pointIds.has(e.target)) continue;
    // Mermaid draws an identifying relationship solid (`--`) and a
    // non-identifying one dashed (`..`) — the same distinction the canvas
    // makes between a composition and every other kind. A line that says
    // nothing about its kind stays solid, as it always was.
    const line = e.relation && e.relation !== "composition" ? ".." : "--";
    const rel = `${erCardinality(e.startLabel, "left")}${line}${erCardinality(e.endLabel, "right")}`;
    // The relationship label is mandatory in Mermaid's ER grammar; the joined
    // columns are the truest thing to say when the edge carries no words.
    const label = e.label || joinedColumns(template, e) || "relates";
    lines.push(`  ${safe(e.source)} ${rel} ${safe(e.target)} : "${oneLine(label).replace(/"/g, "'")}"`);
  }
  return lines.join("\n");
}

/** The kinds a class diagram is made of, and what stands over the name of each that isn't a class. */
export const CLASS_KINDS: Readonly<Record<string, string>> = { "uml-class": "", "uml-interface": "interface", "uml-object": "object", enum: "enumeration" };

/** UML's relationships as Mermaid writes them, from a line's source to its target. The built-in ones run from the part to the whole, as a key does. */
const CLASS_LINES: Readonly<Record<string, string>> = {
  "uml-composition": "*--",
  composition: "--*",
  aggregation: "--o",
  generalization: "--|>",
  "uml-aggregation": "o--",
  "uml-association": "--",
  "uml-generalization": "--|>",
  "uml-realization": "..|>",
  "uml-dependency": "..>",
  "uml-anchor": "..",
};

export const classLine = (edge: DiagramEdge): string => {
  const known = CLASS_LINES[edge.relation ?? ""];
  if (known) return known;
  const line = edge.style === "dashed" || edge.style === "dotted" ? ".." : "--";
  return `${edge.direction === "both" ? "<" : ""}${line}${edge.direction === "none" ? "" : ">"}`;
};

/** Whether every box is one of a class diagram's, and one of them more than an enumeration, which a data model may have too. */
export const isClassDiagram = (boxes: ReadonlyArray<Pick<DiagramNode, "kind">>): boolean =>
  boxes.some((n) => (n.kind as string) in CLASS_KINDS && n.kind !== "enum") && boxes.every((n) => (n.kind as string) in CLASS_KINDS || n.kind === "uml-note");

/** Whether every box is a record. A method's own (a SysML block, a requirement) aren't entities. */
export const isDataModel = (boxes: ReadonlyArray<Pick<DiagramNode, "kind" | "fields">>): boolean => boxes.length > 0 && boxes.every((n) => n.fields?.length && !METHOD_NODE_KINDS[n.kind as string]);

/**
 * A class diagram, when the document is one: every box a class, an interface,
 * an object, or a note on one. Its rows look like a table's, but an
 * `erDiagram` has no inheritance and no operations, so it would say that a
 * wallet "relates" to the card it is a kind of.
 */
function renderTemplateToMermaidClasses(template: DiagramTemplate, reads: string | undefined): string {
  const visible = visibleElements(template);
  const boxes = template.nodes.filter((n) => visible.nodes.has(n.id));
  const frames = boxes.filter((n) => isFrameKind(n.kind as string));
  // A frame is a namespace, which Mermaid shows by its id: name it by its label.
  const names = uniqueAliases([...boxes.map((n) => n.id), ...frames.map((n) => n.label || n.id)], MERMAID_KEYWORDS);
  const alias = new Map(boxes.map((n, i) => [n.id, names[i]!]));
  const lines = ["classDiagram", ...accessible(template).map((l) => `  ${l}`), `  direction ${reads === "down" ? "TB" : "LR"}`];
  // Braces end the class's own block, and Mermaid writes a generic as List~T~.
  const member = (text: string) => oneLine(text).replace(/[{}]/g, "").replace(/[<>]/g, "~");

  const emitClass = (n: DiagramNode, indent: string) => {
    lines.push(`${indent}class ${alias.get(n.id)}["${quoted(n.label)}"] {`);
    const over = CLASS_KINDS[n.kind as string] || (n.tags?.includes("abstract") ? "abstract" : "");
    if (over) lines.push(`${indent}  <<${over}>>`);
    for (const field of n.fields ?? []) {
      const [, sign = "", name = ""] = /^\s*([+\-#~]?)\s*(.*)$/s.exec(field.name) ?? [];
      const type = field.type ? member(field.type) : "";
      const mark = `${field.tags?.includes("abstract") ? "*" : ""}${field.tags?.includes("static") ? "$" : ""}`;
      // "+total() Money" and "-Money price", the order Mermaid gives each.
      lines.push(`${indent}  ${sign}${name.includes("(") ? [`${member(name)}${mark}`, type].filter(Boolean).join(" ") : [type, `${member(name)}${mark}`].filter(Boolean).join(" ")}`);
    }
    lines.push(`${indent}}`);
  };
  const isClass = (n: DiagramNode) => (n.kind as string) in CLASS_KINDS;
  frames.forEach((frame, i) => {
    const inside = boxes.filter((n) => n.parentId === frame.id && isClass(n));
    if (!inside.length) return;
    lines.push(`  namespace ${names[boxes.length + i]} {`);
    for (const n of inside) emitClass(n, "    ");
    lines.push("  }");
  });
  const framed = new Set(frames.map((n) => n.id));
  for (const n of boxes) if (isClass(n) && !(n.parentId && framed.has(n.parentId))) emitClass(n, "  ");

  const notes = new Map(boxes.filter((n) => n.kind === "uml-note").map((n) => [n.id, n]));
  const pinned = new Set<string>();
  const classes = new Set(boxes.filter(isClass).map((n) => n.id));
  const noteText = (n: DiagramNode) => quoted([n.label, n.description].filter(Boolean).join(". "));
  for (const e of template.edges) {
    if (!visible.edges.has(e.id)) continue;
    const note = notes.get(e.source) ?? notes.get(e.target);
    const about = note && (note.id === e.source ? e.target : e.source);
    if (note && about && classes.has(about) && !pinned.has(note.id)) {
      pinned.add(note.id);
      lines.push(`  note for ${alias.get(about)} "${noteText(note)}"`);
    }
    if (!classes.has(e.source) || !classes.has(e.target)) continue;
    const many = (text: string | undefined) => (text ? ` "${quoted(text)}"` : "");
    // A second colon, or a semicolon, would end the label.
    const words = quoted(lineWords(e)).replace(/[:;]/g, ",");
    lines.push(`  ${alias.get(e.source)}${many(e.startLabel)} ${classLine(e)}${many(e.endLabel)} ${alias.get(e.target)}${words ? ` : ${words}` : ""}`);
  }
  for (const [id, n] of notes) if (!pinned.has(id)) lines.push(`  note "${noteText(n)}"`);
  return lines.join("\n");
}

/** The types whose boxes have names of their own, which are ours. */
const NAMES_BOXES = /^(?:%%.*\n|---\n[\s\S]*?\n---\n)*(?:flowchart|graph|erDiagram|classDiagram|stateDiagram)/;

/**
 * Text export — pastes straight into a Markdown ```mermaid fence. Under the
 * diagram, as comments, is what Mermaid has no words for, so that the text
 * reads back as the same one (`contract/mermaid-remarks.ts`).
 */
export function renderTemplateToMermaid(rawTemplate: DiagramTemplate): string {
  const template = rootLevelProjection(rawTemplate);
  const ids = template.nodes.map((n) => n.id);
  const aliases = uniqueAliases(ids, MERMAID_KEYWORDS);
  const alias = new Map(ids.map((id, i) => [id, aliases[i]]));
  const safe = (id: string) => alias.get(id) ?? id.replace(/[^A-Za-z0-9_]/g, "_");
  const visible = visibleElements(template);
  const text = writeMermaid(template, visible, safe);
  // What a box has inside it is a chart of its own: this one says whose, and names what is there.
  const inside = template.nodes.flatMap((n) => {
    if (!visible.nodes.has(n.id) || isFrameKind(n.kind as string)) return [];
    const names = rawTemplate.nodes.filter((c) => c.parentId === n.id && c.kind !== "text" && !c.attached).map((c) => oneLine(c.label) || c.id);
    return names.length ? [{ label: oneLine(n.label) || n.id, names }] : [];
  });
  const shown = { ...(template.meta ? { meta: template.meta } : {}), nodes: template.nodes.filter((n) => visible.nodes.has(n.id)), edges: template.edges.filter((e) => visible.edges.has(e.id)), ...(template.settings ? { settings: template.settings } : {}) };
  // A zone shows one provider's boxes. The others' are still in the drawing, so they are named.
  const others = template.nodes.filter((n) => !visible.nodes.has(n.id) && n.kind !== "text").map((n) => oneLine(n.label) || n.id);
  return `${withFacts(text, shown, { ...(NAMES_BOXES.test(text) ? { alias: safe } : {}), inside })}${others.length ? `\n  %% not in the view this shows: ${others.join(", ")}` : ""}`;
}

/** The diagram in the one of Mermaid's types that is made for it. */
function writeMermaid(template: DiagramTemplate, visible: ReturnType<typeof visibleElements>, safe: (id: string) => string): string {

  // A document whose every visible box is a record exports as what it is.
  // A dangling arrow's dot is sketch scaffolding, not a box — one mustn't
  // flip a data model's export from erDiagram to flowchart.
  const boxes = template.nodes.filter(
    (n) =>
      visible.nodes.has(n.id) &&
      n.kind !== "text" &&
      !isFrameKind(n.kind as string) &&
      !POINT_KINDS.includes(n.kind as string),
  );
  const chart = chartToMermaid(template, visible);
  if (chart) return chart;
  const tree = treeToMermaid(template, visible);
  if (tree) return tree;
  const plan = planToMermaid(template, visible);
  if (plan) return plan;
  const reads = template.settings?.layout?.direction ?? processReads(template);
  if (isClassDiagram(boxes)) {
    return renderTemplateToMermaidClasses(template, reads);
  }
  if (isStateMachine(template.nodes.filter((n) => visible.nodes.has(n.id) && n.kind !== "text"))) {
    return statesToMermaid(template, visible, safe, reads, accessible(template));
  }
  if (isDataModel(boxes)) {
    return renderTemplateToMermaidEr(template, safe);
  }

  const lines: string[] = [];

  // Mermaid subgraphs must nest strictly, so they can't express zones that
  // overlap. Record the active infra selection as a comment header instead,
  // and reserve subgraphs for the (strictly nested) groups.
  for (const zone of template.zones ?? []) {
    // A comment ends at the newline, so a multi-line zone label would leave
    // its tail standing as a statement Mermaid cannot parse.
    lines.push(`%% zone: ${oneLine(zone.label)} on ${oneLine(zone.provider)}`);
  }
  // A flow chart reads down the page, and so does anything asked to; the rest
  // reads across, as it always has.
  const chain = boxes.length > 0 && boxes.every((n) => n.kind === PERSON_KIND);
  lines.push(reads === "down" || chain ? "flowchart TD" : "flowchart LR", ...accessible(template).map((l) => `  ${l}`));

  const children = new Map<string | null, DiagramNode[]>();
  for (const n of template.nodes) {
    if (!visible.nodes.has(n.id)) continue;
    const key = n.parentId ?? null;
    if (!children.has(key)) children.set(key, []);
    children.get(key)!.push(n);
  }

  const emitNode = (n: DiagramNode, indent: string) => {
    // A dangling arrow's endpoint: mermaid's closest thing to a dot is a tiny
    // circle. The edge to it still exports, arrow into nearly-nothing.
    if (POINT_KINDS.includes(n.kind as string)) {
      lines.push(`${indent}${safe(n.id)}((" "))`);
      return;
    }
    // The date is real data, not decoration, so it travels with the semantic
    // exports too — on the same sub-line the description already uses, which
    // is the only free-form slot a Mermaid node label has.
    const sub = [n.description, n.date ? formatDiagramDate(n.date, { year: "always" }) : ""]
      .filter(Boolean)
      .join(" · ");
    const label = sub ? `${n.label}<br/><small>${sub}</small>` : n.label;
    const text = `"${oneLine(label).replace(/"/g, "'")}"`;
    // A pack's kinds export by their silhouette (aws-dynamodb → cylinder).
    const packShape = (CLOUD_NODE_KINDS[n.kind as string] ?? METHOD_NODE_KINDS[n.kind as string])?.shape;
    if (n.kind === "database" || packShape === "cylinder") lines.push(`${indent}${safe(n.id)}[(${text})]`);
    else if (n.kind === "decision") lines.push(`${indent}${safe(n.id)}{${text}}`);
    // A gateway is a diamond that holds its mark; Mermaid has the diamond, and
    // the mark stands in for a name it wasn't given.
    else if (n.kind in GATEWAY_MARK) lines.push(`${indent}${safe(n.id)}{${n.label.trim() ? text : `"${GATEWAY_MARK[n.kind as string]}"`}}`);
    // An event is a ring: one for a start or something on the way, two for an end.
    else if (n.kind === "start" || n.kind === "event") lines.push(`${indent}${safe(n.id)}((${n.label.trim() ? text : '" "'}))`);
    else if (n.kind === "end") lines.push(`${indent}${safe(n.id)}(((${n.label.trim() ? text : '" "'})))`);
    else if (packShape === "circle-heavy" || packShape === "circle-bold") lines.push(`${indent}${safe(n.id)}(((${n.label.trim() ? text : '" "'})))`);
    else if (packShape === "diamond-event" || packShape === "diamond-star") lines.push(`${indent}${safe(n.id)}{${n.label.trim() ? text : packShape === "diamond-event" ? '"event"' : '"*"'}}`);
    else if (packShape === "ellipse" || packShape === "circle" || packShape === "circle-double" || packShape === "dot") lines.push(`${indent}${safe(n.id)}((${n.label.trim() ? text : '" "'}))`);
    else if (packShape === "gate-and" || packShape === "gate-or") lines.push(`${indent}${safe(n.id)}{${n.label.trim() ? text : packShape === "gate-and" ? '"AND"' : '"OR"'}}`);
    else if (packShape === "diamond" || packShape === "octagon") lines.push(`${indent}${safe(n.id)}{{${text}}}`);
    else if (packShape === "rounded") lines.push(`${indent}${safe(n.id)}(${text})`);
    else if (packShape === "parallelogram") lines.push(`${indent}${safe(n.id)}[/${text}/]`);
    else if (n.kind === "state") lines.push(`${indent}${safe(n.id)}(${text})`);
    else if (n.kind === "subprocess" || n.kind === "bpmn-subprocess") lines.push(`${indent}${safe(n.id)}[[${text}]]`);
    else if (n.kind === "terminator" || n.kind === "client" || n.kind === "actor" || n.kind === "external")
      lines.push(`${indent}${safe(n.id)}([${text}])`);
    else if (n.kind === "io") lines.push(`${indent}${safe(n.id)}[/${text}/]`);
    else if (n.kind === "queue" || packShape === "pipe") lines.push(`${indent}${safe(n.id)}[[${text}]]`);
    else lines.push(`${indent}${safe(n.id)}[${text}]`);
  };

  const emitLevel = (parentId: string | null, indent: string) => {
    for (const n of children.get(parentId) ?? []) emitOne(n, indent);
  };
  const emitOne = (n: DiagramNode, indent: string) => {
    if (n.kind === "text") return;
    const card = cardKindOf(n.kind as string);
    // An open element with nothing in it is that element: Mermaid draws an empty subgraph as a stray box.
    if (card && !children.get(n.id)?.some((c) => c.kind !== "text")) {
      emitNode({ ...n, kind: card as DiagramNode["kind"] }, indent);
    } else if (isFrameKind(n.kind as string)) {
      lines.push(`${indent}subgraph ${safe(n.id)}["${oneLine(n.label).replace(/"/g, "'")}"]`);
      if (isChartKind(n.kind) && n.axes) emitChart(n, `${indent}  `);
      else emitLevel(n.id, `${indent}  `);
      lines.push(`${indent}end`);
    } else {
      emitNode(n, indent);
    }
  };
  // A flowchart has no axes: a chart's rows (or its columns, when it has no
  // rows) are subgraphs, and what a box is worth the other way is said under
  // its name.
  const emitChart = (chart: DiagramNode, indent: string) => {
    const axes = chart.axes!;
    const by = isBanded(axes.y) || !isBanded(axes.x) ? "y" : "x";
    const across = by === "y" ? "x" : "y";
    const bands = isBanded(axes[by]) ? axes[by].bands! : [];
    const inside = children.get(chart.id) ?? [];
    const on = new Set(chartBoxes(inside, chart.id).filter((n) => n.at && bandNamed(bands, n.at[by]) >= 0));
    const worth = (n: DiagramNode, which: "x" | "y") => (n.at?.[which] === undefined ? [] : [`${axes[which].label ? `${axes[which].label}: ` : ""}${n.at[which]}`]);
    const emitOn = (n: DiagramNode, under: string, words: string[]) => emitOne({ ...n, description: [n.description, ...words].filter(Boolean).join(" · ") }, under);
    bands.forEach((band, i) => {
      const here = [...on].filter((n) => bandNamed(bands, n.at![by]) === i);
      if (!here.length) return;
      lines.push(`${indent}subgraph ${safe(chart.id)}_${by}${i + 1}["${oneLine(band.name).replace(/"/g, "'")}"]`);
      for (const n of here) emitOn(n, `${indent}  `, worth(n, across));
      lines.push(`${indent}end`);
    });
    for (const n of inside) if (!on.has(n)) emitOn(n, indent, [...worth(n, "x"), ...worth(n, "y")]);
  };
  emitLevel(null, "  ");

  // Mermaid has no edge of a box to put an event on: a dotted line says whose it is.
  for (const n of template.nodes) {
    if (n.attached && visible.nodes.has(n.id) && visible.nodes.has(n.attached.to)) lines.push(`  ${safe(n.attached.to)} -.- ${safe(n.id)}`);
  }
  for (const e of template.edges) {
    if (!visible.edges.has(e.id)) continue;
    const words = lineWords(e);
    // QUOTED, on one line. Bare edge text only survives if it happens to
    // contain nothing Mermaid punctuates with, so a label as ordinary as
    // `read (cached)` used to break the whole file.
    // A pipe closes the `|…|` delimiter even inside the quotes, so it has to
    // go whatever else is escaped — the quoting is what saves brackets and
    // parentheses, not this.
    const label = words ? `|"${quoted(words).replace(/\|/g, "/")}"|` : "";
    lines.push(`  ${safe(e.source)} ${flowArrow(e)}${label} ${safe(e.target)}`);
  }
  return lines.join("\n");
}
