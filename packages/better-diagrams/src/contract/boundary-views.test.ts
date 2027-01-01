import { describe, expect, it } from "vitest";
import { levelCardId, levelCardSide, levelMoreId } from "./boundary-views";
import { addOutside, dropOnLevel } from "./level-edit";
import { liftScopedReactFlow, scopedView } from "./scope";
import {
  BOUNDARY_VIEWS,
  isBoundaryNodeId,
  lineEndSlots,
  toReactFlow,
  validateTemplate,
  visibleElements,
  type BoundaryView,
  type DiagramTemplate,
  type LevelSide,
  type RFEdgeLike,
  type RFNodeLike,
  type ViewEdge,
  type ViewNode,
} from "./schema";

const node = (id: string, x: number, y: number, more: Record<string, unknown> = {}) => ({ id, label: id, kind: "service", x, y, w: 170, h: 76, ...more });

/** A box with three things in it, a source, two APIs and a database round it. */
const doc = (view?: BoundaryView, more: Record<string, unknown> = {}): DiagramTemplate =>
  validateTemplate({
    version: 1,
    ...(view ? { settings: { boundaryView: view } } : {}),
    nodes: [
      node("shop", 400, 0),
      node("web", 0, 0, { label: "Web store", kind: "frontend" }),
      node("bank", 900, 0, { label: "Bank gateway" }),
      node("db", 400, 300, { label: "Orders database", kind: "database" }),
      node("cart", 0, 0, { parentId: "shop" }),
      node("orders", 0, 120, { parentId: "shop" }),
      node("bills", 0, 240, { parentId: "shop" }),
      node("api", 0, 0, { parentId: "shop", outside: "right", label: "Orders API", w: 210, h: 90 }),
    ],
    edges: [
      { id: "e1", source: "web", target: "cart", label: "adds to", tech: "REST" },
      { id: "e2", source: "bills", target: "bank", label: "charges" },
      { id: "e3", source: "orders", target: "db", label: "writes" },
      { id: "e4", source: "orders", target: "api", label: "serves" },
      { id: "e5", source: "cart", target: "orders", label: "becomes" },
      { id: "e6", source: "web", target: "shop", label: "browses" },
    ],
    ...more,
  });

