/**
 * A box's own level as a context map: what stands round its frame and where,
 * and the edits that put it there. The names are made up.
 */
import { describe, expect, it } from "vitest";
import { autoLayout } from "./layout";
import { arrangeBest, autoPlace, polishLayout } from "./arrange";
import { buildScene, lintLayout } from "./layout-lint";
import { addAlike, addOutside, canJoinLevel, clearLevelPlaces, connectOnLevel, dropOnLevel, leaveLevel, levelSideOf, setLevelSide, showOnLevelAbove, sideOfFrame } from "./level-edit";
import { copyFragment, duplicateWithConnections, parseFragment, pasteFragment } from "./clipboard";
import { hasOverlaps } from "./layout";
import { liftScopedReactFlow, scopedView } from "./scope";
import { hierarchyView } from "./hierarchy";
import { fromReactFlow, toReactFlow, validateTemplate, type DiagramNode, type DiagramTemplate } from "./schema";

const box = (id: string, over: Record<string, unknown> = {}) => ({ id, label: id, kind: "service", icon: "box", description: "", parentId: null, x: 0, y: 0, w: 170, h: 76, ...over });
const line = (source: string, target: string, over: Record<string, unknown> = {}) => ({ id: `${source}-${target}`, source, target, label: "", ...over });

/** An "Orders" box with two things in it, among a shop, a ledger and a store. */
const DOC = validateTemplate({
  version: 1,
  meta: { title: "Shop" },
  settings: { inferBoundary: true },
  nodes: [
    box("shop", { x: 0, y: 0 }),
    box("orders", { x: 400, y: 0 }),
    box("ledger", { x: 800, y: 0 }),
    box("store", { kind: "database", x: 400, y: 300 }),
    box("spare", { x: 800, y: 300 }),
    box("basket", { parentId: "orders", x: 0, y: 0 }),
    box("invoices", { parentId: "orders", x: 0, y: 120 }),
  ],
  edges: [line("shop", "orders", { label: "places", endBadge: { text: "S" } }), line("invoices", "ledger", { label: "posts" }), line("orders", "store")],
}) as DiagramTemplate;

const level = (t: DiagramTemplate, focus = "orders") => {
  const view = scopedView(t, focus);
  const at = (id: string) => view.nodes.find((n) => n.id === id)!;
  return { view, at, frame: at(`boundary:${focus}`) };
};
const lift = (t: DiagramTemplate, focus = "orders") => {
  const rf = toReactFlow(scopedView(t, focus));
  return liftScopedReactFlow(rf.nodes, rf.edges, focus, { base: t, meta: t.meta });
};
const right = (n: DiagramNode) => n.x + n.w;
const foot = (n: DiagramNode) => n.y + n.h;
const apart = (nodes: readonly DiagramNode[]) =>
  nodes.every((a, i) => nodes.slice(i + 1).every((b) => right(a) <= b.x || right(b) <= a.x || foot(a) <= b.y || foot(b) <= a.y));
const outsideOnly = (t: DiagramTemplate, focus = "orders") => scopedView(t, focus).nodes.filter((n) => n.id.startsWith("ghost:") || n.outside || n.id.startsWith("boundary:"));

/** Four in a stack, three of them joined to technology under the frame. */
const STACK = validateTemplate({
  version: 1,
  nodes: [
    box("shop", { x: -500 }),
    box("orders"),
    ...["search", "profile", "history", "intake"].map((id, i) => box(id, { parentId: "orders", x: 0, y: i * 100 })),
    ...["records", "index", "events"].map((id) => box(id, { parentId: "orders", kind: "database", outside: "bottom" })),
  ],
  edges: [line("shop", "profile"), line("intake", "events", { label: "placed" }), line("history", "records", { label: "orders" }), line("search", "index", { label: "queries" })],
}) as DiagramTemplate;

