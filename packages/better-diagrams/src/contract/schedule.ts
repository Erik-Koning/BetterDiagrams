/**
 * schedule.ts — when a plan ends, what decides that, and how far it is from
 * what was agreed.
 *
 * A plan's dates are what people wrote down. What follows from them is worked
 * out here: a task can't start before what it waits on lets it, nothing open
 * can finish before today, and work that is part done takes as long again as
 * what is left of it. So each piece of work has an EXPECTED finish, which is its
 * own due date for as long as the plan holds, and later once it doesn't.
 *
 *   dates + links (four kinds, with lag) + progress + today
 *     ──(planSchedule)──▶ each one's expected start and finish, how far it can
 *                         slip, and the chain that decides the end
 *     ──(planStatus)────▶ "Ends 3 Feb 2027, 8 days after the baseline"
 *
 * Nothing here moves a date. `moveLaterWork` writes the expected dates into
 * the document when someone asks for that, and `setBaseline` keeps the dates
 * as they are now to measure against.
 *
 * Dates are calendar days, as they are everywhere else in a document, and so
 * is the time a link asks for. Work planned on weekdays stays on them, though:
 * moved along, a task that ran Monday to Wednesday still takes three weekdays,
 * and doesn't start on a Saturday. The room a task has to slip counts weekdays
 * alone, so the weekend between a Friday and a Monday isn't room to spare.
 *
 * Zero dependencies, like every contract module.
 */
import { gatedWork } from "./gates";
import {
  TASK_KIND,
  dependencyOf,
  heaviestChain,
  isStarted,
  isTaskLink,
  isWorkItem,
  taskDeadlocks,
  todayIso,
  workDone,
  daysText,
  type TaskDependency,
  type TaskDocument,
  type WorkBaseline,
} from "./tasks";
import { dateToDay, dayToDate, formatDiagramDate, type DiagramDate } from "./timeline";

type Work = TaskDocument["nodes"][number];

/** One piece of work, as the plan's dates and links make it. */
export interface ScheduledWork {
  id: string;
  /** When it is expected to start. Absent for a milestone, and for a task that says only when it is due. */
  start?: DiagramDate;
  /** When it is expected to finish: its due date while the plan holds. */
  finish: DiagramDate;
  /** Days its expected finish is past its own due date; 0 when it isn't, or has none. */
  late: number;
  /** Days its expected finish is past the one it was agreed at (negative: before it). Absent without a baseline. */
  slip?: number;
  /** Weekdays it can finish later without moving the end of the plan. */
  slack: number;
  /** Finished, or a milestone reached. */
  done: boolean;
  /** It says no due date: its length was worked out from its points, or taken as a day. */
  guessed?: true;
}

export interface PlanSchedule {
  /** Every piece of work the dates and links give a place to, by id. */
  work: ReadonlyMap<string, ScheduledWork>;
  /** When the plan is expected to end. */
  finish: DiagramDate;
  /** The chain that decides that, first to last, and the lines along it. Empty once everything is done. */
  path: { nodes: string[]; edges: string[] };
  /** Work that waits on itself in a loop, and so never ends. It is left out of the rest. */
  stuck: string[][];
}

export interface ScheduleOptions {
  /** Today as `YYYY-MM-DD`; the local date by default. */
  today?: DiagramDate;
}

/** The epoch was a Thursday. */
function isWeekend(day: number): boolean {
  const weekday = (((day + 4) % 7) + 7) % 7;
  return weekday === 0 || weekday === 6;
}

/** The weekdays from day `from` up to, not including, day `to`. */
function weekdaysBetween(from: number, to: number): number {
  if (to <= from) return 0;
  const weeks = Math.floor((to - from) / 7);
  let days = weeks * 5;
  for (let d = from + weeks * 7; d < to; d++) if (!isWeekend(d)) days++;
  return days;
}

