/**
 * add-connected.test.ts — a box added beside one already drawn, wired to it,
 * at the best fit beside it.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { addConnected } from "./add-connected";
import { validateTemplate, type DiagramNode, type DiagramTemplate } from "./schema";

type Extra = Record<string, unknown>;
const node = (id: string, x: number, y: number, extra: Extra = {}) => ({ id, label: id, kind: "service", x, y, w: 170, h: 76, ...extra });
const edge = (source: string, target: string) => ({ id: `${source}>${target}`, source, target });
const doc = (nodes: unknown[], edges: unknown[] = [], extra: Extra = {}): DiagramTemplate =>
  validateTemplate({ version: 1, nodes, edges, ...extra });

const byId = (t: DiagramTemplate, id: string): DiagramNode => {
  const n = t.nodes.find((m) => m.id === id);
  if (!n) throw new Error(`no node "${id}"`);
  return n;
};
/** Where a node is on its canvas: its own position plus every frame round it. */
const abs = (t: DiagramTemplate, id: string) => {
  let n = byId(t, id);
  let x = n.x;
  let y = n.y;
  while (n.parentId) {
    n = byId(t, n.parentId);
    x += n.x;
    y += n.y;
  }
  return { x, y };
};
const box = (t: DiagramTemplate, id: string) => ({ ...abs(t, id), w: byId(t, id).w, h: byId(t, id).h });
const apart = (p: { x: number; y: number; w: number; h: number }, q: typeof p) =>
  p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y;
const inside = (inner: { x: number; y: number; w: number; h: number }, outer: typeof inner) =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;

describe("addConnected: which side, and where", () => {
  const pair = doc([node("a", 0, 0), node("b", 300, 0)], [edge("a", "b")]);

  it("adds what a box leads to on the side its flow runs, level with it, and wires it", () => {
    const result = addConnected(pair, "b", { direction: "after", node: { id: "c", label: "C" } })!;
    expect(result.side).toBe("right");
    const c = byId(result.template, "c");
    const b = byId(result.template, "b");
    expect(c.x).toBeGreaterThan(b.x + b.w);
    expect(c.y + c.h / 2).toBe(b.y + b.h / 2);
    expect(result.template.edges.find((e) => e.id === result.edgeId)).toMatchObject({ source: "b", target: "c" });
    expect(result.moved).toEqual([]);
  });

  it("adds what leads into a box on the side its lines come from — away from where it leads, when nothing does", () => {
    const result = addConnected(pair, "a", { direction: "before", node: { id: "z" } })!;
    expect(result.side).toBe("left");
    expect(byId(result.template, "z").x + 170).toBeLessThan(byId(result.template, "a").x);
    expect(result.template.edges.find((e) => e.id === result.edgeId)).toMatchObject({ source: "z", target: "a" });
  });

  it("goes to the nearest free spot when the one straight out is taken", () => {
    const crowded = doc([node("a", 0, 0), node("b", 300, 0), node("c", 600, 0)], [edge("a", "b")]);
    const result = addConnected(crowded, "b", { direction: "after", node: { id: "n" } })!;
    const n = box(result.template, "n");
    for (const other of ["a", "b", "c"]) expect(apart(n, box(result.template, other)), `n overlaps ${other}`).toBe(true);
    // Still on the side the flow runs.
    expect(n.x).toBeGreaterThan(300 + 170);
  });

  it("goes the document's way when the box has no lines", () => {
    const down = doc([node("a", 0, 0)], [], { settings: { layout: { direction: "down" } } });
    expect(addConnected(down, "a", { direction: "after", node: { id: "n" } })!.side).toBe("bottom");
    expect(addConnected(down, "a", { direction: "before", node: { id: "n" } })!.side).toBe("top");
    const plain = doc([node("a", 0, 0)]);
    expect(addConnected(plain, "a", { direction: "after", node: { id: "n" } })!.side).toBe("right");
  });

  it("takes the side it is given", () => {
    const result = addConnected(pair, "b", { direction: "after", side: "bottom", node: { id: "n" } })!;
    expect(result.side).toBe("bottom");
    expect(byId(result.template, "n").y).toBeGreaterThan(76);
  });

  it("is null for a box that isn't there, and refuses an id in use", () => {
    expect(addConnected(pair, "nope", { direction: "after" })).toBeNull();
    expect(() => addConnected(pair, "a", { direction: "after", node: { id: "b" } })).toThrow(/already exists/);
  });

  it("leaves the document it was given as it was", () => {
    const before = JSON.stringify(pair);
    addConnected(pair, "b", { direction: "after" });
    expect(JSON.stringify(pair)).toBe(before);
  });
});

