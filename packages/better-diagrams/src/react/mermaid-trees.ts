/**
 * mermaid-trees.ts — a mind map or a fishbone as Mermaid writes one.
 *
 * Both have a form of their own there, `mindmap` and `ishikawa-beta`, in which
 * the indentation is the drawing. A document that is one of them and nothing
 * else exports as that; one with other boxes beside it stays a flowchart,
 * which has a place for those. What the form can't hold (a line between two
 * topics, what a topic says beside its name) goes in as a comment, so nothing
 * said is lost. Topics that are folded away are part of the map, and are there.
 */
import type { DiagramTemplate } from "../contract/schema";
import { isTopicKind, treesOf } from "../contract/trees";
import { mermaidComment as comment, oneLine } from "./mermaid-charts";

/** "#2;" would be read as a character's number, and go. */
const said = (text: string) => oneLine(text).replace(/#(?=\w+;)/g, "no. ");
/** Words Mermaid reads as they stand; anything else goes in quotes, which take an id before them. */
const PLAIN = /^[\p{L}\p{N}][\p{L}\p{N} ,.'’–-]*$/u;

/** A document that is one mind map or fishbone, as Mermaid writes it; undefined for any other. */
export function treeToMermaid(template: DiagramTemplate, visible: { nodes: ReadonlySet<string>; edges: ReadonlySet<string> }): string | undefined {
  const seen = template.nodes.filter((n) => visible.nodes.has(n.id));
  if (!seen.some((n) => isTopicKind(n.kind)) || seen.some((n) => !isTopicKind(n.kind) && n.kind !== "text")) return undefined;
  const edges = template.edges.filter((e) => visible.edges.has(e.id));
  const trees = treesOf(seen, edges);
  if (trees.length !== 1 || trees[0]!.style === "org") return undefined;
  const tree = trees[0]!;
  const byId = new Map(seen.map((n) => [n.id, n]));
  const name = (id: string) => said(byId.get(id)!.label) || "Topic";
  const lines: string[] = [];
  const say = (id: string, depth: number) => {
    const words = name(id);
    const quoted = `"${words.replace(/"/g, "'")}"`;
    lines.push(`${"  ".repeat(depth + 1)}${tree.style === "fish" ? words : depth === 0 ? `root((${quoted}))` : PLAIN.test(words) ? words : `t${lines.length}[${quoted}]`}`);
    tree.children.get(id)?.forEach((child) => say(child, depth + 1));
  };
  say(tree.root, 0);
  const branches = new Set(tree.edge.values());
  const left = [
    ...seen.filter((n) => n.kind === "text").map((n) => comment(n.label)),
    ...seen.filter((n) => n.description).map((n) => comment(`${n.label}: ${n.description}`)),
    ...edges.filter((e) => !branches.has(e.id)).map((e) => comment(`${name(e.source)} -> ${name(e.target)}${e.label ? `: ${e.label}` : ""}`)),
  ];
  return [tree.style === "mind" ? "mindmap" : "ishikawa-beta", ...lines, ...left.map((l) => `  ${l}`)].join("\n");
}
