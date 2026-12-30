/**
 * events.ts — a diagram's run history: every change to an element's STATE,
 * who made it and when.
 *
 * State is what work moves through, never where a box sits: a task's
 * `stage`, `done` and `progress`, the values in `data`, a gate's `met`, its `links`. An
 * agent's update (state-patch.ts) appends an event for what it set, and the
 * editor appends one for a state field a person changes; a layout edit never
 * does. Each event keeps what it replaced (`was`), so `stateAt` can rebuild
 * the diagram at any moment by undoing what came after — which is what the
 * timeline's History mode shows, and what the inspector lists per element.
 *
 * Kept in the document, newest `MAX_EVENTS`: git is the durable record.
 */
import { isRecord } from "./conditions";

/** One change to one element's state. */
export interface StateEvent {
  /** When, as an ISO date-time. */
  at: string;
  /** The node it changed. */
  node: string;
  /** Who: `agent:<name>` or `person:<name>`. */
  by?: string;
  /** What it set, by path (`data.status`, `stage`, `done`, `progress`, `gates.<id>.met`, `links`); null = removed. */
  set: Record<string, unknown>;
  /** What each path held before; a path absent here was absent before. */
  was?: Record<string, unknown>;
  /** A line about why, when the writer gave one. */
  note?: string;
}

/** How many events a document keeps — the newest. */
export const MAX_EVENTS = 500;

/** The state a node carries, as `StateEvent` paths read and write it. */
export interface StatefulNode {
  id: string;
  stage?: string;
  done?: boolean;
  progress?: number;
  data?: Record<string, unknown>;
  gates?: ReadonlyArray<{ id: string; met?: true }>;
  links?: ReadonlyArray<unknown>;
}

const PATH = /^(?:stage|done|progress|links|data\.[^.]{1,64}|gates\.[a-z0-9-]{1,40}\.met)$/;
const FORBIDDEN = /(?:^|\.)(?:__proto__|prototype|constructor)(?:\.|$)/;

/** Whether `path` is one a state event may name. */
export const isStatePath = (path: string): boolean => PATH.test(path) && !FORBIDDEN.test(path);

const iso = (raw: unknown): string | null => {
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(raw)) return null;
  return Number.isFinite(Date.parse(raw)) ? raw : null;
};

function validPaths(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw)) return null;
  const out: Record<string, unknown> = {};
  for (const [path, value] of Object.entries(raw)) if (isStatePath(path)) out[path] = value;
  return Object.keys(out).length ? out : null;
}

/**
 * Coerce `events`: each with a date-time, a node the document has, and at
 * least one state path. Oldest first; only the newest `MAX_EVENTS` are kept.
 * Undefined when none survive.
 */
export function validateEvents(raw: unknown, nodeIds: ReadonlySet<string>): StateEvent[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: StateEvent[] = [];
  for (const e of raw) {
    if (!isRecord(e)) continue;
    const at = iso(e.at);
    const node = typeof e.node === "string" ? e.node : "";
    const set = validPaths(e.set);
    if (!at || !nodeIds.has(node) || !set) continue;
    const was = validPaths(e.was);
    const by = typeof e.by === "string" && e.by.trim() ? e.by.trim().slice(0, 80) : "";
    const note = typeof e.note === "string" && e.note.trim() ? e.note.trim().slice(0, 200) : "";
    out.push({ at, node, ...(by ? { by } : {}), set, ...(was ? { was } : {}), ...(note ? { note } : {}) });
  }
  // Stable by time: events written in one moment keep their order.
  const sorted = out.map((e, i) => ({ e, i })).sort((a, b) => Date.parse(a.e.at) - Date.parse(b.e.at) || a.i - b.i).map((x) => x.e);
  const kept = sorted.slice(-MAX_EVENTS);
  return kept.length ? kept : undefined;
}

/** What a state path reads on a node; undefined when absent. */
export function stateValue(node: StatefulNode, path: string): unknown {
  if (path === "stage") return node.stage;
  if (path === "done") return node.done;
  if (path === "progress") return node.progress;
  if (path === "links") return node.links?.length ? node.links : undefined;
  if (path.startsWith("data.")) {
    const key = path.slice(5);
    return node.data && Object.prototype.hasOwnProperty.call(node.data, key) ? node.data[key] : undefined;
  }
  const gate = /^gates\.(.+)\.met$/.exec(path);
  if (gate) return node.gates?.find((g) => g.id === gate[1])?.met;
  return undefined;
}

