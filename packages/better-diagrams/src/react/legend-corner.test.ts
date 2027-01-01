import { describe, expect, it } from "vitest";
import { cornerRect, legendCorner, type ScreenRect } from "./legend-corner";

const pane = { w: 1000, h: 600 };
const legend = { w: 160, h: 120 };
const at = (corner: Parameters<typeof cornerRect>[0]): ScreenRect => cornerRect(corner, pane, legend);

describe("the legend's corner", () => {
  it("is the top right one, until a box is under it", () => {
    expect(legendCorner({ pane, legend, boxes: [] })).toEqual({ corner: "top-right", clear: true });
    expect(legendCorner({ pane, legend, boxes: [at("top-right")] })).toEqual({ corner: "top-left", clear: true });
    expect(legendCorner({ pane, legend, boxes: [at("top-right"), at("top-left")] })).toEqual({ corner: "bottom-right", clear: true });
  });

  it("stays the one it is in while that is free, so it doesn't wander", () => {
    expect(legendCorner({ pane, legend, boxes: [], current: "top-left" }).corner).toBe("top-left");
    expect(legendCorner({ pane, legend, boxes: [at("top-left")], current: "top-left" }).corner).toBe("top-right");
  });

  it("is the one with the least under it when none is free, and says so", () => {
    const sliver = { ...at("top-left"), w: 20 };
    expect(legendCorner({ pane, legend, boxes: [at("top-right"), sliver, at("bottom-right")] })).toEqual({ corner: "top-left", clear: false });
  });

  it("is never one that something else stands in", () => {
    expect(legendCorner({ pane, legend, boxes: [at("top-right")], taken: ["top-left"] }).corner).toBe("bottom-right");
    expect(legendCorner({ pane, legend, boxes: [], taken: ["top-right", "top-left", "bottom-right"] })).toEqual({ corner: "top-right", clear: false });
  });
});
