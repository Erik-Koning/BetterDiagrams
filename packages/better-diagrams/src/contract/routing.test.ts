/**
 * Edge path specs: pinned anchors and waypoints — validation, geometry, and
 * the staleness policy (what happens to a hand-drawn route when the things
 * around it move).
 */
import { describe, expect, it } from "vitest";
import {
  DIAGRAM_SYSTEM_PROMPT,
  fieldAnchors,
  fromReactFlow,
  lineEndSlots,
  toReactFlow,
  validateTemplate,
  withEndSlots,
  type DiagramTemplate,
} from "./schema";
import {
  anchorFromPoint,
  edgeGeometryFor,
  edgeHeadPath,
  endGlyphInset,
  floatingEdgeGeometry,
  floatingSides,
  LOOP_REACH,
  pinnedSides,
  strokePath,
  type Box,
  type EdgeGeometry,
} from "./geometry";
import { copyFragment, pasteFragment } from "./clipboard";
import { autoLayout } from "./layout";
import { scaleZoneMembers } from "./schema";

const doc = (edgeOver: Record<string, unknown> = {}, nodeOver: Record<string, unknown>[] = []): DiagramTemplate =>
  validateTemplate({
    version: 1,
    nodes: [
      { id: "a", label: "A", kind: "service", icon: "box", description: "", parentId: null, x: 0, y: 0, w: 100, h: 50, ...(nodeOver[0] ?? {}) },
      { id: "b", label: "B", kind: "service", icon: "box", description: "", parentId: null, x: 300, y: 0, w: 100, h: 50, ...(nodeOver[1] ?? {}) },
    ],
    edges: [{ id: "e1", source: "a", target: "b", label: "", style: "solid", color: "slate", ...edgeOver }],
  });

describe("edge path spec validation", () => {
  it("keeps a valid anchor and strips the centred t", () => {
    const t = doc({ start: { side: "left", t: 0.25 }, end: { side: "top", t: 0.5 } });
    expect(t.edges[0].start).toEqual({ side: "left", t: 0.25 });
    // t 0.5 is the default — never stored.
    expect(t.edges[0].end).toEqual({ side: "top" });
  });

  it("drops an anchor with an unknown side and clamps t into 0..1", () => {
    const t = doc({ start: { side: "middle" }, end: { side: "right", t: 4 } });
    expect(t.edges[0].start).toBeUndefined();
    expect(t.edges[0].end).toEqual({ side: "right", t: 1 });
  });

  it("rounds waypoints, drops junk pairs, and caps the list", () => {
    const t = doc({ points: [[10.4, 19.6], ["x", 2], [Infinity, 3], [5, 6]] });
    expect(t.edges[0].points).toEqual([
      [10, 20],
      [5, 6],
    ]);
    const many = doc({ points: Array.from({ length: 40 }, (_, i) => [i, i]) });
    expect(many.edges[0].points).toHaveLength(16);
  });

  it("stores nothing for an empty or absent spec", () => {
    const t = doc({ points: [], start: null });
    expect("points" in t.edges[0]).toBe(false);
    expect("start" in t.edges[0]).toBe(false);
  });

  it("is idempotent: validating twice is byte-identical", () => {
    const once = doc({ start: { side: "bottom", t: 0.2 }, points: [[150, 120]] });
    expect(JSON.stringify(validateTemplate(once))).toBe(JSON.stringify(once));
  });

  it("round-trips through React Flow untouched", () => {
    const t = doc({ start: { side: "bottom", t: 0.2 }, end: { side: "left" }, points: [[150, 120]] });
    const rf = toReactFlow(t);
    expect(rf.edges[0].data.start).toEqual({ side: "bottom", t: 0.2 });
    const back = fromReactFlow(rf.nodes, rf.edges, { meta: t.meta });
    expect(JSON.stringify(back)).toBe(JSON.stringify(t));
  });

  it("drops the spec from collapse-rerouted edges — it describes hidden boxes", () => {
    const t = validateTemplate({
      version: 1,
      nodes: [
        { id: "g", label: "G", kind: "group", icon: "none", description: "", parentId: null, collapsed: true, x: 0, y: 0, w: 400, h: 300 },
        { id: "inner", label: "I", kind: "service", icon: "box", description: "", parentId: "g", x: 30, y: 60, w: 170, h: 76 },
        { id: "out", label: "O", kind: "service", icon: "box", description: "", parentId: null, x: 600, y: 0, w: 170, h: 76 },
      ],
      edges: [
        { id: "e1", source: "inner", target: "out", label: "", style: "solid", color: "slate", start: { side: "right" }, points: [[500, 100]] },
      ],
    });
    const rf = toReactFlow(t);
    const rerouted = rf.edges.find((e) => e.id.startsWith("collapsed:"));
    expect(rerouted).toBeDefined();
    expect(rerouted!.data.start).toBeUndefined();
    expect(rerouted!.data.points).toBeUndefined();
  });
});

describe("spec geometry", () => {
  const source: Box = { x: 0, y: 0, width: 100, height: 50 };
  const target: Box = { x: 300, y: 0, width: 100, height: 50 };

  it("pins endpoints to the chosen side and fraction", () => {
    const geo = edgeGeometryFor("curved", source, target, 0.5, {
      start: { side: "bottom" },
      end: { side: "left", t: 0.25 },
    });
    expect(geo.at(0)).toEqual({ x: 50, y: 50 });
    expect(geo.tip).toEqual({ x: 300, y: 12.5 });
  });

  it("threads the curve through every waypoint", () => {
    const geo = edgeGeometryFor("curved", source, target, 0.5, { points: [[200, 200]] });
    let best = Infinity;
    for (let i = 0; i <= 100; i++) {
      const q = geo.at(i / 100);
      best = Math.min(best, Math.hypot(q.x - 200, q.y - 200));
    }
    expect(best).toBeLessThan(1);
  });

  it("keeps every orthogonal segment axis-aligned, elbows rounded, through free waypoints", () => {
    const geo = edgeGeometryFor("orthogonal", source, target, 0.5, { points: [[180, 170], [260, 90]] });
    // The path is straight strokes joined by small Q arcs at the elbows.
    // Every STRAIGHT stroke must stay axis-aligned; each arc's control point
    // is the sharp corner itself, so the route still turns exactly at the
    // waypoints it was given.
    expect(geo.path).toContain("Q"); // the elbows are rounded
    const tokens = geo.path.match(/[MLQ][^MLQ]+/g)!;
    let prev: number[] | null = null;
    const passes: number[][] = [];
    for (const token of tokens) {
      const nums = token.slice(1).trim().replace(/,/g, " ").split(/\s+/).map(Number);
      if (token[0] === "Q") {
        // The arc's control point IS the sharp corner it rounds.
        passes.push([nums[0], nums[1]]);
        prev = [nums[2], nums[3]];
        continue;
      }
      const pt = [nums[0], nums[1]];
      if (token[0] === "L" && prev) {
        const straight = pt[0] === prev[0] || pt[1] === prev[1];
        expect(straight, `stroke to ${pt} is diagonal`).toBe(true);
      }
      passes.push(pt);
      prev = pt;
    }
    // A waypoint is either a rounded corner (Q control) or sits mid-stroke.
    expect(passes).toContainEqual([180, 170]);
    expect(passes).toContainEqual([260, 90]);
  });

  it("chooses the exit side toward the first waypoint, not the far box", () => {
    // Target is to the RIGHT, but the route dives BELOW the source first.
    const geo = edgeGeometryFor("curved", source, target, 0.5, { points: [[50, 300]] });
    const origin = geo.at(0);
    expect(origin.y).toBe(50); // bottom side, not the right side (x=100).
  });

  it("is byte-identical to the floating router when the spec is empty", () => {
    const spec = edgeGeometryFor("curved", source, target, 0.5, {});
    const floating = floatingEdgeGeometry(source, target, 0.5);
    expect(spec.path).toBe(floating.path);
  });
});

