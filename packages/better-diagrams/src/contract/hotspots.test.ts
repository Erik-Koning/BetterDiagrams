import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { addHotspotNumber, hotspotCsv, hotspotHeadline, hotspotView, setHotspotValue, type HotspotOptions } from "./hotspots";
import { validateTemplate, type DiagramTemplate } from "./schema";

type Extra = Record<string, unknown>;
const node = (id: string, more: Extra = {}) => ({ id, label: id.toUpperCase(), kind: "service", ...more });
const doc = (nodes: Extra[], lines: Array<string | Extra>, more: Extra = {}): DiagramTemplate =>
  validateTemplate({
    version: 1,
    nodes,
    edges: lines.map((l, i) => {
      if (typeof l !== "string") return { id: `e${i}`, ...l };
      const [source, target] = l.split(">");
      return { id: `e${i}`, source, target };
    }),
    ...more,
  });
const reach = (t: DiagramTemplate, opts?: HotspotOptions) => Object.fromEntries(hotspotView(t, opts).rows.map((r) => [r.id, [...r.reach].sort().join(" ")]));

describe("what relies on an element", () => {
  it("is everything that uses it, near or far, once each and never itself", () => {
    // Two ways from a to d, and a loop between c and d.
    const view = hotspotView(doc([node("a"), node("b"), node("c"), node("d")], ["a>b", "a>c", "b>d", "c>d", "d>c"]));
    const d = view.rows.find((r) => r.id === "d")!;
    expect([...d.direct].sort()).toEqual(["b", "c"]);
    expect([...d.reach].sort()).toEqual(["a", "b", "c"]);
    expect(view.rows.find((r) => r.id === "a")!.reach).toEqual([]);
    expect(view.arrows).toBe("uses");
  });

  it("is what comes after it in a plan and a process, or whichever is said", () => {
    const plan = doc([node("design", { kind: "task" }), node("build", { kind: "task" }), node("ship", { kind: "task" })], ["design>build", "build>ship"]);
    expect(reach(plan)).toEqual({ design: "build ship", build: "ship", ship: "" });
    expect(reach(plan, { arrows: "uses" })).toEqual({ design: "", build: "design", ship: "build design" });
    const flow = doc([node("a", { kind: "process" }), node("b", { kind: "decision" })], ["a>b"]);
    expect(reach(flow)).toEqual({ a: "b", b: "" });
    // One line of each in one document is read one of each way.
    const mixed = hotspotView(doc([node("a"), node("b"), node("s", { kind: "process" }), node("t", { kind: "process" })], ["a>b", "s>t"]));
    expect(mixed.arrows).toBe("mixed");
  });

  it("goes by the relationship where that says which way: upstream feeds, partners lean on each other, separate ways don't", () => {
    const t = (relation: string) => reach(doc([node("a"), node("b")], [{ source: "a", target: "b", relation }]));
    expect(t("ddd-conformist")).toEqual({ a: "b", b: "" });
    expect(t("ddd-partnership")).toEqual({ a: "b", b: "a" });
    expect(t("ddd-separate-ways")).toEqual({ a: "", b: "" });
    expect(t("uml-dependency")).toEqual({ a: "", b: "a" });
  });

  it("passes through a point and a group's own lines, and doesn't make a group's members lean on each other", () => {
    const t = doc(
      [node("web"), node("g", { kind: "group" }), node("m", { parentId: "g" }), node("n", { parentId: "g" }), node("db"), node("p", { kind: "point" }), node("log")],
      ["web>g", "g>db", "m>p", "p>log"],
    );
    expect(reach(t)).toEqual({ web: "", m: "web", n: "web", db: "m n web", log: "m web" });
    expect(hotspotView(t).others).toBe(4);
  });

  it("counts a line drawn to a part inside a box as the box's, and inside a box counts who outside relies on the part", () => {
    const t = doc([node("web"), node("api"), node("auth", { parentId: "api" }), node("mail", { parentId: "api" }), node("batch")], ["web>auth", "batch>mail", "mail>auth"]);
    expect(reach(t)).toEqual({ web: "", api: "batch web", batch: "" });
    const within = hotspotView(t, { focusId: "api" });
    expect(within.rows.map((r) => r.id).sort()).toEqual(["auth", "mail"]);
    expect([...within.rows.find((r) => r.id === "auth")!.reach].sort()).toEqual(["batch", "mail", "web"]);
    expect(within.names.batch).toBe("BATCH");
    // Only rows have arcs.
    expect(within.links).toEqual([{ from: "mail", to: "auth" }]);
  });

  it("counts people without ranking them, and leaves out notes and finished work", () => {
    const t = doc([node("u", { kind: "actor" }), node("web"), node("note", { kind: "text" })], ["u>web"]);
    expect(reach(t)).toEqual({ web: "u" });
    const plan = hotspotView(doc([node("a", { kind: "task", done: true }), node("b", { kind: "task" }), node("c", { kind: "task" })], ["a>b", "b>c"]));
    expect(plan.rows.map((r) => r.id)).toEqual(["b", "c"]);
    expect(plan.finished).toBe(1);
  });
});

