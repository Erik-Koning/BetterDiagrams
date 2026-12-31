/**
 * tasks.ts — reading a diagram as a work plan.
 *
 * A task graph is an ordinary architecture document: `task` nodes carrying
 * `assignees`, `storyPoints` and `done`, joined by two kinds of line. An
 * ordinary edge A → B says A is a PREREQUISITE of B — the arrow points at
 * the next task, and the line is always drawn. An edge whose relation is
 * `dependency` says the same about work elsewhere in the plan, and the
 * editor keeps it hidden until either end is hovered or selected, so a
 * plan's long-range links don't cross the whole picture.
 *
 * Both kinds block: a task that is not done is blocked while any task it
 * waits on is not done either. Only direct links count — an open task three
 * steps back has already blocked the one in between, which says so itself.
 *
 * Zero dependencies, like every contract module.
 */

/** The node kind a work item is. */
import { gatedWork, type NodeGate } from "./gates";
import { approxTextWidth } from "./text";
import { threatMark, type Threat } from "./threats";

export const TASK_KIND = "task";

/**
 * A checkpoint in a plan. It holds no work of its own: it is REACHED when
 * every task (or milestone) feeding it is done, and a task waiting on it is
 * blocked until then.
 */
export const MILESTONE_KIND = "milestone";

/** A node that takes part in a plan's links: a task or a milestone. */
export function isWorkItem(n: { kind?: string }): boolean {
  return n.kind === TASK_KIND || n.kind === MILESTONE_KIND;
}

/**
 * Kinds that draw nothing of a plan's or a system's own: frames (schema.ts's
 * CONTAINER_KINDS), text (its ANNOTATION_KINDS) and bare points. Spelled out
 * because schema.ts imports this module; a test holds the two lists together.
 */
const PLAN_NEUTRAL_KINDS: ReadonlySet<string> = new Set(["group", "lane", "chart", "text", "point"]);

/**
 * Whether a document reads as a work plan rather than a system: it holds
 * tasks or milestones, and they are at least half of what it draws. Frames,
 * text and bare points count neither way, so a plan laid out in phase frames
 * is still a plan, and one milestone on an architecture doesn't make it one.
 * The editor's Task flow choices start on Task flow when this holds.
 */
export function readsAsPlan(doc: { nodes: ReadonlyArray<{ kind?: string }> }): boolean {
  let work = 0;
  let other = 0;
  for (const n of doc.nodes) {
    if (isWorkItem(n)) work++;
    else if (!PLAN_NEUTRAL_KINDS.has(n.kind ?? "")) other++;
  }
  return work > 0 && work >= other;
}

/** The relation that marks a long-range, hover-only link between tasks. */
export const DEPENDENCY_RELATION = "dependency";

/**
 * How far a task's assignee tabs hang below its card, in px. The canvas,
 * the image exporter and Tidy's spacing all read this one number, so a row
 * of tasks is never stacked closer than its tabs need.
 */
export const ASSIGNEE_STRIP_HEIGHT = 18;

/** Whether a node draws assignee tabs under its card. */
export function hasAssigneeStrip(n: { kind?: string; assignees?: readonly string[] }): boolean {
  return n.kind === TASK_KIND && !!n.assignees?.length;
}

/** Type size of an assignee tab, px: the canvas CSS and the exporter agree on it. */
export const ASSIGNEE_FONT = 10;
/** Horizontal padding inside a tab, both sides together, plus its border. */
const ASSIGNEE_PAD = 16;
/** Gap between tabs. */
export const ASSIGNEE_GAP = 3;
/** How far in from the card's left edge the first tab hangs. */
export const ASSIGNEE_INSET = 10;

/** Drawn width of one assignee tab. */
export function assigneeChipWidth(label: string): number {
  return approxTextWidth(label, ASSIGNEE_FONT, "sans") + ASSIGNEE_PAD;
}