describe("spline continuity through waypoints", () => {
  const source: Box = { x: 0, y: 0, width: 100, height: 50 };
  const target: Box = { x: 300, y: 0, width: 100, height: 50 };

  /** The path's cubic segments, with the running start point attached. */
  function parseCubics(path: string) {
    const chunks = path.split("C").map((s) => s.trim().replace(/,/g, "").split(/\s+/).map(Number));
    let a = { x: chunks[0][1], y: chunks[0][2] };
    return chunks.slice(1).map((c) => {
      const seg = { a, c1: { x: c[0], y: c[1] }, c2: { x: c[2], y: c[3] }, b: { x: c[4], y: c[5] } };
      a = seg.b;
      return seg;
    });
  }

  /** Assert the line leaves each dot at the same angle it entered. */
  function expectG1(path: string) {
    const segs = parseCubics(path);
    for (let i = 1; i < segs.length; i++) {
      const entry = { x: segs[i - 1].b.x - segs[i - 1].c2.x, y: segs[i - 1].b.y - segs[i - 1].c2.y };
      const exit = { x: segs[i].c1.x - segs[i].a.x, y: segs[i].c1.y - segs[i].a.y };
      const cross = entry.x * exit.y - entry.y * exit.x;
      const dot = entry.x * exit.x + entry.y * exit.y;
      const scale = Math.max(1, Math.hypot(entry.x, entry.y) * Math.hypot(exit.x, exit.y));
      // Parallel (zero cross product) and pointing the same way — one angle
      // through the dot, whatever the two sides' magnitudes.
      expect(Math.abs(cross) / scale, `kink at joint ${i} of ${path}`).toBeLessThan(1e-9);
      expect(dot, `reversal at joint ${i} of ${path}`).toBeGreaterThan(0);
    }
  }

  it("keeps one tangent angle through every dot — entry and exit agree", () => {
    expectG1(edgeGeometryFor("curved", source, target, 0.5, { points: [[130, 90], [260, 140]] }).path);
    // Wildly unequal chords — a dot just past the box next to a long reach.
    expectG1(edgeGeometryFor("curved", source, target, 0.5, { points: [[120, 60]] }).path);
    // Pinned anchors change the launch directions, not the continuity.
    expectG1(
      edgeGeometryFor("curved", source, target, 0.5, {
        start: { side: "bottom" },
        end: { side: "top", t: 0.2 },
        points: [[90, 160], [280, -40]],
      }).path,
    );
  });

  it("a dot dropped just past the box no longer wiggles the line backwards", () => {
    // Everything on this route travels rightward. The uniform Catmull-Rom
    // tangent (half the neighbour chord, on both sides) used to overshoot the
    // short first segment and drag the line back left before the dot — an
    // S-wiggle that read as the curve breaking at the handle.
    const geo = edgeGeometryFor("curved", source, target, 0.5, { points: [[120, 60]] });
    let prev = -Infinity;
    for (let i = 0; i <= 200; i++) {
      const { x } = geo.at(i / 200);
      expect(x, `backtrack at t=${i / 200}`).toBeGreaterThanOrEqual(prev - 0.5);
      prev = Math.max(prev, x);
    }
  });
});

describe("straight routing", () => {
  const source: Box = { x: 0, y: 0, width: 100, height: 50 };
  const target: Box = { x: 300, y: 0, width: 100, height: 50 };

  it("validates, stores, and round-trips routing: straight", () => {
    const t = doc({ routing: "straight" });
    expect(t.edges[0].routing).toBe("straight");
    expect(JSON.stringify(validateTemplate(t))).toBe(JSON.stringify(t));
  });

  it("draws one straight stroke between the facing sides with no spec", () => {
    const geo = edgeGeometryFor("straight", source, target, 0.5);
    expect(geo.path).toBe("M 100 25 L 300 25");
    expect(geo.tip).toEqual({ x: 300, y: 25 });
  });

  it("runs straight strokes through every waypoint", () => {
    const geo = edgeGeometryFor("straight", source, target, 0.5, { points: [[200, 200]] });
    // Both exits face the waypoint below, so the line leaves both bottoms.
    expect(geo.path).toBe("M 50 50 L 200 200 L 350 50");
  });

  it("honours pinned anchors", () => {
    const geo = edgeGeometryFor("straight", source, target, 0.5, {
      start: { side: "top", t: 0.25 },
      end: { side: "bottom" },
    });
    expect(geo.path).toBe("M 25 0 L 350 50");
  });

  it("is advertised to the model alongside the other routings", () => {
    expect(DIAGRAM_SYSTEM_PROMPT).toContain("curved|orthogonal|straight");
  });
});