describe("lines from inside the frame to what is under it", () => {
  const { view, at, frame } = level(STACK);
  const lineTo = (id: string) => view.edges.find((e) => e.target === id)!;

  it("run straight down out of the frame, behind what is stacked under the box they are from", () => {
    for (const id of ["records", "index", "events"]) {
      expect(lineTo(id).points).toBeUndefined();
      expect(lineTo(id).start).toMatchObject({ side: "bottom", through: true, auto: true });
    }
    expect(lintLayout(view).counts["line-through-box"] ?? 0).toBe(0);
  });

  it("keep their words by the technology", () => {
    for (const id of ["records", "index", "events"]) expect(lineTo(id).labelAlign).toBe("end");
  });

  it("come out in the order the technology stands in, so that none crosses another", () => {
    const lines = buildScene(view).lines.filter((l) => ["records", "index", "events"].includes(l.edge.target));
    expect(lines).toHaveLength(3);
    for (const { samples } of lines) expect(samples[0]!.y).toBeCloseTo(foot(frame), 0);
    const from = [...lines].sort((a, b) => a.samples[0]!.x - b.samples[0]!.x).map((l) => l.edge.target);
    const to = [...lines].sort((a, b) => at(a.edge.target).x - at(b.edge.target).x).map((l) => l.edge.target);
    expect(from).toEqual(to);
    expect(lintLayout(view).counts["line-crossing"] ?? 0).toBe(0);
  });

  it("go on straight down once what they go to has been moved, and store nothing of the route", () => {
    const rf = toReactFlow(scopedView(STACK, "orders"));
    // As the canvas does it: the box is put down, then the next edit comes from a canvas still drawn as it was.
    const moved = dropOnLevel(STACK, "orders", "index", { x: -600, y: foot(frame) + 60, w: 170, h: 76 });
    const stale = rf.nodes.map((n) => (n.id === "index" ? { ...n, position: { x: -600, y: foot(frame) + 60 } } : n));
    const next = liftScopedReactFlow(stale, rf.edges, "orders", { base: moved, meta: moved.meta });
    expect(next.meta!.views!.orders!.edges).toBeUndefined();
    expect(next.edges).toEqual(STACK.edges);
    expect(next.nodes.find((n) => n.id === "index")!.outside).toBe("bottom");
    const drawn = scopedView(next, "orders").edges.find((e) => e.target === "index")!;
    expect(drawn.start).toMatchObject({ side: "bottom", through: true });
    expect(drawn.end).toBeUndefined();
    expect(drawn.labelAlign).toBe("end");
  });

  it("run straight out to the side too when another box is in the way", () => {
    const t = validateTemplate({
      version: 1,
      nodes: [box("orders"), box("one", { parentId: "orders" }), box("two", { parentId: "orders", x: 300 }), box("api", { parentId: "orders", outside: "right" }), box("feed", { parentId: "orders", outside: "left" })],
      edges: [line("one", "api"), line("feed", "one")],
    }) as DiagramTemplate;
    const { view: wide } = level(t);
    expect(wide.edges.find((e) => e.target === "api")!.start).toMatchObject({ side: "right", through: true });
    expect(wide.edges.find((e) => e.source === "feed")!.end!.through).toBeUndefined();
    expect(JSON.stringify(lift(t))).toBe(JSON.stringify(t));
  });

  it("are the level's to run: nothing of it is written to the document", () => {
    expect(lift(STACK)).toEqual(STACK);
  });

  it("run where somebody drew them once somebody has, and a word set at the middle stays there", () => {
    const rf = toReactFlow(scopedView(STACK, "orders"));
    const id = lineTo("index").id;
    const edges = rf.edges.map((e) => {
      if (e.id !== id) return e;
      const { labelAlign: _labelAlign, ...data } = e.data!;
      return { ...e, data: { ...data, points: [[-300, 40]] as Array<[number, number]> } };
    });
    const next = liftScopedReactFlow(rf.nodes, edges, "orders", { base: STACK, meta: STACK.meta });
    const drawn = scopedView(next, "orders").edges.find((e) => e.id === id)!;
    expect(drawn.points).toEqual([[-300, 40]]);
    expect(drawn.labelAlign).toBeUndefined();
    expect(next.edges).toEqual(STACK.edges);
  });

  it("drawn new, leaves the side it was drawn from to the level", () => {
    const rf = toReactFlow(scopedView(STACK, "orders"));
    const made = { ...rf.edges[0]!, id: "new", source: "profile", target: "records", data: { ...rf.edges[0]!.data!, start: { side: "right" as const } } };
    const next = liftScopedReactFlow(rf.nodes, [...rf.edges, made], "orders", { base: STACK, meta: STACK.meta });
    expect(next.edges.find((e) => e.id === "new")).toMatchObject({ source: "profile", target: "records" });
    expect(next.edges.find((e) => e.id === "new")!.start).toBeUndefined();
  });
});

