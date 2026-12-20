/**
 * hierarchy-edit.test.ts — the hierarchy view's edits that aren't a new box,
 * each checked by what the view then draws.
 */
import { describe, expect, it } from "vitest";
import { connectBoxes, groupBoxes, moveUnder, reorderSiblings } from "./hierarchy-edit";
import { hierarchyView, type HierarchyView } from "./hierarchy";
import { validateTemplate, type DiagramNode, type DiagramTemplate } from "./schema";

type Extra = Record<string, unknown>;
const node = (id: string, x: number, y: number, extra: Extra = {}) => ({ id, label: id, kind: "service", x, y, w: 170, h: 76, ...extra });
const edge = (source: string, target: string, extra: Extra = {}) => ({ id: `${source}>${target}`, source, target, ...extra });
const doc = (nodes: unknown[], edges: unknown[] = []): DiagramTemplate => validateTemplate({ version: 1, nodes, edges });
const byId = (t: DiagramTemplate, id: string): DiagramNode => t.nodes.find((n) => n.id === id)!;
const cell = (view: HierarchyView, id: string) => view.cells.find((c) => c.id === id)!;
const rowOf = (view: HierarchyView, id: string) =>
  view.cells
    .filter((c) => c.role === "cell" && c.y === cell(view, id).y)
    .sort((p, q) => p.x - q.x)
    .map((c) => c.id);
/** The row `id` stands in, under `parentId` only: the cells at its height within the parent's span. */
const rowUnder = (view: HierarchyView, parentId: string, id: string) => {
  const p = cell(view, parentId);
  return rowOf(view, id).filter((other) => cell(view, other).x >= p.x - 0.5 && cell(view, other).x + cell(view, other).w <= p.x + p.w + 0.5);
};
const ends = (t: DiagramTemplate) => t.edges.map((e) => `${e.source}>${e.target}`).sort();
/** Where a box is on its canvas: its own place plus every frame's round it. */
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
/** No two of the given boxes overlap. */
const noOverlaps = (t: DiagramTemplate, ids: string[]) => {
  for (const a of ids) for (const b of ids) if (a < b) expect(apart(abs(t, a), abs(t, b)), `${a} and ${b} overlap`).toBe(true);
};

/** An API over three services, Orders with a database under it; laid out left to right. */
const API = doc(
  [node("api", 0, 120), node("orders", 300, 0), node("ship", 300, 120), node("bill", 300, 240), node("db", 600, 0, { kind: "database" })],
  [edge("api", "orders", { style: "dashed", color: "amber", label: "calls" }), edge("api", "ship"), edge("api", "bill"), edge("orders", "db")],
);

describe("connectBoxes", () => {
  it("draws a line from one box to another, once", () => {
    const result = connectBoxes(API, "ship", "db")!;
    expect(ends(result.template)).toContain("ship>db");
    expect(connectBoxes(result.template, "ship", "db")).toBeNull();
    expect(connectBoxes(API, "ship", "ship")).toBeNull();
    expect(connectBoxes(API, "ship", "nope")).toBeNull();
  });

  it("puts what both now lead to on the shelf under both", () => {
    const t = connectBoxes(API, "ship", "db")!.template;
    const view = hierarchyView(t);
    // db is reached through orders and through ship: it hangs under what is above both.
    expect(cell(view, "db").y).toBeGreaterThan(cell(view, "ship").y);
  });
});

