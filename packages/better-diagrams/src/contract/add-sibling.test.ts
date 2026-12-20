/**
 * add-sibling.test.ts — a box beside one already drawn, fed by what feeds it:
 * its sibling in the hierarchy, under what is above them both.
 */
import { describe, expect, it } from "vitest";
import { addSibling, siblingFeeds } from "./add-sibling";
import { hierarchyView, type HierarchyView } from "./hierarchy";
import { validateTemplate, type DiagramNode, type DiagramTemplate } from "./schema";

type Extra = Record<string, unknown>;
const node = (id: string, x: number, y: number, extra: Extra = {}) => ({ id, label: id, kind: "service", x, y, w: 170, h: 76, ...extra });
const edge = (source: string, target: string, extra: Extra = {}) => ({ id: `${source}>${target}`, source, target, ...extra });
const doc = (nodes: unknown[], edges: unknown[] = [], extra: Extra = {}): DiagramTemplate => validateTemplate({ version: 1, nodes, edges, ...extra });

const byId = (t: DiagramTemplate, id: string): DiagramNode => {
  const n = t.nodes.find((m) => m.id === id);
  if (!n) throw new Error(`no node "${id}"`);
  return n;
};
const abs = (t: DiagramTemplate, id: string) => {
  let n = byId(t, id);
  let x = n.x;
  let y = n.y;
  while (n.parentId) {
    n = byId(t, n.parentId);
    x += n.x;
    y += n.y;
  }
  return { x, y, w: byId(t, id).w, h: byId(t, id).h };
};
const apart = (p: { x: number; y: number; w: number; h: number }, q: typeof p) =>
  p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y;
/** No two boxes on one canvas overlap: every pair of the given ids is apart. */
const noOverlaps = (t: DiagramTemplate, ids: string[]) => {
  for (const a of ids) for (const b of ids) if (a < b) expect(apart(abs(t, a), abs(t, b)), `${a} and ${b} overlap`).toBe(true);
};
const cell = (view: HierarchyView, id: string) => view.cells.find((c) => c.id === id)!;
/** The ids of a row of the hierarchy, left to right: the cells at `id`'s height. */
const rowOf = (view: HierarchyView, id: string) =>
  view.cells
    .filter((c) => c.role === "cell" && c.y === cell(view, id).y)
    .sort((p, q) => p.x - q.x)
    .map((c) => c.id);

/** A parent leading to one box, left to right, as a new diagram is drawn. */
const PAIR = doc([node("p", 0, 0), node("x", 300, 0)], [edge("p", "x")]);

describe("addSibling: its lines", () => {
  it("is fed by what feeds the box, and nothing else moves", () => {
    const result = addSibling(PAIR, "x", { node: { id: "y", label: "Y" } })!;
    const t = result.template;
    expect(t.edges.filter((e) => e.target === "y").map((e) => e.source)).toEqual(["p"]);
    expect(result.edgeIds).toHaveLength(1);
    expect(result.moved).toEqual([]);
    expect(byId(t, "y")).toMatchObject({ kind: "service", parentId: null });
  });

  it("copies each line's look but not its words, and leaves a secondary line out", () => {
    const fed = doc(
      [node("a", 0, 0), node("b", 0, 200), node("c", 0, 400), node("x", 300, 100)],
      [edge("a", "x", { label: "reads", style: "dashed", color: "amber", seq: 2 }), edge("b", "x"), edge("c", "x", { secondary: true })],
    );
    expect(siblingFeeds(fed, "x").map((e) => e.id)).toEqual(["a>x", "b>x"]);
    const t = addSibling(fed, "x", { node: { id: "y" } })!.template;
    const into = t.edges.filter((e) => e.target === "y");
    expect(into.map((e) => e.source)).toEqual(["a", "b"]);
    expect(into[0]).toMatchObject({ style: "dashed", color: "amber", label: "" });
    expect(into[0]!.seq).toBeUndefined();
  });

  it("beside a box nothing leads into, is another top box with no lines yet; and null for a box that isn't there", () => {
    expect(siblingFeeds(PAIR, "p")).toEqual([]);
    const result = addSibling(PAIR, "p", { node: { id: "q" } })!;
    expect(result.edgeIds).toEqual([]);
    expect(result.template.edges.some((e) => e.source === "q" || e.target === "q")).toBe(false);
    // Across the flow from p, level with it: the way a top box beside it would stand.
    expect(abs(result.template, "q").x).toBe(abs(result.template, "p").x);
    noOverlaps(result.template, ["p", "x", "q"]);
    expect(addSibling(PAIR, "nope")).toBeNull();
  });

  it("leaves the document it was given as it was, and refuses an id in use", () => {
    const before = JSON.stringify(PAIR);
    addSibling(PAIR, "x");
    expect(JSON.stringify(PAIR)).toBe(before);
    expect(() => addSibling(PAIR, "x", { node: { id: "p" } })).toThrow(/already exists/);
  });
});

