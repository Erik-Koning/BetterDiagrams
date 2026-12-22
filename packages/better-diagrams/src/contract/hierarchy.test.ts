/**
 * hierarchy.test.ts — a diagram as a hierarchy: each cell as wide as what can
 * only be reached through it, and an arrow only where one can honestly run.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { hasHierarchy, hierarchyView, HIERARCHY_METRICS, type HierarchyCell, type HierarchyView } from "./hierarchy";
import { EXAMPLE_TEMPLATE, EXAMPLE_ZONED_TEMPLATE, validateTemplate, type DiagramTemplate } from "./schema";

type Extra = Record<string, unknown>;
const node = (id: string, label: string, kind = "service", extra: Extra = {}) => ({ id, label, kind, x: 0, y: 0, ...extra });
const edge = (source: string, target: string, extra: Extra = {}) => ({ id: `${source}>${target}`, source, target, ...extra });
const doc = (nodes: unknown[], edges: unknown[] = []): DiagramTemplate => validateTemplate({ version: 1, nodes, edges });

const cellOf = (view: HierarchyView, id: string): HierarchyCell => {
  const cell = view.cells.find((c) => c.id === id);
  if (!cell) throw new Error(`no cell "${id}" in [${view.cells.map((c) => c.id).join(", ")}]`);
  return cell;
};
const has = (view: HierarchyView, id: string) => view.cells.some((c) => c.id === id);
const right = (c: HierarchyCell) => c.x + c.w;
const bottom = (c: HierarchyCell) => c.y + c.h;
const link = (view: HierarchyView, from: string, to: string) => view.links.find((l) => l.from === from && l.to === to);

const APIS = ["crm", "billing", "ledger", "search", "docs"];
/** A user, an app, the layers under it, and a connector that is the one way in to five APIs. */
const LAYERS = doc(
  [
    node("user", "User", "actor"),
    node("web", "Web App", "client", { icon: "window" }),
    node("bff", "Backend for Frontend"),
    node("auth", "Auth", "gateway"),
    node("ent", "Entitlements"),
    node("conn", "Connector API"),
    ...APIS.map((id) => node(id, `${id} API`, "external")),
  ],
  [
    edge("user", "web"),
    edge("web", "bff"),
    edge("bff", "auth"),
    edge("auth", "ent"),
    edge("ent", "conn"),
    ...APIS.map((id) => edge("conn", id)),
  ],
);

/** Two services with something of their own, a database they share, and logging under everything. */
const SHARED = doc(
  [
    node("bff", "BFF"),
    node("auth", "Auth", "gateway"),
    node("orders", "Orders"),
    node("pay", "Payments"),
    node("queue", "Orders queue", "queue"),
    node("stripe", "Stripe", "external"),
    node("db", "Postgres", "database"),
    node("obs", "Observability"),
  ],
  [
    edge("bff", "auth"),
    edge("bff", "orders"),
    edge("bff", "pay"),
    edge("orders", "queue"),
    edge("orders", "db"),
    edge("pay", "stripe"),
    edge("pay", "db"),
    edge("auth", "obs"),
    edge("orders", "obs"),
    edge("pay", "obs"),
    edge("db", "obs"),
  ],
);

