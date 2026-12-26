/**
 * What the level above says of a box, and what its own level adds: a line that
 * goes on to a part of the box, the detail under a line, who is on a level and
 * who is left off it. The level above must not change for any of it. The names
 * are made up.
 */
import { describe, expect, it } from "vitest";
import { duplicateWithConnections, copyFragment, pasteFragment } from "./clipboard";
import { removeElements, renameNode, updateEdge, updateNode } from "./edit";
import { neighbourhood, shortestPath, walkToPath } from "./graph";
import { hierarchyView } from "./hierarchy";
import { impactOf } from "./impact";
import { insertOnLine } from "./insert-on-line";
import { lintLayout } from "./layout-lint";
import { lintTemplate } from "./lint";
import { addOutside, clearLevelPlaces, connectOnLevel, dropOnLevel, leaveLevel, linesBetween, setLevelSide, showOnLevel, showOnLevelAbove, unjoinedBy } from "./level-edit";
import { hasOverlaps } from "./layout";
import { ungroup } from "./nesting";
import { resolvePath } from "./paths";
import { levelAbsentees, liftScopedReactFlow, scopedView } from "./scope";
import { buildSystemPrompt, fromReactFlow, toReactFlow, validateTemplate, type DiagramTemplate } from "./schema";
import { validateTemplateReport } from "./validation-report";

const box = (id: string, over: Record<string, unknown> = {}) => ({ id, label: id, kind: "service", icon: "box", description: "", parentId: null, x: 0, y: 0, w: 170, h: 76, ...over });
const line = (id: string, source: string, target: string, over: Record<string, unknown> = {}) => ({ id, source, target, label: "", ...over });

/** A top level nobody has opened a box of: a shop and a till feed Orders, which posts to a ledger. */
const TOP = validateTemplate({
  version: 1,
  nodes: [box("shop"), box("till", { y: 200 }), box("orders", { x: 400 }), box("ledger", { x: 800 })],
  edges: [line("e1", "shop", "orders", { label: "places", points: [[300, -60]], end: { side: "left", t: 0.3 } }), line("e2", "till", "orders", { label: "rings up" }), line("e3", "orders", "ledger", { label: "posts" })],
}) as DiagramTemplate;
const inside = (t: DiagramTemplate, ...nodes: Record<string, unknown>[]) => validateTemplate({ ...t, nodes: [...t.nodes, ...nodes] }) as DiagramTemplate;
const DOC = inside(TOP, box("basket", { parentId: "orders" }), box("invoices", { parentId: "orders", y: 150 }));
const inferring = (t: DiagramTemplate): DiagramTemplate => ({ ...t, settings: { ...t.settings, inferBoundary: true } });

const above = (t: DiagramTemplate) => toReactFlow(t).edges.map((e) => [e.id, e.source, e.target, e.data!.label]);
const on = (t: DiagramTemplate, focus = "orders") => scopedView(t, focus).nodes.filter((n) => n.id.startsWith("ghost:")).map((n) => n.id.slice(6));
/** Do something to the canvas of a level and read the document back. */
const edited = (t: DiagramTemplate, change: (edges: ReturnType<typeof toReactFlow>["edges"]) => unknown[], focus = "orders") => {
  const rf = toReactFlow(scopedView(t, focus));
  return liftScopedReactFlow(rf.nodes, change(rf.edges) as never, focus, { base: t, meta: t.meta });
};
const atTop = (t: DiagramTemplate, change: (edges: ReturnType<typeof toReactFlow>["edges"]) => unknown[]) => {
  const rf = toReactFlow(t);
  return fromReactFlow(rf.nodes, change(rf.edges) as never, { base: t, meta: t.meta });
};

