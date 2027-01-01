import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearBaseline, criticalPath, dateSlip, isDatedPlan, moveLaterWork, planSchedule, planStatus, planStatusWords, setBaseline } from "./schedule";
import { blockedTasks, dependencyText, lineWhen, normalizeLag, normalizeProgress, planProgress, readyTasks, rollupFraction, workDone, type TaskDocument } from "./tasks";

type Node = TaskDocument["nodes"][number];
type Edge = TaskDocument["edges"][number];
const task = (id: string, startDate?: string, date?: string, more: Partial<Node> = {}): Node => ({ id, kind: "task", label: id, ...(startDate ? { startDate } : {}), ...(date ? { date } : {}), ...more });
const mile = (id: string, date?: string, more: Partial<Node> = {}): Node => ({ id, kind: "milestone", label: id, ...(date ? { date } : {}), ...more });
const link = (source: string, target: string, more: Partial<Edge> = {}): Edge => ({ id: `${source}-${target}`, source, target, ...more });
const doc = (nodes: Node[], edges: Edge[] = [], settings?: TaskDocument["settings"]): TaskDocument => ({ nodes, edges, ...(settings ? { settings } : {}) });
/** Before everything in these plans. */
const early = { today: "2027-01-01" };

/** Mon 4 Jan – Fri 8, Mon 11 – Fri 15, and a launch on the last day; a side task with a week to spare. */
const plan = () =>
  doc(
    [task("a", "2027-01-04", "2027-01-08"), task("b", "2027-01-11", "2027-01-15"), task("side", "2027-01-04", "2027-01-08"), mile("launch", "2027-01-15")],
    [link("a", "b"), link("b", "launch"), link("side", "launch")],
  );

