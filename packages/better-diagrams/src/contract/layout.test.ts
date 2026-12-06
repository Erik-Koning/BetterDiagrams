/**
 * Arrange modes: "flow" (the default, left to right by proximity) and
 * "untangle" (the same skeleton, optimised so lines neither cross each other
 * nor run through boxes they do not touch).
 */
import { describe, expect, it } from "vitest";
import { autoLayout, hasOverlaps } from "./layout";
import { autoPlace } from "./arrange";
import { directedLayout } from "./directed";
import { ARRANGE_FIXTURES } from "./arrange.fixtures";
import { lintLayout } from "./layout-lint";
import { validateTemplate, type DiagramNode, type DiagramTemplate } from "./schema";

const node = (id: string, over: Partial<DiagramNode> = {}) => ({
  id,
  label: id.toUpperCase(),
  kind: "service",
  icon: "box",
  description: "",
  parentId: null,
  x: 0,
  y: 0,
  w: 170,
  h: 76,
  ...over,
});
const edge = (source: string, target: string) => ({
  id: `${source}-${target}`,
  source,
  target,
  label: "",
  style: "solid",
  color: "slate",
});

const doc = (
  nodes: ReturnType<typeof node>[],
  edges: ReturnType<typeof edge>[],
  extra: Record<string, unknown> = {},
): DiagramTemplate => validateTemplate({ version: 1, nodes, edges, ...extra });

type Pt = { x: number; y: number };
const centreOf = (t: DiagramTemplate, id: string): Pt => {
  const n = t.nodes.find((x) => x.id === id)!;
  return { x: n.x + n.w / 2, y: n.y + n.h / 2 };
};
/** Do two segments properly cross (touching at an endpoint does not count)? */
const cross = (a: Pt, b: Pt, c: Pt, d: Pt): boolean => {
  const orient = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return o1 * o2 < 0 && o3 * o4 < 0;
};
/** Does the centre-to-centre line of an edge pass through a box it does not touch? */
const lineThroughBox = (t: DiagramTemplate, source: string, target: string, id: string): boolean => {
  const a = centreOf(t, source);
  const b = centreOf(t, target);
  const n = t.nodes.find((x) => x.id === id)!;
  // Liang–Barsky clip of the segment against the box.
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const checks: Array<[number, number]> = [
    [-dx, a.x - n.x],
    [dx, n.x + n.w - a.x],
    [-dy, a.y - n.y],
    [dy, n.y + n.h - a.y],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 > t1) return false;
  }
  return true;
};
/** Every pair of lines (centre to centre) that cross. */
const crossings = (t: DiagramTemplate): number => {
  let n = 0;
  for (let i = 0; i < t.edges.length; i += 1) {
    for (let j = i + 1; j < t.edges.length; j += 1) {
      const p = t.edges[i]!;
      const q = t.edges[j]!;
      if (new Set([p.source, p.target, q.source, q.target]).size < 4) continue;
      if (cross(centreOf(t, p.source), centreOf(t, p.target), centreOf(t, q.source), centreOf(t, q.target))) n += 1;
    }
  }
  return n;
};

