import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { arrangeBest } from "./arrange";
import { functionsOn } from "./function-model";
import { autoLayout } from "./layout";
import { addOutside, dropOnLevel, levelSidesOf } from "./level-edit";
import { rerouteAfterMove, restyleLines } from "./route-lines";
import { levelSides, scopedView } from "./scope";
import { validateTemplate, type DiagramEdge, type DiagramNode, type DiagramTemplate } from "./schema";

const shipped = () => validateTemplate(JSON.parse(readFileSync(new URL("../../../../templates/examples/methods/idef0-order-fulfilment.json", import.meta.url), "utf8")));
const f = (id: string, extra: object = {}) => ({ id, kind: "idef0-function", label: id, ...extra });
const b = (id: string) => ({ id, kind: "idef0-boundary", label: id });
const line = (source: string, target: string, role: string) => ({ id: `${source}-${target}`, source, target, label: "", relation: `idef0-${role}` });
const chain = () =>
  validateTemplate({
    version: 1,
    nodes: [f("a"), f("b"), f("c"), b("in"), b("rule"), b("who"), b("out")],
    edges: [line("in", "a", "input"), line("rule", "a", "control"), line("rule", "c", "control"), line("who", "b", "mechanism"), line("a", "b", "input"), line("b", "c", "control"), line("c", "a", "control"), line("c", "b", "input"), line("c", "out", "output")],
  });

const box = (n: DiagramNode) => ({ x: n.x, y: n.y, r: n.x + n.w, b: n.y + n.h });
const at = (n: DiagramNode, a: DiagramEdge["start"]): [number, number] => {
  const t = a!.t ?? 0.5;
  return a!.side === "left" ? [n.x, n.y + n.h * t] : a!.side === "right" ? [n.x + n.w, n.y + n.h * t] : a!.side === "top" ? [n.x + n.w * t, n.y] : [n.x + n.w * t, n.y + n.h];
};
const pathOf = (t: DiagramTemplate, e: DiagramEdge) => {
  const by = new Map(t.nodes.map((n) => [n.id, n]));
  return [at(by.get(e.source)!, e.start), ...(e.points ?? []), at(by.get(e.target)!, e.end)];
};

/** Every arrow square, on the side its role says, and through no function. */
function followsTheRules(t: DiagramTemplate) {
  const functions = t.nodes.filter((n) => n.kind === "idef0-function");
  const SIDE: Record<string, string> = { "idef0-input": "left", "idef0-control": "top", "idef0-mechanism": "bottom" };
  for (const e of t.edges) {
    if (!t.nodes.some((n) => n.id === e.source) || !t.nodes.some((n) => n.id === e.target)) continue;
    if (functions.some((n) => n.id === e.target)) expect(e.end?.side, e.id).toBe(SIDE[e.relation!]);
    if (functions.some((n) => n.id === e.source)) expect(e.start?.side, e.id).toBe("right");
    const path = pathOf(t, e);
    for (let i = 1; i < path.length; i += 1) {
      const [p, q] = [path[i - 1]!, path[i]!];
      expect(Math.min(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])), `${e.id} is square`).toBeLessThanOrEqual(1);
      for (const n of functions) {
        const r = box(n);
        const through = Math.max(p[0], q[0]) > r.x + 1 && Math.min(p[0], q[0]) < r.r - 1 && Math.max(p[1], q[1]) > r.y + 1 && Math.min(p[1], q[1]) < r.b - 1;
        expect(through, `${e.id} through ${n.id}`).toBe(false);
      }
    }
  }
}

describe("an IDEF0 diagram, tidied", () => {
  it("stands its functions on the diagonal, in the order they are listed", () => {
    const t = autoLayout(chain());
    const [a, second, c] = ["a", "b", "c"].map((id) => box(t.nodes.find((n) => n.id === id)!));
    expect(second!.x).toBeGreaterThan(a!.r);
    expect(second!.y).toBeGreaterThan(a!.b);
    expect(c!.x).toBeGreaterThan(second!.r);
    expect(c!.y).toBeGreaterThan(second!.b);
  });

  it("brings each arrow in by the side that says what it is, square and past every box", () => followsTheRules(autoLayout(chain())));

  it("sends a control back over the top, and an input back underneath", () => {
    const t = autoLayout(chain());
    const ys = (id: string) => pathOf(t, t.edges.find((e) => e.id === id)!).map(([, y]) => y);
    const c = box(t.nodes.find((n) => n.id === "c")!);
    expect(Math.min(...ys("c-a"))).toBeLessThan(box(t.nodes.find((n) => n.id === "a")!).y);
    expect(Math.max(...ys("c-b"))).toBeGreaterThan(c.b);
  });

  it("comes out the same again, and the same from arrangeBest", () => {
    const once = autoLayout(chain());
    expect(autoLayout(once)).toEqual(once);
    const best = arrangeBest(once);
    expect(best.source).toBe("placed");
    expect(best.template.nodes).toEqual(once.nodes);
  });

  it("is an ordinary diagram when the document asks for a layout of its own, or isn't one", () => {
    const t = chain();
    const tree = autoLayout({ ...t, settings: { layout: { algorithm: "layered" } } });
    expect(tree.nodes).not.toEqual(autoLayout(t).nodes);
    expect(functionsOn(validateTemplate({ version: 1, nodes: [{ id: "s", kind: "service", label: "s" }], edges: [] }), null)).toBeUndefined();
  });

  it("keeps the sides when a box is moved, or the lines are drawn another way", () => {
    const t = { ...autoLayout(chain()), meta: { routing: "orthogonal" as const } };
    const moved = { ...t, nodes: t.nodes.map((n) => (n.id === "b" ? { ...n, x: n.x + 60, y: n.y + 24 } : n)) };
    for (const doc of [rerouteAfterMove(moved, ["b"]), restyleLines(t, "curved")]) {
      for (const e of doc.edges) if (e.relation === "idef0-control") expect(e.end?.side, e.id).toBe("top");
    }
  });
});