describe("the plan by its dates", () => {
  it("ends when its dates say while they hold, with a weekend between two tasks not counted as room", () => {
    const s = planSchedule(plan(), early)!;
    expect(s.finish).toBe("2027-01-15");
    expect(s.path).toEqual({ nodes: ["a", "b", "launch"], edges: ["a-b", "b-launch"] });
    expect(s.work.get("a")).toMatchObject({ start: "2027-01-04", finish: "2027-01-08", late: 0, slack: 0 });
    expect(s.work.get("side")!.slack).toBe(5);
    expect(s.work.get("launch")).toMatchObject({ finish: "2027-01-15", late: 0 });
  });

  it("carries a late task through what waits on it", () => {
    const p = plan();
    const late = doc(p.nodes.map((n) => (n.id === "a" ? { ...n, date: "2027-01-13" } : n)), p.edges as Edge[]);
    const s = planSchedule(late, early)!;
    expect(s.work.get("b")).toMatchObject({ start: "2027-01-14", finish: "2027-01-20", late: 5 });
    expect(s.finish).toBe("2027-01-20");
    expect(s.work.get("side")!.slack).toBe(8);
  });

  it("knows the four ways two tasks can depend, and lag", () => {
    const at = (more: Partial<Edge>, b = task("b", "2027-01-04", "2027-01-06")) =>
      planSchedule(doc([task("a", "2027-01-04", "2027-01-08"), b], [link("a", "b", more)]), early)!.work.get("b")!;
    expect(at({})).toMatchObject({ start: "2027-01-11", finish: "2027-01-13" });
    expect(at({ lag: 2 })).toMatchObject({ start: "2027-01-11", finish: "2027-01-13" });
    expect(at({ lag: 4 })).toMatchObject({ start: "2027-01-13", finish: "2027-01-15" });
    expect(at({ lag: -2 })).toMatchObject({ start: "2027-01-07", finish: "2027-01-11" });
    expect(at({ dependency: "start-start" })).toMatchObject({ start: "2027-01-04", finish: "2027-01-06" });
    expect(at({ dependency: "start-start", lag: 3 })).toMatchObject({ start: "2027-01-07", finish: "2027-01-11" });
    expect(at({ dependency: "finish-finish" })).toMatchObject({ start: "2027-01-06", finish: "2027-01-08" });
    expect(at({ dependency: "start-finish", lag: 5 })).toMatchObject({ start: "2027-01-06", finish: "2027-01-08" });
  });

  it("puts what is overdue at today, and what is part done at what is left of it", () => {
    const p = doc([task("a", "2027-01-04", "2027-01-08"), task("b", "2027-01-11", "2027-01-15")], [link("a", "b")]);
    expect(planSchedule(p, { today: "2027-01-12" })!.work.get("a")).toMatchObject({ start: "2027-01-04", finish: "2027-01-12", late: 4 });
    expect(planSchedule(p, { today: "2027-01-12" })!.work.get("b")).toMatchObject({ start: "2027-01-13", finish: "2027-01-19", late: 4 });
    // Eight weekdays, a fifth done: seven more from today.
    const slow = doc([task("a", "2027-01-04", "2027-01-13", { progress: 20 })]);
    expect(planSchedule(slow, { today: "2027-01-11" })!.finish).toBe("2027-01-19");
    // Keeping pace, it ends when it says.
    const even = doc([task("a", "2027-01-04", "2027-01-13", { progress: 70 })]);
    expect(planSchedule(even, { today: "2027-01-11" })!.finish).toBe("2027-01-13");
  });

  it("lets finished work hold nothing back", () => {
    const p = doc([task("a", "2027-01-04", "2027-01-20", { done: true }), task("b", "2027-01-11", "2027-01-15")], [link("a", "b")]);
    const s = planSchedule(p, early)!;
    expect(s.finish).toBe("2027-01-15");
    expect(s.path.nodes).toEqual(["b"]);
  });

  it("gives work without dates a length from its points, as the rest of the plan spends them", () => {
    const p = doc(
      [task("a", "2027-01-04", "2027-01-07", { storyPoints: 2 }), task("b", undefined, undefined, { storyPoints: 3 }), task("loose")],
      [link("a", "b")],
    );
    expect(isDatedPlan(doc([...p.nodes, task("more"), task("again")]))).toBe(false);
    const s = planSchedule(doc([...p.nodes.filter((n) => n.id !== "loose")], p.edges as Edge[]), early)!;
    expect(s.work.get("b")).toMatchObject({ start: "2027-01-08", finish: "2027-01-15", guessed: true });
    expect(planStatus(doc([p.nodes[0]!, p.nodes[1]!], p.edges as Edge[]), early)!.guessed).toBe(1);
  });

  it("leaves out a loop, and says so", () => {
    const p = doc([task("a", "2027-01-04", "2027-01-08"), task("b", undefined, "2027-01-09"), task("c", undefined, "2027-01-10")], [link("b", "c"), link("c", "b")]);
    const s = planSchedule(p, early)!;
    expect(s.stuck).toEqual([["b", "c"]]);
    expect(planStatusWords(planStatus(p, early)!, (id) => id).line).toContain("b, c wait on each other");
  });

  it("keeps a chain of dated tasks fast and exact", () => {
    const nodes = Array.from({ length: 400 }, (_, i) => task(`t${i}`, "2027-01-04", "2027-01-04"));
    const s = planSchedule(doc(nodes, nodes.slice(1).map((n, i) => link(`t${i}`, n.id))), early)!;
    expect(s.path.nodes).toHaveLength(400);
    expect(s.finish).toBe("2028-07-14");
  });

  it("keeps work planned on weekdays on them, and leaves work that isn't as it is", () => {
    const after = (b: Node) => planSchedule(doc([task("a", "2027-01-04", "2027-01-08"), b], [link("a", "b")]), early)!.work.get("b")!;
    // Friday to Tuesday is three weekdays, wherever it goes.
    expect(after(task("b", "2027-01-08", "2027-01-12"))).toMatchObject({ start: "2027-01-11", finish: "2027-01-13" });
    // One that has a Saturday in its dates takes any day.
    expect(after(task("b", "2027-01-08", "2027-01-09"))).toMatchObject({ start: "2027-01-09", finish: "2027-01-10" });
    expect(after(mile("b", "2027-01-07"))).toMatchObject({ finish: "2027-01-08" });
  });

  it("counts the room to slip exactly, over a weekend too", () => {
    const slack = (due: string, next: string, end: string) =>
      planSchedule(doc([task("a", "2027-01-04", due), task("b", next, end)], [link("a", "b")]), early)!.work.get("a")!.slack;
    expect(slack("2027-01-08", "2027-01-11", "2027-01-12")).toBe(0);
    expect(slack("2027-01-06", "2027-01-11", "2027-01-12")).toBe(2);
    expect(slack("2027-01-06", "2027-01-20", "2027-01-20")).toBe(9);
    expect(slack("2027-01-15", "2027-01-20", "2027-01-26")).toBe(2);
  });
});

