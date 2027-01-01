/**
 * task-report.ts — a plan as a status report and as a spreadsheet.
 *
 * The Markdown report answers what a lead is asked every week: how far
 * along is it, are we late and why, what's stuck, what can someone pick up,
 * who is holding what. The CSV is every task, one row each, for a spreadsheet or
 * another tracker, and reads back in as the same plan (import/task-csv.ts).
 * Both read the same queries the editor draws from (tasks.ts, schedule.ts),
 * so the report and the canvas never disagree.
 */
import { gatedWork } from "./gates";
import type { DiagramTemplate } from "./schema";
import { csvText } from "./csv";
import { dateSlip, planSchedule, planStatus, planStatusWords } from "./schedule";
import {
  MILESTONE_KIND,
  TASK_DEPENDENCY_CODES,
  TASK_KIND,
  blockedTasks,
  daysText,
  dependencyOf,
  isStarted,
  isTaskLink,
  overdueWork,
  planProgress,
  readyTasks,
  rollupFraction,
  rollupLabel,
  taskRollups,
  taskWorkload,
  todayIso,
  workDone,
} from "./tasks";

import { taskStateLabel, taskStatePill } from "./task-states";

const STAGE_TEXT: Record<string, string> = { "in-progress": "In progress", "in-review": "In review" };

/**
 * A task's status in words: Done, In progress, In review, or To do — or,
 * where the task or the document (`shared`) names states of its own, the
 * state it is in by that name, first and last included.
 */
function statusOf(
  n: { id: string; done?: boolean; stage?: string; states?: readonly string[] },
  shared?: readonly string[],
): string {
  const own = taskStatePill(n, shared);
  if (own) return own.label;
  return n.done ? "Done" : (STAGE_TEXT[n.stage ?? ""] ?? (n.stage ? taskStateLabel(n.stage) : "To do"));
}

/** The nearest container above a node, by label — its phase or sprint. */
function phaseOf(t: DiagramTemplate, id: string): string {
  const byId = new Map(t.nodes.map((n) => [n.id, n]));
  const parent = byId.get(byId.get(id)?.parentId ?? "");
  return parent?.label ?? "";
}

/** The columns that say how the plan stands, after the ones that were always there. */
const PLAN_COLUMNS = ["% complete", "baseline start", "baseline finish", "slip (days)", "expected finish", "slack (weekdays)", "critical", "predecessors", "milestone"];

export interface TaskReportOptions {
  /** The report's heading; the document title by default. */
  title?: string;
  /** Today as `YYYY-MM-DD` — what "overdue" is measured against. */
  today?: string;
}

