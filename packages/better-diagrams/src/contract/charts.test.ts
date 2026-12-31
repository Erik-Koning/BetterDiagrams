/**
 * Charts: axes and values as they are read, where a box stands for what it
 * says, reading a moved box's value back, and the edits that keep the two in
 * step.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { arrangeBest } from "./arrange";
import { CHART_STARTERS, changeBands, chartFromLanes, followCharts, putOnChart, roomForCharts } from "./chart-edit";
import { besideOnChart, chartHeads, chartPlan, chartSize, isBanded, readCharts, validateAt, validateAxes, valueProblem, valuesAt } from "./charts";
import { copyFragment, pasteFragment } from "./clipboard";
import { autoLayout } from "./layout";
import { lintLayout } from "./layout-lint";
import { lintTemplate } from "./lint";
import { mainMethod } from "./methods";
import { fromReactFlow, toReactFlow, validateTemplate, type DiagramNode, type DiagramTemplate } from "./schema";
import { validateTemplateReport } from "./validation-report";

const doc = (nodes: unknown[], edges: unknown[] = []): DiagramTemplate => validateTemplate({ version: 1, nodes, edges } as never);
const at = (t: DiagramTemplate, id: string): DiagramNode => t.nodes.find((n) => n.id === id)!;
const middle = (n: DiagramNode) => ({ x: n.x + n.w / 2, y: n.y + n.h / 2 });
const chart = (axes: unknown, extra: Record<string, unknown> = {}) => ({ id: "c", kind: "chart", label: "Chart", axes, ...extra });
const point = (id: string, x: unknown, y: unknown, extra: Record<string, unknown> = {}) => ({ id, label: id, kind: "chart-point", parentId: "c", at: { x, y }, ...extra });
const note = (id: string, x: unknown, y: unknown, extra: Record<string, unknown> = {}) => ({ id, label: id, kind: "chart-note", parentId: "c", at: { x, y }, ...extra });
const example = (name: string): DiagramTemplate => validateTemplate(JSON.parse(readFileSync(`../../templates/examples/methods/${name}.json`, "utf8")));
const table = { x: { bands: ["One", "Two", "Three"] }, y: { bands: ["Top", "Foot"] } };
/** What the canvas does with a move: the boxes on it, read back into a document. */
const moved = (t: DiagramTemplate, id: string, by: { x: number; y: number }): DiagramTemplate => {
  const flow = toReactFlow(t);
  const nodes = flow.nodes.map((n) => ({ ...n, measured: { width: at(t, n.id).w, height: at(t, n.id).h }, ...(n.id === id ? { position: { x: n.position.x + by.x, y: n.position.y + by.y } } : {}) }));
  return fromReactFlow(nodes as never, flow.edges as never, { base: t });
};