describe("addSibling: where, and what the hierarchy makes of it", () => {
  it("goes across the flow, level with the box: after it, right of it in the hierarchy, under one parent spanning both", () => {
    const t = addSibling(PAIR, "x", { node: { id: "y" } })!.template;
    // Left to right: across is down the canvas.
    expect(abs(t, "y").x).toBe(abs(t, "x").x);
    expect(abs(t, "y").y).toBeGreaterThan(abs(t, "x").y + abs(t, "x").h);
    noOverlaps(t, ["p", "x", "y"]);
    const view = hierarchyView(t);
    expect(rowOf(view, "x")).toEqual(["x", "y"]);
    // The parent spans both: the width split between them.
    const p = cell(view, "p");
    expect(p.x).toBeLessThanOrEqual(cell(view, "x").x);
    expect(p.x + p.w).toBeGreaterThanOrEqual(cell(view, "y").x + cell(view, "y").w);
  });

  it("goes before it, left of it in the hierarchy", () => {
    const t = addSibling(PAIR, "x", { side: "before", node: { id: "y" } })!.template;
    expect(abs(t, "y").y + abs(t, "y").h).toBeLessThan(abs(t, "x").y);
    expect(rowOf(hierarchyView(t), "x")).toEqual(["y", "x"]);
  });

  it("goes across a top-down flow the other way: beside it on the canvas too", () => {
    const down = doc([node("p", 0, 0), node("x", 0, 240)], [edge("p", "x")]);
    const t = addSibling(down, "x", { node: { id: "y" } })!.template;
    expect(abs(t, "y").y).toBe(abs(t, "x").y);
    expect(abs(t, "y").x).toBeGreaterThan(abs(t, "x").x + abs(t, "x").w);
    expect(rowOf(hierarchyView(t), "x")).toEqual(["x", "y"]);
  });

  it("squeezes in right beside the box, moving the siblings past it along — never jumping past them", () => {
    const three = doc(
      [node("p", 0, 100), node("x", 300, 0), node("z", 300, 110), node("w", 300, 220)],
      [edge("p", "x"), edge("p", "z"), edge("p", "w")],
    );
    const result = addSibling(three, "x", { node: { id: "y" } })!;
    const t = result.template;
    expect(rowOf(hierarchyView(t), "x")).toEqual(["x", "y", "z", "w"]);
    noOverlaps(t, ["p", "x", "y", "z", "w"]);
    expect(abs(t, "x")).toEqual(abs(three, "x"));
    expect(result.moved).toEqual(expect.arrayContaining(["z", "w"]));
  });

  it("goes the way its siblings already spread, even with the box above it well off to one side", () => {
    // The parent has drifted down below its children (as making room moves
    // it): the line in to Orders runs more up than across, but Orders and
    // its siblings stand in a column, so the new one joins the column.
    const drifted = doc(
      [node("p", 0, 420), node("x", 300, 0), node("z", 300, 110), node("db", 600, 0)],
      [edge("p", "x"), edge("p", "z"), edge("x", "db")],
    );
    const t = addSibling(drifted, "x", { node: { id: "y" } })!.template;
    expect(abs(t, "y").x).toBe(abs(t, "x").x);
    expect(rowOf(hierarchyView(t), "x")).toEqual(["x", "y", "z"]);
    // Clear of the line from Orders to its database, which runs across.
    expect(abs(t, "y").y).toBeGreaterThan(abs(t, "x").y + abs(t, "x").h);
    noOverlaps(t, ["p", "x", "y", "z", "db"]);
  });

  it("before a box with no room there, takes its place and the box moves along", () => {
    const three = doc(
      [node("p", 0, 100), node("w", 300, 0), node("x", 300, 110)],
      [edge("p", "w"), edge("p", "x")],
    );
    const t = addSibling(three, "x", { side: "before", node: { id: "y" } })!.template;
    expect(rowOf(hierarchyView(t), "x")).toEqual(["w", "y", "x"]);
    noOverlaps(t, ["p", "w", "x", "y"]);
    expect(abs(t, "w")).toEqual(abs(three, "w"));
  });

  it("is fed by several, as the box is, and sits beside it on the row they share", () => {
    const shared = doc(
      [node("top", 0, 120), node("a", 300, 0), node("b", 300, 240), node("x", 600, 120)],
      [edge("top", "a"), edge("top", "b"), edge("a", "x"), edge("b", "x")],
    );
    const t = addSibling(shared, "x", { node: { id: "y" } })!.template;
    expect(t.edges.filter((e) => e.target === "y").map((e) => e.source).sort()).toEqual(["a", "b"]);
    const view = hierarchyView(t);
    expect(cell(view, "y").y).toBe(cell(view, "x").y);
  });
});

