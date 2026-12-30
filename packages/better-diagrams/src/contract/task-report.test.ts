/** The plan as a status report and as a spreadsheet. */
import { describe, expect, it } from "vitest";
import { taskReportMarkdown, tasksCsv } from "./task-report";
import { validateTemplate } from "./schema";

const PLAN = validateTemplate({
  version: 1,
  meta: { title: "Launch" },
  settings: { capacity: { Ana: 4 } },
  nodes: [
    { id: "s1", label: "Sprint 1", kind: "group", x: 0, y: 0, w: 900, h: 400 },
    { id: "spec", label: "Spec", kind: "task", parentId: "s1", x: 0, y: 0, storyPoints: 2, assignees: ["Ana"], done: true },
    { id: "api", label: "API", kind: "task", parentId: "s1", x: 0, y: 0, storyPoints: 5, assignees: ["Ana"], stage: "in-progress", priority: "p1" },
    { id: "ui", label: "UI", kind: "task", x: 0, y: 0, storyPoints: 3, assignees: ["Ravi"], startDate: "2025-12-15", date: "2026-01-01" },
    { id: "qa", label: "QA", kind: "task", x: 0, y: 0, storyPoints: 1 },
    { id: "ship", label: "Ship", kind: "milestone", x: 0, y: 0, date: "2026-12-01" },
  ],
  edges: [
    { id: "a-q", source: "api", target: "qa" },
    { id: "q-s", source: "qa", target: "ship" },
  ],
});

describe("taskReportMarkdown", () => {
  const md = taskReportMarkdown(PLAN, { today: "2026-06-01" });

  it("leads with progress, then what needs attention", () => {
    expect(md).toContain("**Progress:** 2/11 pts (18%) · 1 of 4 tasks done");
    expect(md).toContain("**Overdue:** UI — was due 2026-01-01");
    expect(md).toContain("**Blocked:** QA — waiting on API");
    expect(md).toContain("**Over capacity:** Ana holds 5 open pts against 4");
  });

  it("lists what's in progress, what's ready, milestones and people", () => {
    expect(md).toMatch(/## In progress\n\n- \*\*API\*\* — P1 · 5 pts · Ana · in progress/);
    expect(md).toMatch(/## Ready to pick up\n\n- \*\*UI\*\*/);
    expect(md).toContain("- **Ship** — 2026-12-01 — not yet reached");
    expect(md).toContain("| Ana | 1 | 5 | 4 ⚠ |");
    expect(md).toContain("## Done (1)");
  });
});

describe("states of the plan's own", () => {
  const OWN = validateTemplate({
    version: 1,
    settings: { taskStates: ["todo", "doing", "shipped"] },
    nodes: [
      { id: "a", label: "A", kind: "task", x: 0, y: 0 },
      { id: "b", label: "B", kind: "task", x: 0, y: 0, stage: "doing" },
      { id: "c", label: "C", kind: "task", x: 0, y: 0, done: true },
      { id: "d", label: "D", kind: "task", x: 0, y: 0, states: ["open", "closed"], done: true },
    ],
    edges: [],
  });

  it("are the status a row carries, first and last included", () => {
    const status = Object.fromEntries(
      tasksCsv(OWN, { today: "2026-06-01" }).trim().split("\r\n").slice(1).map((row) => row.split(",")).map((cells) => [cells[0], cells[2]]),
    );
    expect(status).toEqual({ a: "Todo", b: "Doing", c: "Shipped", d: "Closed" });
  });

  it("name a started task in the report", () => {
    expect(taskReportMarkdown(OWN, { today: "2026-06-01" })).toContain("· doing");
  });
});

describe("tasksCsv", () => {
  it("is every task, one row each, with its status and what blocks it", () => {
    const rows = tasksCsv(PLAN, { today: "2026-06-01" }).trim().split("\r\n");
    expect(rows[0]).toBe("id,title,status,priority,points,assignees,start,due,phase,blocked by,ready,overdue,description,% complete,baseline start,baseline finish,slip (days),expected finish,slack (weekdays),critical,predecessors,milestone");
    expect(rows).toHaveLength(6);
    expect(rows.find((r) => r.startsWith("api,"))).toBe("api,API,In progress,P1,5,Ana,,,Sprint 1,,,,,,,,,,,,,");
    expect(rows.find((r) => r.startsWith("qa,"))).toBe("qa,QA,To do,,1,,,,,API,,,,,,,,,,,api,");
    expect(rows.find((r) => r.startsWith("ship,"))).toMatch(/^ship,Ship,Not yet reached,.*,qa,yes$/);
    expect(rows.find((r) => r.startsWith("ui,"))).toBe("ui,UI,To do,,3,Ravi,2025-12-15,2026-01-01,,,yes,yes,,,,,,,,,,");
  });
});

describe("a plan with dates", () => {
  const DATED = validateTemplate({
    version: 1,
    meta: { title: "Move" },
    settings: { baseline: { set: "2027-01-04", finish: "2027-01-15" } },
    nodes: [
      { id: "pack", label: "Pack", kind: "task", x: 0, y: 0, startDate: "2027-01-04", date: "2027-01-13", progress: 50, baseline: { startDate: "2027-01-04", date: "2027-01-08" } },
      { id: "drive", label: "Drive", kind: "task", x: 0, y: 0, startDate: "2027-01-11", date: "2027-01-12", baseline: { startDate: "2027-01-11", date: "2027-01-12" } },
      { id: "keys", label: "Hand the keys back", kind: "task", x: 0, y: 0, startDate: "2027-01-04", date: "2027-01-06" },
      { id: "in", label: "Moved in", kind: "milestone", x: 0, y: 0, date: "2027-01-15", baseline: { date: "2027-01-15" } },
    ],
    edges: [
      { id: "1", source: "pack", target: "drive" },
      { id: "2", source: "drive", target: "in", lag: 3 },
      { id: "3", source: "keys", target: "in" },
    ],
  });

  it("says how late it is and why, what decides the end, and how long the rest can wait", () => {
    const md = taskReportMarkdown(DATED, { today: "2027-01-05" });
    expect(md).toContain("**3 days late.** Ends 2027-01-18, 3 days after the baseline (2027-01-15). Pack is 5 days late, and Moved in waits on it.");
    expect(md).toContain("**Critical path:** Pack → Drive → Moved in");
    expect(md).toContain("- **Slipped:** Pack — 5 days after the baseline (2027-01-08 → 2027-01-13)");
    expect(md).toContain("- **Can't keep its date:** Drive — due 2027-01-12, expected 2027-01-15 (3 days late)");
    expect(md).toContain("- **Pack** — unassigned · due 2027-01-13 · 50% done · to do · on the critical path");
    expect(md).toMatch(/\*\*Hand the keys back\*\* — .* · can slip 8 weekdays/);
  });
});
