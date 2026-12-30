/**
 * mermaid-gantt.ts — a roadmap as Mermaid's `gantt` writes one.
 *
 * A plan laid out by date is a chart of bars there too: a section for each
 * group, a bar for each task from its start to its due date, tagged done,
 * under way or critical, and a milestone on its day. Work without dates goes
 * where the plan expects it; what the plan can't place, and what waits on
 * what, which the form has no line for, go in as comments. A plan not laid out by date
 * stays a flowchart, whose lines are what it is about.
 */
import type { DiagramNode, DiagramTemplate } from "../contract/schema";
import { isRoadmap } from "../contract/roadmap";
import { planSchedule } from "../contract/schedule";
import { MILESTONE_KIND, dependencyText, isStarted, isTaskLink, isWorkItem, workDone } from "../contract/tasks";
import { mermaidComment as comment, oneLine } from "./mermaid-charts";

/** Words that begin a statement of their own in a `gantt`; a name that starts with one is read as that. */
const STATEMENT = /^(title|section|dateformat|axisformat|tickinterval|inclusiveenddates|topaxis|excludes|includes|todaymarker|weekday|weekend|acctitle|accdescr|click|gantt)\b/i;

/** A name as a `gantt` can hold it: a colon ends it there, and ";" and "#" the line. */
function said(text: string): string {
  const words = oneLine(text).replace(/\s*:\s*/g, " – ").replace(/;/g, ",").replace(/#/g, "no. ");
  return STATEMENT.test(words) ? `“${words}”` : words;
}

/** A roadmap with dated work, as Mermaid writes a Gantt chart; undefined for any other document. */
export function planToMermaid(template: DiagramTemplate, visible: { nodes: ReadonlySet<string>; edges: ReadonlySet<string> }, today?: string): string | undefined {
  if (!isRoadmap(template)) return undefined;
  const work = template.nodes.filter((n) => visible.nodes.has(n.id) && isWorkItem(n));
  if (!work.some((n) => n.date || n.startDate)) return undefined;
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const name = (id: string) => said(byId.get(id)?.label ?? "") || "Untitled";
  const schedule = planSchedule(template, { ...(today ? { today } : {}) });
  const critical = new Set(schedule?.path.nodes);
  const done = workDone(template);

  const left: string[] = [];
  const row = (n: DiagramNode, i: number): string | undefined => {
    const expected = schedule?.work.get(n.id);
    const finish = n.date ?? expected?.finish;
    const start = n.startDate ?? expected?.start ?? finish;
    if (!finish || !start) {
      left.push(comment(`${name(n.id)}: no date`));
      return undefined;
    }
    const milestone = n.kind === MILESTONE_KIND;
    const tags = [done.get(n.id) ? "done" : critical.has(n.id) ? "crit" : "", !done.get(n.id) && !milestone && isStarted(n) ? "active" : "", milestone ? "milestone" : ""];
    return `    ${name(n.id)} :${[...tags.filter(Boolean), `w${i + 1}`, milestone ? finish : start, milestone ? "0d" : finish < start ? start : finish].join(", ")}`;
  };

  // The outermost group is the section: Mermaid has one level of them.
  const sectionOf = (n: DiagramNode): string => {
    let at: DiagramNode | undefined;
    const seen = new Set<string>();
    for (let up = n.parentId ? byId.get(n.parentId) : undefined; up && !seen.has(up.id); up = up.parentId ? byId.get(up.parentId) : undefined) {
      seen.add(up.id);
      at = up;
    }
    return at?.id ?? "";
  };
  const sections = new Map<string, string[]>();
  work.forEach((n, i) => {
    const line = row(n, i);
    if (!line) return;
    const key = sectionOf(n);
    sections.set(key, [...(sections.get(key) ?? []), line]);
  });
  if (!sections.size) return undefined;
  // What is in no group comes first: after a section, there is no way out of one.
  const order = [...sections].sort(([a], [b]) => Number(!!a) - Number(!!b));

  const shown = new Set(work.map((n) => n.id));
  const waits = template.edges
    .filter((e) => visible.edges.has(e.id) && isTaskLink(e) && shown.has(e.source) && shown.has(e.target))
    .map((e) => comment(`${name(e.source)} -> ${name(e.target)}${dependencyText(e) ? `: ${dependencyText(e)}` : ""}`));

  return [
    "gantt",
    ...(template.meta?.title ? [`    title ${oneLine(String(template.meta.title)).replace(/[#;]/g, " ")}`] : []),
    "    dateFormat YYYY-MM-DD",
    "    axisFormat %b %e",
    "    inclusiveEndDates",
    ...order.flatMap(([id, lines]) => [...(id ? [`    section ${name(id)}`] : []), ...lines]),
    ...[...left, ...waits].map((l) => `    ${l}`),
  ].join("\n");
}
