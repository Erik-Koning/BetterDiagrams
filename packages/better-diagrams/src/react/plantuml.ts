/**
 * plantuml.ts — an architecture document as PlantUML, in the one of its
 * diagrams that is made for what the document says: classes, tables, states,
 * use cases, components, a mind map, a work breakdown. A system is C4
 * (`c4-plantuml.ts`), which has the words for one.
 *
 * As in Mermaid's text, what PlantUML has no words for goes under the diagram
 * as comments, so that it reads back as the same one.
 */
import { withFacts } from "../contract/export/mermaid-facts";
import { readPlantUml } from "../contract/import/plantuml";
import { TREE_REMARKS } from "../contract/import/plantuml-boxes";
import { cardinalityMarker } from "../contract/geometry";
import { cardKindOf } from "../contract/open-frames";
import { POINT_KINDS, processReads, visibleElements, type DiagramEdge, type DiagramNode, type DiagramTemplate } from "../contract/schema";
import { isTopicKind, treesOf } from "../contract/trees";
import { renderTemplateToC4Puml } from "./c4-plantuml";
import { CLASS_KINDS, classLine, erCardinality, isClassDiagram, isDataModel, lineWords } from "./mermaid";
import { isStateMachine, statesToMermaid } from "./mermaid-states";
import { isFrameKind, oneLine, rootLevelProjection, slashed, uniqueAliases } from "./text-level";

type Seen = ReturnType<typeof visibleElements>;

/** Words that begin a statement of PlantUML's: a box of that name would be read as one. */
const KEYWORDS: ReadonlySet<string> = /* @__PURE__ */ new Set(["end", "start", "stop", "if", "else", "note", "title", "legend", "header", "footer", "class", "interface", "enum", "abstract", "object", "entity", "state", "actor", "usecase", "component", "node", "database", "queue", "package", "rectangle", "folder", "frame", "cloud", "artifact", "together", "hide", "show", "skinparam", "left", "right", "top", "bottom", "as", "scale", "remove", "set", "extends", "implements"]);

/** A name in quotes: the lines of one are kept, and it has no quote in it. */
const named = (text: string) => `"${slashed(String(text).trim()).replace(/"/g, "'").replace(/\s*[\r\n]\s*/g, "\\n")}"`;
/** What follows a colon runs to the end of the line. */
const said = (text: string) => slashed(oneLine(text));
const titled = (template: DiagramTemplate) => (typeof template.meta?.title === "string" && oneLine(template.meta.title) ? [`title ${said(template.meta.title)}`] : []);
const noteText = (n: DiagramNode) => [n.label, n.description].filter((s) => s?.trim()).join("\n");
const noteWords = (n: DiagramNode) => slashed(noteText(n).trim()).replace(/\s*[\r\n]\s*/g, "\\n");

/** Each note, beside what it is tied to; one that is tied to nothing stands on its own. */
function notesOf(boxes: readonly DiagramNode[], edges: readonly DiagramEdge[], alias: (id: string) => string): string[] {
  const about = new Map<string, string>();
  const ids = new Set(boxes.map((n) => n.id));
  const notes = new Set(boxes.filter((n) => n.kind === "uml-note").map((n) => n.id));
  for (const e of edges) {
    for (const [note, on] of [[e.source, e.target], [e.target, e.source]] as const) if (notes.has(note) && !notes.has(on) && ids.has(on) && !about.has(note)) about.set(note, on);
  }
  return boxes.flatMap((n) => (notes.has(n.id) ? [about.has(n.id) ? `note right of ${alias(about.get(n.id)!)} : ${noteWords(n)}` : `note ${named(noteText(n))} as ${alias(n.id)}`] : []));
}

/** The boxes on one level and, in a frame's braces, what is in it. */
function nested(boxes: readonly DiagramNode[], one: (n: DiagramNode) => string[], frame: (n: DiagramNode) => string): string[] {
  const ids = new Set(boxes.map((n) => n.id));
  const level = (parent: string | null): string[] =>
    boxes.flatMap((n) => {
      if ((n.parentId && ids.has(n.parentId) ? n.parentId : null) !== parent || n.kind === "uml-note") return [];
      if (!isFrameKind(n.kind as string)) return one(n);
      const inside = level(n.id);
      // An open element with nothing in it is that element.
      const card = cardKindOf(n.kind as string);
      if (!inside.length && card) return one({ ...n, kind: card as DiagramNode["kind"] });
      return [`${frame(n)} {`, ...inside.map((l) => `  ${l}`), "}"];
    });
  return level(null);
}

// ─── Classes ─────────────────────────────────────────────────────────────────