/** The node with `values` written at their paths; undefined or null removes. Never mutates. */
export function withStateValues<N extends StatefulNode>(node: N, values: Record<string, unknown>): N {
  let next = { ...node };
  for (const [path, value] of Object.entries(values)) {
    const gone = value === undefined || value === null;
    if (path === "stage") {
      if (gone) delete next.stage;
      else next.stage = String(value);
    } else if (path === "done") {
      if (gone || value === false) delete next.done;
      else next.done = true;
    } else if (path === "progress") {
      if (gone || typeof value !== "number") delete next.progress;
      else next.progress = value;
    } else if (path === "links") {
      if (gone || !Array.isArray(value) || !value.length) delete next.links;
      else next.links = value as N["links"];
    } else if (path.startsWith("data.")) {
      const data = { ...(next.data ?? {}) };
      if (gone) delete data[path.slice(5)];
      else data[path.slice(5)] = value;
      if (Object.keys(data).length) next.data = data;
      else delete next.data;
    } else {
      const gate = /^gates\.(.+)\.met$/.exec(path);
      if (gate && next.gates) {
        next = {
          ...next,
          gates: next.gates.map((g) => {
            if (g.id !== gate[1]) return g;
            const { met: _met, ...rest } = g;
            return value === true ? { ...rest, met: true as const } : rest;
          }),
        };
      }
    }
  }
  return next;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Every state path a node holds a value at. */
function statePaths(n: StatefulNode): string[] {
  const out: string[] = [];
  if (n.stage !== undefined) out.push("stage");
  if (n.done !== undefined) out.push("done");
  if (n.progress !== undefined) out.push("progress");
  if (n.links?.length) out.push("links");
  for (const key of Object.keys(n.data ?? {})) out.push(`data.${key}`);
  for (const g of n.gates ?? []) out.push(`gates.${g.id}.met`);
  return out.filter(isStatePath);
}

/**
 * The events that take `prev` to `next`: one per node whose state changed,
 * naming what it set and what that replaced. A node added or removed
 * changes no state; a layout change is not state. What the editor appends
 * when a person changes a state field.
 */
export function stateEvents(
  prev: { nodes: readonly StatefulNode[] },
  next: { nodes: readonly StatefulNode[] },
  stamp: { at: string; by?: string },
): StateEvent[] {
  const before = new Map(prev.nodes.map((n) => [n.id, n]));
  const out: StateEvent[] = [];
  for (const n of next.nodes) {
    const was = before.get(n.id);
    if (!was || was === n) continue;
    const paths = new Set([...statePaths(was), ...statePaths(n)]);
    const set: Record<string, unknown> = {};
    const old: Record<string, unknown> = {};
    for (const path of paths) {
      const a = stateValue(was, path);
      const b = stateValue(n, path);
      if (same(a, b)) continue;
      set[path] = b === undefined ? null : b;
      if (a !== undefined) old[path] = a;
    }
    if (Object.keys(set).length) {
      out.push({ at: stamp.at, node: n.id, ...(stamp.by ? { by: stamp.by } : {}), set, ...(Object.keys(old).length ? { was: old } : {}) });
    }
  }
  return out;
}

/**
 * The document as its state stood at `at` (ms, or an ISO date-time): every
 * event after it undone, newest first, from what it replaced. Layout and
 * everything else stays as it is now. The events themselves are kept.
 */
export function stateAt<D extends { nodes: readonly StatefulNode[]; events?: readonly StateEvent[] }>(doc: D, at: number | string): D {
  const t = typeof at === "number" ? at : Date.parse(at);
  const later = (doc.events ?? []).filter((e) => Date.parse(e.at) > t);
  if (!later.length) return doc;
  const nodes = new Map(doc.nodes.map((n) => [n.id, n]));
  for (const e of [...later].reverse()) {
    const node = nodes.get(e.node);
    if (!node) continue;
    const undo: Record<string, unknown> = {};
    for (const path of Object.keys(e.set)) undo[path] = e.was && Object.prototype.hasOwnProperty.call(e.was, path) ? e.was[path] : null;
    nodes.set(e.node, withStateValues(node, undo));
  }
  return { ...doc, nodes: doc.nodes.map((n) => nodes.get(n.id)!) };
}

/** What `guardPersonFields` put back. */
export interface GuardedChange {
  node: string;
  /** `data.<key>` or `gates.<id>.met`. */
  path: string;
}

/**
 * `next` with every PERSON-ONLY value put back as it was in `prev`: an
 * approval or a `setBy: "person"` data field, a `setBy: "person"` gate's
 * tick. What the editor applies to a document that changed outside it — an
 * agent's edit of the file — since only a person in the editor may set those.
 * Judged by what either version declares person-only, so declaring a field
 * otherwise in the same edit doesn't open it. A node that wasn't there before
 * comes in without any. Returns `next` itself when nothing needed putting back.
 */
export function guardPersonFields<
  D extends {
    nodes: ReadonlyArray<StatefulNode & { gates?: ReadonlyArray<{ id: string; met?: true; setBy?: "person" }> }>;
    settings?: { dataFields?: ReadonlyArray<{ key: string; type?: string; setBy?: "person" }> };
  },
>(next: D, prev: D | null | undefined): { doc: D; reverted: GuardedChange[] } {
  const personKeys = new Set(
    [...(prev?.settings?.dataFields ?? []), ...(next.settings?.dataFields ?? [])]
      .filter((f) => f.type === "approval" || f.setBy === "person")
      .map((f) => f.key),
  );
  const before = new Map((prev?.nodes ?? []).map((n) => [n.id, n]));
  const reverted: GuardedChange[] = [];
  let changed = false;
  const nodes = next.nodes.map((n) => {
    const was = before.get(n.id);
    const restore: Record<string, unknown> = {};
    for (const key of personKeys) {
      const path = `data.${key}`;
      const a = was ? stateValue(was, path) : undefined;
      if (!same(a, stateValue(n, path))) restore[path] = a === undefined ? null : a;
    }
    const personGates = new Set([...(was?.gates ?? []), ...(n.gates ?? [])].filter((g) => g.setBy === "person").map((g) => g.id));
    for (const id of personGates) {
      const path = `gates.${id}.met`;
      const a = was ? stateValue(was, path) : undefined;
      if (!same(a, stateValue(n, path)) && n.gates?.some((g) => g.id === id)) restore[path] = a === true ? true : null;
    }
    if (!Object.keys(restore).length) return n;
    changed = true;
    for (const path of Object.keys(restore)) reverted.push({ node: n.id, path });
    return withStateValues(n, restore);
  });
  return { doc: changed ? { ...next, nodes } : next, reverted };
}
