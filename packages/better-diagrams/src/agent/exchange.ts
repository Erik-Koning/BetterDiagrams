/**
 * exchange.ts — a diagram made from something that is not one: an indented
 * list, drawn as a mind map, a fishbone or a hierarchy of boxes.
 *
 * Pure: a host's import command wraps it, and writes the file.
 */
import { TREE_STARTERS, newTree } from "../contract/tree-edit";
import { addOutline, parseOutline, type OutlineItem } from "../contract/outline";
import { EMPTY_TEMPLATE, type DiagramTemplate } from "../contract/schema";
import { resolveRegistry } from "../react/registry";
import { count, type AgentHost } from "./host";

/** What a list can be drawn as. */
export const OUTLINE_STYLES = ["mind-map", "fishbone", "boxes"] as const;
export type OutlineStyle = (typeof OUTLINE_STYLES)[number];

export interface ImportRequest {
  as?: OutlineStyle;
  /** What the middle of a map says, or a fishbone's problem. Default: the list's one top line, else the file's name. */
  label?: string;
}

/** What was made, or why nothing was. */
export type ImportResult = { doc: DiagramTemplate; said: string } | { report: string };

const all = (items: readonly OutlineItem[]): number => items.reduce((sum, item) => sum + 1 + all(item.children), 0);

/** An indented list, or Markdown headings and bullets, as a diagram. `name` is the file it came from. */
export function importOutline(host: AgentHost, name: string, text: string, request: ImportRequest = {}): ImportResult {
  const items = parseOutline(text);
  if (!items.length) return { report: `${name} has no list in it: one line per item, indented under the one it belongs to.` };
  const as = request.as ?? "mind-map";
  const { containerKinds } = resolveRegistry(host.registry);
  let made: DiagramTemplate;
  if (as === "boxes") made = addOutline(EMPTY_TEMPLATE, items, { containerKinds })!.template;
  else {
    const { style } = TREE_STARTERS.find((s) => s.id === as)!;
    const stem = name.replace(/^.*[\\/]/, "").replace(/\.[^.]*$/, "").replace(/[-_]+/g, " ").trim();
    const label = request.label ?? (items.length === 1 ? undefined : stem.replace(/^./, (c) => c.toUpperCase()));
    made = newTree(EMPTY_TEMPLATE, style, items, { containerKinds, ...(label ? { label } : {}) }).template;
  }
  const doc = host.validateDoc("architecture", made);
  const n = all(items);
  return { doc, said: as === "boxes" ? `${count(n, "box", "boxes")} and ${count(doc.edges.length, "line")}` : `a ${as === "fishbone" ? "fishbone" : "mind map"} of ${count(doc.nodes.length, "topic")}` };
}