/** How far in from its left edge a card's assignee tabs reach along its bottom, or nothing when it has none. */
export function nameTagsReach(n: { kind?: string; assignees?: readonly string[] }): number | undefined {
  if (!hasAssigneeStrip(n)) return undefined;
  return ASSIGNEE_INSET - ASSIGNEE_GAP + n.assignees!.reduce((sum, name) => sum + assigneeChipWidth(name) + ASSIGNEE_GAP, 0);
}

/** The slice of a document the task queries read — structural, so a view doc serves too. */
export interface TaskDocument {
  nodes: ReadonlyArray<{
    id: string;
    kind?: string;
    label?: string;
    parentId?: string | null;
    assignees?: readonly string[];
    storyPoints?: number;
    done?: boolean;
    stage?: string;
    priority?: string;
    /** A task's due date / a milestone's date, `YYYY-MM-DD`. */
    date?: string;
    /** When a task's work starts, `YYYY-MM-DD`. */
    startDate?: string;
    /** How far along a task is, 0–100. Its check says it is finished. */
    progress?: number;
    /** The dates it was agreed at — see schedule.ts. */
    baseline?: WorkBaseline;
    /** A container's capacity in story points. */
    capacity?: number;
    /** What it waits on that isn't another task (see gates.ts). */
    gates?: readonly NodeGate[];
  }>;
  edges: ReadonlyArray<{
    id?: string;
    source: string;
    target: string;
    relation?: string;
    direction?: string;
    /** Which end of one waits on which end of the other. Absent = "finish-start". */
    dependency?: string;
    /** Days between the two, on top of that; negative lets them overlap. */
    lag?: number;
  }>;
  settings?: { capacity?: Readonly<Record<string, number>>; baseline?: PlanBaseline };
}

/** The dates a task or a milestone was agreed at. */
export interface WorkBaseline {
  startDate?: string;
  date?: string;
}

/** When a plan's baseline was set, and when the plan was to finish then. */
export interface PlanBaseline {
  /** The day it was set, `YYYY-MM-DD`. */
  set: string;
  /** When the plan was to end. Kept, so that taking a task out doesn't move what was agreed. */
  finish?: string;
}

/** One person on the plan, as the legend lists them. */
export interface TaskAssignee {
  name: string;
  /** Tasks assigned to them, finished or not. */
  tasks: number;
  /** How many of those are done. */
  done: number;
}

/**
 * Whether an edge says "the target waits on the source": an ordinary
 * (relation-less) line or a dependency, pointing one way. A two-way or
 * plain-association line states no order, so it blocks nothing — the same
 * reading graph search and the cycle check give those directions.
 */
export function isTaskLink(edge: TaskDocument["edges"][number]): boolean {
  if (edge.direction === "both" || edge.direction === "none") return false;
  return !edge.relation || edge.relation === DEPENDENCY_RELATION;
}

/**
 * How one task waits on another, by which end of each: the usual one, that it
 * can't start until the other finishes, and the three where they overlap. The
 * first word is the one waited on: "start-finish" is a task that can't finish
 * until the one before it has started.
 */
export const TASK_DEPENDENCIES = ["finish-start", "start-start", "finish-finish", "start-finish"] as const;
export type TaskDependency = (typeof TASK_DEPENDENCIES)[number];

/** What each kind says of the task the arrow points at. */
export const TASK_DEPENDENCY_LABELS: Readonly<Record<TaskDependency, string>> = {
  "finish-start": "Starts when it finishes",
  "start-start": "Starts when it starts",
  "finish-finish": "Finishes when it finishes",
  "start-finish": "Finishes when it starts",
};

/** The shortest names planners use, as Microsoft Project writes them. */
export const TASK_DEPENDENCY_CODES: Readonly<Record<TaskDependency, string>> = {
  "finish-start": "FS",
  "start-start": "SS",
  "finish-finish": "FF",
  "start-finish": "SF",
};

/** The most days a lag can be, either way. */
export const MAX_TASK_LAG = 3650;