describe("arrange modes", () => {
  it("auto is the default, and naming it changes nothing", () => {
    const t = doc([node("a"), node("b"), node("c")], [edge("a", "b"), edge("a", "c")]);
    expect(autoLayout(t, { mode: "auto" })).toEqual(autoLayout(t));
  });

  it("untangle removes a crossing that only re-ordering the first rank can fix", () => {
    // Document order puts a above b above c; x and y are ordered by their
    // predecessors, which ties — so flow leaves a→y crossing b→x. Only
    // moving b (or a and c) in the FIRST rank untangles it, which takes the
    // upward sweep flow does not make.
    const t = doc(
      [node("a"), node("b"), node("c"), node("x"), node("y")],
      [edge("a", "y"), edge("b", "x"), edge("c", "y")],
    );
    expect(crossings(autoLayout(t, { mode: "flow" }))).toBeGreaterThan(0);
    expect(crossings(autoLayout(t, { mode: "untangle" }))).toBe(0);
  });

  it("a line that skips a rank gets a lane of its own", () => {
    // a→b→c plus a→c: with all three on one spine the long line would run
    // straight through b. Flow keeps the lane too, since it shares the skeleton.
    const t = doc([node("a"), node("b"), node("c")], [edge("a", "b"), edge("b", "c"), edge("a", "c")]);
    expect(lineThroughBox(autoLayout(t, { mode: "flow" }), "a", "c", "b")).toBe(false);
    const untangled = autoLayout(t, { mode: "untangle" });
    expect(lineThroughBox(untangled, "a", "c", "b")).toBe(false);
    // Still left to right, still no boxes on top of each other.
    const [a, b, c] = ["a", "b", "c"].map((id) => untangled.nodes.find((n) => n.id === id)!);
    expect(a.x).toBeLessThan(b.x);
    expect(b.x).toBeLessThan(c.x);
    expect(hasOverlaps(untangled)).toBe(false);
  });

  it("pulls a node next to the one thing it feeds instead of stretching the line", () => {
    // a→b→c→d, and x→d: x is a source, but its only line goes to the last
    // rank, so it belongs beside c — not in the first column with a.
    const t = doc(
      [node("a"), node("b"), node("c"), node("d"), node("x")],
      [edge("a", "b"), edge("b", "c"), edge("c", "d"), edge("x", "d")],
    );
    for (const mode of ["flow", "untangle"] as const) {
      const out = autoLayout(t, { mode });
      const at = (id: string) => out.nodes.find((n) => n.id === id)!;
      expect(at("x").x).toBe(at("c").x);
      expect(at("x").x).toBeLessThan(at("d").x);
    }
    // A node with as many lines in as out stays put: nothing is gained.
    const even = doc([node("a"), node("m"), node("z")], [edge("a", "m"), edge("m", "z")]);
    const out = autoLayout(even);
    const xs = ["a", "m", "z"].map((id) => out.nodes.find((n) => n.id === id)!.x);
    expect(xs[0]).toBeLessThan(xs[1]!);
    expect(xs[1]).toBeLessThan(xs[2]!);
  });

  it.each(["untangle", "flow"] as const)("%s parks boxes no line touches after the flow", (mode) => {
    const t = doc([node("lonely"), node("a"), node("b")], [edge("a", "b")]);
    const out = autoLayout(t, { mode });
    const at = (id: string) => out.nodes.find((n) => n.id === id)!;
    expect(at("lonely").x).toBeGreaterThan(at("b").x);
  });

  it.each(["untangle", "flow"] as const)("%s ranks a loop as a flow, not one column", (mode) => {
    // a→b→c→a and a two-way pair: a loop has no first box, and used to land whole in one rank.
    const loop = autoLayout(doc([node("a"), node("b"), node("c")], [edge("a", "b"), edge("b", "c"), edge("c", "a")]), { mode });
    const x = (t: DiagramTemplate, id: string) => t.nodes.find((n) => n.id === id)!.x;
    expect(x(loop, "a")).toBeLessThan(x(loop, "b"));
    expect(x(loop, "b")).toBeLessThan(x(loop, "c"));
    const pair = autoLayout(doc([node("a"), node("b")], [edge("a", "b"), edge("b", "a")]), { mode });
    expect(x(pair, "a")).toBeLessThan(x(pair, "b"));
  });

  it.each(["untangle", "flow"] as const)("%s runs a line that skips a rank through its lane", (mode) => {
    // a→b→c→d plus a→d: the long line gets waypoints past b and c, level, clear of both.
    const t = doc(
      [node("a"), node("b"), node("c"), node("d")],
      [edge("a", "b"), edge("b", "c"), edge("c", "d"), { ...edge("a", "d"), id: "long" }],
    );
    const out = autoLayout(t, { mode });
    const long = out.edges.find((e) => e.id === "long")!;
    expect(long.points?.length).toBeGreaterThanOrEqual(2);
    const ys = long.points!.map((p) => p[1]);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(2);
    for (const id of ["b", "c"]) {
      const box = out.nodes.find((n) => n.id === id)!;
      expect(ys[0]! < box.y || ys[0]! > box.y + box.h).toBe(true);
      expect(lineThroughBox(out, "a", "d", id)).toBe(false);
    }
  });

  it.each(["untangle", "flow"] as const)("%s ranks groups by the lines between what they hold", (mode) => {
    // Every line runs between boxes inside the groups; the groups themselves must still read left to right.
    const group = (id: string) => ({ ...node(id), kind: "group" });
    const inside = (id: string, parentId: string) => ({ ...node(id), parentId });
    const t = doc(
      [group("g1"), group("g2"), group("g3"), inside("a", "g1"), inside("b", "g2"), inside("c", "g3")],
      [edge("a", "b"), edge("b", "c")],
    );
    const out = autoLayout(t, { mode });
    const x = (id: string) => out.nodes.find((n) => n.id === id)!.x;
    expect(x("g1")).toBeLessThan(x("g2"));
    expect(x("g2")).toBeLessThan(x("g3"));
  });

  it.each(["untangle", "flow"] as const)("%s draws a way back as an arc under a straight chain", (mode) => {
    // a→b→c→d and d→a: the return used to run through the ranks and bow the chain.
    const t = doc(
      [node("a"), node("b"), node("c"), node("d")],
      [edge("a", "b"), edge("b", "c"), edge("c", "d"), { ...edge("d", "a"), id: "back" }],
    );
    const out = autoLayout(t, { mode });
    const ys = ["a", "b", "c", "d"].map((id) => out.nodes.find((n) => n.id === id)!.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(1);
    const back = out.edges.find((e) => e.id === "back")!;
    expect(back.start).toMatchObject({ side: "bottom", auto: true });
    expect(back.end).toMatchObject({ side: "bottom", auto: true });
    const bottom = ys[0]! + out.nodes[0]!.h;
    expect(back.points!.every((p) => p[1] > bottom)).toBe(true);
    // Flat along the run: the points between the two corners share one height.
    const run = back.points!.slice(1, -1).map((p) => p[1]);
    expect(Math.max(...run) - Math.min(...run)).toBeLessThan(1);
  });

  it.each(["untangle", "flow"] as const)("%s sends a line between ranks out by the facing sides", (mode) => {
    // b sits up and to the right of a: left to float, the line took a's top and hooked into b's bottom.
    const t = doc([node("a"), node("b"), node("c"), node("d"), node("e")], [edge("a", "b"), edge("a", "c"), edge("a", "d"), edge("a", "e")]);
    for (const e of autoLayout(t, { mode }).edges) {
      expect(e.start).toMatchObject({ side: "right", auto: true });
      expect(e.end).toMatchObject({ side: "left", auto: true });
    }
  });

  it("the document's settings.arrange drives a Tidy that names no mode", () => {
    const nodes = [node("a"), node("b"), node("c")];
    const edges = [edge("a", "b"), edge("b", "c"), edge("a", "c")];
    const stored = doc(nodes, edges, { settings: { arrange: "untangle" } });
    expect(stored.settings).toEqual({ arrange: "untangle" });
    expect(autoLayout(stored).nodes).toEqual(autoLayout(stored, { mode: "untangle" }).nodes);
    // An explicit option still wins over the document.
    expect(autoLayout(stored, { mode: "flow" }).nodes).toEqual(autoLayout(doc(nodes, edges), { mode: "flow" }).nodes);
    // Junk is dropped like any other setting.
    expect(doc(nodes, edges, { settings: { arrange: "spiral" } }).settings).toBeUndefined();
  });

  it("untangle grows a group around its members, lane included", () => {
    const t = doc(
      [
        node("g", { kind: "group", w: 100, h: 100 }),
        node("a", { parentId: "g" }),
        node("b", { parentId: "g" }),
        node("c", { parentId: "g" }),
      ],
      [edge("a", "b"), edge("b", "c"), edge("a", "c")],
      { settings: { arrange: "untangle" } },
    );
    const out = autoLayout(t);
    const g = out.nodes.find((n) => n.id === "g")!;
    for (const id of ["a", "b", "c"]) {
      const n = out.nodes.find((x) => x.id === id)!;
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.y).toBeGreaterThanOrEqual(0);
      expect(n.x + n.w).toBeLessThanOrEqual(g.w);
      expect(n.y + n.h).toBeLessThanOrEqual(g.h);
    }
  });

  it("untangle handles a big tangled graph without overlaps, and stays deterministic", () => {
    const nodes: ReturnType<typeof node>[] = [];
    const edges: ReturnType<typeof edge>[] = [];
    for (let i = 0; i < 60; i += 1) nodes.push(node(`n${i}`));
    // A pseudo-random but fixed wiring, cycles included.
    let seed = 7;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < 120; i += 1) {
      const s = Math.floor(rnd() * 60);
      const d = Math.floor(rnd() * 60);
      if (s !== d) edges.push({ ...edge(`n${s}`, `n${d}`), id: `e${i}` });
    }
    const t = doc(nodes, edges);
    const first = autoLayout(t, { mode: "untangle" });
    expect(hasOverlaps(first)).toBe(false);
    expect(first.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y))).toBe(true);
    expect(autoLayout(t, { mode: "untangle" })).toEqual(first);
    // Fewer crossings than the one-pass flow — the whole point.
    expect(crossings(first)).toBeLessThanOrEqual(crossings(autoLayout(t, { mode: "flow" })));
  });

  it("roadmap places a plan by its dates, on an axis fitted afresh", () => {
    const task = (id: string, date: string, over: Partial<DiagramNode> = {}) =>
      node(id, { kind: "task", w: 200, h: 84, date, ...over });
    const t = doc(
      [task("a", "2026-03-10"), task("b", "2026-04-20", { startDate: "2026-04-01" }), node("svc", { x: 40, y: 40 })],
      [edge("a", "b")],
      // A stale axis from long ago: Tidy refits it to the plan.
      { settings: { arrange: "roadmap", roadmap: { from: "2020-01-01", dayWidth: 2 } } },
    );
    const out = autoLayout(t);
    expect(out.settings?.roadmap?.from).toBe("2026-03-01");
    const at = (id: string) => out.nodes.find((n) => n.id === id)!;
    const day = out.settings!.roadmap!.dayWidth;
    // b runs from Apr 1 (day 31) to the end of Apr 20 (day 51).
    expect(at("b").x).toBe(31 * day);
    expect(at("b").w).toBe(20 * day);
    expect(at("a").x + at("a").w).toBe(10 * day);
    // The service is no part of the plan: it is moved clear of it, not into it.
    expect(at("svc").y).toBeGreaterThan(Math.max(at("a").y + at("a").h, at("b").y + at("b").h));
    expect(hasOverlaps(out)).toBe(false);
    // Naming the mode does the same as the document saying it.
    expect(autoLayout({ ...t, settings: undefined }, { mode: "roadmap" }).nodes).toEqual(out.nodes);
  });
});