describe("a box's level", () => {
  it("stands what feeds the box on the left, what it feeds on the right and technology below", () => {
    const { at, frame } = level(DOC);
    expect(right(at("ghost:shop"))).toBeLessThan(frame.x);
    expect(at("ghost:ledger").x).toBeGreaterThan(right(frame));
    expect(at("ghost:store").y).toBeGreaterThan(foot(frame));
    expect(apart(outsideOnly(DOC))).toBe(true);
  });

  it("draws a line to the frame level with what it goes to, with what it carries", () => {
    const { view, at, frame } = level(DOC);
    const into = view.edges.find((e) => e.id === "ghost:shop-orders")!;
    expect(into).toMatchObject({ source: "ghost:shop", target: "boundary:orders", label: "places", endBadge: { text: "S" }, end: { side: "left", auto: true } });
    const y = frame.y + frame.h * into.end!.t!;
    expect(y).toBeGreaterThan(at("ghost:shop").y);
    expect(y).toBeLessThan(foot(at("ghost:shop")));
  });

  it("keeps the children where they are stored, and makes the frame taller for what stands beside it", () => {
    let t = DOC;
    for (let i = 0; i < 6; i += 1) t = addOutside(t, "orders", "right", { node: { label: `Api ${i}` } })!.template;
    const { at, frame } = level(t);
    expect(at("basket")).toMatchObject({ x: 0, y: 0 });
    expect(at("invoices")).toMatchObject({ x: 0, y: 120 });
    expect(frame.h).toBeGreaterThan(level(DOC).frame.h);
    expect(apart(outsideOnly(t))).toBe(true);
  });

  it("follows the frame as a child is moved, pushing what stands round it along", () => {
    const moved = { ...DOC, nodes: DOC.nodes.map((n) => (n.id === "invoices" ? { ...n, x: 500 } : n)) };
    const before = level(DOC);
    const after = level(moved);
    expect(right(after.frame)).toBeGreaterThan(right(before.frame) + 300);
    expect(after.at("ghost:ledger").x).toBeGreaterThan(right(after.frame));
  });

  it("leaves what was put somewhere by hand, unless the frame has grown over it", () => {
    const placed = { ...DOC, meta: { ...DOC.meta, views: { orders: { nodes: { "ghost:ledger": { x: 700, y: -40, w: 170, h: 76 } } } } } };
    expect(level(placed).at("ghost:ledger")).toMatchObject({ x: 700, y: -40 });
    const wide = { ...placed, nodes: placed.nodes.map((n) => (n.id === "invoices" ? { ...n, x: 900 } : n)) };
    expect(level(wide).at("ghost:ledger").x).toBeGreaterThan(right(level(wide).frame));
  });

  it("is what the document lifts back from unchanged, whatever stands outside", () => {
    let t = addOutside(DOC, "orders", "right", { node: { label: "Contacts API" } })!.template;
    t = addOutside(t, "orders", "bottom", { node: { kind: "queue", label: "Jobs" } })!.template;
    t = validateTemplate({ ...t, edges: [...t.edges, line("basket", "contacts-api", { label: "serves" })] });
    expect(JSON.stringify(lift(t))).toBe(JSON.stringify(t));
  });
});

/** The boxes of the top canvas. */
const shownAbove = (t: DiagramTemplate) => toReactFlow(t).nodes.map((n) => n.id);