describe("floating ends line up and face the gap", () => {
  const source: Box = { x: 0, y: 0, width: 170, height: 76 };

  it("runs straight between boxes that are offset but overlap", () => {
    const target: Box = { x: 260, y: 22, width: 170, height: 76 };
    // The overlap of the two sides, corners left out, is 34..64: its middle.
    expect(edgeGeometryFor("orthogonal", source, target, 0.5).path).toBe("M 170 49 L 260 49");
    expect(edgeGeometryFor("straight", source, target, 0.5).path).toBe("M 170 49 L 260 49");
    const curve = edgeGeometryFor("curved", source, target, 0.5);
    expect(curve.at(0).y).toBe(49);
    expect(curve.tip).toEqual({ x: 260, y: 49 });
  });

  it("runs straight into a taller box whose middle is elsewhere", () => {
    const target: Box = { x: 260, y: -10, width: 170, height: 200 };
    // The short box's whole side fits the tall one's: the short box's middle.
    expect(edgeGeometryFor("orthogonal", source, target, 0.5).path).toBe("M 170 38 L 260 38");
  });

  it("lines up vertically too", () => {
    const target: Box = { x: 30, y: 180, width: 170, height: 76 };
    expect(edgeGeometryFor("straight", source, target, 0.5).path).toBe("M 100 76 L 100 180");
  });

  it("is unchanged for boxes whose middles already match", () => {
    const target: Box = { x: 300, y: -12, width: 100, height: 100 };
    expect(edgeGeometryFor("straight", source, target, 0.5).path).toBe("M 170 38 L 300 38");
  });

  it("keeps the corners out of it: barely overlapping boxes still jog", () => {
    const target: Box = { x: 260, y: 70, width: 170, height: 76 };
    // 6px of shared side is all corner, so both ends keep their middles.
    expect(edgeGeometryFor("orthogonal", source, target, 0.5).path).toContain("M 170 38");
  });

  it("goes down between wide boxes stacked with a small sideways shift", () => {
    const wide: Box = { x: 0, y: 0, width: 300, height: 76 };
    const below: Box = { x: 250, y: 100, width: 300, height: 76 };
    // Centre to centre reads as across (dx 250, dy 100) and sent the line out
    // of the right face and back left into the other box. The gap is below.
    const geo = edgeGeometryFor("straight", wide, below, 0.5);
    expect(geo.path).toBe("M 275 76 L 275 100");
  });

  it("follows the wider gap when the boxes are apart on both axes", () => {
    const target: Box = { x: 200, y: 200, width: 170, height: 76 };
    const geo = edgeGeometryFor("straight", source, target, 0.5);
    expect(geo.at(0)).toEqual({ x: 85, y: 76 }); // out the bottom, not the right
  });

  it("lines an unpinned end up with a pinned one it faces", () => {
    const target: Box = { x: 260, y: 22, width: 170, height: 76 };
    const geo = edgeGeometryFor("orthogonal", source, target, 0.5, { start: { side: "right", t: 0.75 } });
    expect(geo.path).toBe("M 170 57 L 260 57");
    // Out of reach of the target's side: back to its middle.
    const high = edgeGeometryFor("orthogonal", source, target, 0.5, { start: { side: "right", t: 0.1 } });
    expect(high.tip).toEqual({ x: 260, y: 60 });
  });

  it("pins a drawn connection's dot only where it differs from the floating side", () => {
    const right: Box = { x: 260, y: 22, width: 170, height: 76 };
    // Out of the bottom dot toward a box on the right: the bottom is a choice.
    expect(pinnedSides(source, right, { start: "bottom", end: "left" })).toEqual({ start: { side: "bottom" } });
    // The dots the line would use anyway stay floating.
    expect(pinnedSides(source, right, { start: "right", end: "left" })).toEqual({});
    expect(pinnedSides(source, right, { start: "right", end: "top" })).toEqual({ end: { side: "top" } });
    // A body drop has no dot; anything that isn't a side is ignored.
    expect(pinnedSides(source, right, { start: null, end: undefined })).toEqual({});
    expect(pinnedSides(source, right, { start: "middle" })).toEqual({});
  });

  it("reports the sides a floating edge takes", () => {
    expect(floatingSides(source, { x: 260, y: 22, width: 170, height: 76 })).toEqual({ start: "right", end: "left" });
    expect(floatingSides(source, { x: -300, y: 0, width: 170, height: 76 })).toEqual({ start: "left", end: "right" });
    expect(floatingSides(source, { x: 0, y: 200, width: 170, height: 76 })).toEqual({ start: "bottom", end: "top" });
    expect(floatingSides(source, { x: 0, y: -200, width: 170, height: 76 })).toEqual({ start: "top", end: "bottom" });
  });
});

