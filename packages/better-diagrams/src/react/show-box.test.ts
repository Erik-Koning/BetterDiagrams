import { describe, expect, it } from "vitest";
import { around, viewOf } from "./show-box";

const room = { width: 1400, height: 800 };
/** Where a box lands on the screen under a view. */
const seen = (b: { x: number; y: number; width: number; height: number }, v: { x: number; y: number; zoom: number }) => ({ left: b.x * v.zoom + v.x, right: (b.x + b.width) * v.zoom + v.x, top: b.y * v.zoom + v.y, bottom: (b.y + b.height) * v.zoom + v.y });

describe("viewOf", () => {
  it("shows two boxes far apart whole, clear of the panel and of the inspector", () => {
    const box = around([{ x: 0, y: 0, width: 170, height: 76 }, { x: 1300, y: 700, width: 170, height: 76 }]);
    const view = viewOf(box, room, 380, 1);
    const on = seen(box, view);
    expect(view.fits).toBe(true);
    expect(on.left).toBeGreaterThanOrEqual(380);
    expect(on.right).toBeLessThanOrEqual(1400);
    expect(on.top).toBeGreaterThanOrEqual(0);
    expect(on.bottom).toBeLessThanOrEqual(800 - 140 + 1);
  });

  it("reads one box at a size it can be read at, and never zooms out from closer", () => {
    const box = { x: 5000, y: 5000, width: 170, height: 76 };
    expect(viewOf(box, room, 0, 0.2).zoom).toBe(0.9);
    expect(viewOf(box, room, 0, 1.6).zoom).toBe(1.6);
  });

  it("says when all of it would be too small to read", () => {
    expect(viewOf({ x: 0, y: 0, width: 9000, height: 100 }, room, 0, 1).fits).toBe(false);
  });

  it("goes by the whole canvas where a panel leaves too little beside it", () => {
    const narrow = { width: 500, height: 700 };
    const box = { x: 0, y: 0, width: 100, height: 60 };
    expect(viewOf(box, narrow, 380, 1)).toEqual(viewOf(box, narrow, 0, 1));
  });
});