describe("a level that infers what is round it, or doesn't", () => {
  it("shows nobody from the level above until it is asked to, and says who it leaves out", () => {
    expect(on(DOC)).toEqual([]);
    expect(levelAbsentees(DOC, "orders")).toEqual({ hidden: [], above: ["shop", "till", "ledger"] });
    expect(on(inferring(DOC))).toEqual(["shop", "till", "ledger"]);
    expect(levelAbsentees(inferring(DOC), "orders")).toEqual({ hidden: [], above: [] });
  });

  it("is off when the document says nothing, and the setting is dropped when it says no", () => {
    expect(validateTemplate({ ...TOP, settings: { inferBoundary: false } }).settings).toBeUndefined();
    expect(validateTemplate({ ...TOP, settings: { inferBoundary: "yes" } }).settings).toBeUndefined();
    expect(validateTemplate({ ...TOP, settings: { inferBoundary: true } }).settings).toEqual({ inferBoundary: true });
  });

  it("shows whoever has a line to something inside either way, with every line they have", () => {
    const wired = validateTemplate({ ...DOC, edges: [...DOC.edges, line("e4", "shop", "basket", { label: "fills" })] }) as DiagramTemplate;
    expect(on(wired)).toEqual(["shop"]);
    expect(scopedView(wired, "orders").edges.map((e) => [e.id, e.target])).toEqual([["ghost:e1", "boundary:orders"], ["ghost:e4", "basket"]]);
  });

  it("round-trips a level drawn either way without a trace", () => {
    for (const t of [DOC, inferring(DOC)]) expect(JSON.stringify(edited(t, (edges) => edges))).toBe(JSON.stringify(t));
  });

  it("keeps who was chosen through a tidy, a move to the usual side and a drop in the frame", () => {
    const chosen = showOnLevel(DOC, "orders", "shop", true);
    expect(on(chosen)).toEqual(["shop"]);
    // One moved while the level inferred stays when it no longer does.
    const moved: DiagramTemplate = { ...DOC, meta: { ...DOC.meta, views: { orders: { nodes: { "ghost:shop": { x: -500, y: 0, w: 170, h: 76 } }, sides: { "ghost:till": "bottom" } } } } };
    expect(on(moved)).toEqual(["shop", "till"]);
    expect(on(clearLevelPlaces(moved, "orders"))).toEqual(["shop", "till"]);
    expect(on(setLevelSide(moved, "orders", "ghost:till", "left"))).toEqual(["shop", "till"]);
    const frame = scopedView(moved, "orders").nodes.find((n) => n.id === "boundary:orders")!;
    expect(on(dropOnLevel(moved, "orders", "ghost:shop", { x: frame.x + 40, y: frame.y + 80, w: 170, h: 76 }))).toEqual(["shop", "till"]);
  });

  it("puts what is chosen for it on it, joined on the level above", () => {
    const joined = connectOnLevel(inside(DOC, box("bank", { y: 500 })), "orders", "bank", "bottom")!;
    expect(joined.viewId).toBe("ghost:bank");
    expect(on(joined.template)).toEqual(["bank"]);
    expect(above(joined.template).at(-1)).toEqual([joined.edgeId, "orders", "bank", ""]);
    // One that was joined already is only shown.
    const shop = connectOnLevel(DOC, "orders", "shop", "left")!;
    expect(shop.already).toBe(true);
    expect(shop.template.edges).toEqual(DOC.edges);
    expect(on(shop.template)).toEqual(["shop"]);
  });
});

describe("hiding somebody on one level", () => {
  it("leaves the document's lines and every other level as they are, and is taken back whole", () => {
    const t = inferring(DOC);
    const hid = showOnLevel(t, "orders", "till", false);
    expect(on(hid)).toEqual(["shop", "ledger"]);
    expect(hid.edges).toEqual(t.edges);
    expect(above(hid)).toEqual(above(t));
    expect(levelAbsentees(hid, "orders").hidden).toEqual(["till"]);
    expect(validateTemplate(hid).meta?.views).toEqual({ orders: { shown: { "ghost:till": false } } });
    expect(showOnLevel(hid, "orders", "till", true)).toEqual({ ...t, meta: {} });
  });

  it("hides one with lines to what is inside too, and choosing it again brings it back", () => {
    const wired = validateTemplate({ ...DOC, edges: [...DOC.edges, line("e4", "shop", "basket")] }) as DiagramTemplate;
    const hid = showOnLevel(wired, "orders", "shop", false);
    expect(on(hid)).toEqual([]);
    expect(on(connectOnLevel(hid, "orders", "shop", "left")!.template)).toEqual(["shop"]);
  });

  it("does nothing for what isn't a neighbour, or is that way already", () => {
    for (const id of ["basket", "orders", "nobody"]) expect(showOnLevel(DOC, "orders", id, false)).toBe(DOC);
    expect(showOnLevel(DOC, "orders", "shop", false)).toBe(DOC);
    expect(showOnLevel(inferring(DOC), "orders", "shop", true).meta?.views).toBeUndefined();
  });

  it("goes with the box or the neighbour, and follows a new id", () => {
    const hid = showOnLevel(inferring(DOC), "orders", "till", false);
    expect(removeElements(hid, { nodes: ["till"] }).meta?.views).toBeUndefined();
    expect(renameNode(hid, "till", "counter").meta?.views).toEqual({ orders: { shown: { "ghost:counter": false } } });
  });
});