describe("moveUnder: its lines", () => {
  it("hangs a box under another: its lines in go, one from the new parent comes, saying what the old one said, with its look", () => {
    const result = moveUnder(API, "orders", "ship")!;
    const t = result.template;
    expect(ends(t)).toEqual(["api>bill", "api>ship", "orders>db", "ship>orders"]);
    expect(result.removed).toEqual(["api>orders"]);
    const fresh = t.edges.find((e) => e.id === result.edgeId)!;
    expect(fresh).toMatchObject({ source: "ship", target: "orders", style: "dashed", color: "amber", label: "calls" });
    // What was under it came with it.
    const view = hierarchyView(t);
    expect(cell(view, "orders").y).toBeGreaterThan(cell(view, "ship").y);
    expect(cell(view, "db").y).toBeGreaterThan(cell(view, "orders").y);
  });

  it("keeps the words of the first line it replaces, never its place in a sequence", () => {
    const fed = doc(
      [node("a", 0, 0), node("b", 0, 200), node("x", 300, 100), node("p", 0, 400)],
      [edge("a", "x", { label: "reads", seq: 3 }), edge("b", "x", { label: "writes" })],
    );
    const result = moveUnder(fed, "x", "p")!;
    const fresh = result.template.edges.find((e) => e.id === result.edgeId)!;
    expect(fresh.label).toBe("reads");
    expect(fresh.seq).toBeUndefined();
    expect(result.removed.sort()).toEqual(["a>x", "b>x"]);
  });

  it("refuses to hang a box under its own branch, under itself, or where it already hangs", () => {
    expect(moveUnder(API, "orders", "db")).toBeNull();
    expect(moveUnder(API, "orders", "orders")).toBeNull();
    expect(moveUnder(API, "orders", "api")).toBeNull();
  });

  it("keeps the lines of people who use it, who stand beside the hierarchy", () => {
    const used = doc(
      [node("u", 0, 0, { kind: "actor", w: 48, h: 48 }), ...API.nodes],
      [...API.edges, edge("u", "orders")],
    );
    const t = moveUnder(used, "orders", "ship")!.template;
    expect(ends(t)).toContain("u>orders");
    expect(ends(t)).not.toContain("api>orders");
  });

  it("leaves the document it was given as it was", () => {
    const before = JSON.stringify(API);
    moveUnder(API, "orders", "ship");
    moveUnder(API, "db", "api");
    expect(JSON.stringify(API)).toBe(before);
  });
});