const nodeOf = (t: DiagramTemplate, id: string) => t.nodes.find((n) => n.id === id) as ViewNode;
const edgeOf = (t: DiagramTemplate, id: string) => t.edges.find((e) => e.id === id) as ViewEdge;
const lift = (t: DiagramTemplate, change?: (rf: { nodes: RFNodeLike[]; edges: RFEdgeLike[] }) => void) => {
  const rf = structuredClone(toReactFlow(scopedView(t, "shop"))) as { nodes: RFNodeLike[]; edges: RFEdgeLike[] };
  change?.(rf);
  return liftScopedReactFlow(rf.nodes, rf.edges, "shop", { base: t, meta: t.meta });
};
const overlaps = (a: ViewNode, b: ViewNode) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("settings.boundaryView", () => {
  it("is kept when it is not the map, and dropped when it is or says nothing known", () => {
    expect(BOUNDARY_VIEWS).toEqual(["map", "focus", "summary"]);
    expect(doc("focus").settings).toEqual({ boundaryView: "focus" });
    expect(doc("summary").settings).toEqual({ boundaryView: "summary" });
    expect(doc("map").settings).toBeUndefined();
    expect(validateTemplate({ ...doc(), settings: { boundaryView: "tiny" } }).settings).toBeUndefined();
  });

  it("can be overruled by whoever asks for the level", () => {
    expect(scopedView(doc("focus"), "shop", { boundaryView: "map" })).toEqual(scopedView(doc(), "shop"));
    expect(scopedView(doc(), "shop", { boundaryView: "summary" })).toEqual(scopedView(doc("summary"), "shop"));
  });

  it.each(BOUNDARY_VIEWS)("reads back as the document it was drawn from, as %s", (view) => {
    const t = doc(view);
    expect(JSON.stringify(lift(t))).toBe(JSON.stringify(t));
  });

  it.each(BOUNDARY_VIEWS)("shows the same boxes and lines, as %s", (view) => {
    const map = scopedView(doc(), "shop");
    const seen = scopedView(doc(view), "shop");
    expect(seen.nodes.map((n) => n.id).filter((id) => levelCardSide(id) === undefined).sort()).toEqual(map.nodes.map((n) => n.id).sort());
    expect(seen.edges.map((e) => e.id).filter((id) => !id.startsWith("ghost::")).sort()).toEqual(map.edges.map((e) => e.id).sort());
    expect(isBoundaryNodeId(seen.nodes[0]!.id) && levelCardSide(seen.nodes[0]!.id) === undefined).toBe(true);
    // What is inside stays where it is.
    for (const id of ["cart", "orders", "bills"]) expect(nodeOf(seen, id)).toEqual(nodeOf(map, id));
  });

  it.each(["focus", "summary"] as const)("neither reads nor writes the places the map keeps, as %s", (view) => {
    const kept = { views: { shop: { nodes: { "ghost:web": { x: -900, y: -900, w: 170, h: 76 } }, edges: { "ghost:e2": { labelT: 0.3 } } } } };
    const t = doc(view, { meta: kept });
    expect(scopedView(t, "shop").nodes).toEqual(scopedView(doc(view), "shop").nodes);
    const moved = lift(t, ({ nodes }) => {
      for (const n of nodes) if (n.id === "ghost:bank" || n.id === "api") n.position = { x: n.position.x + 300, y: n.position.y + 40 };
    });
    expect(JSON.stringify(moved)).toBe(JSON.stringify(t));
  });

  it.each(["focus", "summary"] as const)("keeps the side something is dropped on, and no place there, as %s", (view) => {
    const t = doc(view);
    const frame = scopedView(t, "shop").nodes[0]!;
    const at = (x: number) => ({ x, y: frame.y + 20, w: 120, h: 32 });
    expect(dropOnLevel(t, "shop", "api", at(frame.x + frame.w + 90))).toEqual(t);
    const across = dropOnLevel(t, "shop", "api", at(frame.x - 300));
    expect(nodeOf(across, "api").outside).toBe("left");
    expect(across.meta?.views).toBeUndefined();
    const other = dropOnLevel(t, "shop", "ghost:bank", at(frame.x - 300));
    expect(other.meta?.views).toEqual({ shop: { sides: { "ghost:bank": "left" } } });
  });

  it.each(["focus", "summary"] as const)("still writes what is said of a neighbour and its line, as %s", (view) => {
    const t = doc(view);
    const out = lift(t, ({ nodes, edges }) => {
      nodes.find((n) => n.id === "api")!.data!.label = "Public API";
      edges.find((e) => e.id === "ghost:e2")!.data!.label = "bills through";
    });
    const api = out.nodes.find((n) => n.id === "api")!;
    expect(api).toEqual({ ...t.nodes.find((n) => n.id === "api")!, label: "Public API" });
    expect(out.edges.find((e) => e.id === "e2")!.label).toBe("bills through");
    expect(JSON.stringify(out)).not.toMatch(/brief|hush/);
  });

  it("drops the marks of a view from a document that has them", () => {
    const seen = scopedView(doc("summary"), "shop");
    expect(JSON.stringify(validateTemplate(seen))).not.toMatch(/"brief"|"hush"|"card"/);
  });

  it("keeps a side somebody asked for", () => {
    for (const view of ["focus", "summary"] as const) {
      const t = doc(view, { meta: { views: { shop: { sides: { "ghost:bank": "left" } } } } });
      const seen = scopedView(t, "shop");
      expect(nodeOf(seen, "ghost:bank").x).toBeLessThan(seen.nodes[0]!.x);
    }
  });

  it("is the bare frame when nothing is round it", () => {
    const alone = (view: BoundaryView) => validateTemplate({ version: 1, settings: { boundaryView: view }, nodes: [node("a", 0, 0)], edges: [] });
    expect(scopedView(alone("summary"), "a")).toEqual(scopedView(alone("map"), "a"));
    expect(scopedView(alone("focus"), "a")).toEqual(scopedView(alone("map"), "a"));
  });
});

