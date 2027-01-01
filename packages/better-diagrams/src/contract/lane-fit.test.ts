/**
 * Swimlanes stay swimlanes: whatever arranges, tidies or adds to one, every
 * lane keeps the length of the process and lies against the next, and every
 * step stays in its own.
 */
import { describe, expect, it } from "vitest";
import { arrangeBest, arrangeSelection, autoPlace, drawnBox, layoutCandidates, polishLayout } from "./arrange";
import { directedLayout } from "./directed";
import { fitLanes, poolRuns, poolsOn } from "./lane-fit";
import { boundsOf, buildScene, lintLayout, rectsOverlap } from "./layout-lint";
import { autoLayout, placeUnpositioned } from "./layout";
import { laneLayout } from "./lanes";
import { placeAdded } from "./place-added";
import { settleLines } from "./route-lines";
import { validateTemplate, type DiagramNode, type DiagramTemplate } from "./schema";
import { LANE_BAND, laneRuns } from "./shapes";

const LANES = ["front", "back", "money"];

function chart(extra: Partial<DiagramTemplate> = {}, parent: string | null = "pool"): DiagramTemplate {
  const step = (id: string, lane: string, kind = "process") => ({ id, label: id, kind, parentId: lane });
  return validateTemplate({
    version: 1,
    meta: { title: "Returns" },
    nodes: [
      ...(parent === "pool" ? [{ id: "pool", label: "Shop", kind: "group" }] : []),
      ...LANES.map((id) => ({ id, label: id, kind: "lane", ...(parent ? { parentId: parent } : {}) })),
      step("ask", "front", "start"), step("look", "front"), step("fair", "front", "decision"), step("refuse", "front"),
      step("fetch", "back"), step("test", "back"), step("restock", "back"),
      step("pay", "money"), step("book", "money", "end"),
    ],
    edges: [["ask", "look"], ["look", "fair"], ["fair", "refuse"], ["fair", "fetch"], ["fetch", "test"], ["test", "restock"], ["test", "pay"], ["pay", "book"]].map(
      ([source, target]) => ({ id: `${source}-${target}`, source, target }),
    ),
    ...extra,
  });
}

const node = (t: DiagramTemplate, id: string): DiagramNode => t.nodes.find((n) => n.id === id)!;

/** One length, one start, each against the next, and every step inside its own with its name. */
function expectLanes(t: DiagramTemplate, ids: readonly string[] = LANES) {
  const lanes = ids.map((id) => node(t, id));
  const across = poolRuns(lanes) === "across";
  const [at, size, sideAt, side] = across ? (["x", "w", "y", "h"] as const) : (["y", "h", "x", "w"] as const);
  const order = [...lanes].sort((a, b) => a[sideAt] - b[sideAt]);
  order.forEach((lane, i) => {
    expect(laneRuns(lane), lane.id).toBe(across ? "across" : "down");
    expect([lane[at], lane[size]], lane.id).toEqual([order[0]![at], order[0]![size]]);
    if (i) expect(lane[sideAt], lane.id).toBe(order[i - 1]![sideAt] + order[i - 1]![side]);
    for (const n of t.nodes.filter((m) => m.parentId === lane.id)) {
      const b = drawnBox(n, true);
      expect(b[at], n.id).toBeGreaterThanOrEqual(LANE_BAND);
      expect(b[at] + b[size], n.id).toBeLessThanOrEqual(lane[size]);
      expect(b[sideAt], n.id).toBeGreaterThanOrEqual(0);
      expect(b[sideAt] + b[side], n.id).toBeLessThanOrEqual(lane[side]);
    }
  });
  const pool = lanes[0]!.parentId ? node(t, lanes[0]!.parentId) : undefined;
  if (pool?.kind === "group") {
    expect(pool.w).toBeGreaterThanOrEqual(Math.max(...lanes.map((l) => l.x + l.w)));
    expect(pool.h).toBeGreaterThanOrEqual(Math.max(...lanes.map((l) => l.y + l.h)));
  }
  const { counts } = lintLayout(t, { frames: "all" });
  expect(counts["uneven-lanes"] ?? 0).toBe(0);
  expect(counts["box-overlap"] ?? 0).toBe(0);
}

