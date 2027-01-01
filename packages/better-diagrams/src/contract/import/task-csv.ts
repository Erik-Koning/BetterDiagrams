/**
 * task-csv.ts — a tracker's CSV export as a task graph.
 *
 * Jira ("Issue key, Summary, Assignee, Status, Custom field (Story Points),
 * Inward issue link (Blocks)…"), Linear ("ID, Title, Status, Assignee,
 * Estimate, Blocked by…") and GitHub ("number, title, state, assignees,
 * labels…") all export issues as a spreadsheet with their own column names.
 * This reads any of them by recognising the columns, not the tracker:
 *
 *   id, title, description, assignees, story points, status, priority, start
 *   and due dates, labels, url, a sprint / epic / parent to group by, and links —
 *   "blocked by" / "depends on" (this waits on those) and "blocks" (those
 *   wait on this), which become prerequisite arrows. From a scheduling tool
 *   too: percent complete, the baseline's dates, and predecessors that say
 *   how they hold it back ("3SS+2 days").
 *
 * A status that reads finished becomes the done check, one that reads under
 * way becomes a stage. Nodes come back unplaced; the caller lays them out.
 * Zero dependencies, like every contract module.
 */
import { MILESTONE_KIND, TASK_DEPENDENCIES, TASK_DEPENDENCY_CODES, TASK_KIND, normalizeProgress, type TaskDependency } from "../tasks";
import { normalizeDate } from "../timeline";
import { validateTemplate, type DiagramTemplate, type TaskPriority, type TaskStage } from "../schema";
import { unguarded } from "../csv";
import { lookup } from "../lookup";

export interface TaskCsvWarning {
  message: string;
  line?: number;
}

export interface TaskCsvImport {
  template: DiagramTemplate;
  warnings: TaskCsvWarning[];
  stats: { tasks: number; links: number; groups: number; skipped: number };
}

/**
 * RFC 4180 reading — quoted fields, doubled quotes, line breaks in quotes —
 * separated by commas, tabs, or the semicolons a spreadsheet writes where the
 * comma is the decimal point. A cell written with an apostrophe to keep it from
 * being a formula (see csv.ts) comes back without it.
 */