describe("task graphs", () => {
  it("ranks by prerequisites and lets a dependency join tasks far apart", () => {
    const t = doc(
      [node("a", { kind: "task" }), node("b", { kind: "task" }), node("c", { kind: "task" })],
      [edge("a", "b"), { ...edge("c", "a"), relation: "dependency" } as ReturnType<typeof edge>],
    );
    const laid = autoLayout(t);
    const x = (id: string) => laid.nodes.find((n) => n.id === id)!.x;
    // a → b is a prerequisite chain; c's dependency on a pulls nothing.
    expect(x("a")).toBeLessThan(x("b"));
    expect(x("c")).toBe(x("a"));
  });

  it("leaves room under a task for its assignee tabs", () => {
    const t = doc(
      [
        node("src", { kind: "task" }),
        node("a", { kind: "task", assignees: ["Ana"] }),
        node("b", { kind: "task", assignees: ["Ravi"] }),
      ],
      [edge("src", "a"), edge("src", "b")],
    );
    const laid = autoLayout(t);
    const [a, b] = ["a", "b"].map((id) => laid.nodes.find((n) => n.id === id)!).sort((p, q) => p.y - q.y);
    // Stacked in one rank: the gap below the upper card clears its tabs.
    expect(b!.y - (a!.y + a!.h)).toBeGreaterThanOrEqual(28 + 18);
    // The cards keep their own size — the tabs are spacing, not box.
    expect(a!.h).toBe(t.nodes.find((n) => n.id === a!.id)!.h);
  });
});