describe("the critical path", () => {
  it("goes by dates where there are some, and by points where there aren't", () => {
    expect(criticalPath(plan(), early)).toEqual({ nodes: ["a", "b", "launch"], edges: ["a-b", "b-launch"], weight: 12, by: "dates" });
    const points = doc([task("a", undefined, undefined, { storyPoints: 3 }), task("b")], [link("a", "b")]);
    expect(criticalPath(points, early)).toMatchObject({ nodes: ["a", "b"], weight: 4, by: "points" });
  });
});

describe("the baseline", () => {
  // A date says its year where that isn't this one, so the day these are read on is part of them.
  beforeEach(() => void vi.useFakeTimers({ now: new Date(2026, 11, 31, 12), toFake: ["Date"] }));
  afterEach(() => void vi.useRealTimers());

  it("keeps the dates as agreed, and says what is late and why", () => {
    const agreed = setBaseline(plan(), { today: "2027-01-02" });
    expect(agreed.settings!.baseline).toEqual({ set: "2027-01-02", finish: "2027-01-15" });
    expect(agreed.nodes[0]!.baseline).toEqual({ startDate: "2027-01-04", date: "2027-01-08" });
    expect(planStatusWords(planStatus(agreed, early)!, (id) => id)).toEqual({ short: "On time", line: "Ends Jan 15 ’27, as the baseline has it.", tone: "ok" });
    vi.setSystemTime(new Date(2027, 0, 1, 12));
    expect(planStatusWords(planStatus(agreed, early)!, (id) => id).line).toBe("Ends Jan 15, as the baseline has it.");
    vi.setSystemTime(new Date(2026, 11, 31, 12));

    const slipped = { ...agreed, nodes: agreed.nodes.map((n) => (n.id === "a" ? { ...n, date: "2027-01-14" } : n)) };
    const status = planStatus(slipped, early)!;
    expect(status).toMatchObject({ finish: "2027-01-21", target: "2027-01-15", against: "baseline", late: 6, cause: { id: "a", days: 6 } });
    expect(planStatusWords(status, (id) => id)).toMatchObject({
      short: "6 days late",
      tone: "late",
      line: "Ends Jan 21 ’27, 6 days after the baseline (Jan 15 ’27). a is 6 days late, and launch waits on it.",
    });
    expect(dateSlip(slipped.nodes[0]!)).toBe(6);
  });

  it("measures against the plan's own dates without one", () => {
    const p = plan();
    const late = doc(p.nodes.map((n) => (n.id === "b" ? { ...n, date: "2027-01-20" } : n)), p.edges as Edge[]);
    const status = planStatus(late, early)!;
    expect(status).toMatchObject({ against: "dates", late: 0 });
    // The launch alone was to be on the 15th, so the plan already said the 20th; past that, it is late.
    expect(planStatusWords(planStatus(late, { today: "2027-01-22" })!, (id) => id).line).toBe("Ends Feb 3 ’27, 14 days later than planned. a is 14 days late, and launch waits on it.");
  });

  it("goes, and leaves the document as it was", () => {
    expect(clearBaseline(setBaseline(plan(), early))).toEqual(plan());
    const p = plan();
    expect(clearBaseline(p)).toBe(p);
    const undated = doc([task("a")]);
    expect(setBaseline(undated)).toBe(undated);
  });
});