describe("a child standing outside its parent", () => {
  const added = addOutside(DOC, "orders", "right", { node: { label: "Contacts API" } })!;

  it("is on its parent's level only, on its side, with no line needed", () => {
    expect(added).toMatchObject({ nodeId: "contacts-api", viewId: "contacts-api" });
    expect(added.template.nodes.find((n) => n.id === "contacts-api")).toMatchObject({ parentId: "orders", outside: "right", x: 0, y: 0 });
    expect(shownAbove(added.template)).not.toContain("contacts-api");
    const { at, frame } = level(added.template);
    expect(at("contacts-api").x).toBeGreaterThan(right(frame));
  });

  it("is hidden above even when the parent is an open group", () => {
    const group = addOutside(validateTemplate({ version: 1, nodes: [box("g", { kind: "group", w: 400, h: 300 }), box("in", { parentId: "g", x: 30, y: 60 })], edges: [] }), "g", "left")!;
    expect(shownAbove(group.template)).toEqual(["g", "in"]);
    expect(right(level(group.template, "g").at(group.nodeId))).toBeLessThan(level(group.template, "g").frame.x);
  });

  it("draws no line above from what is in a group to the group round it", () => {
    const t = validateTemplate({
      version: 1,
      nodes: [box("g", { kind: "group", w: 400, h: 300 }), box("in", { parentId: "g", x: 30, y: 60 }), box("api", { parentId: "g", outside: "right" }), box("other", { x: 700 })],
      edges: [line("in", "api"), line("g", "api"), line("api", "other"), line("in", "other")],
    });
    const above = toReactFlow(t);
    expect(above.edges.map((e) => [e.source, e.target])).toEqual([["g", "other"], ["in", "other"]]);
    expect(fromReactFlow(above.nodes, above.edges, { base: t, meta: t.meta }).edges.map((e) => e.id).sort()).toEqual(t.edges.map((e) => e.id).sort());
    expect(level(t, "g").view.edges.map((e) => [e.source, e.target])).toEqual([["in", "api"], ["boundary:g", "api"], ["api", "ghost:other"], ["in", "ghost:other"]]);
    expect(hierarchyView(t).cells.map((c) => c.id).sort()).not.toContain("api");
  });

  it("means nothing without a parent, or on a side there isn't", () => {
    const t = validateTemplate({ version: 1, nodes: [box("a", { outside: "left", x: 40 }), box("b"), box("c", { parentId: "b", outside: "behind", x: 12 })], edges: [] });
    expect(t.nodes.map((n) => [n.outside, n.x])).toEqual([[undefined, 40], [undefined, 0], [undefined, 12]]);
  });

  it("is in the way of nothing that arranges the diagram", () => {
    // Two on each level at 0,0, and one with a level of its own.
    let t = added.template;
    t = addOutside(t, "orders", "left", { node: { label: "Feed" } })!.template;
    t = addOutside(t, "contacts-api", "left", { node: { label: "Caller" } })!.template;
    const plain = { ...DOC };
    const same = (a: DiagramTemplate, b: DiagramTemplate) => {
      const without = a.nodes.filter((n) => b.nodes.some((o) => o.id === n.id));
      expect(without).toEqual(b.nodes);
      for (const n of a.nodes) if (n.outside) expect(n).toEqual(t.nodes.find((o) => o.id === n.id));
    };
    for (const mode of ["auto", "flow", "directed", "context-map"] as const) {
      for (const frames of ["root", "all", { drill: "orders" }] as const) same(autoLayout(t, { mode, frames }), autoLayout(plain, { mode, frames }));
    }
    same(polishLayout(t, { frames: "all" }), polishLayout(plain, { frames: "all" }));
    same(autoPlace(t), autoPlace(plain));
    expect(arrangeBest(t).report.score).toBe(arrangeBest(plain).report.score);
    expect(hasOverlaps(t)).toBe(hasOverlaps(plain));
    expect(lintLayout(t, { frames: "all" }).counts).toEqual(lintLayout(plain, { frames: "all" }).counts);
  });

  it("grows for a long name without moving what is inside", () => {
    const long = { ...added.template, nodes: added.template.nodes.map((n) => (n.id === "contacts-api" ? { ...n, label: "Contacts and addresses interface" } : n)) };
    const fitted = validateTemplate(long);
    expect(fitted.nodes.find((n) => n.id === "contacts-api")!.w).toBeGreaterThan(170);
    expect(fitted.nodes.filter((n) => n.id !== "contacts-api")).toEqual(DOC.nodes);
  });
});

describe("joining a level to what is already in the diagram", () => {
  it("draws an ordinary line, the way the side reads", () => {
    const left = connectOnLevel(DOC, "orders", "spare", "left")!;
    expect(left).toMatchObject({ viewId: "ghost:spare", edgeId: "e-spare-orders", already: false });
    expect(left.template.edges.at(-1)).toMatchObject({ source: "spare", target: "orders" });
    const out = connectOnLevel(DOC, "orders", "spare", "right")!;
    expect(out.template.edges.at(-1)).toMatchObject({ source: "orders", target: "spare" });
    // Its usual side: the level remembers only that it was chosen.
    expect(left.template.meta?.views).toEqual({ orders: { shown: { "ghost:spare": true } } });
    expect(out.template.meta?.views).toEqual(left.template.meta?.views);
  });

  it("remembers a side that isn't the usual one, and forgets it again", () => {
    const below = connectOnLevel(DOC, "orders", "spare", "bottom")!;
    expect(below.template.meta?.views).toEqual({ orders: { shown: { "ghost:spare": true }, sides: { "ghost:spare": "bottom" } } });
    const { at, frame } = level(below.template);
    expect(at("ghost:spare").y).toBeGreaterThan(foot(frame));
    expect(validateTemplate(below.template).meta?.views).toEqual(below.template.meta?.views);
    expect(setLevelSide(below.template, "orders", "ghost:spare", "right").meta?.views).toEqual({ orders: { shown: { "ghost:spare": true } } });
  });

  it("moves what is already joined rather than joining it twice", () => {
    const again = connectOnLevel(DOC, "orders", "shop", "right")!;
    expect(again).toMatchObject({ already: true, edgeId: "shop-orders" });
    expect(again.template.edges).toEqual(DOC.edges);
    expect(level(again.template).at("ghost:shop").x).toBeGreaterThan(right(level(again.template).frame));
  });

  it("takes nothing in the box, round it, or drawn only in another", () => {
    const t = addOutside(DOC, "ledger", "left", { node: { id: "clerk" } })!.template;
    for (const id of ["orders", "basket", "clerk", "nobody"]) {
      expect(canJoinLevel(t, "orders", id)).toBe(false);
      expect(connectOnLevel(t, "orders", id, "left")).toBeNull();
    }
    expect(canJoinLevel(t, "basket", "orders")).toBe(false);
  });

  it("takes an element off the level by its lines, unless one stands for several", () => {
    const off = leaveLevel(DOC, "orders", "ghost:ledger")!;
    expect(off.edges.map((e) => e.id)).toEqual(["shop-orders", "orders-store"]);
    expect(off.nodes).toEqual(DOC.nodes);
    const nested = validateTemplate({ ...DOC, nodes: [...DOC.nodes, box("till", { parentId: "shop" }), box("app", { parentId: "shop", y: 100 })], edges: [...DOC.edges, line("till", "orders"), line("app", "orders")] });
    expect(leaveLevel(nested, "orders", "ghost:shop")).toBeNull();
  });
});