/** A seeded tangle: each node pointed at by one a little before it, and now and then by any earlier one. */
function tangle(size: number, seed: number): DiagramTemplate {
  let state = seed;
  const random = () => (state = (state * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const nodes = Array.from({ length: size }, (_, i) => node(`n${i}`, `Node ${i}`));
  const edges: unknown[] = [];
  for (let i = 1; i < size; i++) {
    edges.push(edge(`n${Math.max(0, i - 1 - Math.floor(random() * 5))}`, `n${i}`));
    if (random() < 0.3) edges.push({ ...edge(`n${Math.floor(random() * i)}`, `n${i}`), id: `extra${i}` });
    if (random() < 0.08) edges.push({ ...edge(`n${i}`, `n${Math.floor(random() * i)}`), id: `back${i}` });
  }
  return doc(nodes, edges);
}

/** No two cells overlap unless one is a frame round the other, and no straight arrow runs through a cell. */
function expectSound(view: HierarchyView): void {
  const frames = new Map(view.cells.map((c) => [c.id, c.frameId]));
  // The level's own frame holds everything on the level; outside it is outside.
  const boundary = view.cells.find((c) => c.role === "boundary");
  const inside = (id: string, frame: string): boolean => {
    if (boundary && frame === boundary.id) return id !== frame && view.cells.find((c) => c.id === id)?.role !== "context";
    for (let at = frames.get(id); at; at = frames.get(at)) if (at === frame) return true;
    return false;
  };
  for (const a of view.cells) {
    expect(a.w).toBeGreaterThan(0);
    expect(a.h).toBeGreaterThan(0);
    for (const b of view.cells) {
      if (a === b || inside(a.id, b.id) || inside(b.id, a.id)) continue;
      const apart = right(a) <= b.x || right(b) <= a.x || bottom(a) <= b.y || bottom(b) <= a.y;
      expect(apart, `${a.id} overlaps ${b.id}`).toBe(true);
    }
  }
  for (const l of view.links) {
    expect(has(view, l.from) && has(view, l.to)).toBe(true);
    expect(l.edgeIds.length).toBeGreaterThan(0);
    // It runs from where it says it does to where it says it does.
    const on = (id: string, [x, y]: [number, number]) => {
      const c = view.cells.find((cell) => cell.id === id)!;
      return x >= c.x - 1 && x <= right(c) + 1 && y >= c.y - 1 && y <= bottom(c) + 1;
    };
    expect(on(l.from, l.points[0]), `${l.id} starts off ${l.from}`).toBe(true);
    expect(on(l.to, l.points[l.points.length - 1]), `${l.id} ends off ${l.to}`).toBe(true);
    if (l.kind !== "spine" && !(l.kind === "context" && !l.curve)) continue;
    // Each straight stretch of it, clear of every cell but its own two and what holds them.
    for (let i = 1; i < l.points.length; i++) {
      const [ax, ay] = l.points[i - 1];
      const [bx, by] = l.points[i];
      for (const cell of view.cells) {
        if (cell.id === l.from || cell.id === l.to) continue;
        if ((cell.role === "frame" || cell.role === "boundary") && (inside(l.from, cell.id) || inside(l.to, cell.id))) continue;
        if (cell.role === "boundary") continue;
        const through =
          ax === bx
            ? cell.x < ax && right(cell) > ax && cell.y < Math.max(ay, by) && bottom(cell) > Math.min(ay, by)
            : cell.y < ay && bottom(cell) > ay && cell.x < Math.max(ax, bx) && right(cell) > Math.min(ax, bx);
        expect(through, `the arrow ${l.from} → ${l.to} runs through ${cell.id}`).toBe(false);
      }
    }
  }
}

describe("hierarchyView: each layer as wide as what is only reached through it", () => {
  const view = hierarchyView(LAYERS);

  it("stacks the layers in the order the lines run, each across the full width", () => {
    const layers = ["web", "bff", "auth", "ent", "conn"].map((id) => cellOf(view, id));
    for (let i = 1; i < layers.length; i++) {
      expect(layers[i].y).toBe(bottom(layers[i - 1]) + HIERARCHY_METRICS.rowGap);
      expect(layers[i].x).toBe(layers[0].x);
      expect(layers[i].w).toBe(layers[0].w);
    }
  });

  it("sets what the connector is the one way in to under it, filling its width", () => {
    const conn = cellOf(view, "conn");
    const apis = APIS.map((id) => cellOf(view, id));
    for (const api of apis) {
      expect(api.y).toBe(bottom(conn) + HIERARCHY_METRICS.rowGap);
      expect(api.w).toBeLessThan(conn.w / 4);
    }
    expect(Math.min(...apis.map((c) => c.x))).toBe(conn.x);
    expect(Math.max(...apis.map(right))).toBe(right(conn));
  });

  it("draws one arrow straight down for each line", () => {
    for (const [from, to] of [["web", "bff"], ["bff", "auth"], ["auth", "ent"], ["ent", "conn"], ...APIS.map((id) => ["conn", id])]) {
      const arrow = link(view, from, to);
      expect(arrow?.kind).toBe("spine");
      expect(arrow!.points[0][0]).toBe(arrow!.points[1][0]);
      expect(arrow!.points[0][1]).toBe(bottom(cellOf(view, from)));
      expect(arrow!.points[1][1]).toBe(cellOf(view, to).y);
      expect(arrow!.edgeIds).toEqual([`${from}>${to}`]);
    }
    expect(view.hidden.edges).toEqual([]);
  });

  it("stands the user beside the hierarchy, level with what they use", () => {
    const user = cellOf(view, "user");
    const web = cellOf(view, "web");
    expect(user.role).toBe("actor");
    expect(user.side).toBe("left");
    expect(right(user)).toBeLessThan(web.x);
    expect(user.y + user.h / 2).toBeCloseTo(web.y + web.h / 2, 0);
    const line = link(view, "user", "web");
    expect(line?.kind).toBe("actor");
    expect(line!.points[line!.points.length - 1]).toEqual([web.x, web.y + web.h / 2]);
  });

  it("starts at the top-left corner and says how big it is", () => {
    expect(Math.min(...view.cells.map((c) => c.x))).toBe(0);
    expect(Math.min(...view.cells.map((c) => c.y))).toBe(0);
    expect(view.width).toBe(Math.max(...view.cells.map(right)));
    expect(view.height).toBe(Math.max(...view.cells.map(bottom)));
  });
});

describe("hierarchyView: what branches share", () => {
  const view = hierarchyView(SHARED);

  it("sets a database two services use on a shelf under exactly those two", () => {
    const db = cellOf(view, "db");
    const orders = cellOf(view, "orders");
    const pay = cellOf(view, "pay");
    expect(db.x).toBe(Math.min(orders.x, pay.x));
    expect(right(db)).toBe(Math.max(right(orders), right(pay)));
    expect(db.y).toBeGreaterThan(bottom(cellOf(view, "queue")));
    const auth = cellOf(view, "auth");
    expect(right(auth) <= db.x || right(db) <= auth.x).toBe(true);
  });

  it("leaves each service a clear run past its own things to the shelf", () => {
    for (const id of ["orders", "pay"]) {
      const arrow = link(view, id, "db");
      expect(arrow?.kind).toBe("spine");
      expect(arrow!.points[1][1] - arrow!.points[0][1]).toBeGreaterThan(HIERARCHY_METRICS.rowGap);
    }
    expectSound(view);
  });

  it("spans what everything uses under everything", () => {
    const obs = cellOf(view, "obs");
    const bff = cellOf(view, "bff");
    expect(obs.x).toBe(bff.x);
    expect(obs.w).toBe(bff.w);
    expect(obs.y).toBe(bottom(cellOf(view, "db")) + HIERARCHY_METRICS.rowGap);
  });

  it("grows a cell down to the shelf it uses when nothing is in between", () => {
    const auth = cellOf(view, "auth");
    expect(auth.h).toBeGreaterThan(HIERARCHY_METRICS.cellHeight);
    expect(bottom(auth)).toBe(cellOf(view, "obs").y - HIERARCHY_METRICS.rowGap);
    expect(link(view, "auth", "obs")?.kind).toBe("spine");
  });

  it("doesn't draw a line it has no clear run for, and says which", () => {
    // Orders and Payments use Observability too, with Postgres in the way.
    expect(link(view, "orders", "obs")).toBeUndefined();
    expect(view.hidden.edges.sort()).toEqual(["orders>obs", "pay>obs"]);
    const all = hierarchyView(SHARED, { showAll: true });
    expect(link(all, "orders", "obs")?.kind).toBe("cross");
    expect(link(all, "orders", "obs")?.curve).toBe(true);
    expect(all.hidden.edges).toEqual([]);
  });
});

describe("hierarchyView: derived, never written", () => {
  it("leaves the document as it was, and gives the same view twice", () => {
    const before = JSON.stringify(SHARED);
    const first = hierarchyView(SHARED);
    expect(JSON.stringify(SHARED)).toBe(before);
    expect(hierarchyView(SHARED)).toEqual(first);
  });

  it("is empty for an empty document", () => {
    expect(hierarchyView(doc([]))).toMatchObject({ cells: [], links: [], cellOf: {}, width: 0, height: 0 });
    expect(hasHierarchy(doc([]))).toBe(false);
    expect(hasHierarchy(doc([node("a", "A"), node("b", "B")]))).toBe(false);
    expect(hasHierarchy(LAYERS)).toBe(true);
  });

  it("orders siblings the way the canvas has them", () => {
    const across = doc(
      [node("top", "Top", "service", { x: 300 }), node("c", "C", "service", { x: 600, y: 200 }), node("a", "A", "service", { x: 0, y: 200 }), node("b", "B", "service", { x: 300, y: 200 })],
      [edge("top", "c"), edge("top", "a"), edge("top", "b")],
    );
    const view = hierarchyView(across);
    // Written c, a, b; drawn left to right as the canvas places them.
    expect(cellOf(view, "a").x).toBeLessThan(cellOf(view, "b").x);
    expect(cellOf(view, "b").x).toBeLessThan(cellOf(view, "c").x);
    const stacked = doc(
      [node("top", "Top"), node("c", "C", "service", { y: 600 }), node("a", "A", "service", { y: 200 }), node("b", "B", "service", { y: 400 })],
      [edge("top", "c"), edge("top", "a"), edge("top", "b")],
    );
    const down = hierarchyView(stacked);
    expect(cellOf(down, "a").x).toBeLessThan(cellOf(down, "b").x);
    expect(cellOf(down, "b").x).toBeLessThan(cellOf(down, "c").x);
  });
});

describe("hierarchyView: the two readings", () => {
  const messy = doc(
    [node("a", "A"), node("b", "B"), node("stray", "Stray"), node("note", "Remember this", "text"), node("dot", "", "point"), node("c", "C")],
    [edge("a", "b"), edge("b", "dot"), edge("dot", "c"), edge("c", "a", { secondary: true })],
  );

  it("leaves out notes and what nothing connects to, and lists them", () => {
    const view = hierarchyView(messy);
    expect(view.cells.map((c) => c.id).sort()).toEqual(["a", "b", "c"]);
    expect(view.hidden.notes).toEqual(["note"]);
    expect(view.hidden.unconnected).toEqual(["stray"]);
  });

  it("shows everything when asked, with what stands apart in a row under the hierarchy", () => {
    const view = hierarchyView(messy, { showAll: true });
    expect(view.showAll).toBe(true);
    expect(cellOf(view, "stray").role).toBe("loose");
    expect(cellOf(view, "note").role).toBe("loose");
    expect(cellOf(view, "stray").y).toBeGreaterThan(bottom(cellOf(view, "c")));
    expect(view.hidden).toEqual({ notes: [], unconnected: [], folded: 0, edges: [], outside: [] });
  });

  it("runs a line through a point as a line between its two ends, never drawing the point", () => {
    const view = hierarchyView(messy, { showAll: true });
    expect(has(view, "dot")).toBe(false);
    expect(link(view, "b", "c")?.edgeIds).toEqual(["b>dot", "dot>c"]);
    expect(cellOf(view, "c").y).toBeGreaterThan(cellOf(view, "b").y);
  });

  it("doesn't let a secondary line decide what is above what", () => {
    const view = hierarchyView(messy);
    expect(cellOf(view, "a").y).toBeLessThan(cellOf(view, "b").y);
    expect(cellOf(view, "b").y).toBeLessThan(cellOf(view, "c").y);
  });

  it("goes by the secondary lines when they are all there is", () => {
    const view = hierarchyView(doc([node("a", "A"), node("b", "B")], [edge("a", "b", { secondary: true })]));
    expect(cellOf(view, "b").y).toBeGreaterThan(cellOf(view, "a").y);
    expect(link(view, "a", "b")?.kind).toBe("spine");
  });

  it("keeps everything when no line joins anything", () => {
    const view = hierarchyView(doc([node("a", "A"), node("b", "B"), node("c", "C")]));
    expect(view.cells).toHaveLength(3);
    expect(new Set(view.cells.map((c) => c.y)).size).toBe(1);
    expect(view.hidden.unconnected).toEqual([]);
  });
});

describe("hierarchyView: loops", () => {
  it("puts the way in to a loop on top, and draws two lines between a pair as one arrow with two heads", () => {
    const view = hierarchyView(doc([node("in", "In"), node("a", "A"), node("b", "B")], [edge("b", "a"), edge("in", "a"), edge("a", "b")]));
    expect(cellOf(view, "in").y).toBeLessThan(cellOf(view, "a").y);
    expect(cellOf(view, "a").y).toBeLessThan(cellOf(view, "b").y);
    const arrow = link(view, "a", "b") ?? link(view, "b", "a");
    expect(arrow?.heads).toBe("both");
    expect(arrow!.edgeIds.sort()).toEqual(["a>b", "b>a"]);
    expect(view.links.filter((l) => l.kind === "spine")).toHaveLength(2);
  });

  it("keeps the document's own word on a line's heads", () => {
    const view = hierarchyView(doc([node("a", "A"), node("b", "B"), node("c", "C")], [edge("a", "b", { direction: "both" }), edge("b", "c", { direction: "none" })]));
    expect(link(view, "a", "b")?.heads).toBe("both");
    expect(link(view, "b", "c")?.heads).toBe("none");
  });
});

describe("hierarchyView: people", () => {
  it("takes a client drawn as a person, with nothing pointing at it, for the person it is", () => {
    const view = hierarchyView(
      doc(
        [node("user", "Customer", "client", { icon: "user" }), node("app", "Mobile app", "client", { icon: "phone" }), node("api", "API")],
        [edge("user", "app"), edge("app", "api")],
      ),
    );
    expect(cellOf(view, "user").role).toBe("actor");
    expect(cellOf(view, "app").role).toBe("cell");
  });

  it("stands two people on the two sides of what each uses", () => {
    const view = hierarchyView(
      doc(
        [node("buyer", "Buyer", "actor"), node("admin", "Admin", "actor"), node("shop", "Shop", "client"), node("console", "Console", "client", { x: 400 }), node("api", "API")],
        [edge("buyer", "shop"), edge("admin", "console"), edge("shop", "api"), edge("console", "api")],
      ),
    );
    expect(cellOf(view, "buyer").side).toBe("left");
    expect(cellOf(view, "admin").side).toBe("right");
    expect(cellOf(view, "api").w).toBe(right(cellOf(view, "console")) - cellOf(view, "shop").x);
    expectSound(view);
  });

  it("stands someone who uses two things at the top over both", () => {
    const view = hierarchyView(
      doc(
        [node("ops", "Operator", "actor"), node("a", "Console A"), node("b", "Console B", "service", { x: 400 }), node("api", "API")],
        [edge("ops", "a"), edge("ops", "b"), edge("a", "api"), edge("b", "api")],
      ),
    );
    const ops = cellOf(view, "ops");
    expect(ops.side).toBe("top");
    expect(bottom(ops)).toBeLessThan(cellOf(view, "a").y);
    expect(view.links.filter((l) => l.kind === "actor")).toHaveLength(2);
  });

  it("draws a line to someone from the system the other way round", () => {
    const view = hierarchyView(doc([node("user", "User", "actor"), node("mail", "Mailer"), node("api", "API")], [edge("api", "mail"), edge("mail", "user")]));
    const line = link(view, "mail", "user");
    expect(line?.kind).toBe("actor");
    const user = cellOf(view, "user");
    const [x, y] = line!.points[line!.points.length - 1];
    expect(x === right(user) || x === user.x).toBe(true);
    expect(y).toBeGreaterThanOrEqual(user.y);
    expect(y).toBeLessThanOrEqual(bottom(user));
  });

  it("treats a level of nothing but people as a level like any other", () => {
    const view = hierarchyView(doc([node("a", "Ana", "actor"), node("b", "Ben", "actor")], [edge("a", "b")]));
    expect(view.cells.map((c) => c.role)).toEqual(["cell", "cell"]);
  });
});

describe("hierarchyView: groups, levels and what is folded away", () => {
  const grouped = doc(
    [
      node("web", "Web"),
      node("core", "Core", "group", { w: 600, h: 300 }),
      node("orders", "Orders", "service", { parentId: "core", x: 20, y: 60 }),
      node("stock", "Stock", "service", { parentId: "core", x: 220, y: 60 }),
      node("db", "Database", "database", { parentId: "core", x: 120, y: 200 }),
      node("mail", "Mail", "external"),
      node("part", "Parser", "service", { parentId: "orders" }),
      node("rule", "Rules", "service", { parentId: "orders" }),
    ],
    [edge("web", "orders"), edge("web", "stock"), edge("orders", "db"), edge("stock", "db"), edge("db", "mail"), edge("part", "rule")],
  );

  it("draws a group as a frame round its members' own hierarchy", () => {
    const view = hierarchyView(grouped);
    const frame = cellOf(view, "core");
    expect(frame.role).toBe("frame");
    for (const id of ["orders", "stock", "db"]) {
      const member = cellOf(view, id);
      expect(member.frameId).toBe("core");
      expect(member.depth).toBe(1);
      expect(member.x).toBeGreaterThan(frame.x);
      expect(right(member)).toBeLessThan(right(frame));
      expect(member.y).toBeGreaterThan(frame.y);
      expect(bottom(member)).toBeLessThan(bottom(frame));
    }
    expect(cellOf(view, "db").y).toBeGreaterThan(cellOf(view, "orders").y);
    expect(cellOf(view, "db").w).toBe(right(cellOf(view, "stock")) - cellOf(view, "orders").x);
    // The frame comes before what it holds, for whatever draws in order.
    expect(view.cells.findIndex((c) => c.id === "core")).toBeLessThan(view.cells.findIndex((c) => c.id === "orders"));
    expectSound(view);
  });

  it("runs an arrow in to a member where it can, and out of the frame where it can't", () => {
    const view = hierarchyView(grouped);
    expect(link(view, "web", "orders")?.kind).toBe("spine");
    expect(link(view, "web", "stock")?.kind).toBe("spine");
    expect(link(view, "db", "mail")?.kind).toBe("spine");
  });

  it("keeps a card's own children a level down, and counts them", () => {
    const view = hierarchyView(grouped);
    expect(cellOf(view, "orders").inside).toBe(2);
    expect(has(view, "part")).toBe(false);
  });

  it("shows the inside of a focused card as a hierarchy of its own", () => {
    const view = hierarchyView(grouped, { focusId: "orders" });
    expect(view.focusId).toBe("orders");
    expect(view.cells.filter((c) => c.role === "cell").map((c) => c.id).sort()).toEqual(["part", "rule"]);
    expect(cellOf(view, "rule").y).toBeGreaterThan(cellOf(view, "part").y);
    // What the card is between, outside it: Web sends into it, it sends to the database.
    expect(cellOf(view, "web")).toMatchObject({ role: "context", side: "top" });
    expect(cellOf(view, "db")).toMatchObject({ role: "context", side: "bottom" });
  });

  it("shows the level a focus sits on when it has nothing inside", () => {
    expect(hierarchyView(grouped, { focusId: "stock" }).focusId).toBe("core");
    expect(hierarchyView(grouped, { focusId: "mail" }).focusId).toBeNull();
    expect(hierarchyView(grouped, { focusId: "nobody" }).focusId).toBeNull();
  });

  it("draws a group the document folds shut as one cell, until everything is asked for", () => {
    const folded: DiagramTemplate = { ...grouped, nodes: grouped.nodes.map((n) => (n.id === "core" ? { ...n, collapsed: true } : n)) };
    const view = hierarchyView(folded);
    expect(cellOf(view, "core")).toMatchObject({ role: "cell", inside: 3 });
    expect(has(view, "orders")).toBe(false);
    expect(link(view, "web", "core")?.edgeIds.sort()).toEqual(["web>orders", "web>stock"]);
    expect(cellOf(hierarchyView(folded, { showAll: true }), "core").role).toBe("frame");
  });

  it("folds groups shut, the most deeply nested first, when a level is too big to read", () => {
    const members = (group: string, count: number) => Array.from({ length: count }, (_, i) => node(`${group}${i}`, `${group} ${i}`, "service", { parentId: group }));
    const big = doc(
      [
        node("top", "Top"),
        node("g1", "One", "group"),
        node("g2", "Two", "group"),
        node("inner", "Inner", "group", { parentId: "g1" }),
        ...members("g1", 4),
        ...members("g2", 4),
        ...members("inner", 6),
      ],
      [edge("top", "g10"), edge("top", "g20"), edge("g10", "inner0")],
    );
    const roomy = hierarchyView(big, { maxCells: 40 });
    expect(cellOf(roomy, "inner").role).toBe("frame");
    const tight = hierarchyView(big, { maxCells: 12 });
    expect(cellOf(tight, "inner")).toMatchObject({ role: "cell", inside: 6 });
    expect(cellOf(tight, "g1").role).toBe("frame");
    expect(tight.hidden.folded).toBe(6);
    const tighter = hierarchyView(big, { maxCells: 6 });
    expect(cellOf(tighter, "g1")).toMatchObject({ role: "cell", inside: 5 });
    expect(cellOf(tighter, "g2")).toMatchObject({ role: "cell", inside: 4 });
    expect(hierarchyView(big, { maxCells: 6, showAll: true }).cells.filter((c) => c.role === "frame")).toHaveLength(3);
  });
});

describe("hierarchyView: a level too big to read", () => {
  const fan = (services: number, tables: number) =>
    doc(
      [
        node("gw", "Gateway", "gateway"),
        ...Array.from({ length: services }, (_, s) => [
          node(`s${s}`, `Service ${s}`),
          ...Array.from({ length: tables }, (_, t) => node(`s${s}t${t}`, `Table ${s}.${t}`, "database")),
        ]).flat(),
      ],
      Array.from({ length: services }, (_, s) => [edge("gw", `s${s}`), ...Array.from({ length: tables }, (_, t) => edge(`s${s}`, `s${s}t${t}`))]).flat(),
    );

  it("folds what is under a cell into it, every branch alike", () => {
    const view = hierarchyView(fan(3, 30));
    expect(view.cells.map((c) => c.id).sort()).toEqual(["gw", "s0", "s1", "s2"]);
    for (const id of ["s0", "s1", "s2"]) expect(cellOf(view, id).below).toBe(30);
    expect(view.hidden.folded).toBe(90);
  });

  it("takes the threshold it is given: Infinity never folds, and a number that isn't one is the default", () => {
    expect(hierarchyView(fan(3, 30), { maxCells: Infinity }).cells).toHaveLength(94);
    expect(hierarchyView(fan(3, 30), { maxCells: Infinity }).hidden.folded).toBe(0);
    expect(hierarchyView(fan(3, 30), { maxCells: Number.NaN }).cells).toHaveLength(4);
    // Never below four, however small the number asked for.
    expect(hierarchyView(fan(1, 2), { maxCells: 0 }).cells).toHaveLength(4);
    expect(hierarchyView(fan(1, 3), { maxCells: 0 }).cells).toHaveLength(2);
  });

  it("steps into a fold: that cell and what is under it, with what leads to it above", () => {
    const view = hierarchyView(fan(3, 30), { below: ["s1"] });
    expect(view.below).toEqual(["s1"]);
    const inFold = view.cells.filter((c) => c.role === "cell");
    expect(inFold).toHaveLength(31);
    expect(cellOf(view, "s1").below).toBeUndefined();
    expect(cellOf(view, "s1").y).toBe(Math.min(...inFold.map((c) => c.y)));
    // The rest of the level is outside the fold: the gateway, in grey, above it.
    expect(cellOf(view, "gw")).toMatchObject({ role: "context", side: "top" });
    expect(cellOf(view, "boundary:s1").label).toBe("Under Service 1");
    expect(link(view, "gw", "s1")?.kind).toBe("context");
    expect(has(view, "s0")).toBe(false);
    expectSound(view);
  });

  it("reports what a fold left out, not what the level around it did", () => {
    const withExtras = fan(3, 30);
    const level: DiagramTemplate = {
      ...withExtras,
      nodes: [...withExtras.nodes, ...doc([node("memo", "A memo", "text"), node("stray", "Stray")]).nodes],
    };
    expect(hierarchyView(level).hidden).toMatchObject({ notes: ["memo"], unconnected: ["stray"] });
    expect(hierarchyView(level, { below: ["s1"] }).hidden).toMatchObject({ notes: [], unconnected: [], folded: 0 });
  });

  it("keeps a card with a level of its own even when nothing connects to it", () => {
    const view = hierarchyView(
      doc([node("a", "A"), node("b", "B"), node("island", "Island"), node("inner", "Inner", "service", { parentId: "island" }), node("stray", "Stray")], [edge("a", "b")]),
    );
    expect(cellOf(view, "island").inside).toBe(1);
    expect(view.hidden.unconnected).toEqual(["stray"]);
  });

  it("says which cell draws each element: its own, the fold it is in, or the card it is inside", () => {
    const view = hierarchyView(fan(3, 30));
    expect(view.cellOf.gw).toBe("gw");
    expect(view.cellOf.s1).toBe("s1");
    expect(view.cellOf.s1t7).toBe("s1");
    expect(Object.keys(view.cellOf)).toHaveLength(94);
    const inside = hierarchyView(
      doc([node("api", "API"), node("db", "DB", "database"), node("parser", "Parser", "service", { parentId: "api" }), node("memo", "Memo", "text")], [edge("api", "db")]),
    );
    expect(inside.cellOf).toEqual({ api: "api", db: "db", parser: "api" });
  });

  it("ignores a step into something that has nothing under it", () => {
    expect(hierarchyView(fan(3, 30), { below: ["s1t4"] }).below).toEqual([]);
    expect(hierarchyView(fan(3, 30), { below: ["nobody"] }).below).toEqual([]);
  });

  it("wraps a long run of cells with nothing under them into rows", () => {
    const view = hierarchyView(fan(1, 23), { maxCells: 100 });
    const tables = view.cells.filter((c) => c.kind === "database");
    const rows = [...new Set(tables.map((c) => c.y))].sort((p, q) => p - q);
    expect(rows.length).toBeGreaterThan(1);
    expect(rows[1] - rows[0]).toBe(HIERARCHY_METRICS.cellHeight + HIERARCHY_METRICS.gridGap);
    // One arrow to each cell of the first row; the rows under it are said by where they sit.
    expect(view.links).toHaveLength(1 + tables.filter((c) => c.y === rows[0]).length);
    expect(view.hidden.edges).toEqual([]);
    expectSound(view);
  });

  it("never folds a level down to one cell", () => {
    // One service and sixty tables: folding the tables away would leave the service alone.
    const whole = fan(1, 60);
    const alone = doc(
      whole.nodes.filter((n) => n.id !== "gw"),
      whole.edges.filter((e) => e.source !== "gw"),
    );
    const view = hierarchyView(alone);
    expect(view.cells).toHaveLength(61);
    expect(view.hidden.folded).toBe(0);
  });

  it("folds nothing when everything is asked for", () => {
    const view = hierarchyView(fan(3, 30), { showAll: true });
    expect(view.cells).toHaveLength(94);
    expect(view.cells.some((c) => c.below)).toBe(false);
  });

  it("gets a tangle of seventy under what a level may show, with nothing left hanging", () => {
    const view = hierarchyView(tangle(70, 7));
    expect(view.cells.length).toBeLessThanOrEqual(36);
    expect(view.cells.reduce((sum, c) => sum + 1 + (c.below ?? 0), 0)).toBe(70);
    const reached = new Set(view.links.map((l) => l.to));
    const top = Math.min(...view.cells.map((c) => c.y));
    for (const cell of view.cells) if (cell.y > top) expect(reached.has(cell.id), `${cell.id} hangs from nothing`).toBe(true);
    expectSound(view);
  });
});

describe("hierarchyView: what is outside a level", () => {
  // Entitlements, drilled into: Auth sends into it, it sends to the connector.
  const layered = doc(
    [
      node("web", "Web App", "client"),
      node("auth", "Auth", "gateway"),
      node("ent", "Entitlements"),
      node("conn", "Connector API"),
      node("rules", "Rules", "service", { parentId: "ent" }),
      node("cache", "Grant cache", "database", { parentId: "ent" }),
      node("audit", "Audit", "service", { parentId: "ent" }),
      node("crm", "CRM", "external"),
    ],
    [edge("web", "auth"), edge("auth", "ent"), edge("ent", "conn"), edge("rules", "cache"), edge("auth", "rules"), edge("audit", "crm"), edge("web", "audit")],
  );

  it("stands what sends into the level above it and what it sends to below, in grey, round a frame of it", () => {
    const view = hierarchyView(layered, { focusId: "ent" });
    const frame = cellOf(view, "boundary:ent");
    expect(frame).toMatchObject({ role: "boundary", label: "Entitlements" });
    for (const id of ["rules", "cache", "audit"]) {
      const cell = cellOf(view, id);
      expect(cell.x).toBeGreaterThan(frame.x);
      expect(right(cell)).toBeLessThan(right(frame));
      expect(cell.y).toBeGreaterThan(frame.y);
      expect(bottom(cell)).toBeLessThan(bottom(frame));
    }
    const above = view.cells.filter((c) => c.role === "context" && c.side === "top");
    const below = view.cells.filter((c) => c.role === "context" && c.side === "bottom");
    expect(above.map((c) => c.id).sort()).toEqual(["auth", "web"]);
    expect(below.map((c) => c.id).sort()).toEqual(["conn", "crm"]);
    for (const c of above) expect(bottom(c)).toBeLessThan(frame.y);
    for (const c of below) expect(c.y).toBeGreaterThan(bottom(frame));
    // A row as wide as the level, shared out.
    expect(Math.min(...above.map((c) => c.x))).toBe(frame.x);
    expect(Math.max(...above.map(right))).toBe(right(frame));
    // Never part of the level's own hierarchy, and nothing about the document changed.
    expect(view.hidden.unconnected).toEqual([]);
    expectSound(view);
  });

  it("runs a line straight in to the cell it reaches, and a line to the card itself to the frame", () => {
    const view = hierarchyView(layered, { focusId: "ent" });
    expect(link(view, "auth", "rules")).toMatchObject({ kind: "context", edgeIds: ["auth>rules"] });
    expect(link(view, "auth", "boundary:ent")).toMatchObject({ kind: "context", edgeIds: ["auth>ent"] });
    expect(link(view, "boundary:ent", "conn")).toMatchObject({ kind: "context", edgeIds: ["ent>conn"] });
    expect(link(view, "audit", "crm")).toMatchObject({ kind: "context", edgeIds: ["audit>crm"] });
    // Straight down: from the ghost's bottom to the cell's top.
    const [[x0, y0], [x1, y1]] = link(view, "auth", "rules")!.points;
    expect(x0).toBe(x1);
    expect(y0).toBe(bottom(cellOf(view, "auth")));
    expect(y1).toBe(cellOf(view, "rules").y);
    // Every line runs from its source to its target: out of the level, down to what it sends to.
    const out = link(view, "boundary:ent", "conn")!.points;
    expect(out[0][1]).toBe(bottom(cellOf(view, "boundary:ent")));
    expect(out[out.length - 1][1]).toBe(cellOf(view, "conn").y);
    const fromAudit = link(view, "audit", "crm")!.points;
    expect(fromAudit[0][1]).toBe(bottom(cellOf(view, "audit")));
    expect(fromAudit[fromAudit.length - 1][1]).toBe(cellOf(view, "crm").y);
  });

  it("keeps on the level what only something outside it connects to", () => {
    // Audit has no line to anything else inside Entitlements.
    const view = hierarchyView(layered, { focusId: "ent" });
    expect(cellOf(view, "audit").role).toBe("cell");
    expect(hierarchyView(layered, { focusId: "ent", context: false }).hidden.unconnected).toEqual(["audit"]);
  });

  it("stops a line it has no clear run for at the frame, and bows it in when everything is shown", () => {
    const deep = doc(
      [
        node("x", "Caller"),
        node("f", "Focus"),
        node("a", "A", "service", { parentId: "f" }),
        node("b", "B", "service", { parentId: "f" }),
        node("c", "C", "service", { parentId: "f" }),
      ],
      [edge("a", "b"), edge("b", "c"), edge("x", "c")],
    );
    const view = hierarchyView(deep, { focusId: "f" });
    expect(link(view, "x", "c")).toBeUndefined();
    expect(link(view, "x", "boundary:f")).toMatchObject({ kind: "context", edgeIds: ["x>c"] });
    const all = hierarchyView(deep, { focusId: "f", showAll: true });
    expect(link(all, "x", "c")).toMatchObject({ kind: "context", curve: true });
    expectSound(view);
  });

  it("draws a line both ways between the level and something outside as one arrow with two heads, above it", () => {
    const both = doc(
      [node("ledger", "Ledger"), node("f", "Payments"), node("w", "Worker", "service", { parentId: "f" }), node("q", "Queue", "queue", { parentId: "f" })],
      [edge("q", "w"), edge("ledger", "w"), edge("w", "ledger")],
    );
    const view = hierarchyView(both, { focusId: "f" });
    expect(cellOf(view, "ledger").side).toBe("top");
    const arrows = view.links.filter((l) => l.edgeIds.includes("ledger>w") || l.edgeIds.includes("w>ledger"));
    expect(arrows).toHaveLength(1);
    expect(arrows[0].heads).toBe("both");
  });

  it("stands for something outside by what the diagram's drilled canvas shows of it: the card it is in", () => {
    const nested = doc(
      [
        node("auth", "Auth", "gateway"),
        node("tokens", "Token service", "service", { parentId: "auth" }),
        node("ent", "Entitlements"),
        node("rules", "Rules", "service", { parentId: "ent" }),
        node("cache", "Cache", "database", { parentId: "ent" }),
        node("memo", "A memo", "text"),
      ],
      [edge("tokens", "rules"), edge("rules", "cache"), edge("memo", "ent")],
    );
    const view = hierarchyView(nested, { focusId: "ent" });
    expect(cellOf(view, "auth").role).toBe("context");
    expect(has(view, "tokens")).toBe(false);
    // A note is not an element, inside the level or out.
    expect(has(view, "memo")).toBe(false);
    expect(view.cellOf.auth).toBe("auth");
  });

  it("shows eight a side and says how many more, unless everything is asked for", () => {
    const callers = Array.from({ length: 11 }, (_, i) => node(`c${i}`, `Caller ${i}`));
    const busy = doc(
      [...callers, node("f", "Core"), node("a", "A", "service", { parentId: "f" }), node("b", "B", "service", { parentId: "f" })],
      [edge("a", "b"), ...callers.map((c) => edge(c.id, "a"))],
    );
    const view = hierarchyView(busy, { focusId: "f" });
    expect(view.cells.filter((c) => c.role === "context")).toHaveLength(HIERARCHY_METRICS.perRow);
    expect(view.hidden.outside).toHaveLength(11 - HIERARCHY_METRICS.perRow);
    const all = hierarchyView(busy, { focusId: "f", showAll: true });
    expect(all.cells.filter((c) => c.role === "context")).toHaveLength(11);
    expect(all.hidden.outside).toEqual([]);
    expectSound(view);
    expectSound(all);
  });

  it("writes the frame's name where no line crosses in", () => {
    const view = hierarchyView(layered, { focusId: "ent" });
    const frame = cellOf(view, "boundary:ent");
    const span = frame.labelSpan!;
    expect(span.w).toBeGreaterThan(40);
    for (const l of view.links) {
      for (let i = 1; i < l.points.length; i++) {
        const [ax, ay] = l.points[i - 1];
        const [bx, by] = l.points[i];
        if (ax !== bx || Math.min(ay, by) > frame.y || Math.max(ay, by) <= frame.y) continue;
        expect(ax <= frame.x + span.x || ax >= frame.x + span.x + span.w, `${l.id} crosses the name`).toBe(true);
      }
    }
  });

  it("has nothing outside the top level, and nothing round a level when asked not to", () => {
    expect(hierarchyView(layered).cells.some((c) => c.role === "context" || c.role === "boundary")).toBe(false);
    const view = hierarchyView(layered, { focusId: "ent", context: false });
    expect(view.cells.some((c) => c.role === "context" || c.role === "boundary")).toBe(false);
    expect(view.links.some((l) => l.kind === "context")).toBe(false);
  });
});

describe("hierarchyView: any document", () => {
  it("draws a level whose line ends on a note, with everything shown", () => {
    // A note is set aside, loose, with everything shown: a line to it must
    // not be followed as if the note had a cell yet. It threw here, and the
    // HTML export (which asks every level with everything shown) with it.
    const noted = doc([node("a", "API"), node("b", "Orders", "database"), node("t", "Why it's here", "text")], [edge("a", "b"), edge("a", "t")]);
    for (const showAll of [false, true]) expectSound(hierarchyView(noted, { showAll }));
    expect(hasHierarchy(noted)).toBe(true);
  });

  it("holds for the example documents, in both readings", () => {
    for (const template of [EXAMPLE_TEMPLATE, EXAMPLE_ZONED_TEMPLATE]) {
      for (const showAll of [false, true]) {
        const view = hierarchyView(template, { showAll });
        expect(view.cells.length).toBeGreaterThan(0);
        expectSound(view);
      }
    }
  });

  it("holds at every level and fold of the example and gallery documents, in both readings", () => {
    const roots = ["../../../../templates/examples", "../../../../gallery/real"].map((rel) => fileURLToPath(new URL(rel, import.meta.url)));
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? files(path) : name.endsWith(".json") ? [path] : [];
      });
    let levels = 0;
    for (const file of roots.flatMap(files)) {
      let template: DiagramTemplate;
      try {
        template = validateTemplate(JSON.parse(readFileSync(file, "utf8")));
      } catch {
        continue; // not an architecture document
      }
      const parents = [...new Set(template.nodes.map((n) => n.parentId).filter((p): p is string => !!p))];
      for (const focusId of [null, ...parents]) {
        for (const showAll of [false, true]) {
          const view = hierarchyView(template, { focusId, showAll });
          expectSound(view);
          levels += 1;
          // And every fold a level offers.
          for (const cell of view.cells) if (cell.below) expectSound(hierarchyView(template, { focusId, showAll, below: [...view.below, cell.id] }));
        }
      }
    }
    expect(levels).toBeGreaterThan(20);
  });

  it("holds for tangles of every size", () => {
    for (const [size, seed] of [[3, 1], [9, 2], [17, 3], [40, 4], [120, 5]]) {
      for (const showAll of [false, true]) {
        const view = hierarchyView(tangle(size, seed), { showAll });
        expectSound(view);
        if (showAll) expect(view.cells).toHaveLength(size);
      }
    }
  });

  it("leaves out what the provider selection hides", () => {
    const zoned = validateTemplate({
      version: 1,
      zones: [{ id: "cloud", label: "Cloud", provider: "aws", providers: ["aws", "azure"], x: 0, y: 0, w: 800, h: 400 }],
      nodes: [
        { ...node("api", "API"), zoneId: "cloud" },
        { ...node("sqs", "SQS", "queue"), zoneId: "cloud", providers: ["aws"] },
        { ...node("bus", "Service Bus", "queue"), zoneId: "cloud", providers: ["azure"] },
      ],
      edges: [edge("api", "sqs"), edge("api", "bus")],
    });
    const view = hierarchyView(zoned);
    expect(has(view, "sqs")).toBe(true);
    expect(has(view, "bus")).toBe(false);
  });

  it("takes a registry's own kinds for frames, notes and people", () => {
    const custom = validateTemplate(
      {
        version: 1,
        nodes: [node("who", "Auditor", "person"), node("vpc", "VPC", "region"), { ...node("a", "A"), parentId: "vpc" }, { ...node("b", "B"), parentId: "vpc" }, node("memo", "Memo", "sticky")],
        edges: [edge("who", "a"), edge("a", "b")],
      },
      { knownKinds: ["person", "region", "sticky"], containerKinds: ["group", "region"], annotationKinds: ["text", "sticky"] },
    );
    const view = hierarchyView(custom, { containerKinds: ["group", "region"], annotationKinds: ["text", "sticky"], actorKinds: ["person"] });
    expect(cellOf(view, "vpc").role).toBe("frame");
    expect(cellOf(view, "who").role).toBe("actor");
    expect(view.hidden.notes).toEqual(["memo"]);
  });

  it("is drawn at the sizes it is given", () => {
    const view = hierarchyView(LAYERS, { metrics: { cellHeight: 80, rowGap: 40 } });
    expect(cellOf(view, "web").h).toBe(80);
    expect(cellOf(view, "bff").y - bottom(cellOf(view, "web"))).toBe(40);
  });
});