function classes(template: DiagramTemplate, boxes: readonly DiagramNode[], edges: readonly DiagramEdge[], alias: (id: string) => string, across: boolean): string[] {
  const member = (text: string) => oneLine(text).replace(/[{}]/g, "");
  const klass = (n: DiagramNode): string[] => {
    const word = n.kind === "uml-interface" ? "interface" : n.kind === "uml-object" ? "object" : n.kind === "enum" ? "enum" : n.tags?.includes("abstract") ? "abstract class" : "class";
    const rows = (n.fields ?? []).map((field) => {
      const [, sign = "", name = ""] = /^\s*([+\-#~]?)\s*(.*)$/s.exec(field.name) ?? [];
      const marks = `${field.tags?.includes("static") ? "{static} " : ""}${field.tags?.includes("abstract") ? "{abstract} " : ""}`;
      return `  ${marks}${sign}${member(name)}${field.type ? ` : ${member(field.type)}` : ""}`;
    });
    return [`${word} ${named(n.label || n.id)} as ${alias(n.id)}${rows.length ? " {" : ""}`, ...rows, ...(rows.length ? ["}"] : [])];
  };
  const lines = nested(boxes, klass, (n) => `package ${named(n.label || n.id)} as ${alias(n.id)}`);
  const isClass = new Set(boxes.filter((n) => (n.kind as string) in CLASS_KINDS).map((n) => n.id));
  const many = (text: string | undefined) => (text ? ` ${named(text)}` : "");
  return [
    ...(across ? ["left to right direction"] : []),
    ...titled(template),
    ...lines,
    ...edges.flatMap((e) => (isClass.has(e.source) && isClass.has(e.target) ? [`${alias(e.source)}${many(e.startLabel)} ${classLine(e)}${many(e.endLabel)} ${alias(e.target)}${lineWords(e) ? ` : ${said(lineWords(e))}` : ""}`] : [])),
    ...notesOf(boxes, edges, alias),
  ];
}

// ─── Tables ──────────────────────────────────────────────────────────────────

function tables(template: DiagramTemplate, boxes: readonly DiagramNode[], edges: readonly DiagramEdge[], alias: (id: string) => string, across: boolean): string[] {
  const table = (n: DiagramNode): string[] => {
    const fields = n.fields ?? [];
    const keyed = (key: string | undefined) => key === "pk" || key === "pfk";
    // The rule stands under the key, where the key comes first, as it does in most tables.
    const first = fields.findIndex((f) => !keyed(f.key));
    const rule = first > 0 && !fields.slice(first).some((f) => keyed(f.key)) ? first : -1;
    return [
      `entity ${named(n.label || n.id)} as ${alias(n.id)} {`,
      ...fields.flatMap((f, i) => [
        ...(i === rule ? ["  --"] : []),
        `  ${f.required ? "* " : ""}${oneLine(f.name).replace(/[{}]/g, "") || "column"}${f.type ? ` : ${oneLine(f.type)}` : ""}${keyed(f.key) ? " <<PK>>" : ""}${f.key === "fk" || f.key === "pfk" ? " <<FK>>" : ""}${f.unique ? " <<UK>>" : ""}`,
      ]),
      "}",
    ];
  };
  const ids = new Set(boxes.map((n) => n.id));
  return [
    ...(across ? ["left to right direction"] : []),
    ...titled(template),
    "hide circle",
    ...nested(boxes, table, (n) => `package ${named(n.label || n.id)} as ${alias(n.id)}`),
    ...edges.flatMap((e) => {
      if (!ids.has(e.source) || !ids.has(e.target)) return [];
      const stroke = e.relation && e.relation !== "composition" ? ".." : "--";
      const words = e.label || (e.startField && e.endField ? `${e.startField} → ${e.endField}` : "");
      // An end that says nothing has no sign here; Mermaid must have one.
      const end = (text: string | undefined, side: "left" | "right") => (cardinalityMarker(text) ? erCardinality(text, side) : "");
      return [`${alias(e.source)} ${end(e.startLabel, "left")}${stroke}${end(e.endLabel, "right")} ${alias(e.target)}${words ? ` : ${said(words)}` : ""}`];
    }),
  ];
}

// ─── States ──────────────────────────────────────────────────────────────────

/** Mermaid's state diagram is PlantUML's but for a few words. */
function states(template: DiagramTemplate, visible: Seen, alias: (id: string) => string, reads: string | undefined): string[] {
  const rows = statesToMermaid(template, visible, alias, reads, []).split("\n").slice(1);
  const out: string[] = [...titled(template)];
  if (reads === "right" || reads === "left") out.unshift("left to right direction");
  for (const raw of rows) {
    const row = raw.replace(/^ {2}/, "");
    const text = row.trim();
    if (/^direction /.test(text)) continue;
    const pad = row.slice(0, row.length - row.trimStart().length);
    const opened = /^state (\w+) \{$/.exec(text);
    // Its name and its brace are said in one breath here.
    if (opened && out[out.length - 1]?.endsWith(`" as ${opened[1]}`)) out.push(`${out.pop()} {`);
    else out.push(/^\w+$/.test(text) ? `${pad}state ${text}` : text.startsWith("%%") ? `'${text.slice(2)}` : row);
  }
  return out;
}

// ─── Use cases, components, a deployment ─────────────────────────────────────

/** The word for each box, and the one for it drawn open. */
const WORDS: Readonly<Record<string, string>> = { actor: "actor", "uml-usecase": "usecase", "uml-component": "component", "uml-interface": "interface", "uml-node": "node", "uml-artifact": "artifact", "uml-package": "package", database: "database", queue: "queue", external: "cloud", service: "rectangle", system: "rectangle" };
/** Of those, the ones that make a diagram one of these and not a system. */
const OWN: ReadonlySet<string> = /* @__PURE__ */ new Set(["uml-usecase", "uml-component", "uml-node", "uml-artifact", "uml-package"]);
const wordOf = (kind: string) => WORDS[cardKindOf(kind) ?? kind] ?? (isFrameKind(kind) ? "rectangle" : undefined);
const BOX_LINES: Readonly<Record<string, string>> = { "uml-include": "..>", "uml-extend": "..>", "uml-deploy": "..>" };

const isUmlStructure = (boxes: readonly DiagramNode[]) =>
  boxes.some((n) => OWN.has(cardKindOf(n.kind as string) ?? (n.kind as string))) && boxes.every((n) => !n.attached && !n.fields?.length && (n.kind === "uml-note" || wordOf(n.kind as string)));

function structure(template: DiagramTemplate, boxes: readonly DiagramNode[], edges: readonly DiagramEdge[], alias: (id: string) => string, across: boolean): string[] {
  // What it says under its name is under it here too, in smaller letters.
  const one = (n: DiagramNode) => `${wordOf(n.kind as string)!} ${named(n.label || n.id).slice(0, -1)}${oneLine(n.description) ? `\\n<size:11>${said(n.description).replace(/"/g, "'")}</size>` : ""}" as ${alias(n.id)}`;
  const ids = new Set(boxes.filter((n) => n.kind !== "uml-note").map((n) => n.id));
  const many = (text: string | undefined) => (text ? ` ${named(text)}` : "");
  return [
    // An actor stands beside a system, and what they do is stacked in it.
    ...(across || boxes.some((n) => n.kind === "uml-usecase") ? ["left to right direction"] : []),
    ...titled(template),
    ...nested(boxes, (n) => [one(n)], one),
    ...edges.flatMap((e) => {
      if (!ids.has(e.source) || !ids.has(e.target)) return [];
      const over = BOX_LINES[e.relation ?? ""] ? `<<${e.relation!.slice(4)}>>` : "";
      const words = [over, said(lineWords(e)).replace(/«\w+»/g, over ? "" : "$&").trim()].filter(Boolean).join(" ");
      return [`${alias(e.source)}${many(e.startLabel)} ${BOX_LINES[e.relation ?? ""] ?? classLine(e)}${many(e.endLabel)} ${alias(e.target)}${words ? ` : ${words}` : ""}`];
    }),
    ...notesOf(boxes, edges, alias),
  ];
}

// ─── Trees ───────────────────────────────────────────────────────────────────

/** A mind map, a fishbone as one, or an organisation chart as a breakdown; undefined when the document is more than that. */
function tree(template: DiagramTemplate, boxes: readonly DiagramNode[], edges: readonly DiagramEdge[]): { lines: string[]; form: "mindmap" | "wbs" } | undefined {
  if (!boxes.length || boxes.some((n) => !isTopicKind(n.kind))) return undefined;
  const trees = treesOf(boxes, edges);
  if (trees.length !== 1) return undefined;
  const of = trees[0]!;
  const byId = new Map(boxes.map((n) => [n.id, n]));
  const lines: string[] = [];
  const say = (id: string, depth: number) => {
    const n = byId.get(id)!;
    const about = of.style === "org" ? said(n.description) : "";
    const words = said(n.label) || "Topic";
    const marks = "*".repeat(depth);
    // A sign at the start of its words would be read as how it is drawn.
    lines.push(...(about ? [`${marks}:${words}`, `${about};`] : [/^[[:_(<>]|;$/.test(words) ? `${marks}:${words};` : `${marks} ${words}`]));
  };
  const walk = (id: string, depth: number) => {
    say(id, depth);
    for (const child of of.children.get(id) ?? []) {
      // The branches are in order all the way round: what stands on the left comes after the rest.
      if (depth === 1 && of.style === "mind" && of.side.get(child) === "left" && !lines.includes("left side")) lines.push("left side");
      walk(child, depth + 1);
    }
  };
  walk(of.root, 1);
  if ((of.children.get(of.root) ?? []).some((id, i, all) => of.style === "mind" && of.side.get(id) !== "left" && i > 0 && of.side.get(all[i - 1]!) === "left")) return { lines: tidy(lines.filter((l) => l !== "left side")), form: "mindmap" };
  return { lines: tidy(lines), form: of.style === "org" ? "wbs" : "mindmap" };

  function tidy(rows: string[]): string[] {
    const mark = Object.entries(TREE_REMARKS).find(([, type]) => type === (of.style === "org" ? "orgchart" : of.style === "fish" ? "ishikawa" : ""))?.[0];
    const branches = new Set(of.edge.values());
    const name = (id: string) => oneLine(byId.get(id)!.label) || "Topic";
    return [
      ...(mark ? [`' ${mark}`] : []),
      ...titled(template),
      ...rows,
      ...(of.style === "org" ? [] : boxes.filter((n) => oneLine(n.description)).map((n) => `' ${name(n.id)}: ${oneLine(n.description)}`)),
      ...edges.filter((e) => !branches.has(e.id)).map((e) => `' ${name(e.source)} -> ${name(e.target)}${e.label ? `: ${oneLine(e.label)}` : ""}`),
    ];
  }
}

// ─── The one that suits ──────────────────────────────────────────────────────

/** `template` as PlantUML, in the diagram that is made for it. */
export function renderTemplateToPlantUml(rawTemplate: DiagramTemplate): string {
  const template = rootLevelProjection(rawTemplate);
  const visible = visibleElements(template);
  const shown = { ...(template.meta ? { meta: template.meta } : {}), nodes: template.nodes.filter((n) => visible.nodes.has(n.id)), edges: template.edges.filter((e) => visible.edges.has(e.id)), ...(template.settings ? { settings: template.settings } : {}) };
  const boxes = shown.nodes.filter((n) => n.kind !== "text" && !POINT_KINDS.includes(n.kind as string));
  const naming = (ids: readonly string[], reserved?: ReadonlySet<string>) => {
    const names = uniqueAliases(ids, reserved);
    const at = new Map(ids.map((id, i) => [id, names[i]!]));
    return (id: string) => at.get(id) ?? id.replace(/\W/g, "_");
  };
  const alias = naming(boxes.map((n) => n.id), KEYWORDS);
  const reads = template.settings?.layout?.direction ?? processReads(template);
  const across = reads === "right" || reads === "left";
  // A dangling arrow has nowhere to go in any of them.
  const whole = boxes.length === shown.nodes.filter((n) => n.kind !== "text").length;

  const made = ((): { lines: string[]; form?: "mindmap" | "wbs" } | undefined => {
    if (!whole || !boxes.length || template.zones?.length) return undefined;
    const asTree = tree(template, boxes, shown.edges);
    if (asTree) return asTree;
    const cards = boxes.filter((n) => !isFrameKind(n.kind as string));
    if (isClassDiagram(cards)) return { lines: classes(template, boxes, shown.edges, alias, reads !== "down") };
    if (isStateMachine(boxes as ReadonlyArray<{ kind: string }>)) return { lines: states(template, visible, alias, reads) };
    if (isDataModel(cards)) return { lines: tables(template, boxes, shown.edges, alias, across) };
    if (isUmlStructure(boxes)) return { lines: structure(template, boxes, shown.edges, alias, across) };
    return undefined;
  })();
  const form = made?.form ?? "uml";
  const c4 = made ? "" : renderTemplateToC4Puml(rawTemplate);
  const text = made ? [`@start${form}`, ...made.lines].join("\n") : c4.replace(/\n@enduml\s*$/, "");
  // What a box has inside it is a diagram of its own: this one says whose, and names what is there.
  const inside = template.nodes.flatMap((n) => {
    if (!visible.nodes.has(n.id) || isFrameKind(n.kind as string)) return [];
    const under = rawTemplate.nodes.filter((c) => c.parentId === n.id && c.kind !== "text" && !c.attached).map((c) => oneLine(c.label) || c.id);
    return under.length ? [{ label: oneLine(n.label) || n.id, names: under }] : [];
  });
  return withFacts(text, shown, {
    ...(form === "uml" ? { alias: made ? alias : naming(template.nodes.map((n) => n.id)) } : {}),
    inside,
    read: readPlantUml,
    whole: (remarks) => [text, ...remarks.map((r) => r.replace(/^%%/, "'")), `@end${form}`].join("\n"),
  });
}