describe("a line pointed at a part of the box it goes to", () => {
  const t = inferring(DOC);
  const refined = edited(t, (edges) => edges.map((e) => (e.id === "ghost:e1" ? { ...e, target: "basket" } : e)));

  it("is the same line above, with its words, its route and its end", () => {
    expect(refined.edges.find((e) => e.id === "e1")).toEqual({ ...DOC.edges[0], targetPart: "basket" });
    expect(above(refined)).toEqual(above(t));
    expect(scopedView(refined, "orders").edges.find((e) => e.id === "ghost:e1")).toMatchObject({ target: "basket", label: "places" });
    // And can still be edited there.
    const said = atTop(refined, (edges) => edges.map((e) => (e.id === "e1" ? { ...e, data: { ...e.data, label: "orders" } } : e)));
    expect(said.edges[0]).toEqual({ ...refined.edges[0], label: "orders" });
  });

  it("goes back to the box, on to another part, and somewhere else", () => {
    const to = (target: string) => edited(refined, (edges) => edges.map((e) => (e.id === "ghost:e1" ? { ...e, target } : e))).edges.find((e) => e.id === "e1")!;
    expect(to("boundary:orders")).toEqual(DOC.edges[0]);
    expect(to("invoices")).toMatchObject({ target: "orders", targetPart: "invoices", points: [[300, -60]] });
    const elsewhere = edited(refined, (edges) => edges.map((e) => (e.id === "ghost:e1" ? { ...e, source: "ghost:till" } : e))).edges.find((e) => e.id === "e1")!;
    expect(elsewhere).toMatchObject({ source: "till", target: "orders", targetPart: "basket" });
    expect(elsewhere.points).toBeUndefined();
  });

  it("is turned round whole", () => {
    const turned = edited(refined, (edges) => edges.map((e) => (e.id === "ghost:e1" ? { ...e, source: e.target, target: e.source } : e))).edges.find((e) => e.id === "e1")!;
    expect(turned).toMatchObject({ source: "orders", sourcePart: "basket", target: "shop", start: { side: "left", t: 0.3 }, label: "places" });
    expect(turned.targetPart).toBeUndefined();
  });

  it("goes back to the box when the part is deleted, and follows its new id", () => {
    expect(removeElements(refined, { nodes: ["basket"] }).edges).toEqual(DOC.edges);
    expect(renameNode(refined, "basket", "cart").edges[0]!.targetPart).toBe("cart");
    expect(updateEdge(refined, "e1", { target: "ledger" }).edges[0]!.targetPart).toBeUndefined();
    expect(updateNode(refined, "basket", { parentId: "ledger" }).edges).toEqual(DOC.edges);
    expect(updateNode(refined, "basket", { parentId: "invoices" }).edges).toEqual(refined.edges);
  });

  it("is held to a part of its own box, and to what shows in an open group", () => {
    const say = (targetPart: string, target = "orders") => validateTemplate({ ...DOC, edges: [line("x", "shop", target, { targetPart })] }).edges[0]!;
    expect(say("ledger").targetPart).toBeUndefined();
    expect(say("orders").targetPart).toBeUndefined();
    expect(say("nobody").targetPart).toBeUndefined();
    const framed = validateTemplate({ version: 1, nodes: [box("a"), box("g", { kind: "group", w: 400, h: 300 }), box("in", { parentId: "g" }), box("deep", { parentId: "in" })], edges: [line("x", "a", "g", { targetPart: "deep" })] });
    expect(framed.edges[0]).toMatchObject({ target: "in", targetPart: "deep" });
    const report = validateTemplateReport({ ...DOC, edges: [line("x", "shop", "orders", { targetPart: "ledger" })] });
    expect(report.issues.map((i) => i.path)).toEqual(["/edges/0/targetPart"]);
  });

  it("goes with the box when that is copied, and is copied with the part", () => {
    const whole = duplicateWithConnections(refined, ["orders"]);
    const copy = whole.template.edges.find((e) => e.id !== "e1" && e.source === "shop")!;
    expect(copy).toMatchObject({ target: whole.idMap.orders, targetPart: whole.idMap.basket });
    const part = duplicateWithConnections(refined, ["basket"], { into: "orders" });
    const mine = part.template.edges.filter((e) => e.target === part.idMap.basket);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.targetPart).toBeUndefined();
    expect(above(part.template)).toEqual(above(refined));
    const pasted = pasteFragment(refined, copyFragment(refined, ["shop", "orders"]));
    expect(pasted.template.edges.at(-1)).toMatchObject({ target: pasted.idMap.orders, targetPart: pasted.idMap.basket });
  });

  it("keeps its part on the half that goes to it when a box is set into it", () => {
    const { template, nodeId } = insertOnLine(refined, "e1", { node: { label: "Gate" } })!;
    expect(template.edges.find((e) => e.target === nodeId)!.targetPart).toBeUndefined();
    expect(template.edges.find((e) => e.source === nodeId)).toMatchObject({ target: "orders", targetPart: "basket" });
  });

  it("is found by whoever asks what reaches the part, or the box", () => {
    expect(shortestPath(refined, "shop", "basket")!.edges).toEqual(["e1"]);
    expect(shortestPath(refined, "shop", "orders")!.edges).toEqual(["e1"]);
    expect([...neighbourhood(refined, "shop", 1).nodes.keys()].sort()).toEqual(["basket", "orders", "shop"]);
    const reach = (id: string) => impactOf(refined, { nodeId: id }, { via: "all" }).nodes.map((n) => n.id).sort();
    expect(reach("basket")).toEqual(["shop"]);
    expect(reach("orders")).toEqual(["shop", "till"]);
    const steps = resolvePath(refined, walkToPath(refined, shortestPath(refined, "shop", "basket")!, { id: "p" })).steps;
    expect(steps.map((s) => s.id)).toEqual(["shop", "e1", "basket"]);
    expect(resolvePath(refined, { id: "p", steps: ["shop", "e1", "basket"] }).steps.map((s) => s.id)).toEqual(["shop", "e1", "basket"]);
  });

  it("is drawn to the part on the box's own page of the hierarchy", () => {
    const wired = { ...refined, edges: [...refined.edges, { ...DOC.edges[2]!, id: "e5", source: "basket", target: "invoices" }] };
    expect(JSON.stringify(hierarchyView(wired, { focusId: "orders" }))).toContain("basket");
    expect(hierarchyView(refined).cells.length).toBe(hierarchyView(DOC).cells.length);
  });
});

