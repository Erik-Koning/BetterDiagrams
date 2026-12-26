/**
 * Scoped views: the derivation rules and THE law — lifting a scoped canvas
 * yields the base document byte-for-byte. Everything scopedView strips or
 * forces, liftScopedReactFlow must restore; these tests are the proof.
 */
import { describe, expect, it } from "vitest";
import {
  BOUNDARY_NODE_PREFIX,
  GHOST_NODE_PREFIX,
  isCollapsedEdgeId,
  isGhostEdgeId,
  isGhostNodeId,
  toReactFlow,
  validateTemplate,
  type DiagramTemplate,
  type RFEdgeLike,
} from "./schema";
import { boundaryMapIds, drillableIds, focusPath, levelLineSources, liftScopedReactFlow, scopedView } from "./scope";

const node = (over: Record<string, unknown> = {}) => ({
  id: "n",
  label: "N",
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

/**
 * The kitchen-sink document: a card parent with drill detail (nested group
 * chip, authentically collapsed group, card grandchild), an expanded group at
 * root, zones, waypoints and anchors in every position, converging externals,
 * and a saved per-view ghost placement.
 */
const DOC: DiagramTemplate = validateTemplate({
  version: 1,
  meta: {
    title: "Drill",
    routing: "orthogonal",
    views: { pay: { nodes: { "ghost:web": { x: -420, y: 40, w: 170, h: 76 } } } },
  },
  settings: { inferBoundary: true },
  zones: [
    { id: "cloud", label: "Cloud", shape: "rect", provider: "aws", providers: ["aws"], x: 500, y: 0, w: 900, h: 700 },
  ],
  nodes: [
    node({ id: "web", x: 100, y: 100 }),
    node({ id: "ops", x: 100, y: 300 }),
    node({ id: "pay", label: "Payments", x: 600, y: 100, zoneId: "cloud", date: "2026-06-15" }),
    node({ id: "vpc", label: "VPC", kind: "group", x: 900, y: 300, w: 400, h: 300, zoneId: "cloud" }),
    node({ id: "db", parentId: "vpc", x: 30, y: 60, zoneId: "cloud" }),
    node({ id: "db2", parentId: "vpc", x: 230, y: 60, zoneId: "cloud" }),
    // pay's drill level
    node({ id: "api", parentId: "pay", x: 28, y: 52, zoneId: "cloud" }),
    node({ id: "auth", parentId: "pay", x: 28, y: 260 }),
    node({ id: "auth-inner", parentId: "auth", x: 10, y: 10 }),
    node({ id: "workers", kind: "group", parentId: "pay", x: 320, y: 52, w: 300, h: 200 }),
    node({ id: "w1", parentId: "workers", x: 20, y: 60 }),
    node({ id: "cache", kind: "group", collapsed: true, parentId: "pay", x: 320, y: 320, w: 200, h: 150 }),
    node({ id: "cc", parentId: "cache", x: 10, y: 50 }),
  ],
  edges: [
    { id: "e-int", source: "api", target: "auth", label: "verifies", labelT: 0.3, start: { side: "right" }, points: [[110, 200]] },
    { id: "e-cross", source: "web", target: "api", label: "calls", tech: "HTTPS", end: { side: "left" } },
    { id: "e-cross2", source: "auth", target: "db", label: "reads" },
    { id: "e-conv1", source: "w1", target: "ops", label: "alerts" },
    { id: "e-conv2", source: "workers", target: "ops", label: "logs" },
    { id: "e-focus", source: "pay", target: "web", label: "redirects" },
    { id: "e-grand", source: "api", target: "w1", label: "enqueues" },
    { id: "e-deep", source: "cc", target: "auth", label: "warms" },
    { id: "e-vpc", source: "db", target: "db2", label: "replicates", points: [[1000, 420]] },
  ],
}) as DiagramTemplate;

const lift = (focusId: string, doc = DOC) => {
  const rf = toReactFlow(scopedView(doc, focusId));
  return liftScopedReactFlow(rf.nodes, rf.edges, focusId, { base: doc, meta: doc.meta });
};

describe("THE law — lift(toReactFlow(scopedView(t,f))) ≡ t", () => {
  it("holds for a card focus", () => {
    expect(JSON.stringify(lift("pay"))).toBe(JSON.stringify(DOC));
  });

  it("holds for a group focus (root-space waypoints restored)", () => {
    expect(JSON.stringify(lift("vpc"))).toBe(JSON.stringify(DOC));
  });

  it("holds for a nested focus and an empty leaf focus", () => {
    expect(JSON.stringify(lift("workers"))).toBe(JSON.stringify(DOC));
    expect(JSON.stringify(lift("web"))).toBe(JSON.stringify(DOC));
  });
});

describe("scopedView — nodes", () => {
  const view = scopedView(DOC, "pay");
  const byId = new Map(view.nodes.map((n) => [n.id, n]));

  it("emits boundary first: locked group wearing the focus's identity", () => {
    const boundary = view.nodes[0];
    expect(boundary.id).toBe(`${BOUNDARY_NODE_PREFIX}pay`);
    expect(boundary.kind).toBe("group");
    expect(boundary.label).toBe("Payments");
    expect(boundary.locked).toBe(true);
  });

  it("children keep their stored coords verbatim — coordinate identity", () => {
    expect(byId.get("api")).toMatchObject({ x: 28, y: 52, parentId: null, zoneId: null });
    expect(byId.get("auth")).toMatchObject({ x: 28, y: 260 });
  });

  it("one level per view: group child forced to chip, card child stays a card", () => {
    expect(byId.get("workers")!.collapsed).toBe(true);
    expect(byId.get("cache")!.collapsed).toBe(true); // authentic collapse kept
    expect(byId.get("auth")!.collapsed).toBeUndefined(); // card grandparent
    expect(byId.has("w1")).toBe(false);
    expect(byId.has("auth-inner")).toBe(false);
    expect(byId.has("cc")).toBe(false);
  });

  it("boundary wraps children at render size (chips small)", () => {
    const boundary = byId.get(`${BOUNDARY_NODE_PREFIX}pay`)!;
    for (const id of ["api", "auth", "workers", "cache"]) {
      const child = byId.get(id)!;
      expect(child.x).toBeGreaterThanOrEqual(boundary.x);
      expect(child.y).toBeGreaterThanOrEqual(boundary.y);
    }
    // `workers` renders as a 180×44 chip; the frame owes nothing to its
    // stored 300×200 body.
    expect(boundary.x + boundary.w).toBeLessThan(320 + 300 + 28);
  });

  it("derives ghosts with the outside element's identity and effective date", () => {
    const web = byId.get(`${GHOST_NODE_PREFIX}web`)!;
    expect(web.label).toBe("N");
    expect(byId.get(`${GHOST_NODE_PREFIX}db`)!.label).toBe("N");
    // A ghost's saved per-view placement wins over the derived column.
    expect([web.x, web.y]).toEqual([-420, 40]);
  });

  it("columns ghosts by direction — senders left, receivers right", () => {
    const noViews = validateTemplate({
      ...JSON.parse(JSON.stringify(DOC)),
      meta: { title: "Drill", routing: "orthogonal" },
    });
    const v = scopedView(noViews, "pay");
    const boundary = v.nodes.find((n) => n.id === `${BOUNDARY_NODE_PREFIX}pay`)!;
    const web = v.nodes.find((n) => n.id === `${GHOST_NODE_PREFIX}web`)!;
    const ops = v.nodes.find((n) => n.id === `${GHOST_NODE_PREFIX}ops`)!;
    expect(web.x + web.w).toBeLessThan(boundary.x); // sends into the level
    expect(ops.x).toBeGreaterThan(boundary.x + boundary.w); // only receives
  });

  it("fans a side with dozens of ghosts into further stacks instead of one tower", () => {
    // A hub every one of forty outside tables sends into: one stack would be
    // forty boxes high, several times the frame and the screen.
    const hub = validateTemplate({
      version: 1,
      nodes: [
        { id: "hub", label: "Hub", kind: "group", x: 0, y: 0, w: 400, h: 300 },
        { id: "in", label: "In", kind: "service", parentId: "hub", x: 40, y: 80, w: 170, h: 76 },
        ...Array.from({ length: 40 }, (_, i) => ({
          id: `o${i}`, label: `O${i}`, kind: "service", x: 2000, y: i * 120, w: 170, h: 76,
        })),
      ],
      edges: Array.from({ length: 40 }, (_, i) => ({ id: `e${i}`, source: `o${i}`, target: "in" })),
    });
    const v = scopedView(hub, "hub");
    const boundary = v.nodes.find((n) => n.id === `${BOUNDARY_NODE_PREFIX}hub`)!;
    const ghosts = v.nodes.filter((n) => isGhostNodeId(n.id));
    expect(ghosts).toHaveLength(40);
    // All still senders — every one to the left of the frame — in more than
    // one stack, and the level as a whole nearer the canvas's shape than a
    // forty-high tower (4,132px) beside a 300px frame.
    for (const g of ghosts) expect(g.x + g.w).toBeLessThanOrEqual(boundary.x - 90);
    const stacks = new Map<number, typeof ghosts>();
    for (const g of ghosts) stacks.set(g.x, [...(stacks.get(g.x) ?? []), g]);
    expect(stacks.size).toBeGreaterThan(1);
    const minX = Math.min(...ghosts.map((g) => g.x));
    const height = Math.max(...v.nodes.map((n) => n.y + n.h)) - Math.min(...v.nodes.map((n) => n.y));
    const width = boundary.x + boundary.w - minX;
    expect(height).toBeLessThan(4132 / 2);
    expect(width / height).toBeGreaterThan(0.8);
    expect(width / height).toBeLessThan(2.4);
    // Nothing overlaps.
    for (let i = 0; i < ghosts.length; i++)
      for (let j = i + 1; j < ghosts.length; j++) {
        const a = ghosts[i], b = ghosts[j];
        expect(a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h).toBe(true);
      }
  });

  it("no zones in a scoped view; empty focus gets a fallback frame", () => {
    expect(scopedView(DOC, "pay").zones).toBeUndefined();
    const empty = scopedView(DOC, "web");
    const boundary = empty.nodes.find((n) => n.id === `${BOUNDARY_NODE_PREFIX}web`)!;
    expect(boundary.w).toBeGreaterThanOrEqual(160);
    expect(boundary.h).toBeGreaterThanOrEqual(120);
    // The leaf's external contracts still show: pay stands in for api.
    expect(empty.nodes.some((n) => n.id === `${GHOST_NODE_PREFIX}pay`)).toBe(true);
  });

  it("marks the doc as a view and throws on an unknown focus", () => {
    expect(scopedView(DOC, "pay").meta?.scopedFocus).toBe("pay");
    expect("views" in (scopedView(DOC, "pay").meta ?? {})).toBe(false);
    expect(() => scopedView(DOC, "nope")).toThrow(/unknown focus/);
  });

  it("is pure and deterministic", () => {
    const before = JSON.stringify(DOC);
    const a = JSON.stringify(scopedView(DOC, "pay"));
    const b = JSON.stringify(scopedView(DOC, "pay"));
    expect(a).toBe(b);
    expect(JSON.stringify(DOC)).toBe(before);
  });
});

describe("scopedView — edges", () => {
  const view = scopedView(DOC, "pay");
  const edge = (id: string) => view.edges.find((e) => e.id === id);

  it("interior edges are verbatim under a card focus — waypoints included", () => {
    expect(edge("e-int")).toMatchObject({
      source: "api",
      target: "auth",
      label: "verifies",
      labelT: 0.3,
      start: { side: "right" },
      points: [[110, 200]],
    });
  });

  it("a group focus drops interior waypoints (root-space numbers)", () => {
    const vpc = scopedView(DOC, "vpc");
    const rep = vpc.edges.find((e) => e.id === "e-vpc")!;
    expect(rep.points).toBeUndefined();
    expect(rep.label).toBe("replicates");
  });

  it("a single crossing edge keeps its payload and inside-end anchor", () => {
    const cross = edge("ghost:e-cross")!;
    expect(cross).toMatchObject({
      source: `${GHOST_NODE_PREFIX}web`,
      target: "api",
      label: "calls",
      tech: "HTTPS",
      end: { side: "left" },
    });
    expect(cross.start).toBeUndefined();
  });

  it("draws a line between two elements on the level as itself, with what runs the same way inside them under it", () => {
    const toOps = (t: DiagramTemplate) => scopedView(t, "pay").edges.filter((e) => e.target === `${GHOST_NODE_PREFIX}ops`).map((e) => [e.id, e.source, e.label]);
    // e-conv1 starts at w1, inside the chip; e-conv2 at the chip itself.
    expect(toOps(DOC)).toEqual([["ghost:e-conv2", "workers", "logs"]]);
    expect(levelLineSources(DOC, "pay").get("ghost:e-conv2")).toEqual(["e-conv2", "e-conv1"]);
    // With none of the level's own, those inside are drawn once for all of them.
    const conv1 = DOC.edges.find((e) => e.id === "e-conv1")!;
    const inside = { ...DOC, edges: [...DOC.edges.filter((e) => e.id !== "e-conv2"), { ...conv1, id: "e-conv3", label: "pages" }] };
    expect(toOps(inside)).toEqual([["ghost:e-conv1", "workers", ""]]);
    expect(levelLineSources(inside, "pay").get("ghost:e-conv1")).toEqual(["e-conv1", "e-conv3"]);
    // Which says what they say, where they all say the same.
    expect(toOps({ ...inside, edges: inside.edges.map((e) => (e.id === "e-conv3" ? { ...e, label: "alerts" } : e)) })).toEqual([["ghost:e-conv1", "workers", "alerts"]]);
  });

  it("the focus's own edges land on the boundary", () => {
    const own = edge("ghost:e-focus")!;
    expect(own.source).toBe(`${BOUNDARY_NODE_PREFIX}pay`);
    expect(own.target).toBe(`${GHOST_NODE_PREFIX}web`);
  });

  it("grandchild edges remap to the level anchor, blanked", () => {
    expect(edge("ghost:e-grand")).toMatchObject({ source: "api", target: "workers", label: "" });
    expect(edge("ghost:e-deep")).toMatchObject({ source: "cache", target: "auth", label: "" });
    expect(edge("e-grand")).toBeUndefined();
  });

  it("every line of the document that shows on the level is said by exactly one line of it", () => {
    const drawn = [...view.edges.filter((e) => !isGhostEdgeId(e.id)).map((e) => e.id), ...[...levelLineSources(DOC, "pay").values()].flat()];
    expect(new Set(drawn).size).toBe(drawn.length);
    expect(drawn.sort()).toEqual(DOC.edges.filter((e) => e.id !== "e-vpc").map((e) => e.id).sort());
  });

  it("the view doc renders through toReactFlow without collapse re-routing", () => {
    const rf = toReactFlow(scopedView(DOC, "pay"));
    // Chips have no children in the VIEW doc, so nothing needs rerouting.
    expect(rf.edges.some((e) => isCollapsedEdgeId(e.id))).toBe(false);
    expect(rf.nodes.some((n) => isGhostNodeId(n.id))).toBe(true);
  });
});

describe("liftScopedReactFlow — edits write through", () => {
  it("a child drag writes plain document coordinates", () => {
    const rf = toReactFlow(scopedView(DOC, "pay"));
    const nodes = rf.nodes.map((n) =>
      n.id === "api" ? { ...n, position: { x: 90, y: 75 } } : n,
    );
    const out = liftScopedReactFlow(nodes, rf.edges, "pay", { base: DOC, meta: DOC.meta });
    expect(out.nodes.find((n) => n.id === "api")).toMatchObject({
      x: 90,
      y: 75,
      parentId: "pay",
      zoneId: "cloud",
    });
    // Nothing else moved — byte-identical outside the dragged node.
    const strip = (t: DiagramTemplate) => ({
      ...t,
      nodes: t.nodes.filter((n) => n.id !== "api"),
    });
    expect(JSON.stringify(strip(out))).toBe(JSON.stringify(strip(DOC)));
  });

  it("an edge drawn to a ghost is stored against the real node", () => {
    const rf = toReactFlow(scopedView(DOC, "pay"));
    const drawn: RFEdgeLike = { id: "fresh", source: "auth", target: `${GHOST_NODE_PREFIX}web`, data: {} };
    const out = liftScopedReactFlow(rf.nodes, [...rf.edges, drawn], "pay", { base: DOC, meta: DOC.meta });
    expect(out.edges.find((e) => e.id === "fresh")).toMatchObject({ source: "auth", target: "web" });
  });

  it("an edge drawn to the boundary is an edge to the focus node", () => {
    const rf = toReactFlow(scopedView(DOC, "pay"));
    const drawn: RFEdgeLike = { id: "up", source: "api", target: `${BOUNDARY_NODE_PREFIX}pay`, data: {} };
    const out = liftScopedReactFlow(rf.nodes, [...rf.edges, drawn], "pay", { base: DOC, meta: DOC.meta });
    expect(out.edges.find((e) => e.id === "up")).toMatchObject({ source: "api", target: "pay" });
  });

  it("a node added at canvas root becomes a child of the focus", () => {
    const rf = toReactFlow(scopedView(DOC, "pay"));
    const added = {
      id: "fresh-node",
      position: { x: 40, y: 400 },
      data: { label: "Fresh", kind: "service", icon: "box", description: "" },
    };
    const out = liftScopedReactFlow([...rf.nodes, added], rf.edges, "pay", { base: DOC, meta: DOC.meta });
    expect(out.nodes.find((n) => n.id === "fresh-node")).toMatchObject({
      parentId: "pay",
      x: 40,
      y: 400,
    });
  });

  it("deleting an interior edge on the canvas deletes it from the document", () => {
    const rf = toReactFlow(scopedView(DOC, "pay"));
    const out = liftScopedReactFlow(
      rf.nodes,
      rf.edges.filter((e) => e.id !== "e-int"),
      "pay",
      { base: DOC, meta: DOC.meta },
    );
    expect(out.edges.some((e) => e.id === "e-int")).toBe(false);
    expect(out.edges.some((e) => e.id === "e-cross")).toBe(true); // carried
  });

  it("deleting a derived ghost edge on the canvas resurrects nothing extra", () => {
    const rf = toReactFlow(scopedView(DOC, "pay"));
    const out = liftScopedReactFlow(
      rf.nodes,
      rf.edges.filter((e) => !isGhostEdgeId(e.id)),
      "pay",
      { base: DOC, meta: DOC.meta },
    );
    // Ghost edges are stand-ins; the originals carry through untouched.
    expect(JSON.stringify(out)).toBe(JSON.stringify(DOC));
  });

  it("bails to a plain lift when the boundary is missing", () => {
    const rf = toReactFlow(DOC);
    const out = liftScopedReactFlow(rf.nodes, rf.edges, "pay", { base: DOC, meta: DOC.meta });
    // No boundary on this canvas — nothing gets re-anchored under pay.
    expect(out.nodes.find((n) => n.id === "web")!.parentId).toBeNull();
  });
});

describe("boundaryMapIds", () => {
  const shop = (over: Partial<DiagramTemplate> = {}) =>
    validateTemplate({
      version: 1,
      nodes: [
        node({ id: "crm", kind: "external" }),
        node({ id: "orders" }),
        node({ id: "vpc", kind: "group" }),
        node({ id: "api", parentId: "vpc" }),
        node({ id: "alone" }),
        node({ id: "memo", kind: "text" }),
      ],
      edges: [
        { id: "a", source: "crm", target: "orders", label: "" },
        { id: "b", source: "orders", target: "api", label: "" },
        { id: "c", source: "orders", target: "vpc", label: "" },
        { id: "d", source: "memo", target: "orders", label: "" },
      ],
      ...over,
    });
  const closedKinds = ["text"];

  it("is every box something is joined to, where the document infers", () => {
    expect(boundaryMapIds(shop({ settings: { inferBoundary: true } }), { closedKinds })).toEqual(["crm", "orders", "vpc", "api"]);
  });

  it("is only those a map was made for, where it doesn't", () => {
    expect(boundaryMapIds(shop(), { closedKinds })).toEqual([]);
    const made = (view: object) => boundaryMapIds(shop({ meta: { views: { orders: view } } } as never), { closedKinds });
    expect(made({ shown: { "ghost:crm": true } })).toEqual(["orders"]);
    expect(made({ sides: { "ghost:crm": "right" } })).toEqual(["orders"]);
    expect(made({ nodes: { "ghost:crm": { x: 0, y: 0, w: 170, h: 76 } } })).toEqual(["orders"]);
    // Hidden from it, or pointing at nothing there: no map.
    expect(made({ shown: { "ghost:crm": false } })).toEqual([]);
    expect(made({ shown: { "ghost:gone": true } })).toEqual([]);
    // A group's own arrangement of what it holds is not one.
    expect(boundaryMapIds(shop({ meta: { views: { vpc: { nodes: { api: { x: 0, y: 0, w: 170, h: 76 } } } } } } as never), { closedKinds })).toEqual([]);
  });

  it("counts something added beside the box, and nothing when everything round it is hidden", () => {
    const beside = shop();
    expect(boundaryMapIds({ ...beside, nodes: [...beside.nodes, { ...beside.nodes[4]!, id: "feed", parentId: "alone", outside: "left" }] }, { closedKinds })).toEqual(["alone"]);
    const hidden = shop({ settings: { inferBoundary: true }, meta: { views: { crm: { shown: { "ghost:orders": false } } } } } as never);
    expect(boundaryMapIds(hidden, { closedKinds })).toEqual(["orders", "vpc", "api"]);
  });
});

describe("drillableIds / focusPath", () => {
  it("lists every parent in document order", () => {
    expect(drillableIds(DOC)).toEqual(["pay", "vpc", "auth", "workers", "cache"]);
  });

  it("walks ancestors root-first, excluding the node itself", () => {
    expect(focusPath(DOC, "w1")).toEqual(["pay", "workers"]);
    expect(focusPath(DOC, "pay")).toEqual([]);
    expect(focusPath(DOC, "auth-inner")).toEqual(["pay", "auth"]);
  });
});

describe("task ghosts", () => {
  it("carry the real task's check, estimate and people onto another level", () => {
    const t = validateTemplate({
      version: 1,
      nodes: [
        node({ id: "epic", label: "Epic", x: 0, y: 0 }),
        node({ id: "inner", parentId: "epic", kind: "task", x: 20, y: 20 }),
        node({ id: "outside", kind: "task", x: 400, y: 0, done: true, storyPoints: 2, assignees: ["Ana"] }),
      ],
      edges: [{ id: "e", source: "outside", target: "inner", label: "", style: "solid", color: "slate" }],
    });
    const ghost = scopedView(t, "epic").nodes.find((n) => n.id === `${GHOST_NODE_PREFIX}outside`)!;
    expect(ghost).toMatchObject({ done: true, storyPoints: 2, assignees: ["Ana"] });
  });
});