describe("axes and values, as they are read", () => {
  it("takes a ready-made chart by name, and what is given beside it", () => {
    expect(validateAxes("journey").y.bands!.map((b) => b.name)).toEqual(["Doing", "Thinking", "Feeling", "Pains", "Ideas"]);
    const own = validateAxes({ use: "journey", x: { bands: ["Search", "Book"] } });
    expect(own.x.bands!.map((b) => b.name)).toEqual(["Search", "Book"]);
    expect(own.y.bands).toHaveLength(5);
    expect(validateAxes("nonsense")).toEqual(validateAxes(undefined));
  });

  it("names every band once, and puts a scale's stages in order", () => {
    expect(validateAxes({ x: { bands: ["A", "a", "A"] } }).x.bands!.map((b) => b.name)).toEqual(["A", "a 2", "A 3"]);
    const stages = validateAxes("wardley").x.bands!;
    expect(stages.slice(0, 3).map((b) => b.until)).toEqual([0.175, 0.4, 0.7]);
    expect(isBanded(validateAxes("wardley").x)).toBe(false);
    expect(isBanded(validateAxes("journey").x)).toBe(true);
  });

  it("reads numbers written as text, clamps a level, and says what a chart can't place", () => {
    expect(validateAt({ x: 0.4, y: "Doing", level: 7 })).toMatchObject({ x: 0.4, y: "Doing", level: 1 });
    expect(validateAt("x")).toBeUndefined();
    expect(at(doc([chart("quadrant"), point("a", "0.4", 0.5)]), "a").at).toEqual({ x: 0.4, y: 0.5 });
    // A column can be called by a number, which is its name.
    expect(at(doc([chart({ x: { bands: [2025, 2026] } }), point("a", 2026, 0.5)]), "a").at).toEqual({ x: "2026", y: 0.5 });
    const { x, y } = validateAxes({ use: "journey", x: { min: 0, max: 10 } });
    expect(valueProblem(x, 4)).toBeNull();
    expect(valueProblem(x, 40)).toBe("outside");
    expect(valueProblem(x, "soon")).toBe("unknown");
    expect(valueProblem(y, "doing")).toBeNull();
    expect(valueProblem(y, "Selling")).toBe("unknown");
    expect(valueProblem(y, undefined)).toBe("missing");
  });

  it("reports what it repaired, and keeps a value the chart hasn't got for the checks to point at", () => {
    const { issues } = validateTemplateReport({
      version: 1,
      edges: [],
      nodes: [chart({ use: "journy", x: { bands: ["One"], colour: "red" } }), note("a", "Two", 0.5), point("b", "One", 3), { id: "s", label: "S", kind: "service", axes: "quadrant", at: { x: 1 } }],
    });
    const said = issues.map((i) => `${i.path} ${i.message}`).join("\n");
    expect(said).toMatch(/\/nodes\/0\/axes\/use .*isn't/);
    expect(said).toMatch(/"colour" isn't a axis property|"colour" isn't/);
    expect(said).not.toMatch(/nodes\/[12]\//);
    expect(at(doc([chart("quadrant"), point("b", 0.5, 3)]), "b").at).toEqual({ x: 0.5, y: 3 });
    expect(said).toMatch(/\/nodes\/3\/axes "axes" applies to a chart only/);
    expect(said).toMatch(/\/nodes\/3\/at "at" says what a box in a chart is worth/);
  });
});

describe("a box stands where its value says", () => {
  it("places points on a scale in proportion, up being more", () => {
    const t = doc([chart("quadrant"), point("lo", 0, 0), point("mid", 0.5, 0.5), point("hi", 1, 1)]);
    const [lo, mid, hi] = ["lo", "mid", "hi"].map((id) => middle(at(t, id)));
    expect(mid.x).toBeCloseTo((lo.x + hi.x) / 2, 0);
    expect(mid.y).toBeCloseTo((lo.y + hi.y) / 2, 0);
    expect(hi.y).toBeLessThan(lo.y);
    expect(at(t, "c")).toMatchObject(chartSize("quadrant"));
  });

  it("moves points apart whose names would run together, and leaves their values", () => {
    const t = doc([chart("quadrant"), point("Alpha release", 0.5, 0.5), point("Alpha rollout", 0.51, 0.5)]);
    const [a, b] = ["Alpha release", "Alpha rollout"].map((id) => at(t, id));
    expect(Math.abs(a.x - b.x) > 60 || Math.abs(a.y - b.y) >= 28).toBe(true);
    expect([a.at!.x, b.at!.x]).toEqual([0.5, 0.51]);
  });

  it("grows a row to hold what is stacked in one of its cells", () => {
    const one = doc([chart(table), note("a", "One", "Top")]);
    const four = doc([chart(table), ...["a", "b", "c1", "d"].map((id) => note(id, "One", "Top")), note("z", "Two", "Foot")]);
    const cell = ["a", "b", "c1", "d"].map((id) => at(four, id));
    for (let i = 1; i < cell.length; i++) expect(cell[i].y).toBeGreaterThanOrEqual(cell[i - 1].y + cell[i - 1].h);
    expect(at(four, "z").y).toBeGreaterThan(cell[3].y + cell[3].h);
    expect(at(one, "c").h).toBeLessThanOrEqual(at(four, "c").h);
  });

  it("raises a box on a curve by its level", () => {
    const t = doc([chart("journey"), note("d", "Discover", "Doing"), point("low", 0, "Feeling", { at: { x: validateAxes("journey").x.bands![0].name, y: "Feeling", level: 0 } }), point("high", 0, "Feeling", { at: { x: validateAxes("journey").x.bands![1].name, y: "Feeling", level: 1 } })]);
    expect(at(t, "high").y).toBeLessThan(at(t, "low").y - 40);
  });

  it("reads back as it was written, and is the same drawn twice", () => {
    for (const name of ["quadrant", "journey-map", "service-blueprint", "wardley-map"]) {
      const t = example(name);
      expect(validateTemplate(JSON.parse(JSON.stringify(t)))).toEqual(t);
      expect(lintLayout(t).score).toBe(100);
      expect(lintTemplate(t)).toEqual([]);
    }
  });

  it("knows its place from a value and its value from a place", () => {
    const t = doc([chart(table), note("a", "Two", "Foot")]);
    const c = at(t, "c");
    const plan = chartPlan(c, [{ ...at(t, "a") }]);
    const m = middle(at(t, "a"));
    expect(valuesAt(c.axes!, plan, m)).toMatchObject({ x: "Two", y: "Foot" });
    expect(chartHeads(c.axes!, plan).map((h) => h.name)).toEqual(["One", "Two", "Three", "Top", "Foot"]);
  });
});

describe("moving, resizing and arranging", () => {
  it("reads a dragged box's new value, and nobody else's changes", () => {
    const t = doc([chart("quadrant"), point("a", 0.2, 0.2), point("b", 0.8, 0.8)]);
    const across = middle(at(t, "b")).x - middle(at(t, "a")).x;
    const next = moved(t, "a", { x: across / 2, y: 0 });
    expect(at(next, "a").at!.x as number).toBeCloseTo(0.5, 1);
    expect(at(next, "a").at!.y as number).toBeCloseTo(0.2, 1);
    expect(at(next, "b").at).toEqual({ x: 0.8, y: 0.8 });
  });

  it("puts a box dropped in another cell in that cell", () => {
    const t = doc([chart(table), note("a", "One", "Top"), note("b", "Three", "Foot")]);
    const by = { x: middle(at(t, "b")).x - middle(at(t, "a")).x, y: middle(at(t, "b")).y - middle(at(t, "a")).y };
    expect(at(moved(t, "a", by), "a").at).toEqual({ x: "Three", y: "Foot" });
  });

  it("keeps every value when the chart is resized", () => {
    const t = doc([chart("quadrant"), point("a", 0.25, 0.75)]);
    const wide = t.nodes.map((n) => (n.id === "c" ? { ...n, w: 1200, h: 900 } : n));
    const next = followCharts(t, { ...t, nodes: wide });
    expect(at(next, "a").at).toEqual({ x: 0.25, y: 0.75 });
    expect(middle(at(next, "a")).x).toBeGreaterThan(middle(at(t, "a")).x + 40);
    expect(readCharts(t.nodes, wide).find((n) => n.id === "a")!.at).toEqual({ x: 0.25, y: 0.75 });
  });

  it("is one box to every arrangement: nothing leaves its value", () => {
    const t = doc(
      [chart("quadrant"), point("a", 0.1, 0.9), point("b", 0.9, 0.1), { id: "s1", label: "S1", kind: "service" }, { id: "s2", label: "S2", kind: "service" }],
      [{ id: "e1", source: "s1", target: "a" }, { id: "e2", source: "a", target: "s2" }],
    );
    const values = t.nodes.map((n) => n.at);
    for (const out of [autoLayout(t), arrangeBest(t).template]) {
      expect(t.nodes.map((n) => at(out, n.id).at)).toEqual(values);
      const [c, a] = [at(out, "c"), at(out, "a")];
      expect(middle(a).x / c.w).toBeLessThan(0.3);
      expect(middle(a).y / c.h).toBeLessThan(0.35);
      for (const s of [at(out, "s1"), at(out, "s2")]) expect(s.x + s.w <= c.x || c.x + c.w <= s.x || s.y + s.h <= c.y || c.y + c.h <= s.y).toBe(true);
    }
  });
});

describe("changing one", () => {
  const t = doc([chart(table), note("a", "One", "Top"), note("b", "Two", "Top"), note("z", "Three", "Foot")]);
  const names = (d: DiagramTemplate, which: "x" | "y" = "x") => at(d, "c").axes![which].bands!.map((b) => b.name);

  it("renames a column with its boxes, and moves one with them", () => {
    const renamed = changeBands(t, "c", "x", { type: "rename", index: 0, name: "First" })!;
    expect(names(renamed)).toEqual(["First", "Two", "Three"]);
    expect(at(renamed, "a").at!.x).toBe("First");
    const last = changeBands(t, "c", "x", { type: "move", index: 0, to: 2 })!;
    expect(names(last)).toEqual(["Two", "Three", "One"]);
    expect(at(last, "a").x).toBeGreaterThan(at(last, "z").x);
  });

  it("adds a column where it is asked, and hands a removed one's boxes to the one beside it", () => {
    const added = changeBands(t, "c", "x", { type: "add", after: 0, name: "Between" })!;
    expect(names(added)).toEqual(["One", "Between", "Two", "Three"]);
    expect(at(added, "b").at!.x).toBe("Two");
    const gone = changeBands(t, "c", "x", { type: "remove", index: 1 })!;
    expect(names(gone)).toEqual(["One", "Three"]);
    expect(names(gone)).toContain(at(gone, "b").at!.x);
    expect(changeBands(doc([chart({ x: { bands: ["Only"] }, y: table.y })]), "c", "x", { type: "remove", index: 0 })).toBeNull();
  });

  it("hands a removed row's boxes to a row of words rather than to the curve beside it", () => {
    const journey = doc([chart("journey"), note("a", "Before", "Pains")]);
    expect(at(changeBands(journey, "c", "y", { type: "remove", index: 3 })!, "a").at).toEqual({ x: "Before", y: "Ideas" });
  });

  it("puts a box on a chart from anywhere, and leaves what it doesn't say as it was", () => {
    const out = doc([chart("quadrant"), point("a", 0.2, 0.7), { id: "s", label: "S", kind: "service", x: 2000, y: 0 }]);
    const next = putOnChart(out, "a", "c", { x: 0.6 })!;
    expect(at(next, "a").at).toEqual({ x: 0.6, y: 0.7 });
    const on = putOnChart(out, "s", "c", { x: 0.9 })!;
    expect(at(on, "s")).toMatchObject({ parentId: "c", at: { x: 0.9, y: 0.5 } });
    expect(putOnChart(out, "c", "c", {})).toBeNull();
    expect(putOnChart({ ...out, nodes: out.nodes.map((n) => (n.id === "a" ? { ...n, locked: true } : n)) }, "a", "c", { x: 1 })).toBeNull();
  });

  it("pastes a copy back on its chart, a step along, and beside it on a document without one", () => {
    const q = doc([chart("quadrant"), point("a", 0.4, 0.4)]);
    const copy = copyFragment(q, ["a"]);
    const back = pasteFragment(q, copy, { makeId: (p) => `${p}2` });
    expect(at(back.template, back.idMap.a)).toMatchObject({ parentId: "c", at: { x: 0.44, y: 0.34 } });
    const away = pasteFragment(doc([]), copy, { makeId: (p) => `${p}2` });
    expect(at(away.template, away.idMap.a).parentId ?? null).toBeNull();
    expect(at(away.template, away.idMap.a).at).toBeUndefined();
    expect(besideOnChart(validateAxes("quadrant"), { x: 0.99, y: 0.01 })).toEqual({ x: 0.95, y: 0.07 });
  });

  it("turns a Wardley map drawn with lanes into a chart, each part in its stage", () => {
    const lane = (id: string, label: string, x: number) => ({ id, label, kind: "lane", x, y: 0, w: 200, h: 600 });
    const part = (id: string, parentId: string, y: number, extra = {}) => ({ id, label: id, kind: "wardley-component", parentId, x: 80, y, ...extra });
    const old = doc(
      [lane("s1", "Genesis", 0), lane("s2", "Custom built", 200), lane("s3", "Product (+rental)", 400), lane("s4", "Commodity (+utility)", 600), part("blend", "s1", 300), part("cup", "s3", 80), part("power", "s4", 520)],
      [{ id: "e", source: "cup", target: "power", relation: "wardley-needs", style: "solid", color: "slate" }],
    );
    const next = chartFromLanes(old)!;
    expect(next.nodes.filter((n) => n.kind === "lane")).toEqual([]);
    const map = next.nodes.find((n) => n.kind === "chart")!;
    expect(map.axes!.use).toBe("wardley");
    const [blend, cup, power] = ["blend", "cup", "power"].map((id) => at(next, id).at! as { x: number; y: number });
    expect(blend.x).toBeLessThan(0.175);
    expect(cup.x).toBeGreaterThan(0.4);
    expect(cup.x).toBeLessThan(0.7);
    expect(power.x).toBeGreaterThan(0.7);
    expect(cup.y).toBeGreaterThan(power.y);
    expect(next.edges.map((e) => e.routing)).toEqual(["straight"]);
    expect(chartFromLanes(example("quadrant"))).toBeNull();
  });
});

describe("what the checks and the notation say", () => {
  it("finds a value the chart doesn't have, and asks no point for a connection", () => {
    const t = doc([chart(table), note("a", "Four", "Top"), note("b", "One", "Foot")]);
    const found = lintTemplate(t).map((i) => `${i.rule}: ${i.message}`);
    expect(found).toEqual(['chart-values: "a": no column called "Four"']);
  });

  it("goes by the pack its boxes are of, whatever the frame", () => {
    expect(mainMethod(example("wardley-map"))?.id).toBe("wardley");
    expect(mainMethod(example("journey-map"))?.id).toBe("chart");
  });

  it("starts each ready-made chart as itself", () => {
    expect(CHART_STARTERS.map((s) => s.axes.use)).toEqual(["quadrant", "wardley", "journey", "blueprint"]);
  });

  it("dresses a line that says only what it is, straight on a chart and as the document's are elsewhere", () => {
    const [on] = doc([chart("wardley"), point("a", 0.2, 0.8, { kind: "wardley-component" }), point("b", 0.8, 0.2, { kind: "wardley-component" })], [{ source: "a", target: "b", relation: "wardley-needs" }]).edges;
    expect(on.routing).toBe("straight");
    const [off] = doc([{ id: "a", kind: "wardley-component" }, { id: "b", kind: "wardley-component" }], [{ source: "a", target: "b", relation: "wardley-needs" }]).edges;
    expect(off.routing).toBeUndefined();
  });
});

describe("a chart that grows", () => {
  it("moves the step beside it, and the event on that step's edge with it", () => {
    const doc = validateTemplate({
      version: 1,
      nodes: [
        { id: "c", label: "Chart", kind: "chart", x: 0, y: 0, w: 640, h: 480, axes: { x: { title: "X" }, y: { title: "Y" } } },
        { id: "step", label: "Step", kind: "bpmn-task", x: 700, y: 100, w: 170, h: 76 },
        { id: "late", label: "Late", kind: "bpmn-catch", attached: { to: "step" } },
      ],
      edges: [],
    } as unknown as DiagramTemplate);
    const grown = roomForCharts(doc, { ...doc, nodes: doc.nodes.map((n) => (n.id === "c" ? { ...n, w: 900 } : n)) });
    const [was, now] = [doc, grown].map((d) => (id: string) => d.nodes.find((n) => n.id === id)!);
    expect(now!("step").x).toBeGreaterThan(900);
    expect(now!("late").x - was!("late").x).toBe(now!("step").x - was!("step").x);
  });
});