/** The plan as a Markdown status report. */
export function taskReportMarkdown(t: DiagramTemplate, opts: TaskReportOptions = {}): string {
  const today = opts.today ?? todayIso();
  const tasks = t.nodes.filter((n) => n.kind === TASK_KIND);
  const label = new Map(t.nodes.map((n) => [n.id, n.label]));
  const blocked = blockedTasks(t);
  const gated = gatedWork(t);
  const ready = readyTasks(t);
  const late = overdueWork(t, today);
  const plan = planProgress(t);
  const md = (s: string) => s.replace(/([\\`*_[\]|])/g, "\\$1");
  const item = (n: (typeof tasks)[number]) => {
    const bits = [
      n.priority ? n.priority.toUpperCase() : "",
      n.storyPoints !== undefined ? `${n.storyPoints} pts` : "",
      n.assignees?.length ? n.assignees.map(md).join(", ") : "unassigned",
      n.date ? `due ${n.date}` : "",
      n.progress !== undefined && !n.done ? `${n.progress}% done` : "",
    ].filter(Boolean);
    return `- **${md(n.label)}** — ${bits.join(" · ")}`;
  };

  const out: string[] = [];
  out.push(`# ${md(opts.title ?? String(t.meta?.title ?? "Plan"))} — status report`, "");
  out.push(`_As of ${today}._`, "");
  out.push(
    `**Progress:** ${rollupLabel(plan)} (${Math.round(rollupFraction(plan) * 100)}%) · ${plan.done} of ${plan.tasks} tasks done`,
    "",
  );
  // Are we late, and what decides it: the first thing a lead asks.
  const iso = (d: string) => d;
  const nameOf = (id: string) => md(label.get(id) ?? id);
  const schedule = planSchedule(t, { today });
  const status = planStatus(t, { today });
  if (schedule && status) {
    const { short, line } = planStatusWords(status, nameOf, iso);
    out.push(`**${short}.** ${line}`, "");
    if (schedule.path.nodes.length > 1) out.push(`**Critical path:** ${schedule.path.nodes.map(nameOf).join(" → ")}`, "");
  }

  const slipped = t.nodes.filter((n) => dateSlip(n) && !late.has(n.id));
  const pushed = t.nodes.filter((n) => !late.has(n.id) && (schedule?.work.get(n.id)?.late ?? 0) > 0);
  const lateTasks = tasks.filter((n) => late.has(n.id));
  const blockedList = tasks.filter((n) => blocked.has(n.id));
  const overloaded = taskWorkload(t).filter((w) => w.over);
  const overPhases = [...taskRollups(t)].filter(([, r]) => r.over);
  if (lateTasks.length || slipped.length || pushed.length || blockedList.length || overloaded.length || overPhases.length) {
    out.push("## Needs attention", "");
    for (const n of lateTasks) out.push(`- **Overdue:** ${md(n.label)} — was due ${n.date}`);
    for (const n of slipped) {
      const days = dateSlip(n)!;
      out.push(`- **${days > 0 ? "Slipped" : "Brought forward"}:** ${md(n.label)} — ${daysText(days)} ${days > 0 ? "after" : "before"} the baseline (${n.baseline!.date} → ${n.date})`);
    }
    for (const n of pushed) {
      const w = schedule!.work.get(n.id)!;
      out.push(`- **Can't keep its date:** ${md(n.label)} — due ${n.date}, expected ${w.finish} (${daysText(w.late)} late)`);
    }
    for (const n of blockedList) {
      const on = [...blocked.get(n.id)!.map((id) => md(label.get(id) ?? id)), ...(gated.get(n.id) ?? []).map((g) => md(g.label))];
      out.push(`- **Blocked:** ${md(n.label)} — waiting on ${on.join(", ")}`);
    }
    for (const w of overloaded) out.push(`- **Over capacity:** ${md(w.name)} holds ${w.openPoints} open pts against ${w.capacity}`);
    for (const [id, r] of overPhases) out.push(`- **Over capacity:** ${md(label.get(id) ?? id)} holds ${r.points} pts against ${r.capacity}`);
    out.push("");
  }

  /** How long it can wait: what someone picking the next thing up wants to know. */
  const slackText = (id: string) => {
    const w = schedule?.work.get(id);
    if (!w || w.done) return "";
    return schedule!.path.nodes.includes(id) ? " · on the critical path" : ` · can slip ${w.slack} weekday${w.slack === 1 ? "" : "s"}`;
  };
  const started = tasks.filter((n) => !n.done && isStarted(n));
  if (started.length) {
    out.push("## In progress", "");
    for (const n of started) out.push(`${item(n)} · ${statusOf(n, t.settings?.taskStates).toLowerCase()}${slackText(n.id)}`);
    out.push("");
  }
  const readyList = tasks.filter((n) => ready.has(n.id));
  if (readyList.length) {
    out.push("## Ready to pick up", "");
    for (const n of readyList) out.push(`${item(n)}${slackText(n.id)}`);
    out.push("");
  }

  const milestones = t.nodes.filter((n) => n.kind === MILESTONE_KIND);
  if (milestones.length) {
    const reached = workDone(t);
    out.push("## Milestones", "");
    for (const m of milestones) {
      const state = reached.get(m.id) ? "reached" : late.has(m.id) ? "overdue" : "not yet reached";
      out.push(`- **${md(m.label)}**${m.date ? ` — ${m.date}` : ""} — ${state}`);
    }
    out.push("");
  }

  const people = taskWorkload(t);
  if (people.length) {
    out.push("## By person", "");
    out.push("| Person | Open tasks | Open pts | Capacity |", "| --- | ---: | ---: | ---: |");
    for (const w of people) {
      out.push(`| ${md(w.name)} | ${w.openTasks} | ${w.openPoints} | ${w.capacity ?? "—"}${w.over ? " ⚠" : ""} |`);
    }
    out.push("");
  }

  const done = tasks.filter((n) => n.done);
  if (done.length) {
    out.push(`## Done (${done.length})`, "");
    for (const n of done) out.push(`- ${md(n.label)}`);
    out.push("");
  }
  return out.join("\n");
}

/**
 * What a task waits on, as a scheduling tool writes predecessors: the ids, and
 * after one that isn't plain finish to start with no gap, how ("design SS+2 days").
 */
function predecessorsOf(t: DiagramTemplate, id: string): string {
  const work = new Set(t.nodes.filter((n) => n.kind === TASK_KIND || n.kind === MILESTONE_KIND).map((n) => n.id));
  return t.edges
    .filter((e) => e.target === id && e.source !== id && isTaskLink(e) && work.has(e.source))
    .map((e) => {
      const kind = dependencyOf(e);
      const lag = e.lag ?? 0;
      if (kind === "finish-start" && !lag) return e.source;
      return `${e.source} ${TASK_DEPENDENCY_CODES[kind]}${lag ? `${lag > 0 ? "+" : "-"}${Math.abs(lag)} day${Math.abs(lag) === 1 ? "" : "s"}` : ""}`;
    })
    .join("; ");
}

/** Every task as a spreadsheet row, and every milestone, which the last column marks. */
export function tasksCsv(t: DiagramTemplate, opts: { today?: string } = {}): string {
  const today = opts.today ?? todayIso();
  const label = new Map(t.nodes.map((n) => [n.id, n.label]));
  const blocked = blockedTasks(t);
  const gated = gatedWork(t);
  const ready = readyTasks(t);
  const late = overdueWork(t, today);
  const header = ["id", "title", "status", "priority", "points", "assignees", "start", "due", "phase", "blocked by", "ready", "overdue", "description", ...PLAN_COLUMNS];
  const schedule = planSchedule(t, { today });
  const reached = workDone(t);
  const rows = t.nodes
    .filter((n) => n.kind === TASK_KIND || n.kind === MILESTONE_KIND)
    .map((n) => [
      n.id,
      n.label,
      n.kind === MILESTONE_KIND ? (reached.get(n.id) ? "Reached" : "Not yet reached") : statusOf(n, t.settings?.taskStates),
      n.priority ? n.priority.toUpperCase() : "",
      n.storyPoints !== undefined ? String(n.storyPoints) : "",
      (n.assignees ?? []).join("; "),
      n.startDate ?? "",
      n.date ?? "",
      phaseOf(t, n.id),
      [...(blocked.get(n.id) ?? []).map((id) => label.get(id) ?? id), ...(gated.get(n.id) ?? []).map((g) => g.label)].join("; "),
      ready.has(n.id) && n.kind === TASK_KIND ? "yes" : "",
      late.has(n.id) ? "yes" : "",
      n.description ?? "",
      n.done ? "100%" : n.progress !== undefined ? `${n.progress}%` : "",
      n.baseline?.startDate ?? "",
      n.baseline?.date ?? "",
      dateSlip(n) !== undefined ? String(dateSlip(n)) : "",
      schedule?.work.get(n.id)?.finish ?? "",
      schedule?.work.has(n.id) && !n.done ? String(schedule.work.get(n.id)!.slack) : "",
      schedule?.path.nodes.includes(n.id) ? "yes" : "",
      predecessorsOf(t, n.id),
      n.kind === MILESTONE_KIND ? "yes" : "",
    ]);
  return csvText(header, rows);
}
