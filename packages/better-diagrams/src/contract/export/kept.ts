/**
 * export/kept.ts — what a diagram has that a file's own words don't say, for a
 * writer to put beside them: read here again, the file gives back the same
 * diagram, and another tool passes over it.
 */
import type { DiagramEdge, DiagramTemplate } from "../schema";

export type Json = Record<string, unknown>;

/** What has a place of its own in such a file: the rest of a box or a line is kept beside it. */
const WRITTEN: ReadonlySet<string> = new Set(["id", "label", "kind", "parentId", "description", "x", "y", "w", "h", "source", "target", "relation", "points", "bends"]);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What `it` has that isn't `usual`: as it reads back from the file's own words. */
export const unusual = (it: object, usual: object): Json => Object.fromEntries(Object.entries(it).filter(([key, value]) => value !== undefined && !WRITTEN.has(key) && !same(value, (usual as Json)[key])));
/** What a line's kind says of how it looks. */
const DRESS = ["style", "color", "direction", "startHead", "endHead", "startLabel", "endLabel", "startBadge", "endBadge", "routing"] as const;
/**
 * The same of a line. One that says both its style and its colour is drawn as
 * it says, and any other as its kind is: so where one thing it wears differs,
 * or is missing, all that it wears is said.
 */
export function unusualLine(edge: DiagramEdge, usual: Partial<DiagramEdge> | undefined): Json {
  const rest = unusual(edge, usual ?? {});
  if (usual && usual.label === edge.label && DRESS.every((key) => same(edge[key], usual[key]))) return rest;
  return { ...rest, ...Object.fromEntries(DRESS.flatMap((key) => (edge[key] === undefined ? [] : [[key, edge[key]]]))) };
}
export const some = <T extends object>(it: T): T | undefined => (Object.keys(it).length ? it : undefined);

const LISTS = ["zones", "paths", "analyses", "lineage", "events"] as const;
/** All of a document but its boxes, its lines, its name and what it says of itself. */
export function keptOfDocument(template: DiagramTemplate): Json {
  const { title, description: _description, ...rest } = (template.meta ?? {}) as Json;
  // A name in such a file is read with one space between its words.
  const meta = typeof title === "string" && title !== title.replace(/\s+/g, " ").trim() ? { ...rest, title } : rest;
  return {
    ...(some(meta) ? { meta } : {}),
    ...(template.settings && some(template.settings) ? { settings: template.settings } : {}),
    ...Object.fromEntries(LISTS.flatMap((key) => (template[key]?.length ? [[key, template[key]]] : []))),
  };
}
/** The same, as it was kept: nothing else a file may say. */
export const documentKept = (kept: Json | undefined): { meta: Json; settings: Json; lists: Json } => ({
  meta: (kept?.meta as Json | undefined) ?? {},
  settings: (kept?.settings as Json | undefined) ?? {},
  lists: Object.fromEntries(LISTS.flatMap((key) => (kept?.[key] ? [[key, kept[key]]] : []))),
});

/** What was kept, read; undefined for anything that isn't it. */
export function readKept(text: string | undefined): Json | undefined {
  if (!text) return undefined;
  try {
    const kept: unknown = JSON.parse(text);
    return kept && typeof kept === "object" && !Array.isArray(kept) ? (kept as Json) : undefined;
  } catch {
    return undefined;
  }
}