describe("changing where something stands", () => {
  const added = addOutside(DOC, "orders", "right", { node: { label: "Contacts API" } })!.template;

  it("moves an outside child to another side, into the frame and out again", () => {
    const below = setLevelSide(added, "orders", "contacts-api", "bottom");
    expect(level(below).at("contacts-api").y).toBeGreaterThan(foot(level(below).frame));
    const inside = setLevelSide(below, "orders", "contacts-api", null);
    const child = inside.nodes.find((n) => n.id === "contacts-api")!;
    expect(child.outside).toBeUndefined();
    expect(apart(inside.nodes.filter((n) => n.parentId === "orders"))).toBe(true);
    expect(setLevelSide(inside, "orders", "contacts-api", "right")).toEqual(added);
  });

  it("forgets where it was put by hand on the side it left", () => {
    const placed = { ...added, meta: { ...added.meta, views: { orders: { nodes: { "contacts-api": { x: 900, y: 0, w: 170, h: 76 }, "ghost:shop": { x: -500, y: 0, w: 170, h: 76 } } } } } };
    expect(level(placed).at("contacts-api").x).toBe(900);
    const below = setLevelSide(placed, "orders", "contacts-api", "bottom");
    expect(below.meta?.views).toEqual({ orders: { nodes: { "ghost:shop": { x: -500, y: 0, w: 170, h: 76 } } } });
  });

  it("reads what putting it down somewhere means", () => {
    const frame = level(added).frame;
    const at = (x: number, y: number) => ({ x, y, w: 170, h: 76 });
    const under = dropOnLevel(added, "orders", "contacts-api", at(frame.x + 20, foot(frame) + 200));
    expect(levelSideOf(under, "orders", "contacts-api")).toBe("bottom");
    expect(level(under).at("contacts-api")).toMatchObject({ x: frame.x + 20, y: foot(frame) + 200 });
    const inside = dropOnLevel(under, "orders", "contacts-api", at(frame.x + 30, frame.y + 60));
    expect(levelSideOf(inside, "orders", "contacts-api")).toBeNull();
    expect(inside.nodes.find((n) => n.id === "contacts-api")).toMatchObject({ x: frame.x + 30, y: frame.y + 60 });
    expect(inside.meta?.views).toBeUndefined();
    // An element from elsewhere changes sides, but doesn't go in.
    const crossed = dropOnLevel(added, "orders", "ghost:shop", at(right(frame) + 300, frame.y));
    expect(levelSideOf(crossed, "orders", "ghost:shop")).toBe("right");
    expect(dropOnLevel(crossed, "orders", "ghost:shop", at(frame.x + 30, frame.y + 60)).meta?.views).toEqual({ orders: { sides: { "ghost:shop": "right" } } });
    expect(clearLevelPlaces(crossed, "orders").meta?.views).toEqual({ orders: { sides: { "ghost:shop": "right" } } });
  });

  it("goes to the level above beside the box, joined to it, and stays on its side here", () => {
    const up = showOnLevelAbove(added, "contacts-api")!;
    expect(up).toMatchObject({ viewId: "ghost:contacts-api", already: false });
    const node = up.template.nodes.find((n) => n.id === "contacts-api")!;
    expect(node).toMatchObject({ parentId: null });
    expect(node.outside).toBeUndefined();
    expect(up.template.edges.at(-1)).toMatchObject({ source: "orders", target: "contacts-api" });
    expect(apart(up.template.nodes.filter((n) => !n.parentId))).toBe(true);
    expect(level(up.template).at("ghost:contacts-api").x).toBeGreaterThan(right(level(up.template).frame));
    expect(up.template.nodes.filter((n) => n.id !== "contacts-api")).toEqual(DOC.nodes);
  });

  it("keeps the lines it has on the way up", () => {
    const wired = validateTemplate({ ...added, edges: [...added.edges, line("contacts-api", "basket", { label: "asks" })] });
    const up = showOnLevelAbove(wired, "contacts-api")!;
    expect(up).toMatchObject({ already: true, edgeId: "contacts-api-basket" });
    expect(up.template.edges).toEqual(wired.edges);
    // Something that asks would stand on the left; it was on the right.
    expect(up.template.meta?.views?.orders?.sides).toEqual({ "ghost:contacts-api": "right" });
  });
});

