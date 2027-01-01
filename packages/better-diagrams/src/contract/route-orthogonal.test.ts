/**
 * route-orthogonal.test.ts — right-angle connectors routed as right-angle
 * connectors: every run square, nothing through a box, an end its own place,
 * and nothing done to a line that isn't this router's.
 */
import { describe, expect, it } from "vitest";
import { ARRANGE_FIXTURES } from "./arrange.fixtures";
import { autoPlace } from "./arrange";
import { buildScene, lintLayout } from "./layout-lint";
import { routeOrthogonal } from "./route-orthogonal";
import { rerouteAfterMove, restyleLines, settleLines } from "./route-lines";
import { validateTemplate, type DiagramTemplate } from "./schema";

const box = (id: string, x: number, y: number, more: Record<string, unknown> = {}) => ({ id, label: id, kind: "service", x, y, w: 170, h: 76, ...more });
const line = (source: string, target: string, more: Record<string, unknown> = {}) => ({ id: `${source}-${target}`, source, target, label: "", style: "solid", color: "slate", ...more });
const doc = (nodes: unknown[], edges: unknown[], routing = "orthogonal"): DiagramTemplate =>
  validateTemplate({ version: 1, meta: { routing }, nodes, edges });
const orthogonal = (name: string) => {
  const t = ARRANGE_FIXTURES[name]!();
  return autoPlace({ ...t, meta: { ...t.meta, routing: "orthogonal" } }, { frames: "all" });
};

/** Every drawn run of every line, as [from, to]. */
function runs(t: DiagramTemplate) {
  const out: Array<{ id: string; a: { x: number; y: number }; b: { x: number; y: number } }> = [];
  for (const l of buildScene(t).lines) {
    // The geometry rounds its corners: sample finely and keep the straight stretches.
    const pts = [0, ...(l.edge.points ?? []).map((_, i) => i + 1)].length ? l.samples : [];
    for (let i = 0; i + 1 < pts.length; i += 1) out.push({ id: l.edge.id, a: pts[i]!, b: pts[i + 1]! });
  }
  return out;
}