/** The same steps on the canvas, for asking what moved. */
const spot = (t: DiagramTemplate, id: string) => {
  let [x, y] = [0, 0];
  for (let n: DiagramNode | undefined = node(t, id); n; n = n.parentId ? node(t, n.parentId) : undefined) {
    x += n.x;
    y += n.y;
  }
  return { x, y };
};

describe("every arrangement of a swimlane", () => {
  it.each(["auto", "flow", "untangle", "directed", "context-map"] as const)("%s keeps the lanes even", (mode) => {
    expectLanes(autoLayout(chart(), { mode }));
  });

  it("does when the way of placing is asked for by name", () => {
    expectLanes(autoPlace(chart()));
    expectLanes(autoPlace(chart(), { algorithm: "layered", direction: "down" }));
    expectLanes(directedLayout(chart(), { priority: "reading" } as never));
    expectLanes(arrangeBest(chart()).template);
  });

  it("offers the ways lanes can run, and nothing that would pull them apart", () => {
    const offered = layoutCandidates(chart());
    expect(offered.map((c) => c.label)).toEqual(["Best fit", "Lanes down"]);
    for (const c of offered) expectLanes(c.template);
    // What the panel does with a card is what the card shows.
    const down = offered[1]!;
    const taken = autoPlace(chart(), { algorithm: down.algorithm, direction: down.direction });
    expect(taken.nodes.map((n) => [n.id, n.x, n.y])).toEqual(down.template.nodes.map((n) => [n.id, n.x, n.y]));
  });

  it("does with lanes inside a box, which is a canvas of its own", () => {
    const t = chart({}, null);
    const inside = validateTemplate({ ...t, nodes: [{ id: "desk", label: "Returns desk", kind: "service" }, { id: "till", label: "Till", kind: "service", x: 600, y: 0 }, ...t.nodes.map((n) => (n.kind === "lane" ? { ...n, parentId: "desk" } : n))], edges: [...t.edges, { id: "d", source: "till", target: "desk" }] });
    const laid = autoLayout(inside, { frames: "all" });
    expectLanes(laid);
    expect(node(laid, "desk").w).toBe(node(autoLayout(inside), "desk").w);
    expectLanes(autoLayout(inside, { frames: { drill: "desk" } }));
    expectLanes(arrangeBest(inside, { frames: "all" }).template);
    // The canvas has no lanes on it, and is arranged as any other.
    expect(layoutCandidates(inside).length).toBeGreaterThan(3);
    expect(layoutCandidates(inside, { frames: { drill: "desk" } }).map((c) => c.label)).toContain("Lanes down");
  });

  it("leaves a locked step where it is, and sets the rest out round it", () => {
    const laid = laneLayout(chart());
    const at = spot(laid, "test");
    const locked = { ...laid, nodes: laid.nodes.map((n) => (n.id === "test" ? { ...n, x: n.x + 60, locked: true } : n.id === "look" ? { ...n, x: n.x + 25 } : n)) };
    const again = autoLayout(locked);
    expect(spot(again, "test")).toEqual({ x: at.x + 60, y: at.y });
    expectLanes(again);
  });
});

describe("Polish on a swimlane", () => {
  it("evens the lanes round their steps, and lines up what is nearly level across them", () => {
    const laid = laneLayout(chart());
    const nudge: Record<string, Partial<DiagramNode>> = {
      front: { w: node(laid, "front").w - 120 },
      money: { x: node(laid, "money").x + 14, y: node(laid, "money").y + 30 },
      pay: { x: node(laid, "pay").x + 5 },
    };
    const rough = { ...laid, nodes: laid.nodes.map((n) => ({ ...n, ...nudge[n.id] })) };
    expect(lintLayout(rough).counts["uneven-lanes"]).toBeGreaterThan(0);
    const done = polishLayout(rough);
    expectLanes(done);
    // Nothing is set out afresh: a step is about where it was.
    for (const id of ["ask", "look", "fetch", "test"]) expect(Math.abs(spot(done, id).x - spot(rough, id).x), id).toBeLessThanOrEqual(24);
  });

  it("has nothing to do to one that is even already", () => {
    const laid = laneLayout(chart());
    expect(polishLayout(laid)).toBe(laid);
  });
});