describe("the order", () => {
  it("starts a plan with a task that can be started, and says what the biggest one waits on", () => {
    const task = (id: string, storyPoints: number, more: Extra = {}) => node(id, { kind: "task", storyPoints, ...more });
    const plan = doc([task("setup", 2), task("move", 8), task("test", 3), task("ask", 13, { gates: [{ id: "ok", label: "Sign-off" }] })], ["setup>move", "move>test"]);
    const view = hotspotView(plan);
    expect(view.rows.map((r) => [r.id, r.rank, r.waitsOn])).toEqual([["setup", 1, undefined], ["move", 2, ["setup"]], ["ask", 3, []], ["test", 4, ["move"]]]);
    expect(hotspotHeadline(view)).toBe("Start with SETUP: story points 2, and 2 of the 3 others rely on it. ASK has the most (13), but is waiting.");
    // By the number alone it is only the number.
    expect(hotspotView(plan, { order: "number" }).rows[0]!.id).toBe("ask");
    const move = doc([task("setup", 2), task("move", 8)], ["setup>move"]);
    expect(hotspotHeadline(hotspotView(move))).toContain("MOVE has the most (8), but is waiting on SETUP.");
  });

  const services = (values: Record<string, number>, key = "incidents") =>
    doc(["web", "app", "search", "tokens", "orders"].map((id) => node(id, id in values ? { data: { [key]: values[id] } } : {})), ["web>search", "web>orders", "app>orders", "orders>tokens"]);

  it("starts with what has a lot and is leaned on a lot, and says why the longest bar isn't it", () => {
    const view = hotspotView(services({ web: 1, app: 1, search: 12, tokens: 9, orders: 2 }));
    expect(view.number).toMatchObject({ id: "data.incidents", label: "Incidents", count: 5 });
    expect(view.rows.slice(0, 2).map((r) => [r.id, r.rank])).toEqual([["tokens", 1], ["search", 2]]);
    expect(hotspotHeadline(view)).toBe("Start with TOKENS: incidents 9, and 3 of the 4 others rely on it. SEARCH has the most (12), but only 1 relies on it.");
    expect(hotspotView(services({ web: 1, search: 12, tokens: 9 }), { order: "number" }).rows[0]!.id).toBe("search");
    expect(hotspotView(services({ web: 1, search: 12, tokens: 9 }), { order: "reach" }).rows[0]!.id).toBe("tokens");
  });

  it("turns round for a number where more is better, told from its name or said", () => {
    const t = services({ web: 90, app: 80, search: 20, tokens: 30, orders: 95 }, "testCoverage");
    expect(hotspotView(t)).toMatchObject({ lowIsWorse: true });
    expect(hotspotView(t).rows[0]!.id).toBe("tokens");
    expect(hotspotView(t, { lowIsWorse: false }).rows[0]!.id).toBe("orders");
  });

  it("keeps an element with no number apart from one with nothing, and says when few have one", () => {
    const view = hotspotView(services({ tokens: 3, orders: 0 }));
    expect(view.rows.find((r) => r.id === "web")).not.toHaveProperty("value");
    expect(view.rows.find((r) => r.id === "web")).not.toHaveProperty("rank");
    expect(view.rows.find((r) => r.id === "orders")).toMatchObject({ value: 0, rank: 2 });
    expect(view.rows.map((r) => r.id).slice(0, 2)).toEqual(["tokens", "orders"]);
    expect(hotspotHeadline(view)).toMatch(/^Of the 2 with a number, start with TOKENS/);
  });

  it("counts the lines when the document has no numbers, and claims no more than that", () => {
    const view = hotspotView(services({}));
    expect(view.number).toMatchObject({ id: "lines", counted: true });
    expect(hotspotHeadline(view)).toMatch(/^Most rides on ORDERS: lines 3, /);
  });

  it("has nothing to say about an empty level, one element, or numbers that are all nothing", () => {
    expect(hotspotView(doc([], []))).toMatchObject({ rows: [], others: 0, maxValue: 0, arrows: null });
    expect(hotspotHeadline(hotspotView(doc([], [])))).toBeNull();
    expect(hotspotHeadline(hotspotView(doc([node("a", { data: { n: 4 } })], [])))).toBeNull();
    expect(hotspotHeadline(hotspotView(services({ web: 0, app: 0 })))).toBeNull();
    expect(hotspotView(services({ web: 1 }), { focusId: "gone", number: "data.gone" }).number.id).toBe("data.incidents");
  });

  it("reads story points, and a metric inside the element with its unit, and ignores what isn't a number", () => {
    const t = doc(
      [node("a", { data: { owner: "Ana", bad: "7", ok: true } }), node("cost", { kind: "metric", label: "Cost", parentId: "a", data: { value: 12.4, unit: "$" } }), node("b", { kind: "task", storyPoints: 5 })],
      [],
    );
    const view = hotspotView(t, { number: "metric:Cost" });
    expect(view.numbers.map((n) => n.id)).toEqual(["storyPoints", "metric:Cost", "lines"]);
    expect(view.number).toMatchObject({ unit: "$" });
    expect(view.rows.find((r) => r.id === "a")).toMatchObject({ value: 12.4, parts: 0 });
  });
});