describe("focus", () => {
  const seen = scopedView(doc("focus"), "shop");
  const frame = seen.nodes[0]!;

  it("draws each neighbour as an icon and a name, the icon toward the frame", () => {
    expect(nodeOf(seen, "ghost:web").brief).toEqual({ icon: "right", note: "adds to · browses" });
    expect(nodeOf(seen, "ghost:bank").brief).toEqual({ icon: "left", note: "charges" });
    expect(nodeOf(seen, "api").brief).toEqual({ icon: "left", note: "serves" });
    expect(nodeOf(seen, "ghost:db").brief).toEqual({ icon: "top", note: "writes" });
    expect(nodeOf(seen, "cart").brief).toBeUndefined();
  });

  it("stands them closer than the map does", () => {
    const map = scopedView(doc(), "shop");
    const gap = (t: DiagramTemplate, id: string) => {
      const [f, n] = [t.nodes[0]!, nodeOf(t, id)];
      return Math.max(f.x - n.x - n.w, n.x - f.x - f.w, n.y - f.y - f.h);
    };
    for (const id of ["ghost:web", "ghost:bank", "api", "ghost:db"]) {
      expect(gap(seen, id)).toBeGreaterThanOrEqual(40);
      expect(gap(seen, id)).toBeLessThan(gap(map, id));
    }
    expect(nodeOf(seen, "ghost:web").x + nodeOf(seen, "ghost:web").w).toBeLessThan(frame.x);
  });

  it("takes the words off the lines that have a neighbour to say them, and only those", () => {
    for (const id of ["ghost:e1", "ghost:e2", "ghost:e3", "ghost:e4", "ghost:e6"]) expect(edgeOf(seen, id).hush).toBe("words");
    expect(edgeOf(seen, "ghost:e2").label).toBe("charges");
    expect(edgeOf(seen, "e5").hush).toBeUndefined();
  });

  it.each([9, 20, 24])("keeps %i on one side apart", (count) => {
    const at = named(scopedView(many("focus", count), "shop"));
    expect(at).toHaveLength(count);
    apart(at);
    expect(new Set(at.map((n) => n.x)).size).toBe(count === 9 ? 1 : 2);
  });

  it("draws the lines of the ones behind straight past the ones in front, in the space between them", () => {
    const view = scopedView(many("focus", 20), "shop");
    const at = named(view);
    const front = at.filter((n) => n.x === Math.min(...at.map((a) => a.x)));
    const behind = at.filter((n) => !front.includes(n));
    expect(behind).toHaveLength(10);
    for (const n of behind) {
      const line = view.edges.find((e) => e.target === n.id)!;
      expect(line.points).toHaveLength(3);
      const [y] = new Set(line.points!.map((p) => p[1]));
      expect(new Set(line.points!.map((p) => p[1])).size).toBe(1);
      for (const f of front) expect(y! < f.y - 2 || y! > f.y + f.h + 2, `${n.id} past ${f.id}`).toBe(true);
      // Out of the frame, past the front ones, and then to it.
      expect(line.points!.map((p) => p[0])).toEqual([...line.points!.map((p) => p[0])].sort((a, b) => a - b));
    }
  });
});

const named = (t: DiagramTemplate) => t.nodes.filter((n) => (n as ViewNode).brief && !(n as ViewNode).folded && !(n as ViewNode).more) as ViewNode[];
const apart = (at: readonly ViewNode[]) => {
  for (const [i, a] of at.entries()) for (const b of at.slice(i + 1)) expect(overlaps(a, b), `${a.id} on ${b.id}`).toBe(false);
};

