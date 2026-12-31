import { describe, expect, it } from "vitest";
import { drawnLineage, lineageCurve, lineageLegend, lineageTables } from "./lineage-lines";
import { validateTemplate } from "./schema";

const nums = (d: string) => (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);

describe("a line of lineage", () => {
  it("leaves by the side facing the other table and arrives at the side facing back", () => {
    const right = lineageCurve({ x: 0, y: 50, w: 200 }, { x: 400, y: 90, w: 200 });
    expect(nums(right.d).slice(0, 2)).toEqual([200, 50]);
    expect(right.tip).toEqual({ x: 400, y: 90 });
    expect(right.angle).toBe(0);
    const left = lineageCurve({ x: 400, y: 90, w: 200 }, { x: 0, y: 50, w: 200 });
    expect(nums(left.d).slice(0, 2)).toEqual([400, 90]);
    expect(left.tip).toEqual({ x: 200, y: 50 });
    expect(left.angle).toBeCloseTo(Math.PI);
  });

  it("goes round by the right between tables that stand one over the other", () => {
    const curve = lineageCurve({ x: 0, y: 50, w: 200 }, { x: 20, y: 400, w: 200 });
    const [x1, , c1, , c2, , x2] = nums(curve.d);
    expect([x1, x2]).toEqual([200, 220]);
    expect(Math.min(c1!, c2!)).toBeGreaterThan(220);
    expect(curve.maxX).toBeGreaterThan(220);
    expect(curve.maxX).toBeLessThan(c1!);
    expect(curve.angle).toBeCloseTo(Math.PI);
  });

  it("is stroked to inside its arrow, whichever way it runs in", () => {
    for (const [a, b] of [[0, 400], [400, 0], [0, 20]]) {
      const curve = lineageCurve({ x: a!, y: 0, w: 200 }, { x: b!, y: 100, w: 200 });
      expect(Math.abs(nums(curve.stroke).at(-2)! - curve.tip.x)).toBe(7);
    }
  });
});

describe("whether it is drawn", () => {
  const raw = (settings?: object) => ({
    version: 1,
    nodes: [{ id: "a", label: "a", kind: "table", fields: [{ id: "x", name: "x" }] }, { id: "b", label: "b", kind: "table", fields: [{ id: "y", name: "y" }] }],
    edges: [],
    lineage: [{ id: "l", from: { nodeId: "a", fieldId: "x" }, to: { nodeId: "b", fieldId: "y" } }],
    ...(settings ? { settings } : {}),
  });
  it("is asked for by the document, and what is not asked for isn't stored", () => {
    const on = validateTemplate(raw({ lineage: "show" }) as never);
    expect(on.settings).toEqual({ lineage: "show" });
    expect(drawnLineage(on)).toHaveLength(1);
    expect(drawnLineage(validateTemplate(raw() as never))).toEqual([]);
    for (const other of ["hide", "all", true]) expect(validateTemplate(raw({ lineage: other }) as never).settings).toBeUndefined();
  });

  it("has a legend row while there is some", () => {
    expect(lineageLegend(3)[0]).toMatchObject({ label: "Column lineage", count: 3 });
    expect(lineageLegend(0)).toEqual([]);
    expect(lineageTables(validateTemplate(raw() as never).lineage!)).toEqual(new Set(["a", "b"]));
  });
});
