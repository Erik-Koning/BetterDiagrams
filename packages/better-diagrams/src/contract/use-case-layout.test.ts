import { describe, expect, it } from "vitest";
import { arrangeBest } from "./arrange";
import { autoLayout } from "./layout";
import { lintLayout } from "./layout-lint";
import { validateTemplate, type DiagramNode, type DiagramTemplate } from "./schema";
import { hasUseCases, standsAsUseCases } from "./use-case-layout";

/** "guest -- book; book include sign": actors by name, use cases in a system. */
function doc(actors: string[], cases: string[], lines: string, more: object[] = []): DiagramTemplate {
  return validateTemplate({
    version: 1,
    nodes: [
      { id: "sys", kind: "group", label: "System" },
      ...actors.map((id) => ({ id, kind: id.startsWith("firm") ? "external" : "actor", label: id })),
      ...cases.map((id) => ({ id, kind: "uml-usecase", label: id, parentId: "sys" })),
      ...more,
    ],
    edges: lines.split(/\s*;\s*/).filter(Boolean).map((line, i) => {
      const [source, how, target] = line.split(" ");
      return { id: `e${i}`, source, target, ...(how === "--" ? { direction: "none" } : { relation: `uml-${how}` }) };
    }),
  });
}

function boxes(t: DiagramTemplate): (id: string) => { left: number; right: number; top: number; bottom: number; mid: number } {
  const byId = new Map(t.nodes.map((n) => [n.id, n]));
  return (id) => {
    let [x, y] = [0, 0];
    for (let n: DiagramNode | undefined = byId.get(id); n; n = n.parentId ? byId.get(n.parentId) : undefined) [x, y] = [x + n.x, y + n.y];
    const { w, h } = byId.get(id)!;
    return { left: x, right: x + w, top: y, bottom: y + h, mid: y + h / 2 };
  };
}

describe("a use case diagram", () => {
  const library = doc(["reader", "clerk", "firm"], ["search", "borrow", "return", "fine", "remind", "signin"], "reader -- search;reader -- borrow;clerk -- return;clerk -- borrow;fine extend return;borrow include signin;remind -- firm");

  it("has whoever starts something on the left, whoever is called on at the right, the system between", () => {
    const at = boxes(autoLayout(library));
    const sys = at("sys");
    for (const id of ["reader", "clerk"]) expect(at(id).right, id).toBeLessThan(sys.left);
    expect(at("firm").left).toBeGreaterThan(sys.right);
    // What is included, and what extends, to the right of what it belongs to.
    expect(at("signin").left).toBeGreaterThan(at("borrow").right);
    expect(at("fine").left).toBeGreaterThan(at("return").right);
    for (const id of ["search", "borrow", "return"]) expect(at(id).left).toBe(at("search").left);
    for (const id of ["search", "borrow", "return", "fine", "remind", "signin"]) {
      expect(at(id).left).toBeGreaterThan(sys.left);
      expect(at(id).bottom).toBeLessThan(sys.bottom);
    }
  });

  it("is ordered so that lines don't cross, whatever order it was written in", () => {
    const t = doc(["a", "b"], ["b1", "a1", "b2", "a2"], "a -- a1;a -- a2;b -- b1;b -- b2");
    const placed = autoLayout(t);
    const at = boxes(placed);
    expect(Math.max(at("a1").mid, at("a2").mid) < Math.min(at("b1").mid, at("b2").mid)).toBe(at("a").mid < at("b").mid);
    expect(lintLayout(placed).counts["line-crossing"] ?? 0).toBe(0);
  });

  it("stands the more general actor over the other", () => {
    const at = boxes(autoLayout(doc(["customer", "guest"], ["browse", "buy"], "guest -- browse;customer -- buy;customer generalization guest")));
    expect(at("guest").bottom).toBeLessThan(at("customer").top);
    expect(at("guest").left).toBe(at("customer").left);
  });

  it("sets many use cases as two columns, each in the other's gaps, with no line behind one", () => {
    const cases = Array.from({ length: 14 }, (_, i) => `u${i}`);
    const placed = autoLayout(doc(["a", "b", "c"], cases, cases.map((id, i) => `${"abc"[Math.floor(i / 5)]} -- ${id}`).join(";")));
    const at = boxes(placed);
    expect(new Set(cases.map((id) => at(id).left)).size).toBe(2);
    const tall = at("sys").bottom - at("sys").top;
    expect(tall).toBeLessThan(1000);
    expect(lintLayout(placed).counts["line-through-box"] ?? 0).toBe(0);
  });

  it("changes nothing the second time, and lets go of the ends it chose", () => {
    const once = autoLayout(library);
    expect(autoLayout(once)).toEqual(once);
    expect(once.edges.every((e) => !e.start || e.start.auto)).toBe(true);
  });

  it("leaves a line's ends where somebody put them", () => {
    const t = { ...library, edges: library.edges.map((e, i) => (i === 0 ? { ...e, start: { side: "top" as const } } : e)) };
    expect(autoLayout(t).edges[0]!.start).toEqual({ side: "top" });
  });

  it("keeps a drawing with its people beside it, and sets right one with them on top", () => {
    const placed = autoLayout(library);
    expect(standsAsUseCases(placed)).toBe(true);
    const over = { ...placed, nodes: placed.nodes.map((n) => (n.id === "reader" ? { ...n, x: 300, y: -200 } : n)) };
    expect(standsAsUseCases(over)).toBe(false);
    const best = arrangeBest(over);
    expect(best.source).toBe("placed");
    expect(boxes(best.template)("reader").right).toBeLessThan(boxes(best.template)("sys").left);
  });

  it("stands somebody dropped into the system at its left edge, in it", () => {
    const at = boxes(autoLayout({ ...library, nodes: library.nodes.map((n) => (n.id === "clerk" ? { ...n, parentId: "sys", x: 300, y: 10 } : n)) }));
    expect(at("clerk").left).toBeGreaterThan(at("sys").left);
    expect(at("clerk").right).toBeLessThan(at("borrow").left);
    expect(at("clerk").top).toBeGreaterThan(at("sys").top + 40);
    expect(at("clerk").bottom).toBeLessThan(at("sys").bottom);
    expect(at("reader").right).toBeLessThan(at("sys").left);
  });

  it("is only that when that is what is drawn", () => {
    expect(hasUseCases(library)).toBe(true);
    // A service in the system, or more boxes round it than use cases: some other drawing.
    expect(hasUseCases(doc(["a"], ["u", "v"], "a -- u", [{ id: "api", kind: "service", label: "API", parentId: "sys" }]))).toBe(false);
    expect(hasUseCases(doc(["a", "firm1", "firm2", "firm3"], ["u", "v"], "a -- u"))).toBe(false);
    // Asked for by name, another way of arranging is what it gets.
    const across = autoLayout({ ...library, settings: { layout: { algorithm: "layered", direction: "down" } } });
    expect(boxes(across)("reader").bottom).toBeLessThan(boxes(across)("search").top);
  });
});