describe("typing the numbers in", () => {
  const t = doc([node("a", { data: { owner: "Ana" } }), node("b")], ["a>b"]);

  it("makes a declared field that survives, gives each its value, and takes it back", () => {
    const added = addHotspotNumber(t, " Error rate ")!;
    expect(added.id).toBe("data.errorRate");
    expect(added.template.settings?.dataFields).toEqual([{ key: "errorRate", label: "Error rate", type: "number" }]);
    // Named again it is the same one, and so it is not made twice.
    expect(addHotspotNumber(added.template, "error rate")).toEqual({ template: added.template, id: "data.errorRate" });
    const { number } = hotspotView(added.template, { number: added.id });
    expect(number).toMatchObject({ id: "data.errorRate", count: 0 });
    const set = validateTemplate(setHotspotValue(added.template, "a", number, 0));
    expect(set.nodes[0]!.data).toEqual({ owner: "Ana", errorRate: 0 });
    expect(set.settings?.dataFields).toHaveLength(1);
    expect(validateTemplate(setHotspotValue(set, "a", number, undefined)).nodes[0]!.data).toEqual({ owner: "Ana" });
    expect(t.nodes[0]!.data).toEqual({ owner: "Ana" });
  });

  it("refuses what can't be one, and leaves a counted number alone", () => {
    expect(addHotspotNumber(t, " — ")).toBeNull();
    expect(addHotspotNumber(t, "constructor")).toBeNull();
    const text = { ...t, settings: { ...t.settings, dataFields: [{ key: "owner", type: "text" as const }] } };
    expect(addHotspotNumber(text, "Owner")).toBeNull();
    const lines = hotspotView(t).number;
    expect(setHotspotValue(t, "a", lines, 3)).toBe(t);
    expect(setHotspotValue(t, "gone", { id: "data.x", key: "x", label: "X", count: 0 }, 3)).toBe(t);
  });
});

it("ranks the example the README opens with", () => {
  const example = validateTemplate(JSON.parse(readFileSync(new URL("../../../../templates/examples/where-to-start.json", import.meta.url), "utf8")));
  const view = hotspotView(example);
  expect(hotspotHeadline(view)).toBe("Start with Token service: incidents 9, and 6 of the 11 others rely on it. Search has the most (12), but only 3 rely on it.");
  expect(hotspotCsv(view).split("\r\n")[1]).toBe('1,Token service,9,6,3,"Checkout; Orders; Refunds; Web shop; Mobile app; Buyer",,,tokens');
});
