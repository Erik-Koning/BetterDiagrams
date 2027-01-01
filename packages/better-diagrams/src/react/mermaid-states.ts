/**
 * mermaid-states.ts — a state machine as Mermaid writes one.
 *
 * A document whose boxes are all states, with the marks and notes that go with
 * them, exports as `stateDiagram-v2`; one with anything else beside them stays
 * a flowchart. A state drawn open is a composite, and groups in it that go on
 * side by side are its parts, with Mermaid's own divider between them.
 */
import type { DiagramNode, DiagramTemplate } from "../contract/schema";
import { mermaidComment as comment, oneLine } from "./mermaid-charts";

const STATE_KINDS: ReadonlySet<string> = new Set(["state", "state-frame", "start", "end", "exclusive", "decision", "parallel", "uml-note", "group"]);

/** Whether every box there is belongs in a state diagram, and one of them is a state. */
export function isStateMachine(boxes: ReadonlyArray<{ kind: string }>): boolean {
  return boxes.some((n) => n.kind === "state" || n.kind === "state-frame") && boxes.every((n) => STATE_KINDS.has(n.kind));
}

/** A colon ends a name, and a semicolon a statement. */
const said = (text: string) => oneLine(text).replace(/"/g, "'").replace(/;/g, ",").replace(/#(?=\w+;)/g, "no. ");

export function statesToMermaid(template: DiagramTemplate, visible: { nodes: ReadonlySet<string>; edges: ReadonlySet<string> }, alias: (id: string) => string, reads: string | undefined, head: readonly string[]): string {
  const nodes = template.nodes.filter((n) => visible.nodes.has(n.id) && n.kind !== "text");
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges = template.edges.filter((e) => visible.edges.has(e.id) && byId.has(e.source) && byId.has(e.target));
  const under = (id: string | null) => nodes.filter((n) => (n.parentId && byId.has(n.parentId) ? n.parentId : null) === id);
  const lines = ["stateDiagram-v2", ...head.map((l) => `  ${l}`), `  direction ${reads === "right" ? "LR" : reads === "left" ? "RL" : reads === "up" ? "BT" : "TB"}`];
  const left: string[] = [];
  const notes = new Set(nodes.filter((n) => n.kind === "uml-note").map((n) => n.id));

  // Mermaid has one start and one end to a level, and they have no name: a second one, or one that says something, is a small state of its own.
  const dots = new Map<string, "[*]">();
  for (const kind of ["start", "end"]) {
    const levels = new Set<string | null>();
    for (const n of nodes) {
      if (n.kind !== kind || levels.has(n.parentId ?? null)) continue;
      const [into, out] = [edges.some((e) => e.target === n.id), edges.some((e) => e.source === n.id)];
      // "[*]" says which it is by the side of the arrow it stands on.
      if (kind === "start" ? into || !out : out || !into) continue;
      // An arrow across a level's edge would make a dot of the other level.
      if (edges.some((e) => (e.source === n.id || e.target === n.id) && (byId.get(e.source)!.parentId ?? null) !== (byId.get(e.target)!.parentId ?? null))) continue;
      levels.add(n.parentId ?? null);
      dots.set(n.id, "[*]");
      if (n.label.trim()) left.push(`%% ${kind} ${n.parentId ? alias(n.parentId) : "-"}: ${said(n.label)}`);
    }
  }
  const at = (id: string) => dots.get(id) ?? alias(id);

  const declare = (n: DiagramNode, pad: string): void => {
    if (notes.has(n.id) || dots.has(n.id)) return;
    const id = alias(n.id);
    const label = said(n.label);
    if (n.kind === "exclusive" || n.kind === "decision") {
      lines.push(`${pad}state ${id} <<choice>>`);
      if (label) left.push(`%% called ${id}: ${label}`);
      return;
    }
    if (n.kind === "parallel") {
      lines.push(`${pad}state ${id} <<${edges.filter((e) => e.target === n.id).length > 1 ? "join" : "fork"}>>`);
      if (label) left.push(`%% called ${id}: ${label}`);
      return;
    }
    const inside = under(n.id);
    if (label && label !== id) lines.push(`${pad}state "${label}" as ${id}`);
    else if (!inside.length) lines.push(`${pad}${id}`);
    if (n.description && !inside.length) lines.push(`${pad}${id} : ${said(n.description)}`);
    else if (n.description) left.push(comment(`about ${id}: ${n.description}`));
    if (!inside.length) return;
    lines.push(`${pad}state ${id} {`);
    level(n.id, `${pad}  `);
    lines.push(`${pad}}`);
  };
  /** The states of one level, then what leads from each to the next. */
  const level = (parent: string | null, pad: string): void => {
    const here = under(parent);
    // Every one of them a group: they go on side by side.
    const parts = parent !== null && here.length > 1 && here.every((n) => n.kind === "group");
    here.forEach((n, i) => {
      if (parts) {
        if (i) lines.push(`${pad}--`);
        if (n.label.trim()) left.push(`%% called ${alias(parent!)}-part${i ? `-${i + 1}` : ""}: ${said(n.label)}`);
        level(n.id, pad);
      } else declare(n, pad);
    });
    for (const e of edges) {
      if (notes.has(e.source) || notes.has(e.target)) continue;
      // A transition is said on the level both its ends share.
      const [a, b] = [byId.get(e.source)!.parentId ?? null, byId.get(e.target)!.parentId ?? null];
      const own = a === b ? a : null;
      if (own !== parent) continue;
      lines.push(`${pad}${at(e.source)} --> ${at(e.target)}${e.label.trim() ? ` : ${said(e.label)}` : ""}`);
    }
  };
  level(null, "  ");
  for (const id of notes) {
    const about = edges.map((e) => (e.source === id ? e.target : e.target === id ? e.source : "")).find((x) => x && !notes.has(x) && !dots.has(x));
    const words = said(byId.get(id)!.label);
    if (about) lines.push(`  note right of ${alias(about)} : ${words}`);
    else left.push(comment(words));
  }
  return [...lines, ...left.map((l) => `  ${l}`)].join("\n");
}