describe("hierarchyView: a line past a step to the one after it", () => {
  /** A pool of two lanes: the clerk's steps, then the worker's, with the clerk's last step skipping the worker's first. */
  const pool = doc(
    [
      node("pool", "Shipping", "group"),
      node("clerk", "Clerk", "lane", { parentId: "pool" }),
      node("worker", "Worker", "lane", { parentId: "pool" }),
      node("split", "Split", "parallel", { parentId: "clerk" }),
      node("merge", "Merge", "exclusive", { parentId: "clerk" }),
      node("pack", "Package goods", "process", { parentId: "worker" }),
      node("join", "Join", "parallel", { parentId: "worker" }),
      node("ship", "Ship", "process", { parentId: "worker" }),
    ],
    [edge("split", "merge"), edge("split", "pack"), edge("merge", "join"), edge("pack", "join"), edge("join", "ship")],
  );

  it("runs a line from above a frame straight down to the member under its first step, not to the frame", () => {
    const view = hierarchyView(pool);
    expect(link(view, "merge", "join")?.kind).toBe("spine");
    expect(link(view, "merge", "worker")).toBeUndefined();
    const pack = cellOf(view, "pack");
    const join = cellOf(view, "join");
    // The step it skips is narrower, and the arrow comes down beside it.
    expect(right(pack)).toBeLessThan(right(join));
    const [[x]] = link(view, "merge", "join")!.points;
    expect(x).toBeGreaterThan(right(pack));
    expect(cellOf(view, "join").y).toBeGreaterThan(bottom(pack));
    expectSound(view);
  });

  it("still stops at the frame when what the line reaches is deeper in", () => {
    const deeper = doc(
      [...pool.nodes, node("weigh", "Weigh", "process", { parentId: "worker" })],
      [...pool.edges.filter((e) => e.id !== "pack>join"), edge("pack", "weigh"), edge("weigh", "join")],
    );
    const view = hierarchyView(deeper);
    expect(link(view, "merge", "join")).toBeUndefined();
    expect(link(view, "merge", "worker")?.kind).toBe("spine");
    expectSound(view);
  });

  it("leaves a cell a lane down to what it skips to on its own level", () => {
    const skip = doc([node("a", "A"), node("b", "B"), node("c", "C"), node("d", "D")], [edge("a", "b"), edge("b", "c"), edge("a", "c"), edge("c", "d")]);
    const view = hierarchyView(skip);
    expect(link(view, "a", "c")?.kind).toBe("spine");
    expect(link(view, "b", "c")?.kind).toBe("spine");
    expect(view.hidden.edges).toEqual([]);
    expect(right(cellOf(view, "b"))).toBeLessThan(right(cellOf(view, "c")));
    expectSound(view);
  });
});

