/**
 * import/list.ts — an indented list, or a page's headings and bullets, as a
 * diagram: a mind map unless something else is asked for. What a text is read
 * as when it is in none of the formats (`format-of.ts`).
 */
import { newTree, treeStyleNamed, treeWords } from "../tree-edit";
import { addOutline, parseOutline, type OutlineItem } from "../outline";
import { EMPTY_TEMPLATE, type DiagramTemplate } from "../schema";
import { beginsAsJson } from "./format-of";
import { counted, type ImportedDiagram } from "./imported";

/** What a list can be drawn as. */
export const OUTLINE_STYLES = ["mind-map", "fishbone", "org-chart", "boxes"] as const;
export type OutlineStyle = (typeof OUTLINE_STYLES)[number];

export interface ListOptions {
  as?: OutlineStyle;
  /** What the middle of a map says, a fishbone's problem, or who is at the head of a chart. Default: the list's one top line, else `title`. */
  label?: string;
  /** What the text is called: its file's name, as words. */
  title?: string;
  containerKinds?: readonly string[];
}

const all = (items: readonly OutlineItem[]): number => items.reduce((sum, item) => sum + 1 + all(item.children), 0);

/** The list as a diagram, or null when there is none in the text. */
export function readList(text: string, { as = "mind-map", label, title, containerKinds }: ListOptions = {}): (ImportedDiagram & { kind: "architecture"; items: number }) | null {
  // A document that was cut short is no list of its own lines.
  if (beginsAsJson(text)) return null;
  const items = parseOutline(text);
  if (!items.length) return null;
  const kinds = containerKinds ? { containerKinds } : {};
  const middle = label ?? (items.length === 1 ? undefined : title);
  const style = treeStyleNamed(as);
  const doc: DiagramTemplate = style ? newTree(EMPTY_TEMPLATE, style, items, { ...kinds, ...(middle ? { label: middle } : {}) }).template : addOutline(EMPTY_TEMPLATE, items, kinds)!.template;
  const n = all(items);
  return {
    kind: "architecture",
    doc,
    what: style ? treeWords(style).tree : "list",
    said: style ? counted([style === "org" ? "person" : "topic", doc.nodes.length, style === "org" ? "people" : "topics"]) : counted(["box", n], ["line", doc.edges.length]),
    notes: [],
    ...(title ? { name: title } : {}),
    items: n,
  };
}