describe("focus, with more on a side than can be read", () => {
  const more = (t: DiagramTemplate, side: LevelSide = "right") => t.nodes.find((n) => n.id === levelMoreId(side)) as ViewNode | undefined;

  it.each(["left", "right", "bottom"] as const)("folds the rest of the %s into one name, which stands clear of the others", (side) => {
    const view = scopedView(many("focus", 36, side), "shop");
    expect(named(view)).toHaveLength(23);
    expect(more(view, side)).toMatchObject({ label: "and 13 more", more: { side } });
    expect(more(view, side)!.more!.names).toHaveLength(13);
    apart([...named(view), more(view, side)!]);
    expect(view.edges.filter((e) => e.source === levelMoreId(side) || e.target === levelMoreId(side))).toHaveLength(1);
  });

  it("keeps the ones with the most lines", () => {
    const t = many("focus", 30);
    const last = t.nodes.at(-1)!;
    const busy = validateTemplate({ ...t, edges: [...t.edges, { id: "again", source: "cart", target: last.id, label: "asks" }, { id: "back", source: last.id, target: "cart", label: "tells" }] });
    expect(nodeOf(scopedView(t, "shop"), last.id).folded).toBe(true);
    expect(nodeOf(scopedView(busy, "shop"), last.id).folded).toBeUndefined();
  });

  it("draws none of what is folded, and loses none of it", () => {
    const t = many("focus", 36);
    const view = scopedView(t, "shop");
    const folded = view.nodes.filter((n) => (n as ViewNode).folded).map((n) => n.id);
    expect(folded).toHaveLength(13);
    const seen = visibleElements(view);
    for (const id of folded) expect(seen.nodes.has(id)).toBe(false);
    const rf = toReactFlow(view);
    expect(rf.nodes.filter((n) => n.hidden).map((n) => n.id).sort()).toEqual([...folded].sort());
    expect(rf.edges.filter((e) => e.hidden)).toHaveLength(13);
    expect(JSON.stringify(lift(t))).toBe(JSON.stringify(t));
  });

  it("deletes only what is deleted from the canvas", () => {
    const t = many("focus", 36);
    const gone = named(scopedView(t, "shop"))[0]!.id;
    const after = lift(t, (rf) => {
      rf.nodes = rf.nodes.filter((n) => n.id !== gone);
      rf.edges = rf.edges.filter((e) => e.source !== gone && e.target !== gone);
    });
    expect(t.nodes.filter((n) => !after.nodes.some((m) => m.id === n.id)).map((n) => n.id)).toEqual([gone]);
  });

  it("shows them all once the side is opened, with a way to shut it, and only that side", () => {
    const t = many("focus", 36);
    const open = scopedView(t, "shop", { opened: ["right"] });
    expect(named(open)).toHaveLength(36);
    apart([...named(open), more(open)!]);
    expect(more(open)).toMatchObject({ label: "show fewer", more: { side: "right", names: [] } });
    expect(more(scopedView(t, "shop", { opened: ["left"] }))!.label).toBe("and 13 more");
    expect(more(scopedView(many("focus", 24), "shop", { opened: ["right"] }))).toBeUndefined();
  });

  it("keeps a very long side apart when it is opened", () => {
    apart(named(scopedView(many("focus", 90), "shop", { opened: ["right"] })));
  });

  it("is nothing a document can say of itself", () => {
    const t = validateTemplate({ version: 1, nodes: [{ id: "a", label: "A", kind: "service", folded: true, more: { side: "left", names: ["b"] } }], edges: [] });
    expect(t.nodes[0]).not.toHaveProperty("folded");
    expect(t.nodes[0]).not.toHaveProperty("more");
  });
});

/** The box with so many APIs, joined to what is in it. */
function many(view: BoundaryView, count: number, side: LevelSide = "right"): DiagramTemplate {
  let t = doc(view, { nodes: [node("shop", 0, 0), node("cart", 0, 0, { parentId: "shop" })], edges: [] });
  for (let i = 0; i < count; i += 1) t = addOutside(t, "shop", side, { node: { label: `API ${i}` }, line: {} })!.template;
  return validateTemplate(t);
}

describe("focus, under the frame", () => {
  const under = (count: number) => scopedView(many("focus", count, "bottom"), "shop");

  it("stands names in one row, further apart than names in a column", () => {
    const row = under(8).nodes.filter((n) => (n as ViewNode).brief).sort((a, b) => a.x - b.x);
    expect(new Set(row.map((n) => n.y)).size).toBe(1);
    for (const [i, n] of row.slice(1).entries()) expect(n.x - row[i]!.x - row[i]!.w).toBeGreaterThanOrEqual(20);
  });

  it("points each line at the middle of the icon, not somewhere along the name", () => {
    for (const e of under(3).edges) expect(e.end).toMatchObject({ side: "top", t: 0.5 });
  });
});