describe("self-loops", () => {
  const box: Box = { x: 100, y: 100, width: 120, height: 60 };

  it("routes a loop out the right face and back into the top", () => {
    const geo = edgeGeometryFor("curved", box, box, 0.5);
    // Round the top-right corner, the same reach along each side.
    const o = geo.at(0);
    expect(o).toEqual({ x: 220, y: 100 + LOOP_REACH });
    expect(geo.tip).toEqual({ x: 220 - LOOP_REACH, y: 100 });
    // It arrives travelling straight down into the top.
    expect(geo.angle).toBeCloseTo(Math.PI / 2, 5);
    // The loop genuinely leaves the box in between, and never enters it.
    let escaped = false;
    for (let i = 1; i < 100; i++) {
      const q = geo.at(i / 100);
      if (q.x > 225 || q.y < 95) escaped = true;
      expect(q.x > 220 - 0.01 || q.y < 100 + 0.01).toBe(true);
    }
    expect(escaped).toBe(true);
  });

  it("says where a loop's words go: outside it, above a top corner", () => {
    const geo = edgeGeometryFor("curved", box, box, 0.5);
    expect(geo.loop).toEqual({ side: "top", x: 220, y: 100 - LOOP_REACH });
    // A line between two boxes has no such thing.
    expect(edgeGeometryFor("curved", box, { ...box, x: 400 }, 0.5).loop).toBeUndefined();
  });

  it("squares the loop for right-angle connectors", () => {
    const geo = edgeGeometryFor("orthogonal", box, box, 0.5);
    expect(geo.at(0)).toEqual({ x: 220, y: 100 + LOOP_REACH });
    expect(geo.tip).toEqual({ x: 220 - LOOP_REACH, y: 100 });
    // Every sampled point is on one of the loop's four straight runs.
    const R = LOOP_REACH;
    for (let i = 0; i <= 50; i++) {
      const q = geo.at(i / 50);
      const onRun =
        Math.abs(q.y - (100 + R)) < 0.01 || Math.abs(q.x - (220 + R)) < 0.01 || Math.abs(q.y - (100 - R)) < 0.01 || Math.abs(q.x - (220 - R)) < 0.01;
      expect(onRun).toBe(true);
    }
  });

  it("draws a lobe when both ends are on one side", () => {
    const geo = edgeGeometryFor("curved", box, box, 0.5, { start: { side: "top" }, end: { side: "top" } });
    const o = geo.at(0);
    // Both ends on the top, toward its right end, left to right.
    expect(o.y).toBe(100);
    expect(geo.tip.y).toBe(100);
    expect(o.x).toBeLessThan(geo.tip.x);
    expect(o.x).toBeGreaterThan(160);
    // It stands off the side, and its words go above it.
    let top = Infinity;
    for (let i = 0; i <= 50; i++) top = Math.min(top, geo.at(i / 50).y);
    expect(top).toBeLessThan(100 - 15);
    expect(geo.loop?.side).toBe("top");
    expect(geo.loop?.y).toBeCloseTo(top, 0);
  });

  it("keeps a single pinned end company on its own side", () => {
    const geo = edgeGeometryFor("curved", box, box, 0.5, { start: { side: "bottom", t: 0.5 } });
    expect(geo.at(0)).toEqual({ x: 160, y: 160 });
    expect(geo.tip.y).toBe(160);
    expect(geo.loop?.side).toBe("bottom");
  });

  it("goes round the top between opposite sides", () => {
    const geo = edgeGeometryFor("curved", box, box, 0.5, { start: { side: "left" }, end: { side: "right" } });
    expect(geo.at(0)).toEqual({ x: 100, y: 130 });
    expect(geo.tip).toEqual({ x: 220, y: 130 });
    let top = Infinity;
    for (let i = 0; i <= 50; i++) top = Math.min(top, geo.at(i / 50).y);
    expect(top).toBeCloseTo(100 - LOOP_REACH, 5);
  });

  it("reaches the canvas — kept by validation AND by toReactFlow", () => {
    const t = doc({ target: "a" });
    expect(t.edges[0].target).toBe("a");
    const rf = toReactFlow(t);
    expect(rf.edges).toHaveLength(1);
    expect(rf.edges[0].source).toBe("a");
    expect(rf.edges[0].target).toBe("a");
  });

  it("collapse still swallows internal wiring — only REROUTED self-maps drop", () => {
    const t = validateTemplate({
      version: 1,
      nodes: [
        { id: "g", label: "G", kind: "group", icon: "none", description: "", parentId: null, collapsed: true, x: 0, y: 0, w: 400, h: 300 },
        { id: "in1", label: "1", kind: "service", icon: "box", description: "", parentId: "g", x: 20, y: 60, w: 170, h: 76 },
        { id: "in2", label: "2", kind: "service", icon: "box", description: "", parentId: "g", x: 20, y: 160, w: 170, h: 76 },
      ],
      edges: [
        { id: "internal", source: "in1", target: "in2", label: "", style: "solid", color: "slate" },
      ],
    });
    // The internal edge maps chip→chip: a view artifact, never a loop.
    expect(toReactFlow(t).edges).toHaveLength(0);
  });

  it("honours pinned anchors and waypoints on a loop", () => {
    const geo = edgeGeometryFor("curved", box, box, 0.5, {
      start: { side: "bottom" },
      end: { side: "left", t: 0.5 },
      points: [[60, 220]],
    });
    expect(geo.at(0)).toEqual({ x: 136, y: 160 });
    expect(geo.tip).toEqual({ x: 100, y: 130 });
    let best = Infinity;
    for (let i = 0; i <= 100; i++) {
      const q = geo.at(i / 100);
      best = Math.min(best, Math.hypot(q.x - 60, q.y - 220));
    }
    expect(best).toBeLessThan(1);
  });
});

describe("end glyphs (edgeHeadPath)", () => {
  it("draws the classic arrow backward from the attachment — nodes can't cover it", () => {
    const { d, filled } = edgeHeadPath("arrow", { x: 100, y: 50 }, 0);
    expect(filled).toBe(true);
    // Travelling +x into the box at (100,50): the whole glyph stays at x ≤ 100.
    expect(d).toBe("M 100 50 L 91 45.5 L 91 54.5 Z");
  });

  it("strokes the hollow glyphs", () => {
    for (const head of ["open", "diamond", "circle", "bar"] as const) {
      expect(edgeHeadPath(head, { x: 0, y: 0 }, 0).filled).toBe(false);
    }
  });

  it("validates, stores, and round-trips explicit heads — junk is dropped", () => {
    const t = doc({ startHead: "diamond", endHead: "wiggly" });
    expect(t.edges[0].startHead).toBe("diamond");
    expect("endHead" in t.edges[0]).toBe(false);
    const rf = toReactFlow(t);
    expect(rf.edges[0].data.startHead).toBe("diamond");
    const back = fromReactFlow(rf.nodes, rf.edges, { meta: t.meta });
    expect(JSON.stringify(back)).toBe(JSON.stringify(t));
  });
});