describe("tidying the inside of a box as a context map", () => {
  it("lists what is in it, technology at the foot", () => {
    const t = validateTemplate({
      version: 1,
      settings: { arrange: "context-map" },
      nodes: [box("hub"), box("db", { parentId: "hub", kind: "database", x: 0, y: 0 }), box("a", { parentId: "hub", x: 300, y: 10 }), box("b", { parentId: "hub", x: 20, y: 400 })],
      edges: [],
    });
    const [db, a, b] = ["db", "a", "b"].map((id) => autoLayout(t, { frames: { drill: "hub" } }).nodes.find((n) => n.id === id)!);
    expect(foot(a!)).toBeLessThan(b!.y);
    expect(foot(b!)).toBeLessThan(db!.y);
    expect(a!.x).toBe(b!.x);
  });
});

describe("editing on a level what stands for something else", () => {
  /** Lift the level after changing one thing on its canvas. */
  const edited = (t: DiagramTemplate, change: { node?: [string, Record<string, unknown>]; edge?: [string, Record<string, unknown>]; add?: Record<string, unknown> }) => {
    const rf = toReactFlow(scopedView(t, "orders"));
    const nodes = rf.nodes.map((n) => (n.id === change.node?.[0] ? { ...n, data: { ...n.data, ...change.node[1] } } : n));
    const edges = [...rf.edges.map((e) => (e.id === change.edge?.[0] ? { ...e, data: { ...e.data, ...change.edge[1] } } : e)), ...(change.add ? [change.add as unknown as (typeof rf.edges)[number]] : [])];
    return liftScopedReactFlow(nodes, edges as never, "orders", { base: t, meta: t.meta });
  };

  it("renames the box by the name on its frame", () => {
    const t = edited(DOC, { node: ["boundary:orders", { label: "Ordering" }] });
    expect(t.nodes.find((n) => n.id === "orders")!.label).toBe("Ordering");
    expect({ ...t, nodes: DOC.nodes }).toEqual(DOC);
  });

  it("writes what a line says to the line, and how it runs to the level", () => {
    const said = edited(DOC, { edge: ["ghost:shop-orders", { label: "sends", startBadge: { text: "C" }, endBadge: undefined }] });
    const line = said.edges.find((e) => e.id === "shop-orders")!;
    expect(line).toMatchObject({ label: "sends", startBadge: { text: "C" } });
    expect(line.endBadge).toBeUndefined();
    expect(said.meta?.views).toBeUndefined();

    const slid = edited(DOC, { edge: ["ghost:shop-orders", { labelT: 0.2, points: [[-60, 10]] }] });
    expect(slid.edges).toEqual(DOC.edges);
    expect(slid.meta?.views).toEqual({ orders: { edges: { "ghost:shop-orders": { labelT: 0.2, points: [[-60, 10]] } } } });
    expect(scopedView(slid, "orders").edges.find((e) => e.id === "ghost:shop-orders")).toMatchObject({ labelT: 0.2, points: [[-60, 10]] });
    expect(JSON.stringify(lift(slid))).toBe(JSON.stringify(slid));
  });

  it("keeps where something beside the frame was moved to, for this level", () => {
    const t = validateTemplate(addOutside(DOC, "orders", "right", { node: { id: "api" } })!.template);
    const rf = toReactFlow(scopedView(t, "orders"));
    const moved = liftScopedReactFlow(
      rf.nodes.map((n) => (n.id === "api" || n.id === "ghost:shop" ? { ...n, position: { x: n.position.x * 2, y: 500 } } : n)),
      rf.edges,
      "orders",
      { base: t, meta: t.meta },
    );
    expect(moved.nodes).toEqual(t.nodes);
    expect(Object.keys(moved.meta?.views?.orders?.nodes ?? {}).sort()).toEqual(["api", "ghost:shop"]);
    expect(level(moved).at("api").y).toBe(500);
    expect(JSON.stringify(lift(moved))).toBe(JSON.stringify(moved));
  });

  it("changes nothing through a line that stands for several", () => {
    const t = validateTemplate({ ...DOC, nodes: [...DOC.nodes, box("till", { parentId: "shop" }), box("app", { parentId: "shop", y: 100 })], edges: [...DOC.edges, line("till", "basket"), line("app", "basket")] });
    expect(edited(t, { edge: ["ghost:till-basket", { label: "both" }] })).toEqual(t);
  });

  it("takes a new line drawn to the frame as one to the box, with no side pinned there", () => {
    const t = edited(DOC, { add: { id: "e9", source: "basket", target: "boundary:orders", data: { label: "", style: "solid", color: "slate", start: { side: "left" }, end: { side: "right" } } } });
    expect(t.edges.at(-1)).toMatchObject({ id: "e9", source: "basket", target: "orders", start: { side: "left" } });
    expect(t.edges.at(-1)!.end).toBeUndefined();
  });
});

