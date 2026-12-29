/** The exported page holds the whole drawing: a line that swings out past the outermost box, and its words. */
import { describe, expect, it } from "vitest";
import { validateTemplate } from "../contract/schema";
import { createRegistry } from "./create-registry";
import { renderTemplateToSvg } from "./exporters";

const box = (id: string, x: number, y: number) => ({ id, label: id, kind: "service", x, y, w: 170, h: 76 });
const page = (edges: object[]) => {
  const svg = renderTemplateToSvg(validateTemplate({ version: 1, nodes: [box("a", 0, 0), box("b", 0, 300)], edges }), createRegistry());
  const [, minX, minY, w, h] = svg.match(/viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/)!.map(Number) as number[];
  return { svg, minX: minX!, minY: minY!, w: w!, h: h! };
};

describe("the exported page", () => {
  it("is as wide as a line's detour, not only its boxes", () => {
    const plain = page([{ id: "e", source: "a", target: "b", label: "" }]);
    const detour = page([{ id: "e", source: "a", target: "b", label: "", points: [[700, 190]] }]);
    // The line goes out to x 700, some 530 past the boxes.
    expect(detour.w).toBeGreaterThan(plain.w + 500);
    expect(detour.h).toBe(plain.h);
  });

  it("holds words that stand out past the boxes, and is left alone by a line within them", () => {
    const plain = page([{ id: "e", source: "a", target: "b", label: "" }]);
    const said = page([{ id: "e", source: "a", target: "b", label: "a long thing to say about the way from one box to the other one" }]);
    expect(said.w).toBeGreaterThan(plain.w);
    expect(page([]).w).toBe(plain.w);
  });
});

describe("a wrapped box in the plain look", () => {
  const drawn = (more: object) => {
    const doc = validateTemplate({ version: 1, nodes: [{ ...box("n", 0, 0), wrap: true, icon: "bolt", ...more }], edges: [] });
    const svg = renderTemplateToSvg(doc, createRegistry(), {}, { mode: "marketing" });
    const texts = [...svg.matchAll(/<text x="([-\d.]+)" y="([-\d.]+)" font-size="([\d.]+)"[^>]*>([^<]*)</g)].map((m) => ({ y: +m[2]!, size: +m[3]!, text: m[4]! }));
    return { box: doc.nodes[0]!, texts, svg };
  };

  it("keeps its icon beside the name, above the words that run under both", () => {
    const { texts, svg } = drawn({ label: "Resizer", description: "Makes every upload small enough to send, and keeps the one it was given" });
    const name = texts.find((t) => t.text === "Resizer")!;
    const first = texts.find((t) => t.text.startsWith("Makes every"))!;
    // The chip is the one 28px square on the page.
    const chip = svg.match(/<path d="M ?([-\d.]+)[ ,]([-\d.]+)[^"]*"[^>]*stroke-width="1"/)!;
    expect(chip).toBeTruthy();
    expect(first.y - first.size).toBeGreaterThanOrEqual(+chip[2]! + 28 - 1);
    expect(name.y).toBeGreaterThan(+chip[2]!);
    expect(name.y).toBeLessThan(+chip[2]! + 28);
  });

  it("breaks a name too long for its width, and is tall enough for both halves", () => {
    const { box: made, texts } = drawn({ label: "AuthenticationSessionRefreshController", description: "Swaps tokens" });
    expect(texts.some((t) => t.text === "AuthenticationSessionRefreshController")).toBe(false);
    expect(texts.map((t) => t.text).join("")).toContain("AuthenticationSessionRefreshController");
    expect(Math.max(...texts.filter((t) => /Swaps/.test(t.text)).map((t) => t.y))).toBeLessThan(Math.min(...texts.map((t) => t.y)) + made.h);
  });
});
