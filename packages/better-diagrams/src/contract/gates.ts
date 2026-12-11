/**
 * gates.ts — what a task waits on that isn't another task.
 *
 * A prerequisite is work: a task with a line to the task it unblocks. A GATE
 * is a condition outside the diagram that must hold before work can start —
 * "Security sign-off", "Prod credentials issued", "Pricing decided". A task
 * lists them in `gates`; while any is open the task is blocked (and a
 * milestone is not reached), and the canvas says what it waits on in a
 * bubble from its blocked check.
 *
 * A gate is met when someone ticks it (`met: true`), or by itself when its
 * `until` condition holds of the node — the same condition language style
 * rules use (conditions.ts), reading the node's stored fields: `data.*`, its
 * built-ins, `parent.*`. A gate marked `setBy: "person"` may only be ticked
 * by a person in the editor, never by an agent's update (state-patch.ts).
 *
 * Imports nothing but conditions.ts, so tasks.ts can ask it what is open.
 */
import { FORBIDDEN_SEGMENTS, GEOMETRY_FIELDS, holds, isRecord, readCondition, walk, type Clock, type StyleCondition } from "./conditions";

/** One gate on a task or milestone. */
export interface NodeGate {
  /** A slug, unique among the node's gates — what an update ticks it by. */
  id: string;
  /** What has to happen, in a few words: the bubble's text. */
  label: string;
  /** Ticked: met by someone saying so. */
  met?: true;
  /** Met by itself whenever this holds of the node (reading stored fields only). */
  until?: StyleCondition;
  /** Only a person in the editor may tick it — an agent's update is refused. */
  setBy?: "person";
}

/** How many gates one node keeps; the rest are dropped. */
export const MAX_GATES = 8;
/** A gate label's longest. */
export const MAX_GATE_LABEL = 60;

/** The shape of node a gate is judged on — any `DiagramNode` fits. */
export interface GatedNode {
  id: string;
  kind?: string;
  parentId?: string | null;
  done?: boolean;
  gates?: readonly NodeGate[];
}

const slug = (raw: string) =>
  raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

/**
 * Coerce a node's `gates`. A bare string is a gate with that label. A gate
 * whose `until` can't be read keeps its place as a gate to tick by hand —
 * dropping it would unblock the task, which is never the safe way to be
 * wrong. Undefined when nothing survives.
 */
export function validateGates(raw: unknown): NodeGate[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: NodeGate[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (out.length >= MAX_GATES) break;
    const r = typeof entry === "string" ? { label: entry } : isRecord(entry) ? entry : null;
    if (!r) continue;
    const label = typeof r.label === "string" ? [...r.label.replace(/\s+/g, " ").trim()].slice(0, MAX_GATE_LABEL).join("") : "";
    if (!label) continue;
    const base = (typeof r.id === "string" && slug(r.id)) || slug(label) || `gate-${out.length + 1}`;
    let id = base;
    for (let bump = 2; seen.has(id); bump++) id = `${base}-${bump}`;
    seen.add(id);
    const until = r.until !== undefined && r.until !== null ? readCondition(r.until) : null;
    out.push({
      id,
      label,
      ...(r.met === true ? { met: true as const } : {}),
      ...(until ? { until } : {}),
      ...(r.setBy === "person" ? { setBy: "person" as const } : {}),
    });
  }
  return out.length ? out : undefined;
}

/** A node's field, as a gate's condition reads it: stored fields, and its parent's. */
function gateField(node: GatedNode, byId: ReadonlyMap<string, GatedNode>, path: string): unknown {
  const segments = path.split(".");
  if (segments.some((s) => FORBIDDEN_SEGMENTS.has(s))) return undefined;
  let at: GatedNode | undefined = node;
  if (segments[0] === "parent" && segments.length > 1) {
    at = typeof node.parentId === "string" ? byId.get(node.parentId) : undefined;
    segments.shift();
  }
  if (!at || segments[0]!.startsWith("$") || GEOMETRY_FIELDS.has(segments[0]!)) return undefined;
  return walk(at, segments);
}

/** The node's gates that are still open, in order: neither ticked nor met by their condition. */
export function openGates(
  node: GatedNode,
  byId: ReadonlyMap<string, GatedNode> = new Map(),
  clock: Clock = { today: new Date().toISOString().slice(0, 10), now: Date.now() },
): NodeGate[] {
  if (!node.gates?.length) return [];
  return node.gates.filter((g) => !g.met && !(g.until && holds(g.until, (path) => gateField(node, byId, path), clock)));
}

/**
 * Every work item with an open gate, mapped to those gates: a task not yet
 * done, or a milestone. What `blockedTasks` and `workDone` add to what they
 * read from the lines, and what the canvas's bubble says.
 */
/**
 * What a gate that opens by itself is watching: the node's own `data` fields
 * its condition reads, with their values now ("errorRate", 3.4), so a person
 * can see how close it is. A value never reported is `undefined`. At most
 * three, in the order the condition names them.
 */
export function gateWatch(gate: Pick<NodeGate, "until">, node: { data?: Record<string, unknown> }): Array<{ key: string; value: unknown }> {
  const keys: string[] = [];
  const visit = (c: unknown, depth: number) => {
    if (!isRecord(c) || depth > 8 || keys.length >= 3) return;
    if (Array.isArray(c.all)) for (const x of c.all) visit(x, depth + 1);
    else if (Array.isArray(c.any)) for (const x of c.any) visit(x, depth + 1);
    else if ("not" in c) visit(c.not, depth + 1);
    else if (typeof c.field === "string" && c.field.startsWith("data.")) {
      const key = c.field.slice(5);
      if (key && !keys.includes(key)) keys.push(key);
    }
  };
  visit(gate.until, 0);
  return keys.map((key) => ({ key, value: walk(node.data, key.split(".")) }));
}

export function gatedWork(doc: { nodes: ReadonlyArray<GatedNode> }, clock?: Clock): Map<string, NodeGate[]> {
  const out = new Map<string, NodeGate[]>();
  if (!doc.nodes.some((n) => n.gates?.length)) return out;
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  for (const n of doc.nodes) {
    if (!n.gates?.length || (n.kind !== "task" && n.kind !== "milestone") || (n.kind === "task" && n.done)) continue;
    const open = openGates(n, byId, clock);
    if (open.length) out.set(n.id, open);
  }
  return out;
}