describe("where the stroke stops at an end glyph (strokePath)", () => {
  const source: Box = { x: 0, y: 0, width: 100, height: 50 };
  const target: Box = { x: 300, y: 0, width: 100, height: 50 };
  /** The first and last point a path names, and its commands in order. */
  const read = (d: string) => {
    const n = d.match(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/g)!.map(Number);
    return { first: { x: n[0], y: n[1] }, last: { x: n[n.length - 2], y: n[n.length - 1] }, commands: d.replace(/[^A-Z]/g, "") };
  };
  const apart = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  /** A line that is only its path, for the cases no router builds on request. */
  const lineOf = (path: string) => ({ path }) as EdgeGeometry;

  it("says how far short of the box each glyph's line stops", () => {
    // A filled arrow is 9 long and as wide as it is long. The line ends inside
    // it: past where the head is narrower than the widest line under a round
    // cap (3.4 wide: about 3.8 back), short of the base.
    expect(endGlyphInset("arrow")).toBeGreaterThan(4);
    expect(endGlyphInset("arrow")).toBeLessThan(9);
    expect(endGlyphInset("diamond-filled")).toBeGreaterThan(4);
    expect(endGlyphInset("diamond-filled")).toBeLessThan(12);
    // A hollow glyph is empty: the line ends at its back, under the outline's 1.8 stroke.
    expect(endGlyphInset("diamond")).toBe(12);
    expect(endGlyphInset("triangle")).toBeGreaterThanOrEqual(11);
    expect(endGlyphInset("triangle")).toBeLessThan(11.9);
    expect(endGlyphInset("circle")).toBeGreaterThanOrEqual(7);
    expect(endGlyphInset("circle")).toBeLessThan(7.9);
    // A chevron, a tee, a crow's foot and no glyph at all are drawn on a line that reaches the box.
    expect(endGlyphInset("open")).toBe(0);
    expect(endGlyphInset("bar")).toBe(0);
    expect(endGlyphInset(undefined)).toBe(0);
    expect(endGlyphInset("arrow", "one-many")).toBe(0);
  });

  it("is the line itself when neither end has a glyph to stop for", () => {
    for (const routing of ["curved", "orthogonal", "straight"] as const) {
      const geo = edgeGeometryFor(routing, source, { ...target, y: 140 }, 0.5);
      expect(strokePath(geo, 0, 0)).toBe(geo.path);
    }
  });

  it("stops a straight line that far short of each end, along the line", () => {
    const geo = edgeGeometryFor("straight", source, { ...target, y: 140 }, 0.5);
    const from = geo.at(0);
    const { first, last, commands } = read(strokePath(geo, 5, 7));
    expect(commands).toBe("ML");
    expect(apart(first, from)).toBeCloseTo(5, 2);
    expect(apart(last, geo.tip)).toBeCloseTo(7, 2);
    // Still on the line: no turn between the cut ends and the whole line's.
    const turn = (p: { x: number; y: number }) => (p.x - from.x) * (geo.tip.y - from.y) - (p.y - from.y) * (geo.tip.x - from.x);
    expect(Math.abs(turn(first))).toBeLessThan(0.5);
    expect(Math.abs(turn(last))).toBeLessThan(0.5);
  });

  it("stops a curve the same distance back along the curve, and stays on it", () => {
    const geo = floatingEdgeGeometry(source, { ...target, y: 140 }, 0.5);
    const d = strokePath(geo, 0, 7);
    const { first, last, commands } = read(d);
    expect(commands).toBe("MC");
    expect(first).toEqual(geo.at(0));
    // Seven along a gentle curve is seven as the crow flies, to a hair.
    expect(apart(last, geo.tip)).toBeGreaterThan(6.95);
    expect(apart(last, geo.tip)).toBeLessThanOrEqual(7.01);
    let nearest = Infinity;
    for (let i = 0; i <= 4000; i++) nearest = Math.min(nearest, apart(geo.at(i / 4000), last));
    expect(nearest).toBeLessThan(0.05);
  });

  it("is exact where the curve runs level: 300 less 7", () => {
    const geo = floatingEdgeGeometry(source, target, 0.5);
    expect(read(strokePath(geo, 0, 7)).last.x).toBeCloseTo(293, 2);
    expect(read(strokePath(geo, 12, 0)).first.x).toBeCloseTo(112, 2);
  });

  it("cuts back through an elbow when the last run is shorter than the glyph", () => {
    // Along, round a corner of radius 8, then only 2 more to the box.
    const d = strokePath(lineOf("M 0 0 L 92 0 Q 100 0 100 8 L 100 10"), 0, 7);
    const { last, commands } = read(d);
    expect(commands).toBe("MLQ");
    expect(last.x).toBeLessThan(100);
    expect(last.y).toBeLessThan(8);
    expect(last.y).toBeGreaterThan(0);
    // The corner as far as it is kept is the corner that was there.
    expect(d.startsWith("M 0 0 L 92 0 Q ")).toBe(true);
  });

  it("keeps the stroke of a loop back to its own box inside the arrowhead", () => {
    const box: Box = { x: 100, y: 100, width: 120, height: 60 };
    const geo = edgeGeometryFor("curved", box, box, 0.5);
    const { last } = read(strokePath(geo, 0, endGlyphInset("arrow")));
    // Measured on the head's own axes: how far back from the point, how far off its middle.
    const back = { x: -Math.cos(geo.angle), y: -Math.sin(geo.angle) };
    const along = (last.x - geo.tip.x) * back.x + (last.y - geo.tip.y) * back.y;
    const across = Math.abs((last.x - geo.tip.x) * back.y - (last.y - geo.tip.y) * back.x);
    // The head is half as wide each side as it is far back: the 2.2 line fits inside it there.
    expect(along).toBeGreaterThan(4);
    expect(across + 1.1).toBeLessThan(along / 2);
  });

  it("leaves nothing to stroke of a line shorter than its glyphs", () => {
    expect(strokePath(lineOf("M 0 0 L 8 0"), 0, 12)).toBe("M 0 0");
    expect(strokePath(lineOf("M 0 0 L 8 0"), 7, 7)).not.toMatch(/[LQC]/);
  });

  it("leaves alone a path it was not built to cut", () => {
    for (const path of ["M 0 0 A 5 5 0 1 0 10 0", "M 0 0 L 10 0 M 20 0 L 30 0", "M 0 0 H 10"]) {
      expect(strokePath(lineOf(path), 3, 3)).toBe(path);
    }
  });

  /** A path's length by fine chords: a measure that shares nothing with the one under test. */
  const lengthOf = (d: string) => {
    const takes: Record<string, number> = { M: 2, L: 2, Q: 4, C: 6 };
    let at = { x: 0, y: 0 };
    let command = "";
    let numbers: number[] = [];
    let total = 0;
    for (const token of d.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?|[A-Za-z]/g) ?? []) {
      if (/^[A-Za-z]$/.test(token)) {
        command = token;
        continue;
      }
      numbers.push(Number(token));
      if (numbers.length < takes[command]) continue;
      const points = [at];
      for (let i = 0; i < numbers.length; i += 2) points.push({ x: numbers[i], y: numbers[i + 1] });
      numbers = [];
      if (command !== "M") {
        const steps = points.length === 2 ? 1 : 3000;
        let prev = points[0];
        for (let k = 1; k <= steps; k++) {
          let level = points;
          while (level.length > 1) {
            const from = level;
            level = from.slice(0, -1).map((p, i) => ({ x: p.x + ((from[i + 1].x - p.x) * k) / steps, y: p.y + ((from[i + 1].y - p.y) * k) / steps }));
          }
          total += apart(level[0], prev);
          prev = level[0];
        }
      }
      at = points[points.length - 1];
    }
    return total;
  };
  const SIDES = ["top", "right", "bottom", "left"] as const;

  it("takes off what was asked, to a hundredth, on a line of any length and however it turns into its box", () => {
    // Measured by chords sampled along the whole line, a long curve stopped a
    // pixel and more off, and one that hooks round into the far side of its
    // box by several: clear of a hollow diamond, or out through an arrow.
    let cases = 0;
    for (const routing of ["curved", "orthogonal", "straight"] as const) {
      for (const far of [140, 1000, 16000]) {
        for (const target of [{ x: far, y: 0 }, { x: far, y: far / 2 }, { x: -far, y: -far / 3 }]) {
          const specs = [
            undefined,
            { points: [[far / 3, -200], [far / 2, 300]] as Array<[number, number]> },
            ...SIDES.flatMap((start) => SIDES.map((end) => ({ start: { side: start }, end: { side: end } }))),
          ];
          for (const spec of specs) {
            const geo = edgeGeometryFor(routing, source, { ...target, width: 100, height: 50 }, 0.5, spec);
            const whole = lengthOf(geo.path);
            for (const [start, end] of [[0, 7], [12, 7], [7.5, 11.5]]) {
              const taken = whole - lengthOf(strokePath(geo, start, end));
              expect(Math.abs(taken - start - end), `${routing} to ${target.x},${target.y} ${JSON.stringify(spec)}: ${geo.path}`).toBeLessThan(0.01);
              cases++;
            }
          }
        }
      }
    }
    expect(cases).toBeGreaterThan(1000);
  });

  it("can cut every line a router draws: no routing, pinned side, waypoint, shape or loop is stroked whole", () => {
    // A path it cannot read comes back uncut, point and all, and nothing else would say so.
    const targets: Box[] = [
      { x: 300, y: 0, width: 100, height: 50 },
      { x: 300, y: 180, width: 100, height: 50 },
      { x: 0, y: 200, width: 100, height: 50 },
      { x: -320, y: -210, width: 100, height: 50 },
      { x: 110, y: 0, width: 100, height: 50 },
      source,
    ];
    const specs = [
      {},
      { points: [[200, -80]] as Array<[number, number]> },
      { points: [[150, 100], [200, 150], [260, 90]] as Array<[number, number]> },
      ...SIDES.flatMap((start) => SIDES.map((end) => ({ start: { side: start }, end: { side: end } }))),
      ...SIDES.map((side) => ({ start: { side, t: 0.2 }, end: { side: "left" as const, t: 0.8 }, points: [[200, 100]] as Array<[number, number]> })),
    ];
    let lines = 0;
    for (const routing of ["curved", "orthogonal", "straight"] as const) {
      for (const target of targets) {
        for (const spec of specs) {
          for (const shape of [undefined, "diamond", "circle", "document", "parallelogram", "cylinder"] as const) {
            const geo = edgeGeometryFor(routing, source, target, 0.5, { ...spec, ...(shape ? { startShape: shape, endShape: shape } : {}) });
            const where = `${routing} ${JSON.stringify(spec)} ${shape ?? "card"}: ${geo.path}`;
            const d = strokePath(geo, 7, 7);
            expect(d, where).not.toMatch(/NaN|Infinity/);
            if (lengthOf(geo.path) < 16) continue;
            expect(d, where).not.toBe(geo.path);
            // Never further from the box than was asked: a chord is no longer than its curve.
            expect(apart(read(d).last, geo.tip), where).toBeLessThan(7.01);
            expect(apart(read(d).first, geo.at(0)), where).toBeLessThan(7.01);
            lines++;
          }
        }
      }
    }
    expect(lines).toBeGreaterThan(2000);
  });
});