describe("moveUnder: on the canvas", () => {
  it("goes after the new parent's last child, level with it: last in its row of the hierarchy", () => {
    const result = moveUnder(API, "db", "api")!;
    const t = result.template;
    expect(result.placed).toEqual(["db"]);
    expect(result.moved).toEqual([]);
    // Down the column the siblings stand in, a node gap after Billing.
    expect(byId(t, "db")).toMatchObject({ x: 300, y: 240 + 76 + 40 });
    expect(rowOf(hierarchyView(t), "db")).toEqual(["orders", "ship", "bill", "db"]);
    noOverlaps(t, ["api", "orders", "ship", "bill", "db"]);
    for (const id of ["api", "orders", "ship", "bill"]) expect(byId(t, id)).toEqual(byId(API, id));
  });

  it("brings its branch along, every box where it was from it; out from a parent with no children, along the flow", () => {
    const result = moveUnder(API, "orders", "ship")!;
    const t = result.template;
    expect(result.placed).toEqual(["orders", "db"]);
    // A rank gap out from Shipping, level with it.
    expect(byId(t, "orders")).toMatchObject({ x: 300 + 170 + 96, y: 120 });
    expect(byId(t, "db").x - byId(t, "orders").x).toBe(300);
    expect(byId(t, "db").y - byId(t, "orders").y).toBe(0);
    noOverlaps(t, ["api", "orders", "ship", "bill", "db"]);
    const view = hierarchyView(t);
    expect(rowOf(view, "ship")).toEqual(["ship", "bill"]);
    expect(rowOf(view, "orders")).toEqual(["orders"]);
  });

  it("leaves behind what is reached another way too, and a person who uses the branch", () => {
    const shared = doc(
      [...API.nodes, node("u", 900, 0, { kind: "actor", w: 48, h: 48 }), node("cache", 900, 120)],
      [...API.edges, edge("bill", "db"), edge("u", "orders"), edge("orders", "cache"), edge("u", "cache")],
    );
    const result = moveUnder(shared, "orders", "ship")!;
    // The database is Billing's too; the cache is the branch's alone, whoever uses it.
    expect(result.placed.sort()).toEqual(["cache", "orders"]);
    expect(byId(result.template, "db")).toEqual(byId(shared, "db"));
    expect(byId(result.template, "u")).toEqual(byId(shared, "u"));
  });

  it("makes room after the last child as a box added beside it does: what is past it moves along", () => {
    const crowded = doc(
      [...API.nodes, node("audit", 300, 380), node("logs", 300, 480), node("ops", 0, 420)],
      [...API.edges, edge("ops", "audit"), edge("ops", "logs")],
    );
    const result = moveUnder(crowded, "db", "api")!;
    const t = result.template;
    expect(rowUnder(hierarchyView(t), "api", "db")).toEqual(["orders", "ship", "bill", "db"]);
    expect(result.moved).toEqual(expect.arrayContaining(["audit", "logs"]));
    noOverlaps(t, ["api", "orders", "ship", "bill", "db", "audit", "logs", "ops"]);
    // What was before it stays.
    for (const id of ["api", "orders", "ship", "bill"]) expect(byId(t, id)).toEqual(byId(crowded, id));
  });

  it("steps past what stands across the way, rather than landing on it", () => {
    // A box half in the gap after Billing, not one of the API's.
    const tucked = doc([...API.nodes, node("stray", 300, 330), node("ops", 0, 330)], [...API.edges, edge("ops", "stray")]);
    const t = moveUnder(tucked, "db", "api")!.template;
    expect(byId(t, "db").y).toBeGreaterThanOrEqual(330 + 76 + 24);
    expect(byId(t, "stray")).toEqual(byId(tucked, "stray"));
    expect(rowUnder(hierarchyView(t), "api", "db")).toEqual(["orders", "ship", "bill", "db"]);
    noOverlaps(t, ["api", "orders", "ship", "bill", "db", "stray", "ops"]);
  });

  it("goes across a top-down flow the other way: beside the children on the canvas", () => {
    const down = doc(
      [node("top", 200, 0), node("a", 0, 200), node("b", 240, 200), node("loose", 600, 0), node("leaf", 600, 200)],
      [edge("top", "a"), edge("top", "b"), edge("loose", "leaf")],
    );
    const result = moveUnder(down, "leaf", "top")!;
    expect(byId(result.template, "leaf")).toMatchObject({ x: 240 + 170 + 40, y: 200 });
    expect(rowOf(hierarchyView(result.template), "leaf")).toEqual(["a", "b", "leaf"]);
  });

  it("stays in a group with its new parent, which grows to hold it, and what is past the group moves along", () => {
    const grouped = doc(
      [
        node("g", 0, 0, { kind: "group", w: 460, h: 172 }),
        node("p", 24, 48, { parentId: "g" }),
        node("a", 266, 48, { parentId: "g" }),
        node("m", 500, 48, { parentId: "g" }),
        node("below", 0, 220),
      ],
      [edge("p", "a")],
    );
    const result = moveUnder(grouped, "m", "p")!;
    const t = result.template;
    expect(byId(t, "m")).toMatchObject({ parentId: "g", x: 266, y: 48 + 76 + 40 });
    const g = abs(t, "g");
    const m = abs(t, "m");
    expect(m.y + m.h).toBeLessThanOrEqual(g.y + g.h);
    expect(result.moved).toEqual(expect.arrayContaining(["g", "below"]));
    noOverlaps(t, ["p", "a", "m"]);
    noOverlaps(t, ["g", "below"]);
    expect(rowOf(hierarchyView(t), "m")).toEqual(["a", "m"]);
  });

  it("only rewires a box on another canvas or in another frame than its new parent, and never moves a locked box", () => {
    const framed = doc(
      [node("g", 300, 0, { kind: "group", w: 230, h: 160 }), node("inside", 30, 48, { parentId: "g" }), node("p", 0, 0), node("q", 0, 300)],
      [edge("q", "inside")],
    );
    const across = moveUnder(framed, "inside", "p")!;
    expect(ends(across.template)).toEqual(["p>inside"]);
    expect(across.placed).toEqual([]);
    expect(byId(across.template, "inside")).toEqual(byId(framed, "inside"));

    const locked = doc(API.nodes.map((n) => (n.id === "db" ? { ...n, locked: true } : n)), API.edges);
    const result = moveUnder(locked, "db", "api")!;
    expect(ends(result.template)).toContain("api>db");
    expect(result.placed).toEqual([]);
    expect(byId(result.template, "db")).toEqual(byId(locked, "db"));
  });

  it("leaves a locked box of its branch where it is, and goes past a locked box rather than move it to make room", () => {
    const lockedDb = doc(API.nodes.map((n) => (n.id === "db" ? { ...n, locked: true } : n)), API.edges);
    const result = moveUnder(lockedDb, "orders", "ship")!;
    expect(result.placed).toEqual(["orders"]);
    expect(byId(result.template, "db")).toEqual(byId(lockedDb, "db"));

    const crowded = doc(
      [...API.nodes, node("audit", 300, 380, { locked: true }), node("ops", 0, 420)],
      [...API.edges, edge("ops", "audit")],
    );
    const past = moveUnder(crowded, "db", "api")!;
    expect(byId(past.template, "audit")).toEqual(byId(crowded, "audit"));
    expect(byId(past.template, "db").y).toBeGreaterThanOrEqual(380 + 76 + 24);
    expect(rowUnder(hierarchyView(past.template), "api", "db")).toEqual(["orders", "ship", "bill", "db"]);
    noOverlaps(past.template, ["api", "orders", "ship", "bill", "db", "audit", "ops"]);
  });
});