describe("addConnected: frames", () => {
  it("puts the new box in the same group, which grows to hold it while what it holds stays put", () => {
    const grouped = doc([
      node("g", 100, 100, { kind: "group", w: 460, h: 180 }),
      node("a", 24, 60, { parentId: "g" }),
      node("b", 260, 60, { parentId: "g" }),
    ], [edge("a", "b")]);
    const result = addConnected(grouped, "b", { direction: "after", node: { id: "n" } })!;
    const t = result.template;
    expect(byId(t, "n").parentId).toBe("g");
    expect(inside(box(t, "n"), box(t, "g"))).toBe(true);
    expect(abs(t, "a")).toEqual(abs(grouped, "a"));
    expect(abs(t, "b")).toEqual(abs(grouped, "b"));
    expect(result.moved).toEqual(["g"]);
  });
});

describe("addConnected: room outside the frame", () => {
  it("moves what is beside a group along when the group grows to hold the box, and never lands on it", () => {
    // The box goes right of a (its line comes from z, on the left); the group
    // grows right to hold it, toward b, which is outside the group.
    const d = doc(
      [node("g", 0, 0, { kind: "group", w: 260, h: 160 }), node("a", 24, 48, { parentId: "g" }), node("z", -300, 48), node("b", 300, 48)],
      [edge("z", "a")],
    );
    const result = addConnected(d, "a", { direction: "after", node: { id: "n" } })!;
    const t = result.template;
    expect(byId(t, "n").parentId).toBe("g");
    expect(inside(box(t, "n"), box(t, "g"))).toBe(true);
    expect(apart(box(t, "g"), box(t, "b"))).toBe(true);
    expect(apart(box(t, "n"), box(t, "b"))).toBe(true);
    // b moved along, level as it was; z, on the other side, stayed put.
    expect(byId(t, "b").y).toBe(48);
    expect(byId(t, "z")).toMatchObject({ x: -300, y: 48 });
    expect(result.moved).toEqual(expect.arrayContaining(["g", "b"]));
  });
});

describe("addConnected: swimlanes", () => {
  const shipment = validateTemplate(
    JSON.parse(readFileSync(new URL("../../../../templates/examples/bpmn-shipment.json", import.meta.url), "utf8")),
  );
  const lanes = ["manager", "clerk", "worker"];
  const steps = shipment.nodes.filter((n) => n.parentId && lanes.includes(n.parentId)).map((n) => n.id);

  const expectLanesOneLength = (t: DiagramTemplate) => {
    const widths = new Set(lanes.map((id) => byId(t, id).w));
    expect(widths.size).toBe(1);
    const starts = new Set(lanes.map((id) => abs(t, id).x));
    expect(starts.size).toBe(1);
    for (const id of lanes) expect(inside(box(t, id), box(t, "retailer"))).toBe(true);
  };

  it("adds the next step along the lane, in the same lane, without moving a step", () => {
    const result = addConnected(shipment, "package", { direction: "after", node: { id: "n", kind: "process" } })!;
    const t = result.template;
    expect(result.side).toBe("right");
    expect(byId(t, "n").parentId).toBe("worker");
    expect(inside(box(t, "n"), box(t, "worker"))).toBe(true);
    expect(box(t, "n").x).toBeGreaterThan(box(t, "package").x + box(t, "package").w);
    for (const id of steps) expect(abs(t, id), id).toEqual(abs(shipment, id));
    for (const id of steps) expect(apart(box(t, "n"), box(t, id)), `n overlaps ${id}`).toBe(true);
    expect(result.moved).toEqual([]);
  });

  it("past the end of the process, every lane grows by as much and the pool round them", () => {
    const result = addConnected(shipment, "end", { direction: "after", node: { id: "n", kind: "process" } })!;
    const t = result.template;
    expect(byId(t, "n").parentId).toBe("worker");
    expect(inside(box(t, "n"), box(t, "worker"))).toBe(true);
    expect(byId(t, "worker").w).toBeGreaterThan(byId(shipment, "worker").w);
    expectLanesOneLength(t);
    for (const id of steps) expect(abs(t, id), id).toEqual(abs(shipment, id));
  });

  it("before the start of the process, the lanes reach back for it and every step stays where it was", () => {
    const result = addConnected(shipment, "start", { direction: "before", node: { id: "n", kind: "process" } })!;
    const t = result.template;
    expect(result.side).toBe("left");
    expect(byId(t, "n").parentId).toBe("clerk");
    expect(inside(box(t, "n"), box(t, "clerk"))).toBe(true);
    expect(box(t, "n").x + box(t, "n").w).toBeLessThan(box(t, "start").x);
    expectLanesOneLength(t);
    for (const id of steps) expect(abs(t, id), id).toEqual(abs(shipment, id));
  });

  it("goes along the lane even when what the step is wired to is in another lane", () => {
    // Package goods' only way in is from the Clerk's lane above it.
    const result = addConnected(shipment, "package", { direction: "before", node: { id: "n", kind: "process" } })!;
    expect(result.side).toBe("left");
    expect(byId(result.template, "n").parentId).toBe("worker");
    expect(inside(box(result.template, "n"), box(result.template, "worker"))).toBe(true);
  });
});
