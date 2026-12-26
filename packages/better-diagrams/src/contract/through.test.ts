import { describe, expect, it } from "vitest";
import { edgeGeometryFor, type EdgeGeometry } from "./geometry";
import { autoPlace } from "./arrange";
import { buildScene, lintLayout } from "./layout-lint";
import { drawnFrames, lineEndSlots, validateTemplate, withEndSlots, type DiagramEdge, type DiagramTemplate } from "./schema";
import { restyleLines, settleLines } from "./route-lines";
import { framesRound, laneSlots, wayOut, type LaneEnd } from "./through";

const box = (id: string, x: number, y: number, over: { kind?: string; w?: number; h?: number; parentId?: string } = {}) => ({
  id, label: id, kind: "service", icon: "none", description: "", parentId: null, zoneId: null, x, y, w: 160, h: 60, ...over,
});
const line = (source: string, target: string, over: Partial<DiagramEdge> = {}): DiagramEdge => ({
  id: `${source}-${target}`, source, target, label: "", style: "solid", color: "slate", ...over,
});
const DOWN = { side: "bottom", through: true } as const;

/** A group with three boxes stacked in it, 300 deep, and three things under it. */
const STACK: DiagramTemplate = validateTemplate({
  version: 1,
  nodes: [
    box("g", 0, 0, { kind: "group", w: 200, h: 300 }),
    box("a", 20, 50, { parentId: "g" }),
    box("b", 20, 130, { parentId: "g" }),
    box("c", 20, 210, { parentId: "g" }),
    box("left", -300, 460), box("mid", 20, 460), box("far", 340, 460),
  ],
  edges: [line("a", "left", { start: DOWN }), line("b", "mid", { start: DOWN }), line("c", "far", { start: DOWN })],
});

/** Each line as it is drawn, by the way every renderer asks for it. */
function drawn(t: DiagramTemplate, routing: "curved" | "orthogonal" | "straight" = "curved"): Map<string, EdgeGeometry> {
  const byId = new Map(t.nodes.map((n) => [n.id, n]));
  const boxOf = (id: string) => {
    const n = byId.get(id)!;
    const p = n.parentId ? byId.get(n.parentId)! : { x: 0, y: 0 };
    return { x: n.x + p.x, y: n.y + p.y, width: n.w, height: n.h };
  };
  const slots = lineEndSlots(t.edges, (id) => ({ box: boxOf(id) }), undefined, drawnFrames(t.nodes, boxOf));
  return new Map(t.edges.map((e) => [e.id, edgeGeometryFor(routing, boxOf(e.source), boxOf(e.target), 0.5, { ...withEndSlots({ start: e.start, end: e.end }, slots.get(e.id)), points: e.points })]));
}
const samples = (geo: EdgeGeometry) => Array.from({ length: 201 }, (_, i) => geo.at(i / 200));
const cross = (a: EdgeGeometry, b: EdgeGeometry) => {
  const [p, q] = [samples(a), samples(b)];
  const side = (o: { x: number; y: number }, m: { x: number; y: number }, n: { x: number; y: number }) => (m.x - o.x) * (n.y - o.y) - (m.y - o.y) * (n.x - o.x);
  return p.slice(1).some((p2, i) => q.slice(1).some((q2, j) => side(p[i]!, p2, q[j]!) * side(p[i]!, p2, q2) < 0 && side(q[j]!, q2, p[i]!) * side(q[j]!, q2, p2) < 0));
};

