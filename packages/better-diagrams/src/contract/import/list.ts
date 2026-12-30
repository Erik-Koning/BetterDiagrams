/**
 * import/list.ts — an indented list, or a page's headings and bullets, as a
 * diagram: a mind map unless something else is asked for. What a text is read
 * as when it is in none of the formats (`format-of.ts`).
 */
import { TREE_STARTERS, newTree } from "../tree-edit";
import { addOutline, parseOutline, type OutlineItem } from "../outline";
import { EMPTY_TEMPLATE, type DiagramTemplate } from "../schema";
import { counted, type ImportedDiagram } from "./imported";

/** What a list can be drawn as. */
export const OUTLINE_STYLES = ["mind-map", "fishbone", "boxes"] as const;
export type OutlineStyle = (typeof OUTLINE_STYLES)[number];

export interface ListOptions {
  as?: OutlineStyle;
  /** What the middle of a map says, or a fishbone's problem. Default: the list's one top line, else `title`. */
  label?: string;
  /** What the text is called: its file's name, as words. */
  title?: string;
  containerKinds?: readonly string[];
}

const all = (items: readonly OutlineItem[]): number => items.reduce((sum, item) => sum + 1 + all(item.children), 0);

/** The list as a diagram, or null when there is none in the text. */
export function readList(text: string, { as = "mind-map", label, title, containerKinds }: ListOptions = {}): (ImportedDiagram & { kind: "architecture"; items: number }) | null {
  const items = parseOutline(text);
  if (!items.length) return null;
  const kinds = containerKinds ? { containerKinds } : {};
  const middle = label ?? (items.length === 1 ? undefined : title);
  const doc: DiagramTemplate =
    as === "boxes" ? addOutline(EMPTY_TEMPLATE, items, kinds)!.template : newTree(EMPTY_TEMPLATE, TREE_STARTERS.find((s) => s.id === as)!.style, items, { ...kinds, ...(middle ? { label: middle } : {}) }).template;
  const n = all(items);
  return {
    kind: "architecture",
    doc,
    what: as === "boxes" ? "list" : as === "fishbone" ? "fishbone" : "mind map",
    said: as === "boxes" ? counted(["box", n], ["line", doc.edges.length]) : counted(["topic", doc.nodes.length]),
    notes: [],
    ...(title ? { name: title } : {}),
    items: n,
  };
}