describe("reorderSiblings", () => {
  it("re-spaces siblings in the order given, keeping their gaps, so the hierarchy reads them that way", () => {
    expect(rowOf(hierarchyView(API), "orders")).toEqual(["orders", "ship", "bill"]);
    const result = reorderSiblings(API, ["bill", "orders", "ship"])!;
    const t = result.template;
    expect(rowOf(hierarchyView(t), "orders")).toEqual(["bill", "orders", "ship"]);
    // Down the column they were in, at the gaps they had (44 between each).
    expect([byId(t, "bill").y, byId(t, "orders").y, byId(t, "ship").y]).toEqual([0, 120, 240]);
    for (const id of ["bill", "orders", "ship"]) expect(byId(t, id).x).toBe(300);
    expect(result.moved.sort()).toEqual(["bill", "orders", "ship"]);
  });

  it("is null for one box, an unknown one, or boxes in different frames", () => {
    expect(reorderSiblings(API, ["orders"])).toBeNull();
    expect(reorderSiblings(API, ["orders", "nope"])).toBeNull();
    const framed = doc([node("g", 0, 0, { kind: "group", w: 300, h: 200 }), node("a", 24, 48, { parentId: "g" }), node("b", 400, 0)]);
    expect(reorderSiblings(framed, ["b", "a"])).toBeNull();
  });
});

describe("groupBoxes", () => {
  it("frames boxes in a new group round them, and moves what the frame now reaches over", () => {
    const result = groupBoxes(API, ["ship", "bill"], { id: "g", label: "Back office" })!;
    const t = result.template;
    const g = byId(t, "g");
    expect(g).toMatchObject({ kind: "group", label: "Back office", parentId: null });
    expect(byId(t, "ship").parentId).toBe("g");
    expect(byId(t, "bill").parentId).toBe("g");
    // Where they were on the canvas, now inside the frame.
    expect(g.x + byId(t, "ship").x).toBe(300);
    expect(g.y + byId(t, "ship").y).toBe(120);
    // The frame grew out round them on every side, and what it reached moved
    // away by as much: Orders, above, up by the room for the name; the API,
    // to its left, left by the inset — clear of the frame, rows kept.
    const orders = byId(t, "orders");
    expect(orders).toMatchObject({ x: 300, y: -48 });
    expect(orders.y + orders.h).toBeLessThanOrEqual(g.y);
    const api = byId(t, "api");
    expect(api.x + api.w).toBeLessThanOrEqual(g.x);
    // In the hierarchy: a frame round the two, under the API.
    const view = hierarchyView(t);
    expect(cell(view, "g").role).toBe("frame");
  });

  it("is null for boxes in different frames, or none", () => {
    expect(groupBoxes(API, [])).toBeNull();
    const framed = doc([node("g", 0, 0, { kind: "group", w: 300, h: 200 }), node("a", 24, 48, { parentId: "g" }), node("b", 400, 0)]);
    expect(groupBoxes(framed, ["a", "b"])).toBeNull();
  });
});
