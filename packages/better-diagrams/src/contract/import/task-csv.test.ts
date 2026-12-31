/** A tracker's CSV export as a task graph — read by its columns, whichever tracker wrote it. */
import { describe, expect, it } from "vitest";
import { validateTemplate } from "../schema";
import { tasksCsv } from "../task-report";
import { importTaskCsv, looksLikeTaskCsv, parseCsv } from "./task-csv";

const JIRA = [
  "Summary,Issue key,Issue Type,Status,Priority,Assignee,Due date,Sprint,Custom field (Story Points),Inward issue link (Blocks),Inward issue link (Blocks),Description",
  'Write spec,WEB-1,Story,Done,Medium,Ana Silva,01/Jun/26 12:00 AM,Sprint 1,3,,,"Scope, metrics"',
  "Build API,WEB-2,Story,In Progress,High,Ravi,15/Jun/26 12:00 AM,Sprint 1,8,WEB-1,,",
  'Build UI,WEB-3,Story,To Do,Highest,"Mo",,Sprint 2,5,WEB-1,,',
  "QA pass,WEB-4,Task,In Review,Low,,,Sprint 2,2,WEB-2,WEB-3,",
].join("\n");

const LINEAR = [
  "ID,Title,Status,Priority,Assignee,Estimate,Cycle,Blocked by",
  "ENG-10,Set up CI,Completed,Urgent,ana@acme.dev,2,Cycle 4,",
  "ENG-11,Deploy staging,Backlog,No priority,,3,Cycle 4,ENG-10",
].join("\n");

const GITHUB = ["number\ttitle\tstate\tassignees\tlabels", "12\tFix login\topen\tana, ravi\tbug, auth", "13\tUpdate docs\tclosed\t\tdocs"].join("\n");

describe("parseCsv", () => {
  it("reads quoted fields, doubled quotes, line breaks in quotes, and tabs", () => {
    expect(parseCsv('a,b\n"x, y","say ""hi""\nthere"\n')).toEqual([["a", "b"], ["x, y", 'say "hi"\nthere']]);
    expect(parseCsv("a\tb\n1\t2")).toEqual([["a", "b"], ["1", "2"]]);
  });
});

describe("looksLikeTaskCsv", () => {
  it("recognises a tracker export, and not JSON, SQL or prose", () => {
    expect(looksLikeTaskCsv(JIRA)).toBe(true);
    expect(looksLikeTaskCsv(LINEAR)).toBe(true);
    expect(looksLikeTaskCsv(GITHUB)).toBe(true);
    expect(looksLikeTaskCsv('{"nodes":[]}')).toBe(false);
    expect(looksLikeTaskCsv("CREATE TABLE users (id int);")).toBe(false);
    expect(looksLikeTaskCsv("just some words, really")).toBe(false);
  });
});

