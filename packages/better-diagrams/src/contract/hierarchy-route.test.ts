/**
 * hierarchy-route.test.ts — the way round for a line of the hierarchy that
 * has to be drawn: through the gaps, clear of the boxes, with few turns.
 */
import { describe, expect, it } from "vitest";
import { routeRound, type RouteBox, type RoutePoint } from "./hierarchy-route";

const box = (x: number, y: number, w: number, h: number): RouteBox => ({ x, y, w, h });
const stretches = (points: RoutePoint[]) => points.slice(1).map((p, i): [RoutePoint, RoutePoint] => [points[i], p]);
const through = (points: RoutePoint[], wall: RouteBox): boolean =>
  stretches(points).some(
    ([a, b]) =>
      Math.max(a[0], b[0]) > wall.x && Math.min(a[0], b[0]) < wall.x + wall.w && Math.max(a[1], b[1]) > wall.y && Math.min(a[1], b[1]) < wall.y + wall.h,
  );

const from = box(0, 0, 200, 56);
const to = box(0, 200, 200, 56);

describe("routeRound", () => {
  it("runs straight when it can", () => {
    const route = routeRound({ from, to, walls: [] })!;
    expect(route.turns).toBe(0);
    expect(route.points).toEqual([[100, 56], [100, 200]]);
  });

  it("goes round what is in the way, level and upright only, with its ends on the two boxes", () => {
    const wall = box(-50, 100, 300, 56);
    const route = routeRound({ from, to, walls: [wall] })!;
    expect(route.turns).toBeGreaterThan(0);
    expect(route.turns).toBeLessThanOrEqual(4);
    expect(through(route.points, wall)).toBe(false);
    for (const [a, b] of stretches(route.points)) expect(a[0] === b[0] || a[1] === b[1]).toBe(true);
    const on = ([x, y]: RoutePoint, b: RouteBox) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
    expect(on(route.points[0], from)).toBe(true);
    expect(on(route.points[route.points.length - 1], to)).toBe(true);
  });

  it("runs beside a line already drawn, not on top of it", () => {
    const lane: Array<[RoutePoint, RoutePoint]> = [[[100, 56], [100, 200]]];
    const route = routeRound({ from, to, walls: [], drawn: lane })!;
    expect(route.turns).toBe(0);
    expect(Math.abs(route.points[0][0] - 100)).toBeGreaterThanOrEqual(7);
  });

  it("takes the wider of two ways of much the same length", () => {
    // A 10px gap in the middle, a 40px one at the right.
    const row = [box(0, 100, 95, 56), box(105, 100, 55, 56)];
    const route = routeRound({ from, to, walls: row })!;
    expect(route.points[0][0]).toBeGreaterThan(160);
  });

  it("uses a narrow gap when that is the only way, and none too narrow for a line", () => {
    const pen = (gap: number) => [box(-60, 90, 160, 80), box(100 + gap, 90, 160, 80), box(-60, -40, 40, 130), box(220 + gap, -40, 40, 130), box(-60, -60, 320 + gap, 20)];
    const route = routeRound({ from, to, walls: pen(10) })!;
    expect(route.points[0][0]).toBe(105);
    expect(routeRound({ from, to, walls: pen(4) })).toBeNull();
  });
});