export function parseCsv(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, "");
  const firstLine = body.slice(0, body.search(/\r?\n/) >= 0 ? body.search(/\r?\n/) : body.length).replace(/"[^"]*"/g, "");
  const many = (sep: string) => firstLine.split(sep).length - 1;
  const sep = [",", "\t", ";"].reduce((best, next) => (many(next) > many(best) ? next : best));
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (quoted) {
      if (c === '"') {
        if (body[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === sep) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && body[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((cell) => cell !== "")) rows.push(row);
  return rows.map((cells) => cells.map(unguarded));
}

const norm = (h: string) => h.trim().toLowerCase().replace(/\s+/g, " ");
const COLUMNS: Record<string, RegExp> = {
  id: /^(issue key|key|id|issue id|identifier|number|#|ticket|issue)$/,
  title: /^(summary|title|name|task|task name|issue title)$/,
  description: /^(description|body|details|notes)$/,
  assignees: /^(assignee|assignees|owner|owners|assigned to|resource names?)$/,
  points: /^(story points?|story point estimate|custom field \(story points?\)|custom field \(story point estimate\)|estimate|points|sp)$/,
  status: /^(status|state|status category)$/,
  priority: /^(priority)$/,
  due: /^(due date|due|due on|target date|deadline|finish|finish date|end|end date)$/,
  progress: /^(% ?complete|percent complete|% ?done|progress|completion|percent)$/,
  baselineStart: /^baseline start( date)?$/,
  baselineDue: /^baseline (finish|due|end)( date)?$/,
  duration: /^duration$/,
  start: /^(start date|start|start on|starts|begin date|planned start|custom field \(start date\))$/,
  labels: /^(labels?|tags?)$/,
  url: /^(url|link|html url|issue url)$/,
  group: /^(sprint|cycle|epic|epic link|epic name|parent|parent summary|milestone|phase|project milestone|custom field \(epic link\)|custom field \(epic name\))$/,
  blockedBy: /^(blocked by|depends on|dependencies|inward issue link \(blocks\)|predecessors?)$/,
  blocks: /^(blocks|blocking|outward issue link \(blocks\)|successors?)$/,
};

/** Which known role each header plays; Jira repeats columns, so a role may own several. */
function mapHeader(header: string[]): Map<string, number[]> {
  const roles = new Map<string, number[]>();
  header.forEach((h, i) => {
    const key = norm(h);
    for (const [role, pattern] of Object.entries(COLUMNS)) {
      if (!pattern.test(key)) continue;
      if (!roles.has(role)) roles.set(role, []);
      roles.get(role)!.push(i);
      break;
    }
  });
  return roles;
}

/** Whether text reads as a tracker export: a header with a title column and one other known role. */
export function looksLikeTaskCsv(text: string): boolean {
  const trimmed = text.trimStart();
  if (!trimmed || trimmed.startsWith("{") || trimmed.startsWith("[")) return false;
  const rows = parseCsv(trimmed.slice(0, 20_000));
  if (rows.length < 2 || rows[0]!.length < 2) return false;
  const roles = mapHeader(rows[0]!);
  return roles.has("title") && ["id", "status", "assignees", "points", "blockedBy", "blocks", "priority"].some((r) => roles.has(r));
}

/** Whether a table's headings are of work at all: what only a task has, or a column of tasks by that name. */
export function hasTaskColumns(text: string): boolean {
  const header = parseCsv(text.trimStart().slice(0, 20_000))[0] ?? [];
  const roles = mapHeader(header);
  return header.some((h) => /^(task|task name|summary|issue title|title)$/.test(norm(h))) || ["status", "assignees", "points", "blockedBy", "blocks", "priority", "due", "progress", "duration", "start"].some((r) => roles.has(r));
}

/** Statuses of work nobody has begun, as trackers name them. */
const NOT_BEGUN = /^(?:-|n\/?a|none|no status|(?:not|never|un)[ -]?(?:yet )?(?:started|begun|done|complete|completed)|to[ -]?do|open(?:ed)?|re-?opened|new|created|submitted|backlog|icebox|inbox|triage|needs triage|pending|planned|planning|scheduled|upcoming|queued|next(?: up)?|later|future|draft|idea|proposed|accepted|ready|(?:selected|ready|approved) for (?:development|dev|work)|ready to start|incomplete|unassigned)$/;
/** Work that was dropped: finished with, though nobody did it. */
const DROPPED = /\b(?:cancel+ed|won'?t (?:do|fix)|duplicate|abandoned|rejected|obsolete)\b/;

/** What a status says of the work; `known: false` for one that is in nobody's list. */
const STAGE_OF = (status: string): { done?: true; stage?: TaskStage; known?: false } => {
  const s = status.trim().toLowerCase().replace(/’/g, "'").replace(/\s+/g, " ");
  if (!s || NOT_BEGUN.test(s)) return {};
  if (DROPPED.test(s)) return { done: true };
  if (/\b(done|closed|complete|completed|resolved|finished|shipped|merged|released)\b/.test(s)) return { done: true };
  if (/\b(review|in qa|qa|testing|verify|verification|approval)\b/.test(s)) return { stage: "in-review" };
  if (/\b(progress|doing|started|active|development|developing|working|wip)\b/.test(s)) return { stage: "in-progress" };
  return { known: false };
};

const PRIORITY_OF = (raw: string): TaskPriority | undefined => {
  const s = raw.trim().toLowerCase();
  if (!s || /^(no priority|none|-)$/.test(s)) return undefined;
  if (/(highest|urgent|critical|blocker|^p0$|^0$|^1 ?- ?urgent)/.test(s)) return "p0";
  if (/(^high$|major|^p1$|^1$|^2 ?- ?high)/.test(s)) return "p1";
  if (/(medium|normal|^p2$|^2$|^3 ?- ?medium)/.test(s)) return "p2";
  if (/(low|lowest|minor|trivial|^p3$|^p4$|^3$|^4$|^4 ?- ?low)/.test(s)) return "p3";
  return undefined;
};

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** Which of the first two numbers of "2/15/27" is the day. */
type SlashOrder = "day-first" | "month-first";
const SLASHED = /^(?:[A-Za-z]{2,9},? )?(\d{1,2})[/.](\d{1,2})[/.](\d{4}|\d{2})(?: |$)/;

/**
 * How a file writes "2/3/27", told by its other dates: one that can only be
 * read one way says how all of them are. Undefined where none does, since a
 * guess would put work on a date nobody wrote.
 */
function slashOrder(dates: Iterable<string>): SlashOrder | undefined {
  for (const raw of dates) {
    const m = SLASHED.exec(raw.trim());
    if (m && Number(m[1]) > 12) return "day-first";
    if (m && Number(m[2]) > 12) return "month-first";
  }
  return undefined;
}

/** A tracker's date: ISO, Jira's "15/Jun/26 12:00 AM", "Jun 15, 2026", or "Mon 6/15/26" where the file says which number is the day. */
function dateOf(raw: string, order?: SlashOrder): string | undefined {
  const s = raw.trim();
  if (!s) return undefined;
  const slashed = order && SLASHED.exec(s);
  if (slashed) {
    const year = slashed[3]!.length === 2 ? 2000 + Number(slashed[3]) : Number(slashed[3]);
    const [month, day] = order === "day-first" ? [slashed[2], slashed[1]] : [slashed[1], slashed[2]];
    return normalizeDate(`${year}-${month}-${day}`);
  }
  const jira = /^(\d{1,2})\/([A-Za-z]{3})\/(\d{2,4})/.exec(s);
  if (jira) {
    const month = lookup(MONTHS, jira[2]!.toLowerCase());
    const year = jira[3]!.length === 2 ? 2000 + Number(jira[3]) : Number(jira[3]);
    if (month) return normalizeDate(`${year}-${month}-${jira[1]}`);
  }
  const worded = /^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})/.exec(s);
  if (worded) {
    const month = lookup(MONTHS, worded[1]!.toLowerCase());
    if (month) return normalizeDate(`${worded[3]}-${month}-${worded[2]}`);
  }
  return normalizeDate(s);
}

const listOf = (raw: string) =>
  raw
    .split(/[;,|\n]/)
    .map((v) => v.trim())
    .filter(Boolean);

/** "3FS+2 days", "design SS-1w": the task, how it waits, and for how many days. */
const PREDECESSOR = /^(.*?)\s*(FS|SS|FF|SF)?\s*(?:([+-])\s*(\d+(?:\.\d+)?)\s*e?(d|days?|w|wks?|weeks?)?)?$/;
const DEPENDENCY_OF: Readonly<Record<string, TaskDependency>> = Object.fromEntries(TASK_DEPENDENCIES.map((kind) => [TASK_DEPENDENCY_CODES[kind], kind]));

interface Held {
  ref: string;
  dependency?: TaskDependency;
  lag?: number;
}

/** What a row's predecessor says, once its name alone is known not to be a task's. */
function heldBy(text: string): Held {
  const m = PREDECESSOR.exec(text);
  if (!m?.[1] || (!m[2] && !m[4])) return { ref: text };
  const days = m[4] ? Math.round(Number(m[4]) * (m[5]?.startsWith("w") ? 7 : 1)) * (m[3] === "-" ? -1 : 1) : 0;
  const kind = m[2] && DEPENDENCY_OF[m[2]];
  return { ref: m[1], ...(kind && kind !== "finish-start" ? { dependency: kind } : {}), ...(days ? { lag: days } : {}) };
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "item";

export interface TaskCsvOptions {
  /** The diagram's title; "Imported tasks" by default. */
  title?: string;
}

/** Read a tracker's CSV export as a task graph, unplaced. */
export function importTaskCsv(text: string, opts: TaskCsvOptions = {}): TaskCsvImport {
  const rows = parseCsv(text);
  /** Statuses nobody could place, and work that was dropped: said once each. */
  const unknown = new Set<string>();
  const dropped: string[] = [];
  const warnings: TaskCsvWarning[] = [];
  const header = rows[0] ?? [];
  const roles = mapHeader(header);
  const cells = (row: string[], role: string) => (roles.get(role) ?? []).map((i) => (row[i] ?? "").trim()).filter(Boolean);
  const first = (row: string[], role: string) => cells(row, role)[0] ?? "";

  if (!roles.has("title")) {
    warnings.push({ message: "No title or summary column — nothing to import" });
    return { template: validateTemplate({ version: 1, nodes: [], edges: [] }), warnings, stats: { tasks: 0, links: 0, groups: 0, skipped: rows.length - 1 } };
  }

  const nodes: Array<Record<string, unknown>> = [];
  const groups = new Map<string, string>();
  const used = new Set<string>();
  const idOfKey = new Map<string, string>();
  const pending: Array<{ id: string; blockedBy: string[]; blocks: string[]; line: number }> = [];
  let skipped = 0;
  const DATES = ["start", "due", "baselineStart", "baselineDue"];
  const order = slashOrder(rows.slice(1).flatMap((row) => DATES.flatMap((role) => cells(row, role))));
  /** A row's date in one of its columns, and a warning when it can't be read. */
  const readDate = (row: string[], role: string, what: string, line: number) => {
    const raw = first(row, role);
    const date = dateOf(raw, order);
    if (raw && !date && !/^(na|n\/a|-|none)$/i.test(raw)) warnings.push({ message: `Couldn't read the ${what} "${raw}"`, line });
    return date;
  };
  // A scheduling tool's "Milestone" column says yes or no; a tracker's names one, and groups by it.
  const flagAt = header.findIndex((h, i) => {
    const said = norm(h) === "milestone" ? rows.slice(1).map((row) => (row[i] ?? "").trim()).filter(Boolean) : [];
    return said.length > 0 && said.every((v) => /^(yes|no|true|false)$/i.test(v));
  });
  if (flagAt >= 0) roles.set("group", (roles.get("group") ?? []).filter((i) => i !== flagAt));
  const read = new Set([...[...roles.values()].flat(), flagAt]);
  const left = [...new Set(header.filter((h, i) => h.trim() && !read.has(i) && rows.slice(1).some((row) => row[i]?.trim())).map((h) => h.trim()))];
  if (left.length) warnings.push({ message: `${left.length === 1 ? "A column" : `${left.length} columns`} a task has no place for: ${left.slice(0, 8).join(", ")}${left.length > 8 ? ", …" : ""}` });

  rows.slice(1).forEach((row, i) => {
    const line = i + 2;
    const title = first(row, "title");
    if (!title) {
      skipped += 1;
      warnings.push({ message: "Row has no title — skipped", line });
      return;
    }
    const key = first(row, "id");
    let id = slug(key || title);
    for (let n = 2; used.has(id); n++) id = `${slug(key || title)}-${n}`;
    used.add(id);
    if (key) idOfKey.set(key.toLowerCase(), id);
    idOfKey.set(title.toLowerCase(), idOfKey.get(title.toLowerCase()) ?? id);

    const groupName = first(row, "group");
    let parentId: string | null = null;
    if (groupName) {
      if (!groups.has(groupName)) {
        let gid = `group-${slug(groupName)}`;
        for (let n = 2; used.has(gid); n++) gid = `group-${slug(groupName)}-${n}`;
        used.add(gid);
        groups.set(groupName, gid);
        nodes.push({ id: gid, label: groupName, kind: "group", x: 0, y: 0 });
      }
      parentId = groups.get(groupName)!;
    }

    const pointsRaw = first(row, "points");
    const points = pointsRaw ? Number(pointsRaw) : NaN;
    const status = first(row, "status");
    const due = readDate(row, "due", "due date", line);
    const start = readDate(row, "start", "start date", line);
    const agreedStart = readDate(row, "baselineStart", "baseline start", line);
    const agreedDue = readDate(row, "baselineDue", "baseline finish", line);
    const progress = normalizeProgress(first(row, "progress").replace(/\s*%$/, "") || undefined);
    const milestone = (flagAt >= 0 && /^(yes|true)$/i.test((row[flagAt] ?? "").trim())) || /^0(\.0+)?\s*(d|days?|hrs?|h)?\??$/i.test(first(row, "duration"));
    // Finished by its status, or by there being nothing left of it.
    const { known = true, ...state } = STAGE_OF(status);
    if (!known) unknown.add(status.trim());
    if (DROPPED.test(status.toLowerCase().replace(/’/g, "'"))) dropped.push(title);
    const done = !milestone && (state.done || progress === 100);
    nodes.push({
      id,
      label: title,
      kind: milestone ? MILESTONE_KIND : TASK_KIND,
      x: 0,
      y: 0,
      parentId,
      ...(first(row, "description") ? { description: first(row, "description") } : {}),
      ...(cells(row, "assignees").length ? { assignees: cells(row, "assignees").flatMap(listOf) } : {}),
      ...(Number.isFinite(points) && points >= 0 ? { storyPoints: points } : {}),
      ...(done ? { done: true } : milestone ? {} : state),
      ...(!milestone && !done && progress ? { progress } : {}),
      ...(PRIORITY_OF(first(row, "priority")) ? { priority: PRIORITY_OF(first(row, "priority")) } : {}),
      ...(due ? { date: due } : {}),
      ...(start && !milestone ? { startDate: start } : {}),
      ...(agreedDue || agreedStart ? { baseline: { ...(agreedStart ? { startDate: agreedStart } : {}), ...(agreedDue ? { date: agreedDue } : {}) } } : {}),
      ...(cells(row, "labels").length ? { tags: cells(row, "labels").flatMap(listOf) } : {}),
      ...(first(row, "url") ? { url: first(row, "url") } : {}),
    });
    pending.push({ id, blockedBy: cells(row, "blockedBy").flatMap(listOf), blocks: cells(row, "blocks").flatMap(listOf), line });
  });

  // Links last, once every key is known: "blocked by X" is X → this, "blocks Y" is this → Y.
  const edges: Array<Record<string, unknown>> = [];
  const seen = new Map<string, Record<string, unknown>>();
  const link = (source: string, target: string, how: Omit<Held, "ref"> = {}) => {
    const pair = `${source}\u0000${target}`;
    if (source === target) return;
    // Named twice, in a column of open blockers and one of predecessors: one line, with all that either says.
    const edge = seen.get(pair) ?? { id: `${source}--${target}`, source, target };
    if (!seen.has(pair)) edges.push(edge);
    seen.set(pair, Object.assign(edge, how));
  };
  for (const p of pending) {
    for (const ref of p.blockedBy) {
      const { ref: name, ...how } = idOfKey.has(ref.toLowerCase()) ? { ref } : heldBy(ref);
      const from = idOfKey.get(name.toLowerCase());
      if (from) link(from, p.id, how);
      else warnings.push({ message: `"${ref}" isn't in this export — that link was left out`, line: p.line });
    }
    for (const ref of p.blocks) {
      const to = idOfKey.get(ref.toLowerCase());
      if (to) link(p.id, to);
      else warnings.push({ message: `"${ref}" isn't in this export — that link was left out`, line: p.line });
    }
  }

  // The baseline as a whole ends when the last of its dates is; when it was set, the file doesn't say.
  const agreed = nodes.flatMap((n) => Object.values((n.baseline ?? {}) as Record<string, string>)).sort();
  const template = validateTemplate({
    version: 1,
    meta: { title: opts.title ?? "Imported tasks" },
    nodes,
    edges,
    ...(agreed.length ? { settings: { baseline: { set: agreed[0], finish: agreed[agreed.length - 1] } } } : {}),
  });
  const some = (words: readonly string[]) => `${words.slice(0, 8).join(", ")}${words.length > 8 ? ", …" : ""}`;
  if (unknown.size) warnings.push({ message: `${unknown.size === 1 ? "A status" : `${unknown.size} statuses`} not known here, and read as not begun: ${some([...unknown])}` });
  if (dropped.length) warnings.push({ message: `${dropped.length === 1 ? "A task that was dropped counts" : `${dropped.length} tasks that were dropped count`} as done: ${some(dropped)}` });
  return {
    template,
    warnings,
    stats: { tasks: template.nodes.filter((n) => n.kind === TASK_KIND || n.kind === MILESTONE_KIND).length, links: template.edges.length, groups: groups.size, skipped },
  };
}