describe("arranging a selection in lanes", () => {
  const messy = () => {
    const laid = laneLayout(chart());
    const off: Record<string, Partial<DiagramNode>> = { fetch: { x: node(laid, "restock").x }, restock: { x: node(laid, "fetch").x } };
    return { ...laid, nodes: laid.nodes.map((n) => ({ ...n, ...off[n.id] })) };
  };

  it("puts the chosen steps in the order of the work, in their own lane, and leaves the rest", () => {
    const before = messy();
    const after = arrangeSelection(before, ["fetch", "test", "restock"]);
    expect(spot(after, "fetch").x).toBeLessThan(spot(after, "test").x);
    expect(spot(after, "test").x).toBeLessThan(spot(after, "restock").x);
    expect(spot(after, "fetch").x).toBe(spot(before, "restock").x);
    for (const id of ["ask", "look", "fair", "pay"]) expect(spot(after, id).x, id).toBe(spot(before, id).x);
    expectLanes(after);
  });

  it("takes a lane as every step in it", () => {
    expectLanes(arrangeSelection(messy(), LANES));
    const one = arrangeSelection(messy(), ["back", "money"]);
    expect(spot(one, "fetch").x).toBeLessThan(spot(one, "restock").x);
    expectLanes(one);
  });

  it("leaves steps that lead to none of the others where they are", () => {
    const before = laneLayout(chart());
    const after = arrangeSelection(before, ["ask", "restock", "book"]);
    for (const id of ["ask", "restock", "book"]) expect(spot(after, id), id).toEqual(spot(before, id));
  });

  it("takes a step's notes and events along", () => {
    const t = validateTemplate({
      ...chart(),
      nodes: [...chart().nodes, { id: "note", label: "Within 30 days", kind: "bpmn-annotation", parentId: "front" }, { id: "late", label: "Late", kind: "bpmn-timer", attached: { to: "look", side: "bottom", t: 0.8 } }],
      edges: [...chart().edges, { id: "n", source: "note", target: "look", kind: "bpmn-association" }],
    });
    const laid = autoLayout(t);
    const after = arrangeSelection(laid, ["ask", "look", "fair"]);
    const from = (d: DiagramTemplate, id: string) => ({ x: spot(d, id).x - spot(d, "look").x, y: spot(d, id).y - spot(d, "look").y });
    expect(from(after, "note")).toEqual(from(laid, "note"));
    expect(from(after, "late")).toEqual(from(laid, "late"));
    expectLanes(after);
  });
});

describe("a selection outside lanes", () => {
  it("keeps clear of the boxes that weren't chosen", () => {
    const box = (id: string, x: number, y: number) => ({ id, label: id, kind: "service", x, y, w: 160, h: 70 });
    const t = validateTemplate({
      version: 1,
      meta: { title: "Three and one" },
      nodes: [box("a", 0, 0), box("b", 20, 10), box("c", 40, 20), box("stays", 200, 0)],
      edges: [{ id: "1", source: "a", target: "b" }, { id: "2", source: "b", target: "c" }],
    });
    const after = arrangeSelection(t, ["a", "b", "c"]);
    expect(node(after, "stays")).toMatchObject({ x: 200, y: 0 });
    expect(lintLayout(after).counts["box-overlap"] ?? 0).toBe(0);
  });
});