describe("moving later work along", () => {
  it("gives what is in the way the first dates that aren't, and nothing else", () => {
    const p = plan();
    const late = doc(p.nodes.map((n) => (n.id === "a" ? { ...n, date: "2027-01-13" } : n)), p.edges as Edge[]);
    const { doc: next, moved } = moveLaterWork(late);
    expect(moved).toEqual(["b", "launch"]);
    expect(next.nodes.find((n) => n.id === "b")).toMatchObject({ startDate: "2027-01-14", date: "2027-01-20" });
    expect(next.nodes.find((n) => n.id === "launch")!.date).toBe("2027-01-20");
    expect(moveLaterWork(next).doc).toBe(next);
  });
  it("leaves work under way where it is", () => {
    const p = doc([task("a", "2027-01-04", "2027-01-13"), task("b", "2027-01-11", "2027-01-15", { stage: "in-progress" })], [link("a", "b")]);
    expect(moveLaterWork(p).moved).toEqual([]);
  });
});

describe("what waits on what", () => {
  const two = (more: Partial<Edge>, a: Partial<Node> = {}) => doc([task("a", undefined, undefined, a), task("b")], [link("a", "b", more)]);
  it("blocks a task until the other has started, where that is all it asks", () => {
    expect([...blockedTasks(two({})).keys()]).toEqual(["b"]);
    expect([...blockedTasks(two({ dependency: "start-start" })).keys()]).toEqual(["b"]);
    expect([...blockedTasks(two({ dependency: "start-start" }, { stage: "in-progress" })).keys()]).toEqual([]);
    expect([...blockedTasks(two({ dependency: "start-start" }, { progress: 10 })).keys()]).toEqual([]);
    expect([...blockedTasks(two({ dependency: "finish-finish" })).keys()]).toEqual([]);
    expect([...blockedTasks(two({ dependency: "start-finish" })).keys()]).toEqual([]);
    // Joined both ways, the stricter holds.
    const both = two({});
    expect([...blockedTasks({ ...both, edges: [...both.edges, link("a", "b", { id: "two", dependency: "start-start" })], nodes: both.nodes.map((n) => (n.id === "a" ? { ...n, stage: "x" } : n)) }).keys()]).toEqual(["b"]);
  });
  it("reaches a milestone that waits only for a start", () => {
    const p = doc([task("a", undefined, undefined, { progress: 5 }), mile("m")], [link("a", "m", { dependency: "start-start" })]);
    expect(workDone(p).get("m")).toBe(true);
    expect(workDone(doc([...p.nodes], [link("a", "m")])).get("m")).toBe(false);
  });
  it("counts a task part done as started, and for its part", () => {
    const p = doc([task("a", undefined, undefined, { progress: 50, storyPoints: 4 }), task("b", undefined, undefined, { done: true, storyPoints: 4 })]);
    expect(readyTasks(p).size).toBe(0);
    expect(rollupFraction(planProgress(p))).toBe(0.75);
    expect(planProgress(p)).toMatchObject({ donePoints: 4, points: 8, worked: 6 });
    expect(rollupFraction({ tasks: 4, done: 1, points: 0, donePoints: 0, over: false })).toBe(0.25);
  });
});

describe("said and stored", () => {
  it("says a line's timing in words, and nothing for the usual one", () => {
    expect(dependencyText({})).toBe("");
    expect(dependencyText({ dependency: "nonsense" })).toBe("");
    expect(dependencyText({ lag: 2 })).toBe("+2 days");
    expect(dependencyText({ dependency: "start-start", lag: -1 })).toBe("start to start, −1 day");
    expect(lineWhen({ date: "2027-01-01", lag: 1 })).toBe("2027-01-01 · +1 day");
    expect(lineWhen({})).toBeUndefined();
  });
  it("reads numbers as people write them, and drops the rest", () => {
    expect([normalizeLag("3"), normalizeLag(0), normalizeLag(-2.9), normalizeLag("soon"), normalizeLag(99999)]).toEqual([3, undefined, -2, undefined, undefined]);
    expect([normalizeProgress("40%"), normalizeProgress(0), normalizeProgress(33.4), normalizeProgress(101), normalizeProgress(-1), normalizeProgress("")]).toEqual([40, 0, 33, undefined, undefined, undefined]);
  });
});