describe("the orthogonal router", () => {
  it("draws every waypoint square to the one before", () => {
    for (const name of ["webApp", "dataModel", "nestedGroups", "flowchart", "largeSystem"]) {
      const placed = orthogonal(name);
      for (const e of placed.edges) {
        const pts = e.points ?? [];
        for (let i = 0; i + 1 < pts.length; i += 1) {
          const [a, b] = [pts[i]!, pts[i + 1]!];
          expect(Math.min(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])), `${name} ${e.id}`).toBeLessThan(0.5);
        }
      }
    }
  });

  it("sends no line through a box, on the documents the style is for", () => {
    for (const name of ["webApp", "dataModel", "nestedGroups", "flowchart", "zonesCloud", "largeSystem"]) {
      expect(lintLayout(orthogonal(name), { frames: "all" }).counts["line-through-box"] ?? 0, name).toBe(0);
    }
  });

  it("goes round a box in the way, in runs", () => {
    // b stands between a and c, level with both.
    const t = routeOrthogonal(doc([box("a", 0, 0), box("b", 300, 0), box("c", 600, 0)], [line("a", "c")]), null);
    const e = t.edges[0]!;
    expect(e.points!.length).toBeGreaterThanOrEqual(2);
    expect(lintLayout(t).counts["line-through-box"] ?? 0).toBe(0);
    expect(runs(t).length).toBeGreaterThan(0);
  });

  it("gives the ends that share a side a place each, in the order they head off in", () => {
    // Three boxes face the hub's right side from a column that starts level with it.
    const t = routeOrthogonal(
      doc([box("hub", 0, 100), box("a", 400, 0), box("b", 400, 100), box("c", 400, 200)], [line("hub", "a"), line("hub", "b"), line("hub", "c")]),
      null,
    );
    const places = t.edges.map((e) => `${e.start!.side}:${e.start!.t}`);
    expect(new Set(places).size).toBe(3);
    // The one straight across stays dead centre, with no corner in it.
    expect(t.edges.find((e) => e.id === "hub-b")!.points).toBeUndefined();
    const onRight = t.edges.filter((e) => e.start!.side === "right").sort((x, y) => x.start!.t! - y.start!.t!).map((e) => e.id);
    expect(onRight).toEqual(["hub-a", "hub-b", "hub-c"].filter((id) => onRight.includes(id)));
  });

  it("keeps two lines off one track", () => {
    // Both lines want the middle of the gap for their run down.
    const t = routeOrthogonal(
      doc([box("a", 0, 0), box("b", 0, 300), box("c", 500, 0), box("d", 500, 300)], [line("a", "d"), line("b", "c")]),
      null,
    );
    const vertical = (id: string) => {
      const pts = t.edges.find((e) => e.id === id)!.points!;
      return pts[0]![0];
    };
    expect(Math.abs(vertical("a-d") - vertical("b-c"))).toBeGreaterThanOrEqual(8);
  });

  it("brings keys into one row in as one trunk, on the side that faces them", () => {
    const table = (id: string, x: number, y: number, fields: unknown[]) => ({ ...box(id, x, y), kind: "table", w: 220, h: 120, fields });
    const t = routeOrthogonal(
      doc(
        [
          table("order", 500, 150, [{ id: "id", name: "id", key: "pk" }]),
          table("payment", 0, 0, [{ id: "order_id", name: "order_id", key: "fk" }]),
          table("shipment", 0, 300, [{ id: "order_id", name: "order_id", key: "fk" }]),
        ],
        [line("payment", "order", { startField: "order_id", endField: "id" }), line("shipment", "order", { startField: "order_id", endField: "id" })],
      ),
      null,
    );
    for (const e of t.edges) {
      expect(e.start).toMatchObject({ side: "right" });
      expect(e.end).toMatchObject({ side: "left" });
    }
  });

  it("leaves alone a line somebody routed, a line of another style, and a document that isn't orthogonal", () => {
    const nodes = [box("a", 0, 0), box("b", 300, 0), box("c", 600, 0)];
    const drawn = line("a", "c", { points: [[385, -80]], start: { side: "top" }, end: { side: "top" } });
    const byHand = doc(nodes, [drawn]);
    expect(routeOrthogonal(byHand, null).edges).toEqual(byHand.edges);
    const curvedLine = doc(nodes, [line("a", "c", { routing: "curved" })]);
    expect(routeOrthogonal(curvedLine, null)).toBe(curvedLine);
    const curved = doc(nodes, [line("a", "c")], "curved");
    expect(routeOrthogonal(curved, null)).toBe(curved);
  });

  it("keeps a side somebody pinned", () => {
    const t = routeOrthogonal(doc([box("a", 0, 0), box("b", 400, 300)], [line("a", "b", { start: { side: "bottom" } })]), null);
    expect(t.edges[0]!.start).toEqual({ side: "bottom" });
    expect(t.edges[0]!.end).toMatchObject({ auto: true });
  });

  it("is what settleLines does for an orthogonal document, and stays put when run again", () => {
    const placed = orthogonal("webApp");
    expect(placed.edges.some((e) => e.start?.auto && e.start.t !== undefined)).toBe(true);
    expect(settleLines(placed, { frames: "all" }).edges).toEqual(placed.edges);
  });

  it("is run when the style is switched to right-angle, and its corners are taken out when it is switched back", () => {
    const curved = autoPlace(ARRANGE_FIXTURES.webApp!(), { frames: "all" });
    const drawn = { ...curved.edges[0]!, points: [[10, 10]] as Array<[number, number]>, start: { side: "top" as const }, end: { side: "top" as const } };
    const withHand = { ...curved, edges: [drawn, ...curved.edges.slice(1)] };

    const squared = restyleLines(withHand, "orthogonal", { frames: "all" });
    expect(squared.meta?.routing).toBe("orthogonal");
    expect(squared.edges[0]).toEqual(drawn);
    expect(squared.edges.slice(1).every((e) => e.start?.auto && e.end?.auto)).toBe(true);
    expect(lintLayout(squared, { frames: "all" }).counts["line-through-box"] ?? 0).toBe(0);

    const back = restyleLines(squared, "curved", { frames: "all" });
    expect(back.meta?.routing).toBe("curved");
    expect(back.edges[0]).toEqual(drawn);
    // No line keeps the four-corner route of a connector to be drawn as a curve through.
    const corners = (t: DiagramTemplate) => t.edges.slice(1).reduce((n, e) => n + (e.points?.length ?? 0), 0);
    expect(corners(back)).toBeLessThan(corners(squared));
    // Curved to straight is the same routes drawn another way: nothing is re-routed.
    expect(restyleLines(back, "straight", { frames: "all" }).edges).toEqual(back.edges);
  });
});