describe("addSibling: frames", () => {
  it("stays in the box's group, which grows to hold it, and what is past the group moves along", () => {
    const grouped = doc(
      [
        node("p", 0, 60),
        node("g", 300, 0, { kind: "group", w: 230, h: 160 }),
        node("x", 30, 48, { parentId: "g" }),
        node("below", 300, 190),
      ],
      [edge("p", "x")],
    );
    const result = addSibling(grouped, "x", { node: { id: "y" } })!;
    const t = result.template;
    expect(byId(t, "y").parentId).toBe("g");
    const g = abs(t, "g");
    const y = abs(t, "y");
    expect(y.y + y.h).toBeLessThanOrEqual(g.y + g.h);
    noOverlaps(t, ["p", "g", "below"]);
    noOverlaps(t, ["x", "y"]);
    expect(result.moved).toEqual(expect.arrayContaining(["g", "below"]));
  });

  it("in a swimlane, stays in the box's lane, which grows to hold it, and nothing overlaps", () => {
    const pool = doc(
      [
        node("sales", 0, 0, { kind: "lane", label: "Sales", w: 700, h: 120 }),
        node("ops", 0, 120, { kind: "lane", label: "Ops", w: 700, h: 120 }),
        node("start", 60, 30, { parentId: "sales", kind: "process", w: 140, h: 60 }),
        node("x", 300, 30, { parentId: "sales", kind: "process", w: 140, h: 60 }),
        node("ship", 300, 30, { parentId: "ops", kind: "process", w: 140, h: 60 }),
      ],
      [edge("start", "x"), edge("x", "ship")],
    );
    const t = addSibling(pool, "x", { node: { id: "y", kind: "process" } })!.template;
    expect(byId(t, "y").parentId).toBe("sales");
    const sales = abs(t, "sales");
    const y = abs(t, "y");
    expect(y.y + y.h).toBeLessThanOrEqual(sales.y + sales.h);
    noOverlaps(t, ["start", "x", "y", "ship"]);
    noOverlaps(t, ["sales", "ops"]);
  });
});
