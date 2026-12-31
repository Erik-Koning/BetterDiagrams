/**
 * task-lint.ts — the plan checks: what a lead would catch in review.
 *
 * Rules over the task graph (tasks.ts), joining the architecture and
 * data-model rules in the Checks menu. They say nothing about a document
 * without tasks. Two are deliberately conditional — a sketch of a plan with
 * no estimates anywhere is not missing an estimate on every card, so
 * "unestimated" only speaks once the plan estimates something, and
 * "unassigned" once it assigns someone.
 */
import type { DiagramTemplate } from "./schema";
import type { LintIssue, LintRuleDef } from "./lint";
import { lintIgnored } from "./lint-ignore";
import { dateToDay, dayToDate } from "./timeline";
import { moveLaterWork } from "./schedule";
import { TASK_KIND, blockedTasks, daysText, dependencyOf, isTaskLink, isWorkItem, overdueWork, taskDeadlocks, taskRollups, taskWorkload, workDone } from "./tasks";

export interface TaskLintOptions {
  /** Today as `YYYY-MM-DD` — for tests; absent, the local date. */
  today?: string;
}

export function taskLintRules(opts: TaskLintOptions = {}): Record<string, LintRuleDef> {
  const labelOf = (t: DiagramTemplate) => {
    const byId = new Map(t.nodes.map((n) => [n.id, n]));
    return (id: string) => byId.get(id)?.label ?? id;
  };
  const openTasks = (t: DiagramTemplate) => t.nodes.filter((n) => n.kind === TASK_KIND && !n.done);

  return {
    "task-deadlock": {
      label: "Deadlocked tasks",
      description: "Tasks that wait on each other in a loop: none of them can ever start.",
      severity: "error",
      check(t) {
        const name = labelOf(t);
        const byId = new Map(t.nodes.map((n) => [n.id, n]));
        return taskDeadlocks(t)
          .filter((loop) => !loop.some((id) => byId.get(id) && lintIgnored(byId.get(id)!, "task-deadlock")))
          .map((loop) => ({
            message: `${[...loop, loop[0]!].map(name).join(" → ")} wait on each other — none can start`,
            nodeIds: loop,
          }));
      },
    },

    "task-overdue": {
      label: "Overdue",
      description: "Open work past its due date, or a milestone not reached by its date.",
      severity: "warning",
      check(t) {
        const late = overdueWork(t, opts.today);
        return t.nodes
          .filter((n) => late.has(n.id) && !lintIgnored(n, "task-overdue"))
          .map((n) => ({
            message: n.kind === TASK_KIND ? `"${n.label}" was due ${n.date}` : `Milestone "${n.label}" was due ${n.date} and isn't reached`,
            nodeIds: [n.id],
          }));
      },
    },

    "task-due-before-prereq": {
      label: "Due before what it waits on",
      description: "A task due earlier than work it can't start without — one of the two dates is wrong.",
      severity: "warning",
      check(t) {
        const byId = new Map(t.nodes.map((n) => [n.id, n]));
        const done = workDone(t);
        const issues: LintIssue[] = [];
        const seen = new Set<string>();
        for (const e of t.edges) {
          const n = byId.get(e.target);
          const pre = byId.get(e.source);
          if (!n?.date || !pre || n === pre || !isTaskLink(e) || !isWorkItem(n) || !isWorkItem(pre)) continue;
          if (done.get(n.id) || done.get(pre.id) || lintIgnored(n, "task-due-before-prereq")) continue;
          // One that waits only for the other to start is measured from that; days between the two count either way.
          const kind = dependencyOf(e);
          const onStart = kind === "start-start" || kind === "start-finish";
          const from = onStart ? pre.startDate : pre.date;
          const first = from && (e.lag ? dayToDate(dateToDay(from) + e.lag) : from);
          if (!first || first <= n.date || seen.has(`${n.id}\u0000${pre.id}`)) continue;
          seen.add(`${n.id}\u0000${pre.id}`);
          issues.push({
            message: `"${n.label}" is due ${n.date} but waits on "${pre.label}", ${onStart ? "which starts" : "due"} ${from}${e.lag ? `, and ${daysText(e.lag)} ${e.lag > 0 ? "more" : "less"}` : ""}`,
            nodeIds: [n.id, pre.id],
          });
        }
        return issues;
      },
    },

    "task-starts-early": {
      label: "Planned before it can start",
      description: "Work whose own dates fall before what it waits on allows, one task after another. Moving it along gives it the first dates that work.",
      severity: "info",
      check(t) {
        const { doc, moved } = moveLaterWork(t);
        if (!moved.length) return [];
        const [was, now] = [new Map(t.nodes.map((n) => [n.id, n])), new Map(doc.nodes.map((n) => [n.id, n]))];
        const dates = (n: DiagramTemplate["nodes"][number]) => ({ ...(n.startDate ? { startDate: n.startDate } : {}), ...(n.date ? { date: n.date } : {}) });
        const fix = { kind: "edit" as const, label: `Move ${moved.length === 1 ? "it" : `all ${moved.length}`} along`, nodes: Object.fromEntries(moved.map((id) => [id, dates(now.get(id)!)])) };
        return moved.flatMap((id) => {
          const n = was.get(id)!;
          if (lintIgnored(n, "task-starts-early")) return [];
          const [has, can] = n.startDate ? [`starts ${n.startDate}`, now.get(id)!.startDate] : [`is due ${n.date}`, now.get(id)!.date];
          return [{ message: `"${n.label}" ${has}, before what it waits on allows: ${can} at the earliest`, nodeIds: [id], fix }];
        });
      },
    },

    "task-progress": {
      label: "Done, and not done",
      description: "Progress that says one thing while the rest of the task says another: 100% and not ticked, or under way before what it waits on is done.",
      severity: "info",
      check(t) {
        const waits = blockedTasks(t);
        const name = labelOf(t);
        return openTasks(t).flatMap((n): LintIssue[] => {
          const progress = n.progress;
          if (!progress || lintIgnored(n, "task-progress")) return [];
          if (progress === 100) return [{ message: `"${n.label}" is 100% done and isn't ticked`, nodeIds: [n.id], fix: { kind: "edit", label: "Tick it", nodes: { [n.id]: { done: true, progress: null, stage: null } } } }];
          const on = waits.get(n.id);
          return on?.length ? [{ message: `"${n.label}" is ${progress}% done, and still waits on ${on.map((id) => `"${name(id)}"`).join(" and ")}`, nodeIds: [n.id, ...on] }] : [];
        });
      },
    },

    "task-start-after-due": {
      label: "Starts after it's due",
      description: "A task whose start date is later than its due date — one of the two is wrong. A roadmap draws it from its due date alone.",
      severity: "warning",
      check(t) {
        return openTasks(t)
          .filter((n) => n.startDate && n.date && n.startDate > n.date && !lintIgnored(n, "task-start-after-due"))
          .map((n) => ({ message: `"${n.label}" starts ${n.startDate} but is due ${n.date}`, nodeIds: [n.id] }))
          .concat(
            openTasks(t)
              .filter((n) => n.baseline?.startDate && n.baseline.date && n.baseline.startDate > n.baseline.date && !lintIgnored(n, "task-start-after-due"))
              .map((n) => ({ message: `The baseline of "${n.label}" starts ${n.baseline!.startDate} and ends ${n.baseline!.date}`, nodeIds: [n.id] })),
          );
      },
    },

    "task-unassigned": {
      label: "Unassigned task",
      description: "Open work nobody holds. Checked once the plan assigns anyone.",
      severity: "info",
      check(t) {
        if (!t.nodes.some((n) => n.kind === TASK_KIND && n.assignees?.length)) return [];
        return openTasks(t)
          .filter((n) => !n.assignees?.length && !lintIgnored(n, "task-unassigned"))
          .map((n) => ({ message: `"${n.label}" has no one assigned`, nodeIds: [n.id] }));
      },
    },

    "task-unestimated": {
      label: "Unestimated task",
      description: "Open work with no story points. Checked once the plan estimates anything.",
      severity: "info",
      check(t) {
        if (!t.nodes.some((n) => n.kind === TASK_KIND && n.storyPoints !== undefined)) return [];
        return openTasks(t)
          .filter((n) => n.storyPoints === undefined && !lintIgnored(n, "task-unestimated"))
          .map((n) => ({ message: `"${n.label}" has no estimate`, nodeIds: [n.id] }));
      },
    },

    "person-over-capacity": {
      label: "Over capacity",
      description: "Someone holding more open points than their capacity (View → Team capacity).",
      severity: "warning",
      check(t) {
        // Ignore tags the person's first open task, so any of their tasks
        // carrying it silences the finding.
        return taskWorkload(t)
          .filter((w) => w.over)
          .map((w) => ({ w, theirs: openTasks(t).filter((n) => n.assignees?.includes(w.name)) }))
          .filter(({ theirs }) => !theirs.some((n) => lintIgnored(n, "person-over-capacity")))
          .map(({ w, theirs }) => ({
            message: `${w.name} holds ${w.openPoints} open pts against a capacity of ${w.capacity}`,
            nodeIds: theirs.map((n) => n.id),
          }));
      },
    },

    "sprint-over-capacity": {
      label: "Phase over capacity",
      description: "A sprint or phase holding more points than the capacity set on it.",
      severity: "warning",
      check(t) {
        const name = labelOf(t);
        const byId = new Map(t.nodes.map((n) => [n.id, n]));
        return [...taskRollups(t)]
          .filter(([id, r]) => r.over && !(byId.get(id) && lintIgnored(byId.get(id)!, "sprint-over-capacity")))
          .map(([id, r]) => ({ message: `"${name(id)}" holds ${r.points} pts against a capacity of ${r.capacity}`, nodeIds: [id] }));
      },
    },
  };
}

/** Whether a document has a plan for these rules to read. */
export function hasWork(t: Pick<DiagramTemplate, "nodes">): boolean {
  return t.nodes.some(isWorkItem);
}
