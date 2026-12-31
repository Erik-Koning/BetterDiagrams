/**
 * lint-parts.ts — what the notation checks share: what to call a box, the box
 * and the frames it is in, the circles in a set of lines, and the changes to a
 * line that have one right answer.
 */
import { CONTAINER_KINDS, type DiagramEdge, type DiagramNode, type DiagramTemplate } from "./schema";
import { methodOfKind, METHOD_RELATION_KINDS } from "./methods";
import { relationDressing } from "./relations";
import type { LintFix } from "./lint";

/** A box as a message calls it: its label in quotes, or what it is. */
export function nameOf(n: DiagramNode): string {
  const label = n.label.trim().replace(/\s+/g, " ");
  return `"${label || methodOfKind(n.kind as string)?.kinds.find((k) => k.id === n.kind)?.label || n.id}"`;
}

/** The box a node is a level inside of: its parent, past any frames. */
export function boxOf(node: DiagramNode, byId: ReadonlyMap<string, DiagramNode>): string {
  const guard = new Set([node.id]);
  for (let at = node.parentId ?? null; at && !guard.has(at); at = byId.get(at)?.parentId ?? null) {
    guard.add(at);
    if (!CONTAINER_KINDS.includes(byId.get(at)?.kind as string)) return at;
  }
  return "";
}

/** The frames a node is in, on its own canvas, from the inside out. */
export function framesOf(id: string, byId: ReadonlyMap<string, DiagramNode>): Set<string> {
  const out = new Set<string>();
  for (let at = byId.get(id)?.parentId ?? null; at && !out.has(at) && CONTAINER_KINDS.includes(byId.get(at)?.kind as string); at = byId.get(at)?.parentId ?? null) out.add(at);
  return out;
}

export const nodesById = (t: DiagramTemplate): Map<string, DiagramNode> => new Map(t.nodes.map((n) => [n.id, n]));

/** The circles in "from one to the next", each once, in the order it goes round. */
export function circlesIn(next: ReadonlyMap<string, readonly string[]>): string[][] {
  const out: string[][] = [];
  const seen = new Set<string>();
  const state = new Map<string, "open" | "done">();
  for (const start of next.keys()) {
    if (state.has(start)) continue;
    // A stack of its own: a long chain is no deeper than the document.
    const path: Array<{ id: string; at: number }> = [{ id: start, at: 0 }];
    state.set(start, "open");
    while (path.length) {
      const top = path[path.length - 1]!;
      const to = next.get(top.id)?.[top.at++];
      if (to === undefined) {
        state.set(top.id, "done");
        path.pop();
      } else if (state.get(to) === "open") {
        const circle = path.slice(path.findIndex((p) => p.id === to)).map((p) => p.id);
        const key = [...circle].sort().join("\u0000");
        if (!seen.has(key)) out.push(circle);
        seen.add(key);
      } else if (!state.has(to)) {
        state.set(to, "open");
        path.push({ id: to, at: 0 });
      }
    }
  }
  return out;
}

const DRESS = ["style", "color", "startHead", "endHead", "direction", "startBadge", "endBadge", "routing"] as const;

/** A line made another kind, dressed as that kind; "" makes it a plain one. */
export function asRelation(edge: DiagramEdge, relation: string, label: string): LintFix {
  const dress: Record<string, unknown> = relation ? { ...relationDressing(METHOD_RELATION_KINDS[relation]!) } : { style: "solid", color: "slate" };
  return {
    kind: "edit",
    label,
    edges: { [edge.id]: { relation: relation || null, ...Object.fromEntries(DRESS.map((key) => [key, dress[key] ?? null])) } },
  };
}

/** A line turned round: from where it went to, to where it came from. */
export function turnedRound(edge: DiagramEdge, label: string): LintFix {
  const swap = (a: keyof DiagramEdge, b: keyof DiagramEdge) => (edge[a] === undefined && edge[b] === undefined ? {} : { [a]: edge[b] ?? null, [b]: edge[a] ?? null });
  return {
    kind: "edit",
    label,
    edges: {
      [edge.id]: {
        source: edge.target,
        target: edge.source,
        ...swap("sourcePart", "targetPart"),
        ...swap("startField", "endField"),
        ...swap("startLabel", "endLabel"),
        ...swap("start", "end"),
        ...(edge.points?.length ? { points: [...edge.points].reverse() } : {}),
      },
    },
  };
}