describe("hierarchyView: a line to a group is always drawn", () => {
  const group = (id: string, label: string, extra: Extra = {}) => node(id, label, "group", extra);
  /** The link that draws an edge, whatever it is drawn between. */
  const drawing = (view: HierarchyView, id: string) => view.links.find((l) => l.edgeIds.includes(id));
  /** An app whose API has four services under it and uses a group of data services; a sign-on group beside those. */
  const app = (extra: unknown[] = []) =>
    doc(
      [
        group("app", "Next.js app"),
        node("pages", "Pages", "client", { parentId: "app" }),
        node("api", "API routes", "gateway", { parentId: "app", y: 100 }),
        ...["orders", "patients", "billing", "reports"].map((id, i) => node(id, id, "service", { parentId: "app", x: i * 200, y: 200 })),
        group("sso", "Sign-on", { x: 900 }),
        node("idp", "Identity provider", "external", { parentId: "sso" }),
        node("sessions", "Sessions", "cache", { parentId: "sso", y: 100 }),
        group("data", "Data services", { y: 500 }),
        ...["postgres", "redis", "files"].map((id, i) => node(id, id, "database", { parentId: "data", x: i * 200 })),
      ],
      [
        edge("pages", "api"),
        ...["orders", "patients", "billing", "reports"].map((id) => edge("api", id)),
        edge("api", "data"),
        edge("pages", "idp"),
        edge("idp", "sessions"),
        ...extra,
      ],
    );

  it("runs from the element itself, past what is under it, and not from the frame it is in", () => {
    const view = hierarchyView(app());
    const arrow = link(view, "api", "data");
    expect(arrow?.kind).toBe("spine");
    expect(arrow!.points).toHaveLength(2);
    expect(arrow!.points[0][1]).toBe(bottom(cellOf(view, "api")));
    expect(arrow!.points[1][1]).toBe(cellOf(view, "data").y);
    expect(link(view, "app", "data")).toBeUndefined();
    // Down a lane kept for it, over the group it goes to: not the gap between two neighbours.
    const x = arrow!.points[0][0];
    const beside = ["orders", "patients", "billing", "reports"].map((id) => cellOf(view, id));
    expect(Math.min(...beside.map((c) => Math.min(Math.abs(c.x - x), Math.abs(right(c) - x))))).toBeGreaterThan(HIERARCHY_METRICS.gap);
    expectSound(view);
  });

  it("goes round what is in between when there is no clear run", () => {
    // A loop through three groups: the worker's line back up to Sign-on has its queue and Data services in between.
    const loop = app([edge("sessions", "redis")]);
    const looped = doc(
      [
        ...loop.nodes,
        group("jobs", "Background jobs", { y: 900 }),
        node("queue", "Queue", "queue", { parentId: "jobs" }),
        node("worker", "Worker", "worker", { parentId: "jobs", y: 100 }),
      ],
      [...loop.edges, edge("postgres", "queue"), edge("queue", "worker"), edge("worker", "sso")],
    );
    for (const showAll of [false, true]) {
      const view = hierarchyView(looped, { showAll });
      const arrow = link(view, "worker", "sso");
      expect(arrow?.kind).toBe("spine");
      expect(arrow!.points.length).toBeGreaterThan(2);
      expect(arrow!.curve).toBeUndefined();
      expect(link(view, "api", "data")?.kind).toBe("spine");
      expect(view.hidden.edges).toEqual([]);
      expectSound(view);
    }
  });

  it("still leaves out a line between two elements that has no clear run", () => {
    expect(hierarchyView(SHARED).hidden.edges.sort()).toEqual(["orders>obs", "pay>obs"]);
  });

  it("draws one the document calls secondary, and keeps a group only that reaches", () => {
    const view = hierarchyView(
      doc([node("a", "A"), node("b", "B"), group("g", "Reports")], [edge("a", "b"), edge("b", "g", { secondary: true })]),
    );
    expect(has(view, "g")).toBe(true);
    expect(drawing(view, "b>g")).toBeDefined();
    expect(view.hidden.unconnected).toEqual([]);
    expectSound(view);
  });

  it("gives each of a long run of groups its own arrow, rather than wrapping them", () => {
    const ids = Array.from({ length: 12 }, (_, i) => `g${i}`);
    const view = hierarchyView(doc([node("hub", "Hub"), ...ids.map((id, i) => group(id, `Group ${i}`, { x: i * 200 }))], ids.map((id) => edge("hub", id))));
    for (const id of ids) expect(link(view, "hub", id)?.kind).toBe("spine");
    expect(new Set(ids.map((id) => cellOf(view, id).y)).size).toBe(1);
  });

  it("draws someone's line to a group they have no clear side of", () => {
    const view = hierarchyView(
      doc(
        [
          node("who", "Admin", "actor"),
          ...["l", "g", "r"].map((id, i) => group(id, id, { x: i * 400 })),
          ...["l", "g", "r"].map((id) => node(`${id}1`, `${id} one`, "service", { parentId: id })),
          node("top", "Top"),
        ],
        [edge("top", "l"), edge("top", "g"), edge("top", "r"), edge("who", "g")],
      ),
    );
    expect(link(view, "who", "g")?.kind).toBe("spine");
    expect(view.hidden.edges).toEqual([]);
    expectSound(view);
  });

  it("goes round on a level drilled into too, to a group outside it", () => {
    const inside = doc(
      [
        node("svc", "Orders service"),
        node("api", "API", "gateway", { parentId: "svc" }),
        ...["a", "b"].map((id, i) => node(id, id, "service", { parentId: "svc", x: i * 200, y: 100 })),
        group("data", "Data services", { y: 500 }),
        node("db", "Postgres", "database", { parentId: "data" }),
        node("mail", "Mail", "external", { y: 500, x: 400 }),
      ],
      [edge("api", "a"), edge("api", "b"), edge("api", "data"), edge("api", "mail")],
    );
    const view = hierarchyView(inside, { focusId: "svc" });
    expect(link(view, "api", "data")?.kind).toBe("context");
    // One to a plain element with no clear run still stops at the level's frame.
    expect(link(view, "api", "mail")).toBeUndefined();
    expect(drawing(view, "api>mail")?.from).toBe("boundary:svc");
    expectSound(view);
  });

  it("holds for grouped diagrams of every shape: from its own element, and never through a cell", () => {
    let state = 20261221;
    const pick = (n: number): number => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) % n;
    };
    let toGroups = 0;
    let bent = 0;
    for (let round = 0; round < 500; round++) {
      const nodes: unknown[] = [];
      const groups: string[] = [];
      const parentOf = new Map<string, string>();
      const leaves: string[] = [];
      for (let g = 0; g < 2 + pick(4); g++) {
        const id = `G${g}`;
        // Now and then a group in a group.
        const outer = g > 0 && pick(5) === 0 ? groups[pick(groups.length)] : null;
        groups.push(id);
        nodes.push(group(id, `Group ${g}`, { x: g * 400, ...(outer ? { parentId: outer } : {}) }));
        if (outer) parentOf.set(id, outer);
        for (let i = 0; i < 1 + pick(4); i++) {
          leaves.push(`${id}n${i}`);
          parentOf.set(`${id}n${i}`, id);
          nodes.push(node(`${id}n${i}`, `Node ${g}.${i}`, "service", { parentId: id, x: i * 150, y: i * 20 }));
        }
      }
      const within = (id: string, frame: string): boolean => {
        for (let at: string | undefined = id; at; at = parentOf.get(at)) if (at === frame) return true;
        return false;
      };
      const edges = new Map<string, unknown>();
      for (let i = 0; i < 2 + pick(10); i++) {
        const s = pick(8) === 0 ? groups[pick(groups.length)] : leaves[pick(leaves.length)];
        const t = pick(3) === 0 ? groups[pick(groups.length)] : leaves[pick(leaves.length)];
        if (!within(s, t) && !within(t, s)) edges.set(`${s}>${t}`, edge(s, t));
      }
      const document = doc(nodes, [...edges.values()]);
      for (const showAll of [false, true]) {
        const view = hierarchyView(document, { showAll });
        expectSound(view);
        for (const id of edges.keys()) {
          const [s, t] = id.split(">");
          if (!groups.includes(s) && !groups.includes(t)) continue;
          const drawn = drawing(view, id);
          expect(drawn, `round ${round}: ${id} isn't drawn`).toBeDefined();
          expect([drawn!.from, drawn!.to].sort(), `round ${round}: ${id}`).toEqual([s, t].sort());
          expect(drawn!.kind).toBe("spine");
          toGroups += 1;
          if (drawn!.points.length > 2) bent += 1;
        }
      }
    }
    expect(toGroups).toBeGreaterThan(1000);
    expect(bent).toBeGreaterThan(100);
  });
});