describe("inside a function", () => {
  it("stands each neighbour on the side of its arrow, level with where it comes in", () => {
    const t = shipped();
    expect(Object.fromEntries(levelSides(t, "fulfil"))).toMatchObject({ "ghost:order": "left", "ghost:terms": "top", "ghost:staff": "bottom", "ghost:parcel": "right" });
    const view = scopedView(t, "fulfil");
    followsTheRules(view);
    const frame = view.nodes.find((n) => n.id === "boundary:fulfil")!;
    const terms = view.nodes.find((n) => n.id === "ghost:terms")!;
    expect(terms.y + terms.h).toBeLessThan(frame.y);
    // Nothing to turn for: straight down into the function it governs.
    expect(view.edges.find((e) => e.source === "ghost:terms")!.points).toBeUndefined();
    expect(view.nodes.find((n) => n.id === "pick")).toMatchObject({ number: "A2" });
  });

  it("puts something with a second arrow by another side round the outside, through nothing", () => {
    const t = shipped();
    const more = validateTemplate({ ...t, edges: [...t.edges, { id: "x", source: "order", target: "fulfil", targetPart: "bill", label: "", relation: "idef0-control" }] });
    followsTheRules(scopedView(more, "fulfil"));
  });

  it("keeps each arrow on its side with something else in there too, or its box put by hand", () => {
    const t = shipped();
    const mixed = validateTemplate({ ...t, nodes: [...t.nodes, { id: "g", kind: "group", label: "Later", parentId: "fulfil", x: 548, y: 472, w: 320, h: 240 }] });
    const byHand = validateTemplate({ ...t, meta: { ...t.meta, views: { fulfil: { nodes: { "ghost:terms": { x: -400, y: -300, w: 16, h: 16 } } } } } });
    for (const doc of [mixed, byHand]) {
      const end = (source: string) => scopedView(doc, "fulfil").edges.find((e) => e.source === source)!.end?.side;
      expect(["ghost:terms", "ghost:safety", "ghost:order", "ghost:staff"].map(end)).toEqual(["top", "top", "left", "bottom"]);
    }
  });

  it("has a side above, where a new thing is a control; a box of another kind has none", () => {
    const t = shipped();
    expect(levelSidesOf(t, "fulfil")).toEqual(["left", "top", "right", "bottom"]);
    const added = addOutside(t, "fulfil", "top", { node: { label: "Budget", kind: "idef0-boundary" }, line: {} })!;
    expect(added.template.edges.find((e) => e.id === added.edgeId)).toMatchObject({ source: added.nodeId, target: "fulfil", relation: "idef0-control" });
    const who = addOutside(t, "fulfil", "bottom", { node: { label: "Clerk", kind: "idef0-boundary" }, line: {} })!;
    expect(who.template.edges.find((e) => e.id === who.edgeId)).toMatchObject({ target: "fulfil", relation: "idef0-mechanism" });
    const plain = validateTemplate({ version: 1, nodes: [{ id: "s", kind: "service", label: "s" }, { id: "in", kind: "service", label: "in", parentId: "s" }, { id: "n", kind: "service", label: "n" }], edges: [{ source: "n", target: "in" }] });
    expect(levelSidesOf(plain, "s")).toEqual(["left", "right", "bottom"]);
    // Dropped above an ordinary frame it stays on the side it was on, as it always has.
    const view = scopedView(plain, "s");
    const frame = view.nodes.find((n) => n.id === "boundary:s")!;
    const dropped = dropOnLevel(plain, "s", "ghost:n", { x: frame.x + 20, y: frame.y - 300, w: 100, h: 40 });
    expect(levelSides(dropped, "s").get("ghost:n")).toBe("left");
  });

  it("shows every view of a level with something above it, clear of the frame", () => {
    const t = shipped();
    for (const boundaryView of ["map", "focus", "summary"] as const) {
      const view = scopedView(t, "fulfil", { boundaryView });
      const frame = view.nodes.find((n) => n.id === "boundary:fulfil")!;
      const terms = view.nodes.find((n) => n.id === "ghost:terms")!;
      expect(terms.y + terms.h, boundaryView).toBeLessThanOrEqual(frame.y);
    }
  });
});