describe("copying on a box's own level", () => {
  const T = addOutside(DOC, "orders", "right", { node: { id: "api", label: "Contacts API" } })!.template;
  const inner = T.nodes.find((n) => n.parentId === "orders" && !n.outside)!;

  it("keeps a copy on the level, where the original stands", () => {
    const { template, newNodeIds } = duplicateWithConnections(T, ["api", inner.id], { offset: 28, into: "orders" });
    const copies = newNodeIds.map((id) => template.nodes.find((n) => n.id === id)!);
    expect(copies.find((n) => n.label === "Contacts API")).toMatchObject({ parentId: "orders", outside: "right" });
    expect(copies.find((n) => n.label === inner.label)).toMatchObject({ parentId: "orders", x: inner.x + 28, y: inner.y + 28 });
  });

  it("is the same through the system clipboard, and onto another box's level", () => {
    const text = JSON.stringify(copyFragment(T, ["api", inner.id]));
    const { template, newNodeIds } = pasteFragment(T, parseFragment(text)!, { offset: 28, into: "orders" });
    const copies = newNodeIds.map((id) => template.nodes.find((n) => n.id === id)!);
    expect(copies.find((n) => n.label === inner.label)).toMatchObject({ x: inner.x + 28, y: inner.y + 28 });
    expect(copies.find((n) => n.label === "Contacts API")!.outside).toBe("right");
    // On another level what stood inside goes inside, at its corner; what stood beside, beside.
    const elsewhere = pasteFragment(T, parseFragment(text)!, { offset: 28, into: "shop" });
    const there = elsewhere.newNodeIds.map((id) => elsewhere.template.nodes.find((n) => n.id === id)!);
    expect(there.map((n) => [n.parentId, n.outside ?? null, n.x, n.y])).toEqual(expect.arrayContaining([["shop", null, 0, 0], ["shop", "right", 0, 0]]));
  });

  it("is on the canvas when pasted with no level", () => {
    const { template, newNodeIds } = pasteFragment(T, copyFragment(T, ["api"]), { offset: 28 });
    expect(template.nodes.find((n) => n.id === newNodeIds[0])).toMatchObject({ parentId: null });
    expect(template.nodes.find((n) => n.id === newNodeIds[0])!.outside).toBeUndefined();
  });
});

describe("the checks on a box's own level", () => {
  it("know what is in the frame from what is beside it, and see every line between them", () => {
    const { view } = level(STACK);
    expect(lintLayout(view).counts).not.toHaveProperty("intruder");
    expect(buildScene(view).lines).toHaveLength(view.edges.length);
    // Something from beside the frame lying over it is still somewhere it doesn't belong.
    const over = { ...view, nodes: view.nodes.map((n) => (n.id === "events" ? { ...n, x: 40, y: 60 } : n)) };
    expect(lintLayout(over).counts.intruder ?? 0).toBeGreaterThan(0);
  });
});

