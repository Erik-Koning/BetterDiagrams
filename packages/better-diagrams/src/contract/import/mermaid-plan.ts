/**
 * import/mermaid-plan.ts — a Mermaid `gantt`, read as a plan.
 *
 * There, a task has a start and an end to the minute, and an end is the moment
 * it stops: "to the 8th" is done by the end of the 7th, unless the chart says
 * `inclusiveEndDates`. Here a task has a first day and a last one. A chart that
 * is by the hour has no days to give, so its tasks come without dates and with
 * what each waits for.
 */
import { planSchedule } from "../schedule";
import { MILESTONE_KIND, TASK_DEPENDENCIES, TASK_KIND, type TaskDependency } from "../tasks";
import { Ids, counted, slug, type ImportedDiagram } from "./imported";
import { madeOf, mermaidWords, readComments, type MermaidText } from "./mermaid-text";

const DAY = 86_400_000;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** What each part of a date's pattern matches, and is. */
const TOKENS: Readonly<Record<string, readonly [string, string]>> = {
  YYYY: ["(\\d{4})", "y"], YY: ["(\\d{2})", "yy"], MMMM: ["([A-Za-z]+)", "name"], MMM: ["([A-Za-z]+)", "name"], MM: ["(\\d{1,2})", "m"], M: ["(\\d{1,2})", "m"],
  DD: ["(\\d{1,2})", "d"], Do: ["(\\d{1,2})(?:st|nd|rd|th)", "d"], D: ["(\\d{1,2})", "d"], HH: ["(\\d{1,2})", "h"], H: ["(\\d{1,2})", "h"], hh: ["(\\d{1,2})", "h"], h: ["(\\d{1,2})", "h"],
  mm: ["(\\d{1,2})", "min"], ss: ["(\\d{1,2})", "s"], SSS: ["\\d{1,3}", ""], A: ["([AP]M)", "half"], a: ["([ap]m)", "half"], ZZ: ["[+-]\\d{4}", ""], Z: ["[+-]\\d{2}:\\d{2}|Z", ""], X: ["(\\d+(?:\\.\\d+)?)", "unix"], x: ["(\\d+)", "ms"],
};
const PATTERN = /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|Do|D|HH|H|hh|h|mm|ss|SSS|A|a|ZZ|Z|X|x/g;

const [FIRST, LAST] = [Date.UTC(1000, 0, 1), Date.UTC(9999, 11, 31)];
/** A moment, if it is on a day that can be written. */
const onCalendar = (time: number): number | undefined => (time >= FIRST && time <= LAST ? time : undefined);