/** A line's dependency kind; "finish-start" where it says none that is known. */
export function dependencyOf(edge: { dependency?: string }): TaskDependency {
  return (TASK_DEPENDENCIES as readonly string[]).includes(edge.dependency ?? "") ? (edge.dependency as TaskDependency) : "finish-start";
}

/** A lag as stored: whole days, not none, and in range; undefined otherwise. */
export function normalizeLag(raw: unknown): number | undefined {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return undefined;
  const days = Math.trunc(n);
  return days === 0 || Math.abs(days) > MAX_TASK_LAG ? undefined : days;
}

/** Progress as stored: a whole number from 0 to 100; undefined otherwise. */
export function normalizeProgress(raw: unknown): number | undefined {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() ? Number(raw.trim().replace(/%$/, "")) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n) : undefined;
}

/** "5 days", "1 day". */
export const daysText = (days: number): string => `${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"}`;

/**
 * What a line between two tasks says of its timing, or nothing for the usual
 * one: "+2 days", "start to start", "finish to finish, −1 day".
 */
export function dependencyText(edge: { dependency?: string; lag?: number }): string {
  const kind = dependencyOf(edge);
  const lag = edge.lag ? `${edge.lag > 0 ? "+" : "−"}${daysText(edge.lag)}` : "";
  return [kind === "finish-start" ? "" : kind.replace("-", " to "), lag].filter(Boolean).join(", ");
}

/** What a line says of when, on the row under its name: the date it lands, and how one task waits on the other. */
export function lineWhen(edge: { date?: string; dependency?: string; lag?: number }, format: (date: string) => string = (d) => d): string | undefined {
  return [edge.date ? format(edge.date) : "", dependencyText(edge)].filter(Boolean).join(" · ") || undefined;
}

/**
 * The row under a line's name: when it is, and what threatens it. The two share
 * one row, since a line has room for one and seldom has both.
 */
export function lineNote(edge: { date?: string; dependency?: string; lag?: number; threats?: readonly Threat[] }, format?: (date: string) => string): string | undefined {
  return [lineWhen(edge, format), edge.threats?.length ? threatMark(edge)?.text : ""].filter(Boolean).join(" · ") || undefined;
}

/** Days past or before what was agreed, short enough for a card: "+5 d", "−2 d". */
export const slipText = (days: number): string => `${days > 0 ? "+" : "−"}${Math.abs(days)} d`;

/** How far along a task is, 0 to 1: finished by its check, else as far as it says. */
export function progressOf(n: { done?: boolean; progress?: number }): number {
  return n.done ? 1 : (n.progress ?? 0) / 100;
}

/** Whether a task's work has begun: it is in a stage, says it is part done, or is done. */
export function isStarted(n: { done?: boolean; stage?: string; progress?: number }): boolean {
  return !!n.done || !!n.stage || (n.progress ?? 0) > 0;
}

/** Each work item's prerequisites — the sources of its task links, each once, in edge order. */
export function prerequisites(doc: TaskDocument): Map<string, string[]> {
  const work = new Set(doc.nodes.filter(isWorkItem).map((n) => n.id));
  const out = new Map<string, string[]>();
  for (const e of doc.edges) {
    if (e.source === e.target || !isTaskLink(e) || !work.has(e.source) || !work.has(e.target)) continue;
    const list = out.get(e.target);
    if (!list) out.set(e.target, [e.source]);
    else if (!list.includes(e.source)) list.push(e.source);
  }
  return out;
}

/**
 * The links, as `from\u0000to`, that ask only for the first to have started.
 * Two joined twice wait on the stricter of the two.
 */
function waitsOnStart(doc: TaskDocument): ReadonlySet<string> {
  const onStart = new Set<string>();
  const onFinish = new Set<string>();
  for (const e of doc.edges) {
    if (!isTaskLink(e)) continue;
    const kind = dependencyOf(e);
    (kind === "start-start" || kind === "start-finish" ? onStart : onFinish).add(`${e.source}\u0000${e.target}`);
  }
  for (const pair of onFinish) onStart.delete(pair);
  return onStart;
}