/** The day after the last of `count` weekdays, the first of them on or after `from`. */
function weekdaysOn(from: number, count: number): number {
  let d = from + Math.floor((count - 1) / 5) * 7;
  for (let left = ((count - 1) % 5) + 1; left > 0; d++) if (!isWeekend(d)) left--;
  return d;
}

/** The day `count` weekdays before `to` begins: where work that ends the day before `to` starts. */
function weekdaysBack(to: number, count: number): number {
  let d = to - Math.floor((count - 1) / 5) * 7;
  for (let left = ((count - 1) % 5) + 1; left > 0; ) if (!isWeekend(--d)) left--;
  return d;
}

/** A task's start, when it isn't after its due date. */
const startOf = (n: Work): DiagramDate | undefined =>
  n.kind !== TASK_KIND || !n.startDate || (n.date && n.startDate > n.date) ? undefined : n.startDate;

/**
 * Whether a plan is read by its dates: at least half of what is still open
 * says when it is due, or when it starts. Fewer, and a chain of the dated ones would
 * leave out most of the work, so its points say more.
 */
export function isDatedPlan(doc: TaskDocument): boolean {
  const tasks = doc.nodes.filter((n) => n.kind === TASK_KIND);
  const open = tasks.filter((n) => !n.done);
  const of = open.length ? open : tasks;
  const dated = of.filter((n) => n.date || startOf(n)).length;
  return dated > 0 && dated * 2 >= of.length;
}

interface Link {
  from: string;
  to: string;
  kind: TaskDependency;
  lag: number;
  edge?: string;
}

/** Work on the calendar: day numbers, `f` the day after the last one it takes. */
interface Placed {
  n: Work;
  s: number;
  f: number;
  /** Planned on weekdays: its length counts those alone, and it neither starts nor ends on a weekend. */
  weekdays: boolean;
  /** How many days it takes; 0 for a milestone, and for a task that says only when it is due. */
  length: number;
  /** What is left of that: 0 for work under way that doesn't say how far it is. */
  left: number;
  /** Where its own dates put it, when it has some. */
  own?: { s: number; f: number };
  started: boolean;
  guessed: boolean;
}

interface Computed {
  placed: Map<string, Placed>;
  /** In an order where each comes after everything it waits on. */
  order: string[];
  incoming: Map<string, Link[]>;
  outgoing: Map<string, Link[]>;
  done: Map<string, boolean>;
  end: number;
}

type Pace = Pick<Placed, "length" | "left" | "started" | "weekdays">;

/** The day after its last, when it ends on the day before `f` or the first day after that it can. */
const endBy = (to: Pace, f: number) => (to.weekdays ? weekdaysOn(f - 1, 1) : f);
/** The day after its last, when it starts on `s` or the first day after that it can. */
const runFrom = (to: Pace, s: number, days: number) => (!days ? endBy(to, s) : to.weekdays ? weekdaysOn(s, days) : s + days);

/** The day by which `link` lets its later task finish, given where the earlier one is. Null when it says nothing. */
function heldTo(link: Link, from: Pick<Placed, "s" | "f" | "length">, to: Pace): number | null {
  const starts = from.length > 0;
  switch (link.kind) {
    case "finish-start":
      return runFrom(to, from.f + link.lag, to.started ? to.left : to.length);
    case "start-start":
      return !starts || to.started ? null : runFrom(to, from.s + link.lag, to.length);
    case "finish-finish":
      return endBy(to, from.f + link.lag);
    case "start-finish":
      return starts ? endBy(to, from.s + link.lag) : null;
  }
}