/** A reader of dates written one way, as `dateFormat` says it: milliseconds, or undefined. */
export function dateReader(format: string): (text: string) => number | undefined {
  const parts: string[] = [];
  let source = "";
  let at = 0;
  const said = new Set<string>();
  let twice = false;
  for (const m of format.matchAll(PATTERN)) {
    source += format.slice(at, m.index).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    at = m.index + m[0].length;
    if (m[1] !== undefined) source += m[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    else {
      const [re, part] = TOKENS[m[0]]!;
      twice ||= said.has(part || m[0]);
      said.add(part || m[0]);
      source += re.startsWith("(") || !part ? (part ? re : `(?:${re})`) : re;
      if (part) parts.push(part);
    }
  }
  // One that says a part twice says no date, and there is no end to the ways to read it.
  const whole = twice ? /$^/ : new RegExp(`^${source}${format.slice(at).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
  return (text) => {
    const m = whole.exec(text.trim());
    if (!m) {
      // Mermaid falls back on what a browser reads a date from: here, only a whole one.
      const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2}))?/.exec(text.trim());
      return iso ? Date.UTC(+iso[1]!, +iso[2]! - 1, +iso[3]!, +(iso[4] ?? 0), +(iso[5] ?? 0)) : undefined;
    }
    const got: Record<string, string> = {};
    parts.forEach((part, i) => (got[part] = m[i + 1]!));
    if (got.unix) return onCalendar(Number(got.unix) * 1000);
    if (got.ms) return onCalendar(Number(got.ms));
    const month = got.name ? MONTHS.indexOf(got.name.slice(0, 3).toLowerCase()) : got.m ? Number(got.m) - 1 : 0;
    const year = got.y ? Number(got.y) : got.yy ? 2000 + Number(got.yy) : 1970;
    if (month < 0 || month > 11) return undefined;
    const half = got.half?.toLowerCase();
    const hour = (Number(got.h ?? 0) % (half ? 12 : 24)) + (half === "pm" ? 12 : 0);
    const time = Date.UTC(year, month, Number(got.d ?? 1), hour, Number(got.min ?? 0), Number(got.s ?? 0));
    return Number.isFinite(time) ? time : undefined;
  };
}

const LENGTH = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d|w|M|y)$/;
/** `from` and so long after it. */
function after(from: number, length: string): number | undefined {
  const m = LENGTH.exec(length);
  if (!m) return undefined;
  const n = Number(m[1]);
  if (m[2] === "M" || m[2] === "y") {
    const date = new Date(from);
    date.setUTCMonth(date.getUTCMonth() + Math.round(n * (m[2] === "y" ? 12 : 1)));
    return onCalendar(date.getTime());
  }
  return onCalendar(from + n * { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: DAY, w: 7 * DAY }[m[2] as "ms"]);
}

const iso = (time: number) => new Date(Math.floor(time / DAY) * DAY).toISOString().slice(0, 10);

interface Bar {
  id: string;
  label: string;
  tags: Set<string>;
  waits: string[];
  section: string | null;
  start?: number;
  end?: number;
  /** "after a", "until b", said of an id that may come later. */
  until?: string[];
  length?: string;
  explicit: boolean;
  url?: string;
  line: number;
}

/** Read an opened `gantt`. */
export function readGantt(text: MermaidText): ImportedDiagram {
  const { notes } = text;
  let title = text.title;
  let read = dateReader("YYYY-MM-DD");
  let format = "YYYY-MM-DD";
  let inclusive = false;
  let weekend = [6, 0];
  const excluded = new Set<string>();
  const included = new Set<string>();
  const sections: Array<{ id: string; label: string }> = [];
  const ids = new Ids();
  const bars: Bar[] = [];
  let section: string | null = null;

  for (const { text: row, line } of text.rows) {
    const word = /^(\w+)/.exec(row)?.[1]?.toLowerCase() ?? "";
    const rest = row.slice(word.length).trim();
    if (word === "title") title = mermaidWords(rest);
    else if (word === "dateformat") [format, read] = [rest, dateReader(rest)];
    else if (word === "inclusiveenddates") inclusive = true;
    else if (word === "weekend") weekend = rest.toLowerCase() === "friday" ? [5, 6] : [6, 0];
    else if (word === "excludes" || word === "includes") for (const said of rest.toLowerCase().split(/[\s,]+/).filter(Boolean)) (word === "excludes" ? excluded : included).add(said);
    else if (/^(?:axisformat|tickinterval|todaymarker|topaxis|weekday)$/.test(word)) continue;
    else if (word === "section") {
      const label = mermaidWords(rest);
      const had = sections.find((s) => s.label === label);
      section = had?.id ?? ids.take(`section-${slug(label)}`);
      if (!had) sections.push({ id: section, label });
    } else if (word === "click") {
      const m = /^click\s+(\S+)\s+(?:call\s+\S+\s+)?href\s+"([^"]*)"/.exec(row);
      const named = m ? m[1]!.split(",").flatMap((id) => bars.filter((b) => b.id === id)) : [];
      if (m) for (const bar of named) bar.url = m[2]!;
      else notes.add("What a click calls in a web page isn't brought in", line);
    } else {
      const at = row.indexOf(":");
      if (at < 1) {
        notes.add(`Couldn't read "${row.slice(0, 60)}"`, line);
        continue;
      }
      const label = mermaidWords(row.slice(0, at));
      const items = row.slice(at + 1).split(",").map((s) => s.trim()).filter(Boolean);
      const tags = new Set<string>();
      while (items.length && /^(?:active|done|crit|milestone|vert)$/.test(items[0]!)) tags.add(items.shift()!);
      const [id, from, to] = items.length >= 3 ? items : items.length === 2 ? [undefined, items[0], items[1]] : [undefined, undefined, items[0]];
      const bar: Bar = { id: ids.take(id ?? slug(label)), label, tags, waits: [], section, explicit: false, line };
      const waits = /^after\s+(.+)$/.exec(from ?? "");
      if (waits) {
        bar.waits = waits[1]!.split(/\s+/);
        const missing = bar.waits.filter((w) => !bars.some((b) => b.id === w));
        for (const w of missing) notes.add(`"${label}" waits for "${w}", which isn't in the chart above it`, line);
        bar.waits = bar.waits.filter((w) => !missing.includes(w));
        const ends = bar.waits.map((w) => bars.find((b) => b.id === w)!.end).filter((e): e is number => e !== undefined);
        if (ends.length) bar.start = Math.max(...ends);
      } else if (from !== undefined) {
        const start = read(from);
        if (start === undefined) notes.add(`Couldn't read the start "${from}"`, line);
        else bar.start = start;
      } else {
        const before = bars[bars.length - 1];
        if (before?.end !== undefined) bar.start = before.end;
      }
      const until = /^until\s+(.+)$/.exec(to ?? "");
      if (until) bar.until = until[1]!.split(/\s+/);
      else if (to !== undefined) {
        const end = LENGTH.test(to) ? undefined : read(to);
        if (end !== undefined) Object.assign(bar, { end: inclusive ? end + DAY : end, explicit: true });
        else if (LENGTH.test(to)) bar.length = to;
        else notes.add(`Couldn't read the end "${to}"`, line);
      }
      if (bar.length && bar.start !== undefined) {
        // A length is of days that are worked: each that isn't makes it a day longer.
        let end = after(bar.start, bar.length);
        if (end === undefined) notes.add(`"${label}" lasts longer than there are dates for`, line);
        if (end !== undefined && excluded.size) {
          let left = 4000;
          for (let day = Math.floor(bar.start / DAY) * DAY; day < end && left-- > 0; day += DAY) if (isOff(day)) end += DAY;
        }
        if (end !== undefined) bar.end = end;
      }
      bars.push(bar);
    }
  }
  function isOff(day: number): boolean {
    const [name, at] = [WEEKDAYS[new Date(day).getUTCDay()]!, iso(day)];
    if (included.has(at)) return false;
    return excluded.has(name) || excluded.has(at) || (excluded.has("weekends") && weekend.includes(new Date(day).getUTCDay()));
  }
  // A bar that ends when others start may be over them.
  for (const bar of bars) {
    const starts = (bar.until ?? []).flatMap((id) => bars.filter((b) => b.id === id && b.start !== undefined).map((b) => b.start!));
    if (starts.length) bar.end = Math.min(...starts);
    else if (bar.until) notes.add(`"${bar.label}" lasts until "${bar.until.join(" ")}", which isn't in the chart`, bar.line);
  }

  const byClock = !/[YDXx]/.test(format);
  if (byClock && bars.length) notes.add("This chart is by the hour, and a plan here is by the day: its tasks have no dates, only what each waits for");
  const byName = new Map<string, string>();
  for (const bar of [...bars].reverse()) byName.set(bar.label, bar.id);
  const own = readComments(text, byName);
  const nodes = [
    ...sections.map((s) => ({ id: s.id, label: s.label, kind: "group", parentId: null })),
    ...bars.map((bar) => {
      const { start, end } = bar;
      const milestone = bar.tags.has("milestone") || bar.tags.has("vert");
      const done = bar.tags.has("done");
      const undated = byClock || own.said.some((c) => c.id === bar.id && c.words === "no date");
      const last = end === undefined || start === undefined ? undefined : Math.max(start, end - 1);
      // Mermaid stands a milestone in the middle of the time it is given.
      const day = milestone && start !== undefined ? iso(end === undefined || inclusive ? start : (start + end) / 2) : undefined;
      const dates = undated ? {} : milestone ? (day ? { date: day } : {}) : { ...(start === undefined ? {} : { startDate: iso(start) }), ...(last === undefined ? {} : { date: iso(last) }) };
      return {
        id: bar.id,
        label: bar.label,
        kind: milestone ? MILESTONE_KIND : TASK_KIND,
        parentId: bar.section,
        ...dates,
        ...(milestone ? {} : done ? { done: true } : bar.tags.has("active") ? { stage: "in-progress" } : {}),
        ...(bar.url ? { url: bar.url } : {}),
      };
    }),
  ];
  const seen = new Set<string>();
  const edges = [
    ...bars.flatMap((bar) => bar.waits.map((source) => ({ source, target: bar.id, how: {} }))),
    ...own.joined.map(({ source, target, label }) => ({ source, target, how: timing(label) })),
  ].flatMap(({ source, target, how }) => {
    const id = `${source}--${target}`;
    if (seen.has(id) || source === target) return [];
    seen.add(id);
    return [{ id, source, target, ...how }];
  });
  const make = (extra: ReadonlySet<string>) =>
    madeOf({ ...text, ...(title ? { title } : {}) }, {
      nodes: nodes.map((n) => ({ ...n, ...(extra.has(n.id) ? { priority: "p0" } : {}) })),
      edges: edges.map((e) => ({ ...e })),
      ...(bars.length && !byClock ? { settings: { arrange: "roadmap" } } : {}),
    });
  let doc = make(new Set());
  // What decides when the plan ends is worked out here: only what else was marked critical has to be kept.
  const marked = bars.filter((b) => b.tags.has("crit") && !b.tags.has("done")).map((b) => b.id);
  if (marked.length) {
    const path = new Set(planSchedule(doc)?.path.nodes);
    const others = new Set(marked.filter((id) => !path.has(id)));
    if (others.size) doc = make(others);
  }
  const milestones = bars.filter((b) => b.tags.has("milestone") || b.tags.has("vert")).length;
  return { kind: "architecture", doc, what: "Mermaid Gantt chart", said: counted(["task", bars.length - milestones], ["milestone", milestones], ["section", sections.length], ["dependency", edges.length, "dependencies"]), notes: notes.list };
}

/** "start to start, +2 days" as this package writes it on a line. */
function timing(label: string): { dependency?: TaskDependency; lag?: number } {
  const kind = TASK_DEPENDENCIES.find((d) => label.startsWith(d.replace("-", " to ")));
  const lag = /([+−-])(\d+) days?\b/.exec(label);
  return { ...(kind ? { dependency: kind } : {}), ...(lag ? { lag: Number(lag[2]) * (lag[1] === "+" ? 1 : -1) } : {}) };
}