/**
 * Whether each work item is done: a task by its check, a milestone by
 * whether it is REACHED — it has something feeding it, and all of that is
 * done. A milestone caught in a loop is never reached.
 */
export function workDone(doc: TaskDocument): Map<string, boolean> {
  const byId = new Map(doc.nodes.filter(isWorkItem).map((n) => [n.id, n]));
  const gated = gatedWork(doc);
  const prereqs = prerequisites(doc);
  const onStart = waitsOnStart(doc);
  const out = new Map<string, boolean>();
  const visiting = new Set<string>();
  const doneOf = (id: string): boolean => {
    const known = out.get(id);
    if (known !== undefined) return known;
    const n = byId.get(id);
    if (!n) return false;
    if (n.kind === TASK_KIND) {
      out.set(id, !!n.done);
      return !!n.done;
    }
    if (visiting.has(id)) return false;
    visiting.add(id);
    const feeding = prereqs.get(id) ?? [];
    // An open gate holds a milestone back however done its work is.
    const met = (from: string) => doneOf(from) || (onStart.has(`${from}\u0000${id}`) && isStarted(byId.get(from)!));
    const reached = feeding.length > 0 && feeding.every(met) && !gated.has(id);
    visiting.delete(id);
    out.set(id, reached);
    return reached;
  };
  for (const id of byId.keys()) doneOf(id);
  return out;
}

/**
 * Every open task that waits on unfinished work, mapped to the ids of what
 * it waits on (each once, in edge order): an open task, or a milestone not
 * yet reached. A done task is never blocked, and done work blocks nothing; a
 * self-loop is ignored. Two open tasks waiting on each other are both
 * blocked — a deadlock, said plainly. A task with an open gate (gates.ts) is
 * blocked too, its list holding only the work it waits on — empty when the
 * gate is all it waits on; `gatedWork` names the gates. A line that asks only
 * for the other to have started (`dependency: "start-start"`) blocks until it
 * has, and one about when the two finish doesn't keep a task from starting.
 */
export function blockedTasks(doc: TaskDocument): Map<string, string[]> {
  const done = workDone(doc);
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const blocked = new Map<string, string[]>();
  for (const e of doc.edges) {
    const n = byId.get(e.target);
    const from = byId.get(e.source);
    if (e.source === e.target || !isTaskLink(e) || n?.kind !== TASK_KIND || !from || !isWorkItem(from) || done.get(n.id)) continue;
    const kind = dependencyOf(e);
    // One that only has to finish with, or after, the other can start whenever it likes.
    const waiting = kind === "finish-start" ? !done.get(from.id) : kind === "start-start" && !done.get(from.id) && !isStarted(from);
    if (!waiting) continue;
    const waits = blocked.get(n.id);
    if (!waits) blocked.set(n.id, [from.id]);
    else if (!waits.includes(from.id)) waits.push(from.id);
  }
  for (const id of gatedWork(doc).keys()) {
    if (!blocked.has(id) && byId.get(id)?.kind === TASK_KIND) blocked.set(id, []);
  }
  return blocked;
}

/**
 * The tasks someone could pick up now: open, not started (no stage, and no
 * progress said), and waiting on nothing.
 */
export function readyTasks(doc: TaskDocument): Set<string> {
  const blocked = blockedTasks(doc);
  return new Set(
    doc.nodes.filter((n) => n.kind === TASK_KIND && !isStarted(n) && !blocked.has(n.id)).map((n) => n.id),
  );
}

/** Today as `YYYY-MM-DD`, in local time — the same "today" the timeline uses. */
export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Work past its date and not finished: a task due before `today` and not
 * done, a milestone dated before `today` and not reached.
 */
export function overdueWork(doc: TaskDocument, today: string = todayIso()): Set<string> {
  const done = workDone(doc);
  return new Set(doc.nodes.filter((n) => isWorkItem(n) && n.date && n.date < today && !done.get(n.id)).map((n) => n.id));
}