describe("a line straight out of its group", () => {
  for (const routing of ["curved", "orthogonal", "straight"] as const) {
    it(`runs down behind what is under it and turns only past the border, ${routing}`, () => {
      const geo = drawn(STACK, routing).get("a-left")!;
      const start = geo.at(0);
      expect(start.y).toBe(110);
      for (const p of samples(geo)) if (p.y < 299.5) expect(p.x).toBeCloseTo(start.x, 6);
      expect(geo.out!.start).toMatchObject({ x: start.x, y: 300 });
      expect(geo.tip).toMatchObject({ x: -220, y: 460 });
      expect(geo.path.startsWith(`M ${start.x} 110 L ${start.x} 300`)).toBe(true);
    });
  }

  it("keeps a lane each, in the order of where they go, and none crosses another", () => {
    for (const routing of ["curved", "orthogonal"] as const) {
      const geos = drawn(STACK, routing);
      const at = (id: string) => geos.get(id)!.at(0).x;
      expect(at("a-left")).toBeLessThan(at("b-mid"));
      expect(at("b-mid")).toBeLessThan(at("c-far"));
      const all = [...geos.values()];
      for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) expect(cross(a, b)).toBe(false);
    }
  });

  it("goes the four ways, from either end", () => {
    const t = (side: "left" | "right" | "top" | "bottom", x: number, y: number) =>
      drawn(validateTemplate({ ...STACK, nodes: STACK.nodes.map((n) => (n.id === "mid" ? { ...n, x, y } : n)), edges: [line("mid", "b", { end: { side, through: true } })] })).get("mid-b")!;
    expect(t("left", -400, 100).out!.end).toMatchObject({ x: 0, y: 160 });
    expect(t("right", 400, 100).out!.end).toMatchObject({ x: 200, y: 160 });
    expect(t("top", 20, -300).out!.end).toMatchObject({ y: 0 });
    expect(t("bottom", 20, 500).out!.end).toMatchObject({ y: 300 });
    expect(t("left", -400, 100).tip).toMatchObject({ x: 20, y: 160 });
  });

  it("says nothing where there is no group to leave", () => {
    const same = validateTemplate({ ...STACK, edges: [line("a", "b", { start: DOWN }), line("mid", "far", { start: DOWN })] });
    for (const geo of drawn(same).values()) expect(geo.out).toBeUndefined();
  });

  it("keeps clear of the lines from one box of the stack to the next", () => {
    const t = validateTemplate({ ...STACK, edges: [line("a", "b"), line("b", "c"), line("a", "mid", { start: DOWN })] });
    const geos = drawn(t);
    expect(Math.abs(geos.get("a-mid")!.at(0).x - geos.get("a-b")!.at(0).x)).toBeGreaterThanOrEqual(12);
  });

  it("goes on through corners somebody drew past the border", () => {
    const geo = drawn(validateTemplate({ ...STACK, edges: [line("a", "left", { start: DOWN, points: [[-50, 380]] })] }), "orthogonal").get("a-left")!;
    expect(geo.at(0).x).toBe(100);
    expect(samples(geo).some((p) => Math.hypot(p.x + 50, p.y - 380) < 6)).toBe(true);
  });

  it("follows the border, storing nothing of the route", () => {
    const deeper = { ...STACK, nodes: STACK.nodes.map((n) => (n.id === "g" ? { ...n, h: 380 } : n)) };
    expect(drawn(deeper).get("a-left")!.out!.start!.y).toBe(380);
    expect(STACK.edges[0]!.start).toEqual(DOWN);
    expect(STACK.edges[0]!.points).toBeUndefined();
  });

  it("is what somebody asked for, so neither the checks nor the routers have anything to say", () => {
    expect(lintLayout(STACK).counts["line-through-box"] ?? 0).toBe(0);
    const straight = { ...STACK, edges: STACK.edges.map(({ start: _start, ...e }) => e) };
    expect(lintLayout(straight).counts["line-through-box"]).toBeGreaterThan(0);
    for (const next of [settleLines(STACK), restyleLines(STACK, "orthogonal"), autoPlace(STACK)]) {
      for (const e of next.edges) {
        expect(e.start).toEqual(DOWN);
        expect(e.points).toBeUndefined();
      }
    }
  });

  it("puts what stands at that end where it comes out, and no words under the boxes", () => {
    const t = validateTemplate({ ...STACK, edges: [line("a", "left", { start: DOWN, startBadge: { text: "OHS" }, label: "reads" })] });
    const [seen] = buildScene(t).lines;
    for (const r of seen!.badges!) expect(r.y).toBeGreaterThanOrEqual(300);
    expect(seen!.words!.y).toBeGreaterThan(300);
  });
});

describe("the parts", () => {
  it("reads and repairs the key", () => {
    const of = (start: unknown) => validateTemplate({ ...STACK, edges: [{ ...line("a", "left"), start }] }).edges[0]!.start;
    expect(of({ side: "bottom", through: true, t: 0.5 })).toEqual(DOWN);
    expect(of({ side: "bottom", through: "yes" })).toEqual({ side: "bottom" });
    expect(of({ side: "down", through: true })).toBeUndefined();
  });

  it("comes out of the outermost group the other end is not in", () => {
    const parents: Record<string, string> = { n: "inner", inner: "outer", outer: "whole", m: "whole" };
    const size: Record<string, number> = { inner: 100, outer: 200, whole: 900 };
    const framesOf = framesRound((id) => parents[id], (id) => ({ x: 0, y: 0, width: size[id]!, height: size[id]! }));
    expect(wayOut("bottom", "n", "m", framesOf)).toEqual({ frame: "outer", at: 200 });
    expect(wayOut("right", "n", "outer", framesOf)).toEqual({ frame: "inner", at: 100 });
    expect(wayOut("left", "m", "n", framesOf)).toBeUndefined();
  });

  it("stops at a loop of parents", () => {
    expect(framesRound((id) => (id === "a" ? "b" : "a"), () => ({ x: 0, y: 0, width: 1, height: 1 }))("a").map((f) => f.id)).toEqual(["b"]);
  });

  it("turns lines one after another before the nearest box, the furthest first", () => {
    const end = (id: string, far: number, run = 160): LaneEnd => ({ id, which: "start", frame: "g", side: "bottom", box: { x: 0, y: 0, width: 200, height: 60 }, room: { before: 0, after: 0, gap: 0 }, far, run });
    const slots = laneSlots([end("near", -100), end("far", -400, 320)]);
    expect(slots.get("far")!.bend! * 320).toBeLessThan(slots.get("near")!.bend! * 160);
    expect(slots.get("far")!.bend! * 320).toBeLessThan(160);
  });
});