describe("dangling arrows (point nodes)", () => {
  const raw = {
    version: 1,
    nodes: [
      { id: "a", label: "A", kind: "service", icon: "box", description: "", parentId: null, x: 0, y: 0, w: 100, h: 50 },
      { id: "p", label: "", kind: "point", icon: "none", description: "", parentId: null, x: 300, y: 100 },
    ],
    edges: [{ id: "e1", source: "a", target: "p", label: "", style: "solid", color: "slate" }],
  };

  it("validates a point node and its edge like any other", () => {
    const t = validateTemplate(raw);
    expect(t.nodes[1].kind).toBe("point");
    // The kind's own default size fills in: a 12px dot, not a service card.
    expect(t.nodes[1].w).toBe(12);
    expect(t.nodes[1].h).toBe(12);
    expect(t.edges).toHaveLength(1);
  });

  it("maps point nodes to their own React Flow type and round-trips", () => {
    const t = validateTemplate(raw);
    const rf = toReactFlow(t);
    expect(rf.nodes.find((n) => n.id === "p")?.type).toBe("point");
    const back = fromReactFlow(rf.nodes, rf.edges, { meta: t.meta });
    expect(JSON.stringify(back)).toBe(JSON.stringify(t));
  });
});

describe("anchorFromPoint", () => {
  const box: Box = { x: 100, y: 100, width: 200, height: 100 };

  it("picks the nearest side and the fraction along it", () => {
    expect(anchorFromPoint(box, { x: 150, y: 95 })).toEqual({ side: "top", t: 0.25 });
    expect(anchorFromPoint(box, { x: 90, y: 150 })).toEqual({ side: "left", t: 0.5 });
    expect(anchorFromPoint(box, { x: 310, y: 175 })).toEqual({ side: "right", t: 0.75 });
  });

  it("projects a far-away point back onto the perimeter", () => {
    expect(anchorFromPoint(box, { x: 200, y: 500 })).toEqual({ side: "bottom", t: 0.5 });
  });
});