describe("after a box is moved", () => {
  const arranged = () => {
    const t = ARRANGE_FIXTURES.webApp!();
    return autoPlace({ ...t, meta: { ...t.meta, routing: "orthogonal" } }, { frames: "all" });
  };
  const shift = (t: DiagramTemplate, id: string, dx: number, dy: number): DiagramTemplate => ({
    ...t,
    nodes: t.nodes.map((n) => (n.id === id ? { ...n, x: n.x + dx, y: n.y + dy } : n)),
  });
  /** Whether every connector's first and last corners are square to the ends they belong to. */
  const squareToEnds = (t: DiagramTemplate) => {
    const scene = buildScene(t);
    return scene.lines.every((l) => {
      const pts = l.edge.points;
      if (!pts?.length || !l.edge.start?.auto) return true;
      const end = (box: { x: number; y: number; w: number; h: number }, a: { side: string; t?: number }) =>
        a.side === "left" || a.side === "right" ? { fixed: "y", at: box.y + box.h * (a.t ?? 0.5) } : { fixed: "x", at: box.x + box.w * (a.t ?? 0.5) };
      const s = end(l.source, l.edge.start!);
      const e = end(l.target, l.edge.end!);
      const first = pts[0]!;
      const last = pts[pts.length - 1]!;
      return Math.abs((s.fixed === "y" ? first[1] : first[0]) - s.at) < 1.5 && Math.abs((e.fixed === "y" ? last[1] : last[0]) - e.at) < 1.5;
    });
  };

  it("its right-angle connectors are routed again, to where it is now", () => {
    const before = arranged();
    const id = before.edges[0]!.source;
    const movedOnly = shift(before, id, 140, 90);
    // Left alone, the corners are where the box was.
    expect(squareToEnds(movedOnly)).toBe(false);
    const after = rerouteAfterMove(movedOnly, [id], { frames: "all" });
    expect(squareToEnds(after)).toBe(true);
    expect(lintLayout(after, { frames: "all" }).counts["line-through-box"] ?? 0).toBe(0);
    // The boxes are where the person put them.
    expect(after.nodes).toEqual(movedOnly.nodes);
  });

  it("leaves a hand-drawn route, a curved document and an unmoved canvas exactly as they were", () => {
    const before = arranged();
    const id = before.edges[0]!.source;
    const drawn = { ...before.edges[0]!, points: [[5, 5]] as Array<[number, number]>, start: { side: "top" as const }, end: { side: "top" as const } };
    const withHand = shift({ ...before, edges: [drawn, ...before.edges.slice(1)] }, id, 60, 0);
    expect(rerouteAfterMove(withHand, [id], { frames: "all" }).edges[0]).toEqual(drawn);

    const curved = autoPlace(ARRANGE_FIXTURES.webApp!(), { frames: "all" });
    const curvedMoved = shift(curved, id, 60, 0);
    expect(rerouteAfterMove(curvedMoved, [id], { frames: "all" })).toBe(curvedMoved);

    // A box no routed connector touches: nothing to do.
    const lonely = { ...before, nodes: [...before.nodes, { ...before.nodes[0]!, id: "lonely", label: "Lonely", x: 4000, y: 4000 }] };
    expect(rerouteAfterMove(lonely, ["lonely"], { frames: "all" })).toBe(lonely);
  });

  it("carries the connectors of what is inside a moved group", () => {
    const t = ARRANGE_FIXTURES.nestedGroups!();
    const before = autoPlace({ ...t, meta: { ...t.meta, routing: "orthogonal" } }, { frames: "all" });
    const group = before.nodes.find((n) => before.nodes.some((c) => c.parentId === n.id) && !n.parentId)!;
    const after = rerouteAfterMove(shift(before, group.id, 200, 120), [group.id], { frames: "all" });
    expect(squareToEnds(after)).toBe(true);
  });
});

describe("boxes that stand near each other", () => {
  const near = (gap: number, dx: number) =>
    validateTemplate({
      version: 1,
      meta: { routing: "orthogonal" },
      nodes: [
        { id: "a", label: "A", kind: "service", x: dx, y: 0, w: 200, h: 80 },
        { id: "b", label: "B", kind: "service", x: 0, y: 80 + gap, w: 200, h: 80 },
      ],
      edges: [{ id: "e", source: "a", target: "b" }],
    });

  it("are joined across the gap between them, turning in the middle of it", () => {
    for (const gap of [26, 32, 40]) {
      const [e] = settleLines(near(gap, 90)).edges;
      expect(e!.start?.side, `gap ${gap}`).toBe("bottom");
      expect(e!.end?.side, `gap ${gap}`).toBe("top");
      for (const [, y] of e!.points ?? []) expect(Math.abs(y - 80 - gap / 2)).toBeLessThanOrEqual(2);
    }
  });

  it("never through the box the line goes to and back into it from behind", () => {
    for (const gap of [14, 20, 26, 32, 40, 60]) {
      for (const dx of [40, 90, 150]) {
        const [e] = settleLines(near(gap, dx)).edges;
        // A corner past B's far side, with the line having started above B, went through or round it.
        for (const [x, y] of e!.points ?? []) expect(y > 80 + gap + 80 && x > 0 && x < 200, `gap ${gap}, ${dx} across: ${x},${y}`).toBe(false);
      }
    }
  });
});
