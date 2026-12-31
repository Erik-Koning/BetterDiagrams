/**
 * state-patch.ts — how an agent reports progress without rewriting the file.
 *
 * A patch names nodes by id (never by array position, which a person
 * reordering the diagram would break) and says what their STATE is now:
 *
 *   { "by": "agent:coder",
 *     "nodes": { "api": { "expect": { "stage": "build" },
 *                         "stage": "review",
 *                         "data": { "status": "passed", "agentValidated": true },
 *                         "increment": { "attempts": 1 },
 *                         "gates": { "creds": { "met": true } },
 *                         "links": { "add": [{ "url": "https://…/pull/412", "label": "PR #412" }] } } },
 *     "heartbeat": ["build-ui"] }
 *
 * State only: values in `data`, a task's `stage`, `done` and `progress`, a gate's `met`,
 * `links`. Geometry, ids, kinds, structure, settings and rules are not a
 * patch's to touch — a node patch naming anything else is refused whole. So
 * is one whose `expect` no longer holds (someone moved the node on), one that
 * names a state the task doesn't have, and — unless a person is applying it
 * — one that sets a person-only field (an approval, a `setBy: "person"`
 * field or gate). Each applied node is stamped `data.updatedAt` (the heartbeat
 * `$stale` reads), and one event per node joins the run history (events.ts).
 *
 * `applyStatePatch` works on a parsed document, raw or validated, and leaves
 * every key it doesn't touch as it was; `applyStatePatchToText` does the same
 * to the file's text, rewriting only the patched nodes and the event log, in
 * the file's own indentation.
 */
import { isRecord } from "./conditions";
import { stateValue, withStateValues, type StateEvent, type StatefulNode } from "./events";
import { validateGates } from "./gates";
import { appendRootKey, documentSpans, rewriteValue } from "./json-text";
import { personOnlyKeys, validateDataFields } from "./style-rules";
import { TASK_STAGES } from "./schema";
import { DEFAULT_TASK_STATES, sameTaskStates, taskStatesOf, type TaskStateDocument } from "./task-states";

/** What one node's state becomes. */
export interface NodeStatePatch {
  /** State paths (as events name them: `stage`, `done`, `data.<key>`, `gates.<id>.met`) and the value each must hold now; null = absent. */
  expect?: Record<string, unknown>;
  /** One of the task's states — its first clears it, its last finishes it. Null = the first. */
  stage?: string | null;
  /** Finished, or not. */
  done?: boolean | null;
  /** How far along a task is, 0 to 100; null takes it off. */
  progress?: number | null;
  /** Values to set in `data`; null removes a key. */
  data?: Record<string, unknown>;
  /** Numbers to add to `data` values (absent counts as 0) — atomic, so concurrent retries never collide. */
  increment?: Record<string, number>;
  /** Gates to tick (`met: true`) or untick, by id. */
  gates?: Record<string, { met?: boolean | null }>;
  /** Links to add, and URLs to remove. */
  links?: { add?: unknown[]; remove?: string[] };
}

/** A progress report: who, and what each node's state is now. */
export interface StatePatch {
  /** Who is reporting: `agent:<name>` or `person:<name>`. */
  by?: string;
  /** A line about why, kept with each event. */
  note?: string;
  nodes?: Record<string, NodeStatePatch>;
  /** Nodes to stamp as alive (`data.updatedAt`) without changing anything else. */
  heartbeat?: string[];
}

/** What a patch did. */
export interface StatePatchResult<D> {
  doc: D;
  /** Nodes whose state changed. */
  applied: string[];
  /** Nodes left as they were, and why. */
  refused: Array<{ node: string; reason: string }>;
  /** The events appended to the run history. */
  events: StateEvent[];
}

export interface StatePatchOptions {
  /** This moment, in ms. Default `Date.now()`. */
  now?: number;
  /** Who applies it. An agent (the default) may not set person-only fields. */
  actor?: "agent" | "person";
}

/** The most a single value may weigh in the file, as JSON. */
const MAX_VALUE_JSON = 4000;
const NODE_PATCH_KEYS: ReadonlySet<string> = new Set(["expect", "stage", "done", "progress", "data", "increment", "gates", "links"]);
const PATCH_KEYS: ReadonlySet<string> = new Set(["by", "note", "nodes", "heartbeat"]);
const FORBIDDEN_KEY = (k: string) => k === "__proto__" || k === "prototype" || k === "constructor";

interface PatchableDoc {
  nodes: ReadonlyArray<{ id?: unknown }>;
  events?: unknown;
  settings?: unknown;
}

const json = (v: unknown) => JSON.stringify(v === undefined ? null : v);