describe("the detail under a line", () => {
  const detailed = validateTemplate({ ...DOC, edges: [...DOC.edges, line("e4", "shop", "basket", { label: "fills" }), line("e5", "shop", "invoices", { label: "asks" })] }) as DiagramTemplate;

  it("doesn't show on the level above, which has a line of its own there", () => {
    expect(above(detailed)).toEqual(above(DOC));
    expect(linesBetween(detailed, "shop", "orders").map((e) => e.id)).toEqual(["e1", "e4", "e5"]);
  });

  it("is one line there when there is nothing else, saying what they all say", () => {
    const only = (labels: [string, string]) => validateTemplate({ ...TOP, nodes: DOC.nodes, edges: [line("e4", "shop", "basket", { label: labels[0] }), line("e5", "shop", "invoices", { label: labels[1] })] }) as DiagramTemplate;
    expect(above(only(["fills", "asks"]))).toEqual([["collapsed:e4", "shop", "orders", ""]]);
    expect(above(only(["fills", "fills"]))).toEqual([["collapsed:e4", "shop", "orders", "fills"]]);
  });

  it("the other way is another line", () => {
    const back = validateTemplate({ ...DOC, edges: [...DOC.edges, line("e6", "basket", "shop", { label: "thanks" })] }) as DiagramTemplate;
    expect(above(back).at(-1)).toEqual(["collapsed:e6", "orders", "shop", "thanks"]);
  });
});

describe("editing, on the level above, a line that is drawn to a part alone", () => {
  const direct = validateTemplate({ ...TOP, nodes: DOC.nodes, edges: [line("e4", "shop", "basket", { label: "fills", end: { side: "top" } }), ...DOC.edges.slice(1)] }) as DiagramTemplate;
  const change = (data: Record<string, unknown>, ends: Record<string, unknown> = {}) => atTop(direct, (edges) => edges.map((e) => (e.id === "collapsed:e4" ? { ...e, ...ends, data: { ...e.data, ...data } } : e)));

  it("makes it the line between the two boxes, going on to the part as before", () => {
    const said = change({ label: "sends", points: [[200, 10]] });
    expect(said.edges[0]).toEqual({ ...direct.edges[0], label: "sends", target: "orders", targetPart: "basket", end: undefined, points: [[200, 10]] });
    expect(above(said)[0]).toEqual(["e4", "shop", "orders", "sends"]);
    expect(scopedView(said, "orders").edges.find((e) => e.id === "ghost:e4")).toMatchObject({ target: "basket", label: "sends" });
  });

  it("does nothing to it while nothing is edited, order and all", () => {
    expect(JSON.stringify(change({}))).toBe(JSON.stringify(direct));
    const moved = atTop(direct, (edges) => edges.map((e) => (e.id === "e2" ? { ...e, data: { ...e.data, label: "x" } } : e)));
    expect(moved.edges.map((e) => e.id)).toEqual(["e4", "e2", "e3"]);
  });

  it("keeps the edit when more is edited on the same canvas", () => {
    const said = change({ label: "sends" });
    // The canvas still calls the line by the stand-in's name.
    const rf = toReactFlow(direct);
    const again = fromReactFlow(rf.nodes, rf.edges.map((e) => (e.id === "collapsed:e4" ? { ...e, data: { ...e.data, label: "sends", color: "rose" as const } } : e)) as never, { base: said, meta: said.meta });
    expect(again.edges[0]).toMatchObject({ id: "e4", label: "sends", color: "rose", target: "orders", targetPart: "basket" });
  });

  it("takes it to another box, or turns it round", () => {
    expect(change({}, { target: "ledger" }).edges[0]).toMatchObject({ source: "shop", target: "ledger" });
    expect(change({}, { target: "ledger" }).edges[0]!.targetPart).toBeUndefined();
    expect(change({}, { source: "orders", target: "shop" }).edges[0]).toMatchObject({ source: "orders", sourcePart: "basket", target: "shop" });
  });

  it("leaves a line into a shut group with what is in it, route and all", () => {
    const shut = validateTemplate({
      version: 1,
      nodes: [box("a"), box("g", { kind: "group", x: 300, w: 400, h: 300, collapsed: true }), box("in", { parentId: "g", x: 30, y: 60 })],
      edges: [line("x", "a", "in", { end: { side: "top" }, points: [[100, 100]], endLabel: "1" })],
    }) as DiagramTemplate;
    const said = atTop(shut, (edges) => edges.map((e) => ({ ...e, data: { ...e.data, color: "rose" } })));
    expect(said.edges[0]).toEqual({ ...shut.edges[0], color: "rose" });
  });
});