describe("route staleness policy", () => {
  it("paste offsets waypoints with the nodes they run between", () => {
    const t = doc({ points: [[150, 120]] });
    const fragment = copyFragment(t, ["a", "b"]);
    const pasted = pasteFragment(t, fragment, { makeId: (p) => `${p}_copy` });
    const copy = pasted.template.edges.find((e) => e.id !== "e1");
    expect(copy?.points).toEqual([[178, 148]]);
  });

  it("tidy clears waypoints but keeps pinned anchors", () => {
    const t = doc({ start: { side: "bottom" }, points: [[150, 120]] });
    const tidied = autoLayout(t);
    expect(tidied.edges[0].points).toBeUndefined();
    expect(tidied.edges[0].start).toEqual({ side: "bottom" });
  });

  it("zone scaling carries a route whose endpoints both scaled", () => {
    const t = validateTemplate({
      version: 1,
      zones: [{ id: "z1", label: "Z", provider: "aws", providers: ["aws"], x: 0, y: 0, w: 400, h: 300 }],
      nodes: [
        { id: "a", label: "A", kind: "service", icon: "box", description: "", parentId: null, zoneId: "z1", x: 20, y: 60, w: 100, h: 50 },
        { id: "b", label: "B", kind: "service", icon: "box", description: "", parentId: null, zoneId: "z1", x: 250, y: 60, w: 100, h: 50 },
        { id: "c", label: "C", kind: "service", icon: "box", description: "", parentId: null, x: 600, y: 0, w: 100, h: 50 },
      ],
      edges: [
        { id: "e1", source: "a", target: "b", label: "", style: "solid", color: "slate", points: [[100, 100]] },
        { id: "e2", source: "a", target: "c", label: "", style: "solid", color: "slate", points: [[500, 40]] },
      ],
    });
    const scaled = scaleZoneMembers(t, "z1", { x: 0, y: 0, w: 400, h: 300 }, { x: 0, y: 0, w: 800, h: 600 });
    // Both ends inside: the route rides the transform.
    expect(scaled.edges[0].points).toEqual([[200, 200]]);
    // One end outside: half a transform would bend it unpredictably — untouched.
    expect(scaled.edges[1].points).toEqual([[500, 40]]);
  });
});

describe("lines that share a side enter it side by side (lineEndSlots)", () => {
  // Two boxes above a wide one: both lines come down into its top.
  const box = (id: string, x: number, y: number, w = 100, h = 50) => ({
    id, label: id, kind: "service", icon: "box", description: "", parentId: null, x, y, w, h,
  });
  const line = (id: string, source: string, target: string, over: Record<string, unknown> = {}) => ({
    id, source, target, label: "", style: "solid", color: "slate", ...over,
  });
  // Boxes at exactly the sizes given: what is measured is where lines land on them.
  const model = (nodes: unknown[], edges: unknown[]) =>
    validateTemplate({ version: 1, nodes, edges, settings: { nodeLabels: "truncate" } } as unknown as DiagramTemplate);
  const below = box("t", 150, 300, 200, 60);
  const nodeOf = (d: DiagramTemplate) => (id: string) => {
    const n = d.nodes.find((node) => node.id === id);
    return n && { fields: n.fields, description: n.description, box: { x: n.x, y: n.y, width: n.w, height: n.h } };
  };
  const boxOf = (d: DiagramTemplate, id: string): Box => {
    const n = d.nodes.find((node) => node.id === id)!;
    return { x: n.x, y: n.y, width: n.w, height: n.h };
  };
  /** Where each line's arrowhead lands, as the canvas and the exporters route it. */
  const tips = (d: DiagramTemplate) => {
    const slots = lineEndSlots(d.edges, nodeOf(d), d.settings?.notation);
    const anchorNode = (id: string) => {
      const n = d.nodes.find((node) => node.id === id)!;
      return { fields: n.fields, description: n.description, h: n.h, centerX: n.x + n.w / 2 };
    };
    return Object.fromEntries(
      d.edges.map((e) => {
        const geo = edgeGeometryFor(e.routing, boxOf(d, e.source), boxOf(d, e.target), 0.5, {
          ...withEndSlots(fieldAnchors(e, anchorNode(e.source), anchorNode(e.target)), slots.get(e.id)),
          points: e.points,
        });
        return [e.id, geo.tip];
      }),
    );
  };

  it("puts the arrowheads a pixel apart, centred on the side, in the order the lines come from", () => {
    const d = model([box("left", 0, 0), box("right", 400, 0), below], [line("l", "left", "t"), line("r", "right", "t")]);
    const at = tips(d);
    // Arrowheads are 9 wide: centre to centre 10 is a 1px gap. The top's middle is x 250.
    expect(at.l).toEqual({ x: 245, y: 300 });
    expect(at.r).toEqual({ x: 255, y: 300 });
  });

  it("keeps the bundle where it is while the boxes the lines come from are dragged", () => {
    const before = tips(model([box("left", 0, 0), box("right", 400, 0), below], [line("l", "left", "t"), line("r", "right", "t")]));
    const dragged = tips(model([box("left", 40, -60), box("right", 300, 30), below], [line("l", "left", "t"), line("r", "right", "t")]));
    expect(dragged).toEqual(before);
  });

  it("trades places when one source passes the other, so the lines never cross on the way in", () => {
    const at = tips(model([box("left", 0, 0), box("right", -100, 0), below], [line("l", "left", "t"), line("r", "right", "t")]));
    expect(at.r.x).toBeLessThan(at.l.x);
    expect(at.l.x - at.r.x).toBe(10);
  });

  it("spaces each end by its own glyph: a triangle, a crow's foot, a bare line", () => {
    const d = model(
      [box("a", 0, 0), box("b", 200, 0), box("c", 400, 0), below],
      [
        line("tri", "a", "t", { endHead: "triangle" }),
        line("arrow", "b", "t"),
        line("bare", "c", "t", { direction: "none" }),
      ],
    );
    const at = tips(d);
    expect(at.arrow.x - at.tri.x).toBeCloseTo((13.8 + 9) / 2 + 1);
    expect(at.bare.x - at.arrow.x).toBeCloseTo((9 + 1.8) / 2 + 1);
    const crow = tips(model([box("a", 0, 0), box("b", 200, 0), below], [
      line("x", "a", "t", { endLabel: "0..*" }),
      line("y", "b", "t", { endLabel: "1" }),
    ]));
    expect(crow.y.x - crow.x.x).toBeCloseTo(13.8 + 1);
  });

  it("squeezes a bundle wider than its side to fit it", () => {
    const narrow = box("t", 150, 300, 40, 60);
    const sources = Array.from({ length: 8 }, (_, i) => box(`s${i}`, i * 60 - 100, 0, 40, 40));
    const at = tips(model([...sources, narrow], sources.map((s) => line(`e${s.id}`, s.id, "t"))));
    const xs = Object.values(at).map((p) => p.x).sort((a, b) => a - b);
    // Clear of the rounded corners: never past the side's inset ends.
    expect(xs[0]).toBeGreaterThanOrEqual(150 + 10);
    expect(xs[xs.length - 1]).toBeLessThanOrEqual(190 - 10);
  });

  it("leaves a lone end floating, lined up with its box as it always was", () => {
    const d = model([box("a", 150, 0), below], [line("e", "a", "t")]);
    expect(lineEndSlots(d.edges, nodeOf(d)).size).toBe(0);
  });

  it("never moves an end the user placed, and keeps it out of the bundle", () => {
    const d = model(
      [box("left", 0, 0), box("mid", 200, 0), box("right", 400, 0), below],
      [
        line("l", "left", "t"),
        line("placed", "mid", "t", { end: { side: "top", t: 0.9 } }),
        line("r", "right", "t"),
      ],
    );
    const at = tips(d);
    expect(at.placed).toEqual({ x: 330, y: 300 });
    // The other two still bundle, as a pair.
    expect([at.l.x, at.r.x]).toEqual([245, 255]);
  });

  it("bundles the ends leaving a box too, lines in and out of one side alike", () => {
    // One box with two lines out of its bottom and one in: three ends, one bundle.
    const d = model(
      [box("hub", 200, 0, 200, 60), box("a", 0, 300), box("b", 500, 300), box("c", 250, -300)],
      [line("out1", "hub", "a"), line("out2", "hub", "b"), line("in", "c", "hub", { end: { side: "bottom" } })],
    );
    const slots = lineEndSlots(d.edges, nodeOf(d));
    expect(slots.get("out1")).toMatchObject({ startSide: "bottom" });
    expect(slots.get("out2")).toMatchObject({ startSide: "bottom" });
    expect(slots.get("in")).toMatchObject({ endSide: "bottom" });
  });

  it("meets a wide bottom clear of the name tags that hang from its left", () => {
    const d = model([box("wide", 300, 0, 500, 76), box("under", 60, 260)], [line("up", "under", "wide", { end: { side: "bottom" } }), line("own", "under", "wide")]);
    const plain = nodeOf(d);
    const at = (tags?: number) => {
      const slot = lineEndSlots([d.edges[1]], (id) => ({ ...plain(id)!, box: boxOf(d, id), ...(id === "wide" ? { tags } : {}) })).get("own")!;
      expect(slot.endSide).toBe("bottom");
      return slot.end!;
    };
    // Heading for the left corner, it stops just past the tags; without any, at the corner.
    expect(at() * 500).toBeLessThan(40);
    expect(at(60) * 500).toBeGreaterThan(60);
    expect(at(60) * 500).toBeLessThan(90);
    // Tags all the way along leave nowhere better: it goes where it was heading.
    expect(at(495)).toBeCloseTo(at(), 6);
  });
});