/** What one person holds: open work and its points, against their capacity. */
export interface TaskWorkload {
  name: string;
  openTasks: number;
  openPoints: number;
  /** Story points across all their tasks, done or not. */
  points: number;
  /** From `settings.capacity`; absent means no limit. */
  capacity?: number;
  /** Open points past capacity. */
  over: boolean;
}

/**
 * Everyone's workload, sorted by name. A task's points count in full for
 * every person on it — a pair splits the work, but each of them is still
 * holding it.
 */
export function taskWorkload(doc: TaskDocument): TaskWorkload[] {
  const byName = new Map<string, TaskWorkload>();
  for (const n of doc.nodes) {
    if (n.kind !== TASK_KIND) continue;
    for (const name of n.assignees ?? []) {
      let row = byName.get(name);
      if (!row) {
        const capacity = doc.settings?.capacity?.[name];
        byName.set(name, (row = { name, openTasks: 0, openPoints: 0, points: 0, ...(capacity ? { capacity } : {}), over: false }));
      }
      const points = n.storyPoints ?? 0;
      row.points += points;
      if (!n.done) {
        row.openTasks += 1;
        row.openPoints += points;
      }
    }
  }
  for (const row of byName.values()) row.over = row.capacity !== undefined && row.openPoints > row.capacity;
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** How far a set of tasks has come. */
export interface TaskRollup {
  tasks: number;
  done: number;
  points: number;
  donePoints: number;
  /** What has been worked, tasks part done counted for their part: in points where there are any, else in tasks. */
  worked: number;
  /** A container's capacity, when it has one. */
  capacity?: number;
  /** Points past capacity. */
  over: boolean;
}

const rollupOf = (tasks: TaskDocument["nodes"], capacity?: number): TaskRollup => {
  const r: TaskRollup = { tasks: 0, done: 0, points: 0, donePoints: 0, worked: 0, ...(capacity ? { capacity } : {}), over: false };
  let workedTasks = 0;
  let workedPoints = 0;
  for (const n of tasks) {
    const points = n.storyPoints ?? 0;
    r.tasks += 1;
    r.points += points;
    workedTasks += progressOf(n);
    workedPoints += progressOf(n) * points;
    if (n.done) {
      r.done += 1;
      r.donePoints += points;
    }
  }
  r.worked = r.points > 0 ? workedPoints : workedTasks;
  r.over = capacity !== undefined && r.points > capacity;
  return r;
};

/** The whole plan's progress — every task in the document. */
export function planProgress(doc: TaskDocument): TaskRollup {
  return rollupOf(doc.nodes.filter((n) => n.kind === TASK_KIND));
}

/**
 * Every container holding tasks — at any depth — with their progress, and
 * its capacity (a sprint's, a phase's) when it has one.
 */
export function taskRollups(doc: TaskDocument): Map<string, TaskRollup> {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const within = new Map<string, Array<TaskDocument["nodes"][number]>>();
  for (const n of doc.nodes) {
    if (n.kind !== TASK_KIND) continue;
    let cursor = n.parentId ?? null;
    const guard = new Set<string>();
    while (cursor && !guard.has(cursor)) {
      guard.add(cursor);
      if (!within.has(cursor)) within.set(cursor, []);
      within.get(cursor)!.push(n);
      cursor = byId.get(cursor)?.parentId ?? null;
    }
  }
  const out = new Map<string, TaskRollup>();
  for (const [id, tasks] of within) out.set(id, rollupOf(tasks, byId.get(id)?.capacity));
  return out;
}

/** "8/21 pts" when the tasks carry points, else "3/7 tasks" — a roll-up in one line. */
export function rollupLabel(r: TaskRollup): string {
  return r.points > 0 ? `${r.donePoints}/${r.points} pts` : `${r.done}/${r.tasks} tasks`;
}

/** How far along, 0–1: by points when there are any, else by tasks, one part done counting for its part. */
export function rollupFraction(r: Omit<TaskRollup, "worked"> & { worked?: number }): number {
  if (r.points > 0) return (r.worked ?? r.donePoints) / r.points;
  return r.tasks ? (r.worked ?? r.done) / r.tasks : 0;
}

/**
 * The critical path of a plan without dates: the chain of prerequisites carrying the most work
 * still to do — what decides when the plan can finish. (`criticalPath`, in schedule.ts, goes by the
 * dates where there are some.) Each open task
 * weighs its story points (1 without an estimate); done work and milestones
 * weigh nothing, and done work at the head of the chain is left off. Work
 * caught in a loop is skipped (a deadlock is its own problem). Null when
 * nothing is left to do.
 */
export function heaviestChain(doc: TaskDocument): { nodes: string[]; edges: string[]; weight: number } | null {
  const work = doc.nodes.filter(isWorkItem);
  const ids = new Set(work.map((n) => n.id));
  const order = new Map(work.map((n, i) => [n.id, i]));
  const done = workDone(doc);
  const weightOf = new Map(
    work.map((n) => [n.id, n.kind === TASK_KIND && !done.get(n.id) ? (n.storyPoints ?? 1) : 0]),
  );
  // Kahn's order over task links; whatever a loop holds never comes out.
  const incoming = new Map<string, Array<{ from: string; edge?: string }>>();
  const outgoing = new Map<string, string[]>();
  const indegree = new Map<string, number>([...ids].map((id) => [id, 0]));
  const seen = new Set<string>();
  for (const e of doc.edges) {
    if (e.source === e.target || !isTaskLink(e) || !ids.has(e.source) || !ids.has(e.target)) continue;
    const pair = `${e.source}\u0000${e.target}`;
    if (seen.has(pair)) continue;
    seen.add(pair);
    if (!incoming.has(e.target)) incoming.set(e.target, []);
    incoming.get(e.target)!.push({ from: e.source, ...(e.id ? { edge: e.id } : {}) });
    if (!outgoing.has(e.source)) outgoing.set(e.source, []);
    outgoing.get(e.source)!.push(e.target);
    indegree.set(e.target, indegree.get(e.target)! + 1);
  }
  const queue = [...ids].filter((id) => indegree.get(id) === 0).sort((a, b) => order.get(a)! - order.get(b)!);
  const best = new Map<string, { weight: number; via?: { from: string; edge?: string } }>();
  /** Processing order — a node always comes after everything it waits on. */
  const step = new Map<string, number>();
  while (queue.length) {
    const id = queue.shift()!;
    step.set(id, step.size);
    let top: { weight: number; via?: { from: string; edge?: string } } = { weight: 0 };
    for (const link of incoming.get(id) ?? []) {
      const prior = best.get(link.from);
      if (prior && prior.weight > top.weight) top = { weight: prior.weight, via: link };
    }
    best.set(id, { weight: top.weight + weightOf.get(id)!, ...(top.via ? { via: top.via } : {}) });
    for (const next of outgoing.get(id) ?? []) {
      indegree.set(next, indegree.get(next)! - 1);
      if (indegree.get(next) === 0) queue.push(next);
    }
  }
  // The heaviest chain's end — on a tie, the later one, so a chain runs on
  // through the milestones (weightless) it leads to.
  let end: string | null = null;
  for (const [id, b] of best) {
    const current = end ? best.get(end)!.weight : 0;
    if (b.weight > current || (end && b.weight === current && step.get(id)! > step.get(end)!)) end = id;
  }
  if (!end || best.get(end)!.weight <= 0) return null;
  const nodes: string[] = [];
  const edges: string[] = [];
  let cursor: string | undefined = end;
  while (cursor) {
    nodes.unshift(cursor);
    const via: { from: string; edge?: string } | undefined = best.get(cursor)!.via;
    if (via?.edge) edges.unshift(via.edge);
    cursor = via?.from;
  }
  // Done work at the head of the chain is history, not path.
  while (nodes.length > 1 && weightOf.get(nodes[0]!) === 0 && done.get(nodes[0]!)) {
    nodes.shift();
    edges.shift();
  }
  return { nodes, edges, weight: best.get(end)!.weight };
}

/**
 * Work that can never start: groups of tasks and milestones that wait on
 * each other in a loop, each group in document order.
 */
export function taskDeadlocks(doc: TaskDocument): string[][] {
  const work = doc.nodes.filter(isWorkItem);
  const ids = new Set(work.map((n) => n.id));
  const order = new Map(work.map((n, i) => [n.id, i]));
  const next = new Map<string, string[]>();
  for (const e of doc.edges) {
    if (e.source === e.target || !isTaskLink(e) || !ids.has(e.source) || !ids.has(e.target)) continue;
    if (!next.has(e.source)) next.set(e.source, []);
    next.get(e.source)!.push(e.target);
  }
  // Tarjan's strongly connected components; a component of two or more is a loop.
  let index = 0;
  const indexOf = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const out: string[][] = [];
  const visit = (id: string) => {
    indexOf.set(id, index);
    low.set(id, index);
    index += 1;
    stack.push(id);
    onStack.add(id);
    for (const to of next.get(id) ?? []) {
      if (!indexOf.has(to)) {
        visit(to);
        low.set(id, Math.min(low.get(id)!, low.get(to)!));
      } else if (onStack.has(to)) {
        low.set(id, Math.min(low.get(id)!, indexOf.get(to)!));
      }
    }
    if (low.get(id) === indexOf.get(id)) {
      const component: string[] = [];
      let member: string;
      do {
        member = stack.pop()!;
        onStack.delete(member);
        component.push(member);
      } while (member !== id);
      if (component.length > 1) out.push(component.sort((a, b) => order.get(a)! - order.get(b)!));
    }
  };
  for (const n of work) if (!indexOf.has(n.id)) visit(n.id);
  return out.sort((a, b) => order.get(a[0]!)! - order.get(b[0]!)!);
}

/**
 * Everyone assigned to a task, with how many tasks each holds and how many
 * of those are done, sorted by name. Assignees on other kinds are ignored:
 * only a task draws them, so only a task's count in the legend.
 */
export function taskAssignees(doc: Pick<TaskDocument, "nodes">): TaskAssignee[] {
  const byName = new Map<string, TaskAssignee>();
  for (const n of doc.nodes) {
    if (n.kind !== TASK_KIND) continue;
    for (const name of n.assignees ?? []) {
      let row = byName.get(name);
      if (!row) byName.set(name, (row = { name, tasks: 0, done: 0 }));
      row.tasks += 1;
      if (n.done) row.done += 1;
    }
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** What moved in a plan between two versions — Compare's task line. */
export interface TaskChanges {
  /** Tasks in the newer version only. */
  added: string[];
  /** Tasks in the older version only. */
  removed: string[];
  /** Tasks done now that weren't then. */
  closed: string[];
  /** Tasks done then that are open again. */
  reopened: string[];
  /** The change in total story points — scope added (positive) or cut. */
  scope: number;
}

/** Compare a plan's older version (`base`) with its newer one (`current`). */
export function taskChanges(base: TaskDocument, current: TaskDocument): TaskChanges {
  const tasksOf = (doc: TaskDocument) => new Map(doc.nodes.filter((n) => n.kind === TASK_KIND).map((n) => [n.id, n]));
  const before = tasksOf(base);
  const after = tasksOf(current);
  const out: TaskChanges = { added: [], removed: [], closed: [], reopened: [], scope: 0 };
  for (const [id, n] of after) {
    const was = before.get(id);
    if (!was) out.added.push(id);
    else if (n.done && !was.done) out.closed.push(id);
    else if (!n.done && was.done) out.reopened.push(id);
  }
  for (const id of before.keys()) if (!after.has(id)) out.removed.push(id);
  out.scope = planProgress(current).points - planProgress(base).points;
  return out;
}