describe("what a delete says it did", () => {
  it("names who is no longer joined to the box, here or above", () => {
    const wired = validateTemplate({ ...DOC, edges: [line("e4", "shop", "basket"), ...DOC.edges.slice(1)] }) as DiagramTemplate;
    expect(unjoinedBy(wired, removeElements(wired, { nodes: ["basket"] }), "orders")).toEqual(["shop"]);
    expect(unjoinedBy(wired, removeElements(wired, { edges: ["e2"] }), "orders")).toEqual(["till"]);
    expect(unjoinedBy(wired, removeElements(wired, { nodes: ["till"] }), "orders")).toEqual([]);
    expect(unjoinedBy(DOC, removeElements(DOC, { nodes: ["basket"] }), "orders")).toEqual([]);
  });

  it("won't take a neighbour off by a line with more under it", () => {
    const group = inferring(
      validateTemplate({ ...DOC, nodes: [...DOC.nodes, box("deep", { parentId: "basket" })], edges: [line("a", "shop", "basket"), line("b", "shop", "deep")] }) as DiagramTemplate,
    );
    expect(leaveLevel(group, "orders", "ghost:shop")).toBeNull();
    expect(leaveLevel(inferring(DOC), "orders", "ghost:shop")!.edges.map((e) => e.id)).toEqual(["e2", "e3"]);
  });
});

describe("two boxes deep", () => {
  /** A and B beside F in P, with a shop outside all of it. */
  const NESTED = validateTemplate({
    version: 1,
    nodes: [box("p", { x: 400 }), box("shop"), box("a", { parentId: "p" }), box("b", { parentId: "p", y: 150 }), box("f", { parentId: "p", x: 300 }), box("f1", { parentId: "f" })],
    edges: [line("x", "a", "f", { label: "asks" }), line("y", "shop", "p")],
  }) as DiagramTemplate;

  it("what is in the same box stands for itself, not for the box they are both in", () => {
    const t = inferring(NESTED);
    expect(on(t, "f")).toEqual(["a"]);
    const joined = connectOnLevel(connectOnLevel(t, "f", "a", "left")!.template, "f", "b", "right")!;
    expect(joined.viewId).toBe("ghost:b");
    expect(on(joined.template, "f")).toEqual(["a", "b"]);
    expect(on(connectOnLevel(t, "f", "shop", "left")!.template, "f")).toContain("shop");
  });

  it("something put out on to the level above stays on this one", () => {
    const added = addOutside(NESTED, "f", "right", { node: { label: "Refunds" }, line: {} })!;
    const up = showOnLevelAbove(added.template, added.nodeId)!;
    expect(up.already).toBe(true);
    expect(up.template.edges).toHaveLength(added.template.edges.length);
    expect(on(up.template, "f")).toContain("refunds");
    expect(up.edgeId).toBe(added.edgeId);
  });

  it("puts one out whose only line is from something inside it, or that has a line elsewhere first", () => {
    const only = validateTemplate({ version: 1, nodes: [box("f"), box("f1", { parentId: "f" }), box("api", { parentId: "f", outside: "right" }), box("h", { parentId: "api" })], edges: [line("x", "h", "f1")] }) as DiagramTemplate;
    expect(showOnLevelAbove(only, "api")).toMatchObject({ already: true, edgeId: "x" });
    const other = validateTemplate({ version: 1, nodes: [box("f"), box("shop", { x: 400 }), box("api", { parentId: "f", outside: "right" })], edges: [line("x", "api", "shop")] }) as DiagramTemplate;
    const up = showOnLevelAbove(other, "api")!;
    expect(up.already).toBe(false);
    expect(up.template.edges.find((e) => e.id === up.edgeId)).toMatchObject({ source: "f", target: "api" });
  });
});