/** The patch checked as a whole; throws, naming what's wrong, when it can't be read at all. */
function readPatch(raw: unknown): StatePatch {
  if (!isRecord(raw)) throw new Error("A state patch is an object: { by, nodes: { <id>: { … } }, heartbeat }.");
  for (const key of Object.keys(raw)) {
    if (!PATCH_KEYS.has(key)) throw new Error(`"${key}" isn't part of a state patch; it takes by, note, nodes and heartbeat.`);
  }
  if (raw.nodes !== undefined && !isRecord(raw.nodes)) throw new Error('"nodes" maps node ids to what each one\'s state is now.');
  if (raw.heartbeat !== undefined && !(Array.isArray(raw.heartbeat) && raw.heartbeat.every((id) => typeof id === "string"))) {
    throw new Error('"heartbeat" is a list of node ids.');
  }
  return raw as StatePatch;
}

/**
 * Apply a patch to a parsed document — raw JSON or validated, its shape kept:
 * only the patched nodes and `events` are new objects, every key they don't
 * touch stays as it was.
 */
export function applyStatePatch<D extends PatchableDoc>(doc: D, patchRaw: unknown, opts: StatePatchOptions = {}): StatePatchResult<D> {
  const patch = readPatch(patchRaw);
  const now = opts.now ?? Date.now();
  const at = new Date(now).toISOString();
  const actor = opts.actor ?? "agent";
  const by = typeof patch.by === "string" && patch.by.trim() ? patch.by.trim().slice(0, 80) : undefined;
  const note = typeof patch.note === "string" && patch.note.trim() ? patch.note.trim().slice(0, 200) : undefined;
  const settings = isRecord(doc.settings) ? doc.settings : {};
  const personKeys = personOnlyKeys(validateDataFields(settings.dataFields));
  const index = new Map<string, number>();
  doc.nodes.forEach((n, i) => {
    if (typeof n.id === "string") index.set(n.id, i);
  });

  const nodes = [...doc.nodes];
  const applied: string[] = [];
  const refused: StatePatchResult<D>["refused"] = [];
  const events: StateEvent[] = [];
  const stamp = (i: number) => {
    const n = nodes[i]! as Record<string, unknown>;
    nodes[i] = { ...n, data: { ...(isRecord(n.data) ? n.data : {}), updatedAt: at } } as D["nodes"][number];
  };

  for (const [id, change] of Object.entries(patch.nodes ?? {})) {
    const i = index.get(id);
    const refuse = (reason: string) => refused.push({ node: id, reason });
    if (i === undefined) {
      refuse(`There is no node "${id}".`);
      continue;
    }
    if (!isRecord(change)) {
      refuse("A node's change is an object.");
      continue;
    }
    const stray = Object.keys(change).find((k) => !NODE_PATCH_KEYS.has(k));
    if (stray) {
      refuse(`"${stray}" isn't state a patch may change; it changes expect, stage, done, progress, data, increment, gates and links.`);
      continue;
    }
    const original = nodes[i]! as Record<string, unknown>;
    // Read the node as events do: its gates with their ids settled.
    const gates = validateGates(original.gates);
    const node = { ...original, ...(gates ? { gates } : {}) } as unknown as StatefulNode & Record<string, unknown>;

    // Someone moved it on since the agent looked: not the agent's to overwrite.
    const expected = isRecord(change.expect) ? change.expect : {};
    const stale = Object.entries(expected).find(([path, want]) => json(stateValue(node, path)) !== json(want));
    if (stale) {
      refuse(`Expected ${stale[0]} to be ${json(stale[1])}, but it is ${json(stateValue(node, stale[0]))}: someone changed it since.`);
      continue;
    }

    const set: Record<string, unknown> = {};
    let problem = "";
    if (change.stage !== undefined || change.done !== undefined || change.progress !== undefined) {
      if (node.kind !== "task") problem = `"${id}" is a ${String(node.kind)}, and only a task has a stage, a check or progress.`;
      else if (change.stage !== undefined) {
        const states = taskStatesOf(doc as unknown as TaskStateDocument, node as never);
        const want = change.stage === null ? states[0]! : String(change.stage);
        const at = states.indexOf(want);
        // Work under way, as a plan with no states of its own says it (`TASK_STAGES`).
        if (at < 0 && sameTaskStates(states, DEFAULT_TASK_STATES) && (TASK_STAGES as readonly string[]).includes(want)) {
          set.stage = want;
          set.done = null;
        } else if (at < 0) problem = `"${want}" isn't one of ${id}'s states (${states.join(", ")}).`;
        else {
          set.stage = at > 0 && at < states.length - 1 ? want : null;
          set.done = at === states.length - 1 ? true : null;
        }
      }
      if (!problem && change.done !== undefined) set.done = change.done === true ? true : null;
      if (!problem && change.progress !== undefined) {
        if (change.progress !== null && !(typeof change.progress === "number" && change.progress >= 0 && change.progress <= 100)) problem = `"progress" is a number from 0 to 100, not ${json(change.progress)}.`;
        else set.progress = change.progress === null ? null : Math.round(change.progress);
      }
    }
    for (const [key, value] of Object.entries(isRecord(change.data) ? change.data : {})) {
      if (FORBIDDEN_KEY(key) || key.length > 64) problem ||= `"${key}" can't be a data key.`;
      else if (actor === "agent" && personKeys.has(key)) problem ||= `"${key}" is set by a person in the editor, never by an update.`;
      else if (json(value).length > MAX_VALUE_JSON) problem ||= `The value for "${key}" is too large to keep in the diagram.`;
      else set[`data.${key}`] = value;
    }
    for (const [key, by] of Object.entries(isRecord(change.increment) ? change.increment : {})) {
      if (FORBIDDEN_KEY(key) || typeof by !== "number" || !Number.isFinite(by)) problem ||= `"increment.${key}" adds a number.`;
      else if (actor === "agent" && personKeys.has(key)) problem ||= `"${key}" is set by a person in the editor, never by an update.`;
      else {
        const current = stateValue(node, `data.${key}`);
        set[`data.${key}`] = (typeof current === "number" ? current : 0) + by;
      }
    }
    for (const [gateId, tick] of Object.entries(isRecord(change.gates) ? change.gates : {})) {
      const gate = gates?.find((g) => g.id === gateId);
      if (!gate) problem ||= `"${id}" has no gate "${gateId}".`;
      else if (gate.setBy === "person" && actor === "agent") problem ||= `The gate "${gate.label}" is ticked by a person in the editor, never by an update.`;
      else set[`gates.${gateId}.met`] = isRecord(tick) && tick.met === true ? true : null;
    }
    if (change.links !== undefined) {
      const links = isRecord(change.links) ? change.links : {};
      const current = Array.isArray(node.links) ? [...node.links] : [];
      const remove = new Set(Array.isArray(links.remove) ? links.remove.filter((u): u is string => typeof u === "string") : []);
      const next = [
        ...current.filter((l) => !(isRecord(l) && typeof l.url === "string" && remove.has(l.url))),
        ...(Array.isArray(links.add) ? links.add : []),
      ];
      set.links = next.length ? next : null;
    }
    if (problem) {
      refuse(problem);
      continue;
    }

    // What actually changes, and what it replaces.
    const was: Record<string, unknown> = {};
    const changed: Record<string, unknown> = {};
    for (const [path, value] of Object.entries(set)) {
      const before = stateValue(node, path);
      if (json(before) === json(value) || (before === undefined && value === null)) continue;
      changed[path] = value;
      if (before !== undefined) was[path] = before;
    }
    if (!Object.keys(changed).length) {
      stamp(i);
      continue;
    }
    nodes[i] = withStateValues(node, changed) as unknown as D["nodes"][number];
    stamp(i);
    applied.push(id);
    events.push({ at, node: id, ...(by ? { by } : {}), set: changed, ...(Object.keys(was).length ? { was } : {}), ...(note ? { note } : {}) });
  }
  for (const id of patch.heartbeat ?? []) {
    const i = index.get(id);
    if (i === undefined) refused.push({ node: id, reason: `There is no node "${id}".` });
    else stamp(i);
  }
  const history = Array.isArray(doc.events) ? doc.events : [];
  return {
    doc: { ...doc, nodes, ...(events.length ? { events: [...history, ...events] } : {}) },
    applied,
    refused,
    events,
  };
}