describe("summary", () => {
  const seen = scopedView(doc("summary"), "shop");
  const cards = seen.nodes.filter((n) => levelCardSide(n.id)) as ViewNode[];

  it("lists each side on a card, everything on it inside the card", () => {
    expect(cards.map((c) => [c.id, c.label, c.card])).toEqual([
      ["boundary::left", "Sources", { count: 1 }],
      ["boundary::right", "APIs", { count: 2 }],
      ["boundary::bottom", "Technology", { count: 1 }],
    ]);
    const on: Array<[string, LevelSide]> = [["ghost:web", "left"], ["ghost:bank", "right"], ["api", "right"], ["ghost:db", "bottom"]];
    for (const [id, side] of on) {
      const card = nodeOf(seen, levelCardId(side));
      const row = nodeOf(seen, id);
      expect(row.brief?.icon).toBe("left");
      expect(row.x >= card.x && row.y >= card.y && row.x + row.w <= card.x + card.w && row.y + row.h <= card.y + card.h, id).toBe(true);
    }
  });

  it("joins each card by one arrow, the way its lines go, and keeps those back", () => {
    const arrow = (side: LevelSide) => edgeOf(seen, `ghost::${side}`);
    expect(arrow("left")).toMatchObject({ source: "boundary::left", target: "boundary:shop" });
    expect(arrow("right")).toMatchObject({ source: "boundary:shop", target: "boundary::right" });
    expect(arrow("bottom")).toMatchObject({ source: "boundary:shop", target: "boundary::bottom" });
    for (const side of ["left", "right", "bottom"] as const) expect(arrow(side).direction).toBeUndefined();
    for (const id of ["ghost:e1", "ghost:e2", "ghost:e3", "ghost:e4", "ghost:e6"]) expect(edgeOf(seen, id).hush).toBe("line");
    expect(edgeOf(seen, "e5").hush).toBeUndefined();
  });

  it("points both ways when lines do, and is not there when nothing is joined", () => {
    const base = doc("summary");
    const both = validateTemplate({ ...base, edges: [...base.edges, { id: "back", source: "bank", target: "bills", label: "settles" }], meta: { views: { shop: { sides: { "ghost:bank": "right" } } } } });
    expect(edgeOf(scopedView(both, "shop"), "ghost::right").direction).toBe("both");
    const loose = scopedView({ ...base, edges: [] }, "shop");
    expect(loose.nodes.some((n) => n.id === "boundary::right")).toBe(true);
    expect(loose.edges).toEqual([]);
  });

  it.each([["right", 40], ["bottom", 13]] as const)("wraps a crowd on the %s, none on another", (side, count) => {
    const t = many("summary", count, side);
    const view = scopedView(t, "shop");
    const rows = view.nodes.filter((n) => (n as ViewNode).brief) as ViewNode[];
    expect(rows).toHaveLength(count);
    for (const [i, a] of rows.entries()) for (const b of rows.slice(i + 1)) expect(overlaps(a, b)).toBe(false);
    expect(nodeOf(view, levelCardId(side)).h).toBeLessThan(700);
    expect(JSON.stringify(lift(t))).toBe(JSON.stringify(t));
  });
});

describe("a line that is kept back", () => {
  it("takes no place from the lines that are drawn, and has the place it would have alone", () => {
    const at: Record<string, { x: number; y: number }> = { a: { x: 0, y: 0 }, b: { x: 0, y: 200 }, c: { x: 400, y: 100 } };
    const box = (id: string) => ({ box: { ...at[id]!, width: 160, height: 60 } });
    const end = { side: "left" as const, auto: true as const };
    const [one, two] = [{ id: "a", source: "a", target: "c", end }, { id: "b", source: "b", target: "c", end }];
    const both = lineEndSlots([one, two], box);
    expect(both.get("a")!.end).not.toEqual(both.get("b")!.end);
    const alone = lineEndSlots([one], box).get("a");
    const kept = lineEndSlots([one, { ...two, hush: "line" }], box);
    expect(kept.get("a")).toEqual(alone);
    expect(kept.get("b")).toEqual(lineEndSlots([two], box).get("b"));
  });
});