describe("putting something on the level above that a line goes on to", () => {
  const { template: withApi } = addOutside(DOC, "orders", "right", { node: { label: "Lookup" }, line: { label: "offers" } })!;
  const t = validateTemplate({ ...withApi, nodes: [...withApi.nodes, box("route", { parentId: "lookup" })], edges: withApi.edges.map((e) => (e.id === "e3" ? { ...e, sourcePart: "lookup", points: [[600, 0]], end: { side: "top" } } : e)) }) as DiagramTemplate;

  it("makes the line its own, from where it now stands", () => {
    const up = showOnLevelAbove(t, "lookup")!.template;
    expect(up.edges.find((e) => e.id === "e3")).toEqual({ ...DOC.edges[2], source: "lookup", end: { side: "top" } });
    expect(above(up).map(([, a, b]) => `${a}>${b}`)).toContain("lookup>ledger");
    expect(validateTemplate(up)).toEqual(up);
  });

  it("keeps the rest of the way in", () => {
    const deep = validateTemplate({ ...t, edges: t.edges.map((e) => (e.id === "e3" ? { ...e, sourcePart: "route" } : e)) }) as DiagramTemplate;
    expect(showOnLevelAbove(deep, "lookup")!.template.edges.find((e) => e.id === "e3")).toMatchObject({ source: "lookup", sourcePart: "route" });
  });

  it("stands on the side it stood on, whatever was said of it there before", () => {
    const stale: DiagramTemplate = { ...withApi, meta: { ...withApi.meta, views: { orders: { sides: { "ghost:lookup": "bottom" } } } } };
    expect(scopedView(showOnLevelAbove(stale, "lookup")!.template, "orders").nodes.find((n) => n.id === "ghost:lookup")!.x).toBeGreaterThan(300);
    expect(showOnLevelAbove(stale, "lookup")!.template.meta?.views?.orders?.sides).toBeUndefined();
  });
});

describe("taking a group away", () => {
  const T = validateTemplate({
    version: 1,
    nodes: [box("orders", { x: 400 }), box("cart", { parentId: "orders" }), box("core", { kind: "group", parentId: "orders", x: 260, w: 300, h: 200 }), box("in1", { parentId: "core", x: 24, y: 48 }), box("deep", { parentId: "in1" })],
    edges: [line("x", "cart", "in1"), line("y", "cart", "deep")],
  }) as DiagramTemplate;

  it("leaves what was in it where it was, lines, insides and all", () => {
    const { template, freed } = ungroup(T, ["core"]);
    expect(freed).toEqual(["in1"]);
    expect(template.nodes.find((n) => n.id === "in1")).toMatchObject({ parentId: "orders", x: 284, y: 48 });
    expect(template.nodes.find((n) => n.id === "deep")).toEqual(T.nodes.find((n) => n.id === "deep"));
    expect(template.edges).toEqual(T.edges);
    expect(template.nodes.some((n) => n.id === "core")).toBe(false);
  });

  it("finds room for what stood outside it, and for what lands on something", () => {
    const beside = validateTemplate({ version: 1, nodes: [box("a"), box("g", { kind: "group", x: 300, w: 300, h: 200 }), box("in", { parentId: "g", x: 24, y: 48 }), box("api", { parentId: "g", outside: "right" })], edges: [line("x", "in", "api"), line("y", "g", "api")] }) as DiagramTemplate;
    const freed = ungroup(beside, ["g"]).template;
    expect(freed.nodes.find((n) => n.id === "api")!.outside).toBeUndefined();
    expect(freed.edges.map((e) => e.id)).toEqual(["x"]);
    expect(hasOverlaps(freed)).toBe(false);
    // Shut, the group took less room than what is in it does.
    const tight = { ...T, nodes: [...T.nodes, { ...T.nodes[1]!, id: "near", x: 280, y: 60 }] };
    const row = (t: DiagramTemplate) => ({ ...t, nodes: t.nodes.filter((n) => n.parentId === "orders").map((n) => ({ ...n, parentId: null })), edges: [] });
    expect(hasOverlaps(row(ungroup(tight, ["core"]).template))).toBe(false);
  });

  it("does nothing to what isn't one", () => {
    expect(ungroup(T, ["cart", "nobody"])).toEqual({ template: T, freed: [] });
  });
});