/** Every open piece of work put where its dates, its links and today let it be. */
function compute(doc: TaskDocument, today: number): Computed | null {
  const items = doc.nodes.filter(isWorkItem);
  const byId = new Map(items.map((n) => [n.id, n]));
  const done = workDone(doc);
  const gated = gatedWork(doc);

  const incoming = new Map<string, Link[]>();
  const outgoing = new Map<string, Link[]>();
  const waiting = new Map(items.map((n) => [n.id, 0]));
  const seen = new Set<string>();
  for (const e of doc.edges) {
    if (e.source === e.target || !isTaskLink(e) || !byId.has(e.source) || !byId.has(e.target)) continue;
    const kind = dependencyOf(e);
    const key = `${e.source}\u0000${e.target}\u0000${kind}\u0000${e.lag ?? 0}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const link: Link = { from: e.source, to: e.target, kind, lag: e.lag ?? 0, ...(e.id ? { edge: e.id } : {}) };
    incoming.set(e.target, [...(incoming.get(e.target) ?? []), link]);
    outgoing.set(e.source, [...(outgoing.get(e.source) ?? []), link]);
    waiting.set(e.target, waiting.get(e.target)! + 1);
  }

  // Work with no dates of its own is planned as most of the rest is.
  const onWeekdays = (n: Work) => ![startOf(n), n.date].some((d) => d && isWeekend(dateToDay(d)));
  const dated = items.filter((n) => n.date || startOf(n));
  const mostly = dated.filter(onWeekdays).length * 2 > dated.length;
  // How many days a point takes here, from the tasks that say both.
  let days = 0;
  let points = 0;
  for (const n of items) {
    const start = startOf(n);
    if (!start || !n.date || !n.storyPoints) continue;
    const s = dateToDay(start);
    const f = dateToDay(n.date) + 1;
    days += mostly ? weekdaysBetween(s, f) : f - s;
    points += n.storyPoints;
  }
  const lengthOf = (n: Work) => (points > 0 && n.storyPoints ? Math.max(1, Math.round((n.storyPoints * days) / points)) : 1);

  const placed = new Map<string, Placed>();
  const order: string[] = [];
  const queue = items.filter((n) => !waiting.get(n.id)).map((n) => n.id);
  while (queue.length) {
    const id = queue.shift()!;
    order.push(id);
    const n = byId.get(id)!;
    const at = place(n);
    if (at) placed.set(id, at);
    for (const link of outgoing.get(id) ?? []) {
      waiting.set(link.to, waiting.get(link.to)! - 1);
      if (!waiting.get(link.to)) queue.push(link.to);
    }
  }

  function place(n: Work): Placed | undefined {
    const start = startOf(n);
    const s = start ? dateToDay(start) : undefined;
    const f = n.date ? dateToDay(n.date) + 1 : undefined;
    const isTask = n.kind === TASK_KIND;
    const dated = s !== undefined || f !== undefined;
    // Out of the plan: no dates, and nothing says where it goes.
    if (!dated && !incoming.has(n.id) && !outgoing.has(n.id)) return undefined;
    const guessed = isTask && f === undefined;
    const weekdays = dated ? onWeekdays(n) : mostly;
    const length = !isTask ? 0 : s !== undefined && f !== undefined ? (weekdays ? weekdaysBetween(s, f) : f - s) : f !== undefined ? 0 : lengthOf(n);
    const own = f !== undefined ? { s: s ?? f, f } : s !== undefined ? { s, f: weekdays ? weekdaysOn(s, length) : s + length } : undefined;
    if (done.get(n.id)) return own && { n, ...own, weekdays, length, left: 0, own, started: true, guessed: false };
    // A task's check, stage or progress says it is under way: its start is then a fact, whatever it waits on.
    const started = isTask && isStarted(n);
    // Under way and not saying how far: it began before what it waits on was done, so it can only be held to not ending sooner.
    const left = n.progress !== undefined && length ? Math.max(1, Math.ceil((length * (100 - n.progress)) / 100)) : started ? 0 : length;
    const at: Pace = { length, left, started, weekdays };
    let finish = own?.f ?? -Infinity;
    for (const link of incoming.get(n.id) ?? []) {
      const from = placed.get(link.from);
      // Finished work holds nothing back; when it really finished isn't recorded.
      if (!from || done.get(link.from)) continue;
      finish = Math.max(finish, heldTo(link, from, at) ?? -Infinity);
    }
    if (finish === -Infinity) {
      // Nothing dated comes before it. A milestone then has no day to be on.
      if (!isTask || !Number.isFinite(today)) return undefined;
      finish = runFrom(at, today, length);
    }
    // Moved along by what it waits on, it takes as long as it did; held up where it is, longer.
    const moved = own && (started || finish <= own.f) ? own.s : weekdays && length ? weekdaysBack(finish, length) : finish - length;
    if (Number.isFinite(today) && (isTask || gated.has(n.id) || own)) {
      if (finish <= today) finish = endBy(at, today + 1);
      if (started && n.progress !== undefined && moved <= today) finish = Math.max(finish, runFrom(at, today, left));
    }
    return { n, s: length ? moved : finish, f: finish, weekdays, length, left, ...(own ? { own } : {}), started, guessed };
  }

  const open = [...placed].filter(([id]) => !done.get(id)).map(([, p]) => p);
  const last = open.length ? open : [...placed.values()];
  if (!last.length) return null;
  return { placed, order, incoming, outgoing, done, end: Math.max(...last.map((p) => p.f)) };
}

/** The latest day each open piece of work can finish without moving the end. */
function latestFinish({ placed, order, outgoing, done, end }: Computed): Map<string, number> {
  const latest = new Map<string, number>();
  for (const id of [...order].reverse()) {
    const p = placed.get(id);
    if (!p || done.get(id)) continue;
    let by = end;
    for (const link of outgoing.get(id) ?? []) {
      const to = placed.get(link.to);
      const theirs = latest.get(link.to);
      if (!to || theirs === undefined) continue;
      // The last day it can end on that still lets the other end by its own latest.
      const lets = (f: number) => {
        const held = heldTo(link, { s: p.s + f - p.f, f, length: p.length }, to);
        return held === null || held <= theirs;
      };
      if (lets(by)) continue;
      let ok = p.f;
      while (by - ok > 1) {
        const middle = Math.floor((ok + by) / 2);
        if (lets(middle)) ok = middle;
        else by = middle;
      }
      by = ok;
    }
    latest.set(id, Math.max(by, p.f));
  }
  return latest;
}

/**
 * The plan by its dates: when each piece of work is expected to start and
 * finish, how far it can slip, and the chain that decides the end. Null for a
 * plan read by its points instead (`isDatedPlan`), and where nothing has a date.
 */
export function planSchedule(doc: TaskDocument, opts: ScheduleOptions = {}): PlanSchedule | null {
  if (!isDatedPlan(doc)) return null;
  const c = compute(doc, dateToDay(opts.today ?? todayIso()));
  if (!c) return null;
  const { placed, order, incoming, done, end } = c;
  const latest = latestFinish(c);
  const last = (f: number) => dayToDate(f - 1);

  const work = new Map<string, ScheduledWork>();
  for (const [id, p] of placed) {
    const agreed = p.n.baseline?.date;
    // Finished work slipped by what its dates say; when it was ticked isn't recorded.
    work.set(id, {
      id,
      ...(p.length ? { start: dayToDate(p.s) } : {}),
      finish: last(p.f),
      late: p.own && p.n.date ? Math.max(0, p.f - p.own.f) : 0,
      ...(agreed ? { slip: p.f - 1 - dateToDay(agreed) } : {}),
      slack: done.get(id) ? 0 : weekdaysBetween(p.f, latest.get(id)!),
      done: !!done.get(id),
      ...(p.guessed ? { guessed: true as const } : {}),
    });
  }

  // Back from what ends last, each time to what left it no room. On a tie the
  // later one in the plan's own order, so a chain runs on to the milestone it leads to.
  const nodes: string[] = [];
  const edges: string[] = [];
  let cursor: string | undefined;
  for (const id of order) if (placed.has(id) && !done.get(id) && placed.get(id)!.f === end) cursor = id;
  while (cursor) {
    nodes.unshift(cursor);
    const to = placed.get(cursor)!;
    let via: Link | undefined;
    let room = Infinity;
    for (const link of incoming.get(cursor) ?? []) {
      const from = placed.get(link.from);
      const held = from && !done.get(link.from) ? heldTo(link, from, to) : null;
      if (held === null) continue;
      const spare = to.f - held;
      if (weekdaysBetween(from!.f, from!.f + spare) > 0 || (via && spare >= room)) continue;
      room = spare;
      via = link;
    }
    if (via?.edge) edges.unshift(via.edge);
    cursor = via?.from;
  }

  return { work, finish: last(end), path: { nodes, edges }, stuck: taskDeadlocks(doc) };
}

/** What decides when a plan can finish. */
export interface CriticalPath {
  /** The chain, first to last. */
  nodes: string[];
  /** The lines along it. */
  edges: string[];
  /** How long it is: days where it goes by dates, points of work left where it goes by points. */
  weight: number;
  /** What it was worked out from. */
  by: "dates" | "points";
}

/**
 * The critical path: the chain of work that decides when the plan can finish,
 * by its dates where it has them (`isDatedPlan`), else by the points still to
 * do. Null when nothing is left.
 */
export function criticalPath(doc: TaskDocument, opts: ScheduleOptions = {}): CriticalPath | null {
  const schedule = planSchedule(doc, opts);
  if (!schedule) {
    const chain = heaviestChain(doc);
    return chain && { ...chain, by: "points" };
  }
  const first = schedule.work.get(schedule.path.nodes[0] ?? "");
  if (!first) return null;
  const from = first.start ?? first.finish;
  return { ...schedule.path, weight: dateToDay(schedule.finish) - dateToDay(from) + 1, by: "dates" };
}

/** How a plan stands: when it ends, and against what it was to end by. */
export interface PlanStatus {
  /** When it is expected to end, or did. */
  finish: DiagramDate;
  /** What that is measured against: the baseline's end where one is set, else the last date in the plan. */
  target: DiagramDate;
  against: "baseline" | "dates";
  /** Days past it; negative when before. */
  late: number;
  /** Everything is finished. */
  done: boolean;
  /** What decides the end: the first on the critical path to run late, by how many days. Absent when nothing on it does. */
  cause?: { id: string; days: number };
  /** The chain that decides the end. */
  path: string[];
  /** Tasks that wait on each other in a loop, so the plan can't end as it stands. */
  stuck: string[][];
  /** How many open tasks say no due date, and were given a length. */
  guessed: number;
}

/** Whether a baseline is set. */
export function hasBaseline(doc: TaskDocument): boolean {
  return !!doc.settings?.baseline || doc.nodes.some((n) => isWorkItem(n) && !!n.baseline);
}

/** Are we late? Null for a plan without dates to say. */
export function planStatus(doc: TaskDocument, opts: ScheduleOptions = {}): PlanStatus | null {
  const schedule = planSchedule(doc, opts);
  if (!schedule) return null;
  const work = [...schedule.work.values()];
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const latest = (dates: Array<DiagramDate | undefined>) => dates.reduce((a, b) => (b && (!a || b > a) ? b : a), undefined);
  const agreed = doc.settings?.baseline?.finish ?? latest(doc.nodes.filter(isWorkItem).map((n) => n.baseline?.date));
  const planned = latest(work.map((w) => byId.get(w.id)?.date ?? startOf(byId.get(w.id)!))) ?? schedule.finish;
  const target = agreed ?? planned;
  const slipOf = (id: string) => {
    const w = schedule.work.get(id)!;
    return agreed ? (w.slip ?? 0) : w.late;
  };
  const cause = schedule.path.nodes.find((id) => slipOf(id) > 0);
  return {
    finish: schedule.finish,
    target,
    against: agreed ? "baseline" : "dates",
    late: dateToDay(schedule.finish) - dateToDay(target),
    done: work.every((w) => w.done) && !schedule.stuck.length,
    ...(cause ? { cause: { id: cause, days: slipOf(cause) } } : {}),
    path: schedule.path.nodes,
    stuck: schedule.stuck,
    guessed: work.filter((w) => w.guessed && !w.done).length,
  };
}

/** The status in a few words, and in a sentence or two. */
export interface PlanStatusWords {
  /** "8 days late", "On time", "3 days early", "Done". */
  short: string;
  /** "Ends 3 Feb 2027, 8 days after the baseline." and, when it is late, what decides that. */
  line: string;
  tone: "late" | "ok" | "done";
}

/** What `planStatus` found, in words. `nameOf` gives a task its name. */
export function planStatusWords(status: PlanStatus, nameOf: (id: string) => string, format: (date: DiagramDate) => string = (d) => formatDiagramDate(d)): PlanStatusWords {
  const { late, against, target, finish, cause, stuck, path } = status;
  const than = against === "baseline" ? "the baseline" : "planned";
  const when = `${status.done ? "Ended" : "Ends"} ${format(finish)}`;
  const measured = !late
    ? against === "baseline"
      ? ", as the baseline has it"
      : ", as planned"
    : `, ${daysText(late)} ${late > 0 ? (against === "baseline" ? "after" : "later than") : against === "baseline" ? "before" : "earlier than"} ${than}${against === "baseline" ? ` (${format(target)})` : ""}`;
  const why =
    late > 0 && cause
      ? cause.id === path[path.length - 1]
        ? ` ${nameOf(cause.id)} is ${daysText(cause.days)} late.`
        : ` ${nameOf(cause.id)} is ${daysText(cause.days)} late, and ${nameOf(path[path.length - 1]!)} waits on it.`
      : "";
  const loops = stuck.length ? ` ${stuck[0]!.map(nameOf).join(", ")} wait on each other, so they never end.` : "";
  return {
    short: status.done && late <= 0 ? "Done" : late > 0 ? `${daysText(late)} late` : late < 0 ? `${daysText(late)} early` : "On time",
    line: `${when}${measured}.${why}${loops}`,
    tone: late > 0 || stuck.length ? "late" : status.done ? "done" : "ok",
  };
}

/** The status as a picture's key prints it: how it stands, when it ends, and on a second row what makes it late. */
export function planStatusRows(status: PlanStatus, nameOf: (id: string) => string, format: (date: DiagramDate) => string = (d) => formatDiagramDate(d)): { short: string; end: string; why: string; tone: PlanStatusWords["tone"] } {
  const { short, tone } = planStatusWords(status, nameOf, format);
  const { cause, late, stuck } = status;
  return {
    short,
    end: `${status.done ? "ended" : "ends"} ${format(status.finish)}`,
    why: stuck.length ? `${stuck[0]!.map(nameOf).join(", ")} wait on each other` : late > 0 && cause ? `${nameOf(cause.id)}: ${daysText(cause.days)} late` : "",
    tone,
  };
}

/** Days a piece of work's own due date is past the one it was agreed at; undefined without both. */
export function dateSlip(n: { date?: string; baseline?: WorkBaseline }): number | undefined {
  return n.date && n.baseline?.date ? dateToDay(n.date) - dateToDay(n.baseline.date) : undefined;
}

type Dated = Work & { date?: string; startDate?: string; baseline?: WorkBaseline };

/**
 * The plan with its dates as they are now kept as what was agreed: each task's
 * and milestone's, and when the plan ends. Setting it again replaces it.
 */
export function setBaseline<T extends TaskDocument>(doc: T, opts: ScheduleOptions = {}): T {
  let finish: string | undefined;
  const nodes = (doc.nodes as readonly Dated[]).map((n) => {
    const { baseline: _old, ...rest } = n;
    if (!isWorkItem(n) || !(n.date || n.startDate)) return n.baseline ? rest : n;
    const due = n.date ?? n.startDate!;
    if (!finish || due > finish) finish = due;
    return { ...rest, baseline: { ...(n.startDate ? { startDate: n.startDate } : {}), ...(n.date ? { date: n.date } : {}) } };
  });
  if (!finish) return doc;
  return { ...doc, nodes, settings: { ...doc.settings, baseline: { set: opts.today ?? todayIso(), finish } } } as T;
}

/** The plan with no baseline. The same document when it has none. */
export function clearBaseline<T extends TaskDocument>(doc: T): T {
  if (!hasBaseline(doc) && !doc.nodes.some((n) => n.baseline)) return doc;
  const { baseline: _gone, ...settings } = (doc.settings ?? {}) as Record<string, unknown>;
  const { settings: _settings, ...rest } = doc as T & { settings?: unknown };
  return {
    ...rest,
    nodes: (doc.nodes as readonly Dated[]).map((n) => {
      if (!n.baseline) return n;
      const { baseline: _old, ...kept } = n;
      return kept;
    }),
    ...(Object.keys(settings).length ? { settings } : {}),
  } as unknown as T;
}

/**
 * The plan with later work moved along: each task and milestone whose dates
 * fall before what it waits on allows gets the first dates that don't, as long
 * as it was. Work already started, and work with no dates, is left as it is.
 * The same document when nothing is in the way; `moved` names what changed.
 */
export function moveLaterWork<T extends TaskDocument>(doc: T): { doc: T; moved: string[] } {
  const c = compute(doc, -Infinity);
  const moved: string[] = [];
  if (!c) return { doc, moved };
  const nodes = (doc.nodes as readonly Dated[]).map((n) => {
    const p = c.placed.get(n.id);
    if (!p?.own || p.started || c.done.get(n.id) || p.f <= p.own.f) return n;
    moved.push(n.id);
    return {
      ...n,
      ...(n.date ? { date: dayToDate(p.f - 1) } : {}),
      ...(startOf(n) ? { startDate: dayToDate(p.length ? p.s : p.f) } : {}),
    };
  });
  return moved.length ? { doc: { ...doc, nodes } as T, moved } : { doc, moved };
}

/**
 * What the plan makes of one piece of work, in a sentence: when it is expected
 * and what holds it, whether it decides the end, how far it can slip, and how
 * far it is from the baseline. Empty for finished work that kept to its dates.
 */
export function workStatusText(
  schedule: PlanSchedule,
  n: { id: string; date?: string; baseline?: WorkBaseline },
  format: (date: DiagramDate) => string = (d) => formatDiagramDate(d),
): string {
  const w = schedule.work.get(n.id);
  if (!w) return "";
  const slip = dateSlip(n);
  const decides = schedule.path.nodes.includes(n.id);
  return [
    w.done ? "" : w.late ? `Expected ${format(w.finish)}, ${daysText(w.late)} late.` : w.guessed ? `Expected ${format(w.finish)}.` : "",
    w.done ? "" : decides ? "On the critical path." : `Can slip ${w.slack} weekday${w.slack === 1 ? "" : "s"} before the plan ends later.`,
    slip ? `${daysText(slip)} ${slip > 0 ? "after" : "before"} the baseline (${format(n.baseline!.date!)}).` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * A plan's standing for someone reading a file, by id and with plain dates:
 * when it ends and why, and what later work can't keep the dates it has.
 * Undefined for a document that isn't a plan with dates.
 */
export function planLine(doc: TaskDocument, opts: ScheduleOptions = {}): string | undefined {
  const status = planStatus(doc, opts);
  if (!status) return undefined;
  const { short, line } = planStatusWords(status, (id) => id, (date) => date);
  const { moved } = moveLaterWork(doc);
  const some = `${moved.slice(0, 8).join(", ")}${moved.length > 8 ? ` and ${moved.length - 8} more` : ""}`;
  return `${short}. ${line}${moved.length ? ` Can't keep the dates given, after what comes before: ${some}.` : ""}`;
}