describe("what is new to a swimlane", () => {
  const add = (t: DiagramTemplate, n: Record<string, unknown>, edge?: [string, string]) =>
    validateTemplate({ ...t, nodes: [...t.nodes, { w: 180, h: 80, x: 0, y: 0, label: "New", ...n }], edges: [...t.edges, ...(edge ? [{ id: "new-line", source: edge[0], target: edge[1] }] : [])] });

  it("is a step beside what it is joined to, or at the end of its lane", () => {
    const laid = laneLayout(chart());
    expectLanes(placeAdded(add(laid, { id: "wrap", kind: "process", parentId: "money" }, ["book", "wrap"]), ["wrap"]).template);
    const loose = placeAdded(add(laid, { id: "wrap", kind: "process", parentId: "money" }), ["wrap"]).template;
    expectLanes(loose);
    expect(spot(loose, "wrap").x).toBeGreaterThan(spot(loose, "book").x);
    for (const id of ["ask", "test", "book"]) expect(spot(loose, id), id).toEqual(spot(laid, id));
  });

  it("is a lane after the others, with what stands below moved along", () => {
    const laid = laneLayout(chart());
    const pool = node(laid, "pool");
    const below = validateTemplate({ ...laid, nodes: [...laid.nodes, { id: "depot", label: "Depot", kind: "service", x: 0, y: pool.y + pool.h + 40, w: 160, h: 70 }] });
    const wider = placeUnpositioned(add(below, { id: "audit", kind: "lane", parentId: "pool" }), ["audit"]);
    expectLanes(wider, [...LANES, "audit"]);
    expect(node(wider, "audit").y).toBeGreaterThan(node(wider, "money").y);
    const grown = node(wider, "pool");
    expect(node(wider, "depot").y).toBe(grown.y + grown.h + 40);
  });

  it("is a lane after the others when they are on the canvas itself, running down", () => {
    const laid = laneLayout(chart({ settings: { layout: { direction: "down" } } }, null));
    expect(poolsOn(laid, null)[0]!.parent).toBeNull();
    expectLanes(placeUnpositioned(add(laid, { id: "audit", kind: "lane" }), ["audit"]), [...LANES, "audit"]);
  });
});

describe("fitLanes", () => {
  it("gives back the very same document when the lanes hold", () => {
    const laid = laneLayout(chart());
    expect(fitLanes(laid)).toBe(laid);
  });

  it("leaves a pool with something locked in it alone, and one it wasn't asked about", () => {
    const laid = laneLayout(chart());
    const short = { ...laid, nodes: laid.nodes.map((n) => (n.id === "back" ? { ...n, w: 300 } : n)) };
    expect(fitLanes({ ...short, nodes: short.nodes.map((n) => (n.id === "ask" ? { ...n, locked: true } : n)) }).nodes.find((n) => n.id === "back")!.w).toBe(300);
    expect(fitLanes(short, { touching: new Set(["elsewhere"]) })).toBe(short);
    expectLanes(fitLanes(short, { touching: new Set(["pay"]) }));
  });
});