describe("copies on and off a level", () => {
  it("take a route along by as much as its boxes went", () => {
    const pasted = pasteFragment(DOC, copyFragment(DOC, ["shop", "orders"]), { into: "orders" });
    const at = (id: string) => pasted.template.nodes.find((n) => n.id === pasted.idMap[id])!;
    const [dx, dy] = [at("shop").x - 0, at("shop").y - 0];
    expect(pasted.template.edges.at(-1)!.points).toEqual([[300 + dx, -60 + dy]]);
  });

  it("stand clear of each other at the top, though one stood outside its box", () => {
    const { template, nodeId } = addOutside(DOC, "orders", "right", { node: { label: "API" }, line: {} })!;
    const pasted = pasteFragment(template, copyFragment(template, ["basket", nodeId]), { into: null });
    expect(hasOverlaps({ ...pasted.template, nodes: pasted.template.nodes.filter((n) => pasted.newNodeIds.includes(n.id)), edges: [] })).toBe(false);
  });

  it("open as the box they are copied from does", () => {
    const t = showOnLevel(setLevelSide(inferring(DOC), "orders", "ghost:ledger", "bottom"), "orders", "till", false);
    const { template, idMap } = duplicateWithConnections(t, ["orders"]);
    expect(template.meta!.views![idMap.orders!]).toEqual(t.meta!.views!.orders);
    expect(on(template, idMap.orders!)).toEqual(["shop", "ledger"]);
  });

  it("come through a clipboard with nonsense in it", () => {
    const { template, nodeId } = addOutside(DOC, "orders", "right", { node: { label: "API" }, line: {} })!;
    const fragment = JSON.parse(JSON.stringify(copyFragment(template, [nodeId])));
    fragment.meta.homes[nodeId].lines = [null, 7, ...fragment.meta.homes[nodeId].lines];
    expect(pasteFragment(template, fragment, { into: "orders" }).template.edges).toHaveLength(template.edges.length + 1);
  });
});