describe("lines that land on one row land side by side, whatever the table is called", () => {
  const table = (id: string, x: number, y: number, fields: unknown[]) => ({ id, label: id, kind: "table", x, y, fields });
  const slotsFor = (pk: string) => {
    const d = validateTemplate({
      version: 1,
      nodes: [
        table(pk, 600, 200, [{ id: "id", name: "id", type: "int", key: "pk" }, { id: "n", name: "name", type: "text" }]),
        ...[0, 1, 2].map((i) =>
          table(`c${i}`, 0, i * 220, [{ id: "id", name: "id", type: "int", key: "pk" }, { id: "fk", name: "owner_id", type: "int", key: "fk" }]),
        ),
      ],
      edges: [0, 1, 2].map((i) => ({ id: `e${i}`, source: `c${i}`, target: pk, startField: "fk", endField: "id" })),
    } as unknown as DiagramTemplate);
    const slots = lineEndSlots(d.edges, (id) => {
      const n = d.nodes.find((node) => node.id === id);
      return n && { fields: n.fields, description: n.description, box: { x: n.x, y: n.y, width: n.w, height: n.h } };
    });
    return ["e0", "e1", "e2"].map((id) => slots.get(id)?.end);
  };

  it("three foreign keys onto one primary key each get a place of their own", () => {
    const ends = slotsFor("users");
    expect(new Set(ends).size).toBe(3);
    expect(ends.every((t) => typeof t === "number")).toBe(true);
  });

  it("and the same when the table's id holds a character a key could be split on", () => {
    expect(slotsFor("us|ers")).toEqual(slotsFor("users"));
  });
});

describe("a line ends on the shape it meets", () => {
  const box = (x: number, y: number, width = 170, height = 100) => ({ x, y, width, height });

  it("a card is unchanged: no shape, no difference", () => {
    const plain = edgeGeometryFor(undefined, box(0, 0), box(400, 40));
    const card = edgeGeometryFor(undefined, box(0, 0), box(400, 40), 0.5, { startShape: "card", endShape: "card" });
    expect(card.path).toBe(plain.path);
  });

  it("a diamond is met at its point, wherever the other box is", () => {
    const below = edgeGeometryFor(undefined, box(40, 0), box(0, 300), 0.5, { endShape: "diamond" });
    expect(below.tip).toEqual({ x: 85, y: 300 });
    const pinned = edgeGeometryFor(undefined, box(40, 0), box(0, 300), 0.5, {
      end: { side: "top", t: 0.9 },
      endShape: "diamond",
    });
    expect(pinned.tip).toEqual({ x: 85, y: 300 });
  });

  it("a parallelogram is met on its slant, not on the box around it", () => {
    const fromLeft = edgeGeometryFor(undefined, box(0, 0), box(400, 0), 0.5, { endShape: "parallelogram" });
    expect(fromLeft.tip.x).toBeGreaterThan(400);
    expect(fromLeft.tip.x).toBeLessThan(420);
  });

  it("a pipe's rounded end and a cylinder's lid are followed", () => {
    const pipe = edgeGeometryFor(undefined, box(0, 0), box(400, 0), 0.5, {
      end: { side: "left", t: 0.1 },
      endShape: "pipe",
    });
    expect(pipe.tip.x).toBeGreaterThan(400);
    const lid = edgeGeometryFor(undefined, box(0, 0), box(0, 400), 0.5, {
      end: { side: "top", t: 0.05 },
      endShape: "cylinder",
    });
    expect(lid.tip.y).toBeGreaterThan(400);
  });
});

describe("a line that leaves on one axis and arrives on the other", () => {
  it("turns once, and never overshoots the far end's level", () => {
    const geo = edgeGeometryFor(undefined, { x: 0, y: 300, width: 170, height: 76 }, { x: 400, y: 0, width: 170, height: 76 }, 0.5, {
      start: { side: "top" },
      end: { side: "left" },
    });
    for (let t = 0; t <= 1; t += 0.02) expect(geo.at(t).y).toBeGreaterThanOrEqual(geo.tip.y - 0.5);
  });
});