describe("filling a side quickly", () => {
  const api = addOutside(DOC, "orders", "right", { node: { label: "Orders API", icon: "plug", color: "#123456" }, line: { endBadge: { text: "OHS" }, label: "serves", tech: "REST" } })!;

  it("draws the arrow with it, out of the frame, and into it for a source", () => {
    expect(api.template.edges.find((e) => e.id === api.edgeId)).toMatchObject({ source: "orders", target: api.nodeId, label: "serves" });
    const source = addOutside(DOC, "orders", "left", { node: { label: "ERP" }, line: {} })!;
    expect(source.template.edges.at(-1)).toMatchObject({ id: source.edgeId, source: "erp", target: "orders" });
    expect(addOutside(DOC, "orders", "right")!.edgeId).toBeUndefined();
    expect(addOutside(DOC, "orders", "right")!.template.edges).toHaveLength(DOC.edges.length);
    // It is this level's alone, arrow and all.
    expect(shownAbove(api.template)).not.toContain(api.nodeId);
    expect(toReactFlow(api.template).edges).toHaveLength(toReactFlow(DOC).edges.length);
    expect(level(api.template).view.edges.some((e) => e.target === api.nodeId)).toBe(true);
  });

  it("adds more like one: its side, kind and colours, its line's look and none of its words", () => {
    const more = addAlike(api.template, "orders", api.nodeId, { names: ["Search API", "Search API"] })!;
    expect(more.nodeIds).toHaveLength(2);
    expect(new Set(more.nodeIds).size).toBe(2);
    for (const id of more.nodeIds) {
      expect(more.template.nodes.find((n) => n.id === id)).toMatchObject({ label: "Search API", outside: "right", icon: "plug", color: "#123456", parentId: "orders" });
      const own = more.template.edges.find((e) => e.target === id)!;
      expect(own).toMatchObject({ source: "orders", label: "", endBadge: { text: "OHS" } });
      expect(own.tech).toBeUndefined();
    }
    expect(validateTemplate(more.template).edges).toHaveLength(more.template.edges.length);
  });

  it("adds them joined to nothing when it is joined to nothing, and only beside the frame", () => {
    const loose = addOutside(DOC, "orders", "bottom", { node: { kind: "database", label: "Cache" } })!;
    const more = addAlike(loose.template, "orders", loose.nodeId, { names: ["Queue"] })!;
    expect(more.template.edges).toEqual(loose.template.edges);
    expect(more.template.nodes.at(-1)).toMatchObject({ kind: "database", outside: "bottom" });
    expect(addAlike(DOC, "orders", "basket", { names: ["x"] })).toBeNull();
    expect(addAlike(DOC, "orders", "nobody", { names: ["x"] })).toBeNull();
    expect(addAlike(api.template, "orders", api.nodeId, { names: [] })).toBeNull();
  });

  it("copies one with its arrow, onto its own level or another box's, once each way", () => {
    const fragment = parseFragment(JSON.stringify(copyFragment(api.template, [api.nodeId])))!;
    for (const into of ["orders", "ledger"]) {
      const pasted = pasteFragment(api.template, fragment, { into });
      const id = pasted.newNodeIds[0]!;
      const lines = pasted.template.edges.filter((e) => e.source === id || e.target === id);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ source: into, target: id, label: "serves", endBadge: { text: "OHS" } });
      expect(pasted.template.nodes.find((n) => n.id === id)).toMatchObject({ parentId: into, outside: "right" });
    }
    // In the open there is no frame for it to be joined to.
    expect(pasteFragment(api.template, fragment, { into: null }).template.edges).toHaveLength(api.template.edges.length);
    expect(duplicateWithConnections(api.template, [api.nodeId], { into: "orders" }).template.edges).toHaveLength(api.template.edges.length + 1);
  });

  it("copies one joined to nothing as joined to nothing", () => {
    const loose = addOutside(DOC, "orders", "right", { node: { label: "Loose" } })!;
    const pasted = pasteFragment(loose.template, copyFragment(loose.template, [loose.nodeId]), { into: "orders" });
    expect(pasted.template.edges).toHaveLength(loose.template.edges.length);
    expect(pasted.template.nodes.find((n) => n.id === pasted.newNodeIds[0])!.outside).toBe("right");
  });

  it("leaves what is dragged off a corner on the side it was on", () => {
    const frame = { x: 0, y: 0, w: 200, h: 200 };
    const off = { x: -500, y: 260, w: 100, h: 60 };
    expect(sideOfFrame(frame, off)).toBe("left");
    expect(sideOfFrame(frame, off, "bottom")).toBe("bottom");
    expect(sideOfFrame(frame, off, "right")).toBe("left");
    expect(sideOfFrame(frame, { ...off, y: 60 }, "bottom")).toBe("left");
    expect(sideOfFrame(frame, { x: 50, y: 60, w: 100, h: 60 }, "bottom")).toBeNull();
  });
});