/**
 * Apply a patch to a diagram file's TEXT: only the nodes it touched (and the
 * event log) are rewritten, each in the file's own indentation, so the diff
 * is the change and nothing else. Throws when the text isn't a diagram.
 */
export function applyStatePatchToText(text: string, patch: unknown, opts: StatePatchOptions = {}): StatePatchResult<string> {
  let raw: PatchableDoc;
  try {
    raw = JSON.parse(text) as PatchableDoc;
  } catch (error) {
    throw new Error(`The file isn't valid JSON (${(error as Error).message}); repair it first.`);
  }
  if (!isRecord(raw) || !Array.isArray(raw.nodes)) throw new Error("The file isn't a diagram: it has no nodes.");
  const result = applyStatePatch(raw, patch, opts);
  const touched = new Set([...result.applied, ...result.doc.nodes.filter((n, i) => n !== raw.nodes[i]).map((n) => String(n.id))]);
  let out = text;
  // Back to front, so the spans still ahead stay where they were.
  const spans = documentSpans(text);
  const nodeSpans = spans.elements.get("nodes");
  const edits: Array<{ start: number; end: number; value: unknown }> = [];
  for (const id of touched) {
    const span = nodeSpans?.get(id);
    const node = result.doc.nodes.find((n) => n.id === id);
    if (span && node) edits.push({ ...span, value: node });
  }
  const eventsSpan = spans.keys.get("events");
  if (result.events.length && eventsSpan) edits.push({ ...eventsSpan, value: result.doc.events });
  for (const e of edits.sort((a, b) => b.start - a.start)) out = rewriteValue(out, e, e.value);
  if (result.events.length && !eventsSpan) {
    const root = documentSpans(out).root;
    if (root) out = appendRootKey(out, root, "events", result.doc.events);
  }
  return { ...result, doc: out };
}