describe("task graphs, untangled", () => {
  it("keeps a task linked only by a dependency in the flow, not parked after it", () => {
    const t = doc(
      [node("a", { kind: "task" }), node("b", { kind: "task" }), node("c", { kind: "task" }), node("infra", { kind: "task" })],
      [edge("a", "b"), edge("b", "c"), { ...edge("infra", "c"), relation: "dependency" } as ReturnType<typeof edge>],
    );
    const laid = autoLayout(t, { mode: "untangle" });
    const x = (id: string) => laid.nodes.find((n) => n.id === id)!.x;
    expect(x("infra")).toBe(x("a"));
    expect(x("infra")).toBeLessThan(x("c"));
  });
});

describe("Best fit against the other ways of ranking", () => {
  const score = (t: DiagramTemplate) => lintLayout(t, { frames: "all" });

  it("takes Directed flow or Untangle where one measures clearly better, and still says Best fit", () => {
    // A request and its reply between each pair down a chain: the auto-placer's own
    // picture has the pairs running on top of each other; ranked as a flow they don't.
    const t = validateTemplate({
      version: 1,
      settings: { notation: "both" },
      nodes: ["client", "gateway", "orders", "stock", "billing"].map((id) => node(id)),
      edges: [
        edge("client", "gateway"), edge("gateway", "client"), edge("gateway", "orders"), edge("orders", "gateway"),
        edge("orders", "stock"), edge("stock", "orders"), edge("orders", "billing"), edge("billing", "orders"), edge("gateway", "billing"),
      ],
    });
    const own = autoPlace(t, { frames: "all" });
    const best = autoLayout(t, { mode: "auto", frames: "all" });
    expect(score(best).cost).toBeLessThan(score(own).cost * 0.6);
    expect(best.settings).toEqual(t.settings);
    // The same again: nothing about the choice depends on what was there before.
    expect(autoLayout(best, { mode: "auto", frames: "all" }).nodes.map((n) => [n.x, n.y])).toEqual(best.nodes.map((n) => [n.x, n.y]));
  });

  it("keeps its own picture for a tree, a ring and a hub, and when the document asks for something", () => {
    for (const name of ["orgTree", "ring", "gatewayHub", "pipeline"]) {
      const t = ARRANGE_FIXTURES[name]!();
      expect(autoLayout(t, { mode: "auto", frames: "all" }), name).toEqual(autoPlace(t, { frames: "all" }));
    }
    const hub = ARRANGE_FIXTURES.roughlyPlaced!();
    const asked = { ...hub, settings: { ...hub.settings, layout: { direction: "down" as const } } };
    expect(autoLayout(asked, { mode: "auto", frames: "all" })).toEqual(autoPlace(asked, { frames: "all" }));
  });

  it("draws a process as a process: a flow chart reads down, in the order it is followed", () => {
    const t = ARRANGE_FIXTURES.flowchart!();
    const best = autoLayout(t, { mode: "auto", frames: "all" });
    // The reader's ranks and no search past them, and the document still says Best fit.
    expect(best).toEqual({
      ...directedLayout(t, { method: "reading", direction: "down", frames: "all" }),
      ...(t.settings ? { settings: t.settings } : {}),
    });
    // Every step the flow goes on to is below the step it came from: only a way back runs up.
    const y = (id: string) => best.nodes.find((n) => n.id === id)!.y;
    const first = t.nodes.find((n) => n.kind === "terminator")!;
    for (const n of best.nodes) if (n.id !== first.id) expect(y(n.id), n.id).toBeGreaterThan(y(first.id));
    // A direction the document asks for is the one it gets.
    const across = { ...t, settings: { ...t.settings, layout: { direction: "right" as const } } };
    const laid = autoLayout(across, { mode: "auto", frames: "all" });
    const x = (id: string) => laid.nodes.find((n) => n.id === id)!.x;
    for (const n of laid.nodes) if (n.id !== first.id) expect(x(n.id), n.id).toBeGreaterThan(x(first.id));
  });
});

