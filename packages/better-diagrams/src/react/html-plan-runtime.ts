/**
 * html-plan-runtime.ts — the schedule, for a live page.
 *
 * The interactive HTML export lets a reader tick tasks, and when the plan
 * ends follows from what is ticked. The page works that out with the same
 * code the editor does (contract/schedule.ts), bundled by
 * scripts/build-explorer-runtime.mjs into html-plan-runtime.generated.ts as
 * `BDPlan` and inlined only in a page whose plan has dates.
 */
import { planStatus, planStatusRows } from "../contract/schedule";
import type { TaskDocument } from "../contract/tasks";
import { formatDiagramDate } from "../contract/timeline";

/** The key's rows, with the tasks in `done` ticked and `today` as the reader's day. Null where the plan can't say. */
export function statusRows(plan: TaskDocument, done: Readonly<Record<string, boolean>>, today: string, nameOf: (id: string) => string): ReturnType<typeof planStatusRows> | null {
  const status = planStatus({ ...plan, nodes: plan.nodes.map((n) => ({ ...n, done: !!done[n.id] })) }, { today });
  return status && planStatusRows(status, nameOf, (date) => formatDiagramDate(date, { year: "always" }));
}
