/**
 * place-added.test.ts — boxes added to a laid-out diagram, placed beside what
 * they're wired to, and nothing else moved.
 */
import { describe, expect, it } from "vitest";
import { placeAdded } from "./place-added";
import { validateTemplate, type DiagramNode, type DiagramTemplate } from "./schema";

type Extra = Record<string, unknown>;
const node = (id: string, x: number, y: number, extra: Extra = {}) => ({ id, label: id, kind: "service", x, y, w: 170, h: 76, ...extra });
const edge = (source: string, target: string, extra: Extra = {}) => ({ id: `${source}>${target}`, source, target, ...extra });
const doc = (nodes: unknown[], edges: unknown[] = [], extra: Extra = {}): DiagramTemplate =>
  validateTemplate({ version: 1, nodes, edges, ...extra });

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
const where = (t: DiagramTemplate, ids: string[]) => ids.map((id) => [id, byId(t, id).x, byId(t, id).y, byId(t, id).w, byId(t, id).h]);

describe("placeAdded", () => {
  // web → api → db in a row, and a cache the agent added on top of the API.
  const row = doc(
    [node("web", 0, 0), node("api", 300, 0), node("db", 600, 0), node("cache", 300, 0)],
    [edge("web", "api"), edge("api", "db"), edge("api", "cache", { points: [{ x: 1, y: 2 }] })],
  );

  it("puts a box beside the one it's wired to, clear of everything, and moves nothing else", () => {
    const { template, beside, stacked } = placeAdded(row, ["cache"]);
    expect(beside).toEqual(["cache"]);
    expect(stacked).toEqual([]);
    expect(where(template, ["web", "api", "db"])).toEqual(where(row, ["web", "api", "db"]));
    for (const other of ["web", "api", "db"]) expect(apart(abs(template, "cache"), abs(template, other)), other).toBe(true);
    // Beside the API: nearer it than anything else.
    const c = abs(template, "cache");
    const dist = (id: string) => Math.hypot(abs(template, id).x - c.x, abs(template, id).y - c.y);
    expect(dist("api")).toBeLessThan(dist("web"));
  });

  it("keeps the box's own fields and its lines' ids and order, and drops only the placed box's routes", () => {
    const { template } = placeAdded(row, ["cache"]);
    const { x: _x, y: _y, ...rest } = byId(template, "cache");
    const { x: _x0, y: _y0, ...was } = byId(row, "cache");
    expect(rest).toEqual(was);
    expect(template.nodes.map((n) => n.id)).toEqual(row.nodes.map((n) => n.id));
    expect(template.edges.map((e) => e.id)).toEqual(row.edges.map((e) => e.id));
    expect(template.edges.find((e) => e.id === "api>cache")?.points).toBeUndefined();
  });

  it("runs a chain of new boxes out from the arrangement, one after another", () => {
    const chain = doc(
      [node("web", 0, 0), node("api", 300, 0), node("q", 0, 0), node("worker", 0, 0)],
      [edge("web", "api"), edge("api", "q"), edge("q", "worker")],
    );
    const { template, beside } = placeAdded(chain, ["worker", "q"]);
    expect(beside.sort()).toEqual(["q", "worker"]);
    const boxes = ["web", "api", "q", "worker"].map((id) => abs(template, id));
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(apart(boxes[i]!, boxes[j]!)).toBe(true);
    expect(abs(template, "worker").x).toBeGreaterThan(abs(template, "q").x);
  });

  it("stacks a box wired to nothing in place below what its frame holds", () => {
    const loose = doc([node("a", 0, 0), node("b", 300, 0), node("note", 0, 0)], [edge("a", "b")]);
    const { template, beside, stacked } = placeAdded(loose, ["note"]);
    expect(beside).toEqual([]);
    expect(stacked).toEqual(["note"]);
    expect(where(template, ["a", "b"])).toEqual(where(loose, ["a", "b"]));
    expect(byId(template, "note").y).toBeGreaterThanOrEqual(76);
  });

  it("places what a new group holds inside it first, then the group beside what it's wired to", () => {
    const grouped = doc(
      [
        node("web", 0, 0),
        { id: "g", label: "Workers", kind: "group", x: 0, y: 0, w: 320, h: 240 },
        node("w1", 0, 0, { parentId: "g" }),
        node("w2", 0, 0, { parentId: "g" }),
      ],
      [edge("web", "g"), edge("w1", "w2")],
    );
    const { template, beside } = placeAdded(grouped, ["g", "w1", "w2"]);
    expect(beside).toContain("g");
    expect(apart(abs(template, "w1"), abs(template, "w2"))).toBe(true);
    expect(apart(abs(template, "g"), abs(template, "web"))).toBe(true);
    expect(byId(template, "w1").parentId).toBe("g");
    expect(where(template, ["web"])).toEqual(where(grouped, ["web"]));
  });

  it("never moves a locked box, and leaves out ids that aren't there", () => {
    const locked = doc([node("a", 0, 0), node("b", 0, 0, { locked: true })], [edge("a", "b")]);
    const result = placeAdded(locked, ["b", "ghost"]);
    expect(result.template).toBe(locked);
    expect(result.beside).toEqual([]);
    expect(result.stacked).toEqual([]);
  });

  it("grows a zone the box was said to be in when its spot is past the zone's edge", () => {
    const zoned = doc(
      [node("a", 40, 40, { zoneId: "z" }), node("b", 40, 40, { zoneId: "z" })],
      [edge("a", "b")],
      { zones: [{ id: "z", label: "VPC", x: 0, y: 0, w: 260, h: 160 }] },
    );
    const { template } = placeAdded(zoned, ["b"]);
    const zone = template.zones!.find((z) => z.id === "z")!;
    const b = abs(template, "b");
    expect(byId(template, "b").zoneId).toBe("z");
    expect(b.x >= zone.x && b.y >= zone.y && b.x + b.w <= zone.x + zone.w && b.y + b.h <= zone.y + zone.h).toBe(true);
  });
});