describe("what else a level keeps straight", () => {
  it("is inside the box it is moved to, and leaves no place behind in the one it left", () => {
    const { template, nodeId } = addOutside(DOC, "orders", "right", { node: { label: "API" } })!;
    const placed: DiagramTemplate = { ...template, meta: { ...template.meta, views: { orders: { nodes: { [nodeId]: { x: 900, y: 0, w: 170, h: 76 } } } } } };
    const moved = updateNode(placed, nodeId, { parentId: "ledger" });
    expect(moved.nodes.find((n) => n.id === nodeId)!.outside).toBeUndefined();
    expect(moved.meta?.views).toBeUndefined();
    expect(updateNode(placed, nodeId, { parentId: "ledger", outside: "right" }).nodes.find((n) => n.id === nodeId)!.outside).toBe("right");
    expect(removeElements(placed, { nodes: [nodeId] }).meta?.views).toBeUndefined();
  });

  it("renames the middle of a context map with its box", () => {
    const t = validateTemplate({ ...DOC, settings: { contextMap: { hub: "orders" } } }) as DiagramTemplate;
    expect(validateTemplate(renameNode(t, "orders", "sales")).settings?.contextMap).toEqual({ hub: "sales" });
  });

  describe("under a provider selection", () => {
    const cloud = (provider: string) =>
      validateTemplate({
        version: 1,
        settings: { inferBoundary: true },
        zones: [{ id: "z", label: "Cloud", shape: "rect", x: -50, y: -50, w: 2000, h: 1200, provider, providers: ["aws", "gcp"] }],
        nodes: [
          box("app", { kind: "group", zoneId: "z", x: 400, w: 500, h: 400 }),
          box("api", { parentId: "app", zoneId: "z", x: 40, y: 60 }),
          box("lambda", { parentId: "app", zoneId: "z", x: 40, y: 200, providers: ["aws"] }),
          box("handler", { parentId: "lambda" }),
          box("rds", { x: 1100, zoneId: "z", providers: ["aws"] }),
          box("sql", { x: 1100, y: 200, zoneId: "z", providers: ["gcp"] }),
        ],
        edges: [line("a", "api", "rds"), line("b", "api", "sql"), line("c", "api", "lambda"), line("d", "sql", "app", { targetPart: "handler" })],
      }) as DiagramTemplate;
    const drawn = (t: DiagramTemplate, includeHidden?: boolean) => scopedView(t, "app", { includeHidden }).nodes.map((n) => n.id).sort();

    it("leaves out what the level above leaves out, and says nothing of it", () => {
      expect(drawn(cloud("aws"))).toEqual(["api", "boundary:app", "ghost:rds", "lambda"]);
      expect(drawn(cloud("gcp"))).toEqual(["api", "boundary:app", "ghost:sql"]);
      expect(drawn(cloud("gcp"), true)).toEqual(["api", "boundary:app", "ghost:rds", "ghost:sql", "lambda"]);
      expect(levelAbsentees({ ...cloud("gcp"), settings: {} }, "app")).toEqual({ hidden: [], above: [] });
    });

    it("keeps it through an edit, and deletes what was shown", () => {
      const t = cloud("gcp");
      expect(edited(t, (edges) => edges, "app")).toEqual(t);
      const without = (includeHidden: boolean, gone: string) => {
        const rf = toReactFlow(scopedView(t, "app", { includeHidden }));
        const left = liftScopedReactFlow(rf.nodes.filter((n) => n.id !== gone), rf.edges.filter((e) => e.source !== gone && e.target !== gone), "app", { base: t, meta: t.meta, includeHidden });
        return [left.nodes.map((n) => n.id), left.edges.map((e) => e.id)];
      };
      expect(without(false, "api")).toEqual([["app", "lambda", "handler", "rds", "sql"], ["d"]]);
      expect(without(true, "lambda")).toEqual([["app", "api", "rds", "sql"], ["a", "b"]]);
    });

    it("shows everything in a box that is itself hidden, once it is opened", () => {
      expect(scopedView(cloud("gcp"), "lambda").nodes.map((n) => n.id)).toContain("handler");
    });
  });

  it("paints a neighbour as it is painted where it lives", () => {
    const t = inferring({ ...DOC, nodes: DOC.nodes.map((n) => (n.id === "shop" ? { ...n, color: "#b91c1c", fillColor: "#fee2e2", opacity: 0.5, tags: ["eu"] } : n)) });
    const ghosts = scopedView(t, "orders").nodes;
    expect(ghosts.find((n) => n.id === "ghost:shop")).toMatchObject({ color: "#b91c1c", fillColor: "#fee2e2", opacity: 0.5, tags: ["eu"] });
    expect(ghosts.find((n) => n.id === "ghost:till")).not.toHaveProperty("color");
    expect(edited(t, (edges) => edges)).toEqual(t);
  });

  it("counts a part a line goes on to as connected", () => {
    const orphans = (t: DiagramTemplate) => lintTemplate(t).filter((f) => f.rule === "no-orphans").flatMap((f) => f.nodeIds);
    expect(orphans(DOC)).toEqual(["basket", "invoices"]);
    expect(orphans({ ...DOC, edges: DOC.edges.map((e) => (e.id === "e1" ? { ...e, targetPart: "basket" } : e)) })).toEqual(["invoices"]);
  });

  it("says so when the setting is neither on nor off", () => {
    const said = (inferBoundary: unknown) => validateTemplateReport({ ...DOC, settings: { inferBoundary } }).issues.map((i) => i.path);
    expect([said(true), said(false), said("yes")]).toEqual([[], [], ["/settings/inferBoundary"]]);
  });

  it("isn't judged at the top for a line that is drawn on it alone", () => {
    const t = validateTemplate({ version: 1, nodes: [box("g", { kind: "group", w: 500, h: 400 }), box("in1", { parentId: "g", x: 40, y: 60 }), box("in2", { parentId: "g", x: 40, y: 220 }), box("out", { parentId: "g", outside: "right" })], edges: [line("a", "out", "in2", { label: "a long name for a line" }), line("b", "out", "g", { label: "another long name for a line" })] }) as DiagramTemplate;
    expect(lintLayout(t).findings).toEqual([]);
  });

  it("keeps a loop's own route in every view of a level", () => {
    const { template, nodeId } = addOutside(inferring(DOC), "orders", "right", { node: { label: "API" } })!;
    const looped = validateTemplate({ ...template, edges: [...template.edges, line("loop", nodeId, nodeId, { points: [[10, 10], [20, 20]], start: { side: "top" }, end: { side: "right" } })] }) as DiagramTemplate;
    for (const boundaryView of [undefined, "focus", "summary"] as const) {
      const t = { ...looped, settings: { ...(boundaryView ? { boundaryView } : {}), ...looped.settings } };
      expect(JSON.stringify(edited(t, (edges) => edges))).toBe(JSON.stringify(t));
    }
  });
});

describe("what a model is told of it", () => {
  it("that a level can start from the one above, and that it is the user's to ask for", () => {
    for (const geometry of [true, false]) {
      const rule = /settings\.inferBoundary true[^.]*\./.exec(buildSystemPrompt({ geometry }))?.[0];
      expect(rule).toContain("only when the user asks");
    }
  });
});
