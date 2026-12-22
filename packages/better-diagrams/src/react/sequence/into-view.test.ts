/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import { bringIntoView } from "./into-view";

const box = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;

/** A 1000 × 600 canvas at (100, 50), and something on it at the given client box. */
function pan(at: DOMRect, canvas = box(100, 50, 1000, 600)) {
  const wrapper = document.createElement("div");
  wrapper.className = "react-flow";
  const el = wrapper.appendChild(document.createElement("input"));
  wrapper.getBoundingClientRect = () => canvas;
  el.getBoundingClientRect = () => at;
  const setViewport = vi.fn(async () => true);
  bringIntoView(el, { getViewport: () => ({ x: 10, y: 20, zoom: 1.5 }), setViewport });
  return (setViewport.mock.calls[0] as unknown as [unknown] | undefined)?.[0];
}

describe("bringIntoView", () => {
  it("leaves the canvas alone for something already on it", () => {
    expect(pan(box(400, 200, 120, 20))).toBeUndefined();
  });

  it("pans as little as will do, and keeps the zoom", () => {
    // Off the right by 220 with its room; off the top by 74.
    expect(pan(box(1176, 0, 120, 20))).toEqual({ x: 10 - 220, y: 20 + 74, zoom: 1.5 });
  });

  it("clears the inspector along the bottom", () => {
    expect(pan(box(400, 600, 120, 20))).toEqual({ x: 10, y: 20 - 90, zoom: 1.5 });
  });

  it("centres what is wider than the canvas", () => {
    expect(pan(box(600, 200, 2000, 20))).toEqual({ x: 10 - 1000, y: 20, zoom: 1.5 });
  });

  it("does nothing where nothing is laid out", () => {
    expect(pan(box(0, 0, 0, 0))).toBeUndefined();
    expect(pan(box(1176, 0, 120, 20), box(0, 0, 0, 0))).toBeUndefined();
  });
});