describe("lines in a swimlane", () => {
  /** "lane: id id?" a line, then "a>b". A name with "?" is a decision, "." an end, "*" a start. */
  const chartOf = (lanes: string, lines: string, direction?: "down") => {
    const nodes: Array<Record<string, unknown>> = [{ id: "pool", label: "Pool", kind: "group" }];
    for (const row of lanes.split("\n")) {
      const [lane, steps] = row.split(":") as [string, string];
      nodes.push({ id: lane.trim(), label: lane.trim(), kind: "lane", parentId: "pool" });
      for (const s of steps.trim().split(/\s+/)) {
        const kind = { "?": "decision", ".": "end", "*": "start" }[s.slice(-1)];
        nodes.push({ id: kind ? s.slice(0, -1) : s, label: kind ? s.slice(0, -1) : s, kind: kind ?? "process", parentId: lane.trim() });
      }
    }
    return validateTemplate({
      version: 1,
      meta: { title: "Process", routing: "orthogonal" },
      ...(direction ? { settings: { layout: { direction } } } : {}),
      nodes,
      edges: lines.trim().split(/\s+/).map((l) => ({ id: l, source: l.split(">")[0], target: l.split(">")[1] })),
    });
  };
  const HIRING = ["candidate: apply* interview accept? joined. told.\nrecruiter: screen fits? invite reject offer close\nlead: meet match? terms", "apply>screen screen>fits fits>invite fits>reject invite>interview interview>meet meet>match match>terms match>reject terms>offer offer>accept accept>joined accept>close reject>told"] as const;
  const RELEASE = ["developer: code* repair\npipeline: build pass? stage prod watch bad? back\ntester: try okay?\nproduct: notes told.", "code>build build>pass pass>repair repair>build pass>stage stage>try try>okay okay>repair okay>prod prod>watch watch>watch watch>bad bad>back back>repair bad>notes notes>told"] as const;
  const PARTS = ["planner: plan* split? join? open.\nvenue: hall seats\nfood: menu cook\nspeakers: invite slides", "plan>split split>hall split>menu split>invite hall>seats menu>cook invite>slides seats>join cook>join slides>join join>open"] as const;

  it.each([
    ["hiring", HIRING, 2],
    ["a release", RELEASE, 0],
    ["work side by side", PARTS, 0],
  ] as const)("cross as little as %s allows, whichever way the lanes run", (_name, [lanes, lines], most) => {
    for (const way of [undefined, "down"] as const) {
      const laid = laneLayout(chartOf(lanes, lines, way));
      const { counts } = lintLayout(laid);
      expect(counts["line-crossing"] ?? 0, way ?? "across").toBeLessThanOrEqual(way ? Math.max(most, 2) : most);
      expect(counts["line-through-box"] ?? 0).toBe(0);
      expectLanes(laid, lanes.split("\n").map((l) => l.split(":")[0]!.trim()));
    }
  });

  it("don't cross where two decisions lead to one step", () => {
    const laid = laneLayout(chartOf(...HIRING));
    const crossed = lintLayout(laid).findings.filter((f) => f.rule === "line-crossing").map((f) => f.edgeIds);
    expect(crossed).not.toContainEqual(expect.arrayContaining(["fits>reject", "match>reject"]));
  });

  it("stay inside the outer lanes when they go round the steps nearest the edge", () => {
    const laid = laneLayout(chartOf(...PARTS));
    const scene = buildScene(laid);
    const box = (id: string) => scene.boxes.find((b) => b.id === id)!;
    const ys = scene.lines.flatMap((l) => l.samples.map((p) => p.y));
    expect(Math.min(...ys)).toBeGreaterThan(box("planner").y);
    expect(Math.max(...ys)).toBeLessThan(box("speakers").y + box("speakers").h);
  });

  it("keep one role's own work on one line, whatever a late reminder would gain by it", () => {
    const t = chartOf("desk: claim* check damaged? explain down. remind reminded.\nmoney: pay paid.", "claim>check check>damaged damaged>explain explain>down damaged>pay pay>paid check>remind remind>reminded");
    const laid = laneLayout({ ...t, edges: t.edges.map((e) => (e.id === "check>remind" ? { ...e, secondary: true } : e)) });
    const middle = (id: string) => node(laid, id).y + node(laid, id).h / 2;
    for (const id of ["check", "damaged", "explain", "down"]) expect(Math.abs(middle(id) - middle("claim")), id).toBeLessThanOrEqual(0.5);
    expect(middle("remind")).toBeGreaterThan(middle("check"));
  });
});

describe("a loop on one box", () => {
  const looped = (extra: DiagramNode[] = [], edges: Array<Record<string, unknown>> = [], loop: Record<string, unknown> = {}) =>
    validateTemplate({
      version: 1,
      meta: { title: "Loop", routing: "orthogonal" },
      nodes: [{ id: "poll", label: "Poll", kind: "service", x: 0, y: 0, w: 160, h: 70 }, ...extra],
      edges: [{ id: "again", source: "poll", target: "poll", label: "5 min", ...loop }, ...edges],
    });
  const above = [{ id: "up", label: "Up", kind: "service", x: 90, y: -90, w: 160, h: 70 }] as DiagramNode[];
  const again = (t: DiagramTemplate) => t.edges.find((e) => e.id === "again")!;

  it("stands at the top right, and says nothing of it, where that is free", () => {
    expect(again(settleLines(looped()))).toMatchObject({ source: "poll", target: "poll" });
    expect(again(settleLines(looped())).start).toBeUndefined();
  });

  it("takes a free corner where something is in its place, and goes back when it is gone", () => {
    const settled = settleLines(looped(above));
    expect(again(settled).start?.auto).toBe(true);
    const scene = buildScene(settled);
    const loop = scene.lines.find((l) => l.edge.id === "again")!;
    const up = scene.boxes.find((b) => b.id === "up")!;
    expect(rectsOverlap(boundsOf(loop.samples), up)).toBe(false);
    expect(rectsOverlap(loop.words!, up)).toBe(false);
    expect(again(settleLines({ ...settled, nodes: settled.nodes.filter((n) => n.id === "poll") })).start).toBeUndefined();
  });

  it("stays where somebody put it", () => {
    const t = looped(above, [], { start: { side: "right" }, end: { side: "top" } });
    expect(again(settleLines(t))).toEqual(again(t));
  });
});