describe("importTaskCsv", () => {
  it("reads a Jira export: status, priority, points, due dates, sprints and blocking links", () => {
    const { template, stats } = importTaskCsv(JIRA, { title: "Web" });
    const byId = new Map(template.nodes.map((n) => [n.id, n]));
    expect(stats).toEqual({ tasks: 4, links: 4, groups: 2, skipped: 0 });
    expect(byId.get("web-1")).toMatchObject({ label: "Write spec", done: true, storyPoints: 3, priority: "p2", date: "2026-06-01", assignees: ["Ana Silva"], description: "Scope, metrics" });
    expect(byId.get("web-2")).toMatchObject({ stage: "in-progress", priority: "p1", date: "2026-06-15" });
    expect(byId.get("web-3")).toMatchObject({ priority: "p0", assignees: ["Mo"] });
    expect(byId.get("web-4")).toMatchObject({ stage: "in-review", priority: "p3" });
    expect(byId.get("web-1")!.parentId).toBe("group-sprint-1");
    expect(byId.get("group-sprint-2")).toMatchObject({ kind: "group", label: "Sprint 2" });
    // QA is blocked by both WEB-2 and WEB-3 (Jira repeats the column).
    expect(template.edges.filter((e) => e.target === "web-4").map((e) => e.source).sort()).toEqual(["web-2", "web-3"]);
  });

  it("takes work nobody has begun for that, and says which statuses it doesn't know", () => {
    const begun = (statuses: string[]) => importTaskCsv(`Title,Status\n${statuses.map((s, i) => `T${i},${s}`).join("\n")}`);
    const todo = begun(["To Do", "Not started", "Selected for Development", "Ready for Development", "Backlog", "Open", "Not done", "Incomplete", ""]);
    expect(todo.template.nodes.filter((n) => n.stage || n.done).map((n) => n.label)).toEqual([]);
    expect(todo.warnings).toEqual([]);
    const other = begun(["Blocked", "Parked", "Parked", "Won’t do", "Cancelled", "In Progress", "Done"]);
    expect(other.template.nodes.map((n) => n.stage ?? (n.done ? "done" : ""))).toEqual(["", "", "", "done", "done", "in-progress", "done"]);
    expect(other.warnings.map((w) => w.message)).toEqual(["2 statuses not known here, and read as not begun: Blocked, Parked", "2 tasks that were dropped count as done: T3, T4"]);
  });

  it("reads a Linear export, including 'Blocked by' and a done status", () => {
    const { template } = importTaskCsv(LINEAR);
    expect(template.nodes.find((n) => n.id === "eng-10")).toMatchObject({ done: true, priority: "p0", storyPoints: 2 });
    expect(template.nodes.find((n) => n.id === "eng-11")!.priority).toBeUndefined();
    expect(template.edges.map((e) => [e.source, e.target])).toEqual([["eng-10", "eng-11"]]);
  });

  it("reads a tab-separated GitHub export with several assignees and labels", () => {
    const { template } = importTaskCsv(GITHUB);
    expect(template.nodes.find((n) => n.id === "12")).toMatchObject({ label: "Fix login", assignees: ["ana", "ravi"], tags: ["bug", "auth"] });
    expect(template.nodes.find((n) => n.id === "13")!.done).toBe(true);
  });

  it("reads a start date beside the due date, and says when it can't", () => {
    const { template, warnings } = importTaskCsv("Title,Start date,Due date\nBuild,2026-06-01,2026-06-12\nShip,whenever,2026-06-20\n");
    expect(template.nodes.map((n) => [n.startDate, n.date])).toEqual([
      ["2026-06-01", "2026-06-12"],
      [undefined, "2026-06-20"],
    ]);
    expect(warnings.map((w) => w.message)).toEqual(['Couldn\'t read the start date "whenever"']);
  });

  it("notes a link to an issue that isn't in the export, and a row with no title", () => {
    const { warnings, stats } = importTaskCsv("Summary,Key,Blocked by\nA,K-1,K-99\n,K-2,\n");
    expect(stats.skipped).toBe(1);
    expect(warnings.map((w) => w.message)).toEqual(["Row has no title — skipped", '"K-99" isn\'t in this export — that link was left out']);
  });

  it("reads a scheduling tool's export: percent complete, predecessors with how they wait, the baseline and milestones", () => {
    const { template: t, warnings } = importTaskCsv(`ID,Task Name,Duration,Start,Finish,Predecessors,% Complete,Resource Names,Baseline Start,Baseline Finish,Milestone
1,Design,5 days,Mon 2/1/27,Fri 2/5/27,,100%,Mina,Mon 2/1/27,Fri 2/5/27,No
2,Build,10 days,Mon 2/8/27,Fri 2/26/27,1,40%,Theo,Mon 2/8/27,Fri 2/19/27,No
3,Print,3 days,Wed 2/10/27,Fri 2/12/27,2SS+2 days,0%,Jo;Theo,NA,NA,No
4,Test,5 days,Mon 3/1/27,Fri 3/5/27,"2FS+1 wk;3FF-1d",0%,Jo,NA,NA,No
5,Launch,0 days,Fri 3/5/27,Fri 3/5/27,4,0%,,Fri 2/26/27,Fri 2/26/27,Yes`);
    expect(warnings).toEqual([]);
    const at = (id: string) => t.nodes.find((n) => n.id === id)!;
    expect(at("1")).toMatchObject({ done: true, startDate: "2027-02-01", date: "2027-02-05" });
    expect(at("2")).toMatchObject({ progress: 40, assignees: ["Theo"], baseline: { startDate: "2027-02-08", date: "2027-02-19" } });
    expect(at("3").baseline).toBeUndefined();
    expect(at("5")).toMatchObject({ kind: "milestone", date: "2027-03-05" });
    const links = t.edges.map(({ source, target, dependency, lag }) => [source, target, dependency, lag]);
    expect(links).toEqual([
      ["1", "2", undefined, undefined],
      ["2", "3", "start-start", 2],
      ["2", "4", undefined, 7],
      ["3", "4", "finish-finish", -1],
      ["4", "5", undefined, undefined],
    ]);
    expect(t.settings!.baseline!.finish).toBe("2027-02-26");
  });

  it("reads 2/3/27 as the rest of the file has it, and not at all when nothing says", () => {
    const dates = (a: string, b: string) => {
      const r = importTaskCsv(`Title,Status,Due\nA,open,${a}\nB,open,${b}`);
      return [...r.template.nodes.map((n) => n.date), r.warnings.length];
    };
    expect(dates("2/3/27", "2/15/27")).toEqual(["2027-02-03", "2027-02-15", 0]);
    expect(dates("2/3/2027", "15/3/2027")).toEqual(["2027-03-02", "2027-03-15", 0]);
    expect(dates("2/3/27", "4/5/27")).toEqual([undefined, undefined, 2]);
  });

  it("keeps a task named as a predecessor would be", () => {
    const t = importTaskCsv(`ID,Title,Depends on\nx,Route FS+2,\ny,Y,Route FS+2`).template;
    expect(t.edges).toEqual([expect.objectContaining({ source: "x", target: "y" })]);
    expect(t.edges[0]!.lag).toBeUndefined();
  });

  it("reads back the plan our own CSV was written from", () => {
    const plan = validateTemplate({
      version: 1,
      settings: { baseline: { set: "2027-01-05", finish: "2027-01-15" } },
      nodes: [
        { id: "g", label: "Phase one", kind: "group", x: 0, y: 0, w: 600, h: 300 },
        { id: "a", label: "Plan it", kind: "task", parentId: "g", x: 0, y: 0, startDate: "2027-01-04", date: "2027-01-12", progress: 30, storyPoints: 3, baseline: { startDate: "2027-01-04", date: "2027-01-08" } },
        { id: "b", label: "Do it", kind: "task", x: 0, y: 0, startDate: "2027-01-06", date: "2027-01-15", assignees: ["Mina", "Theo"], stage: "in-progress" },
        { id: "end", label: "End", kind: "milestone", x: 0, y: 0, date: "2027-01-15" },
      ],
      edges: [
        { id: "1", source: "a", target: "b", dependency: "start-start", lag: 2 },
        { id: "2", source: "b", target: "end", lag: -1 },
      ],
    });
    const back = importTaskCsv(tasksCsv(plan, { today: "2027-01-05" })).template;
    const said = (t: typeof plan) => ({
      work: t.nodes.filter((n) => n.kind !== "group").map((n) => [n.id, n.label, n.kind, n.startDate, n.date, n.progress, n.storyPoints, n.assignees, n.baseline, n.stage, !!n.parentId]),
      links: t.edges.map((e) => [e.source, e.target, e.dependency, e.lag]),
    });
    expect(said(back)).toEqual(said(plan));
  });
});
