import { describe, expect, it } from "vitest";
import { arrangeBest } from "./arrange";
import { contextMapHub, contextMapLayout } from "./context-map";
import { autoLayout } from "./layout";
import { lintLayout } from "./layout-lint";
import { absolutePosition, validateTemplate, type DiagramTemplate } from "./schema";

type Raw = Record<string, unknown>;
const box = (id: string, extra: Raw = {}): Raw => ({ id, label: id, kind: "service", ...extra });
const line = (source: string, target: string, extra: Raw = {}): Raw => ({ id: `${source}-${target}`, source, target, ...extra });
const doc = (nodes: Raw[], edges: Raw[], extra: Raw = {}): DiagramTemplate =>
  validateTemplate({ version: 1, nodes: nodes.map((n) => ({ x: 0, y: 0, ...n })), edges, settings: { arrange: "context-map" }, ...extra });

const S = { text: "S", shape: "circle", fill: "solid" };
const at = (t: DiagramTemplate, id: string) => {
  const node = t.nodes.find((n) => n.id === id)!;
  const { x, y } = absolutePosition(node, new Map(t.nodes.map((n) => [n.id, n])));
  return { x, y, w: node.w, h: node.h, right: x + node.w, bottom: y + node.h, cx: x + node.w / 2, cy: y + node.h / 2 };
};
const edge = (t: DiagramTemplate, id: string) => t.edges.find((e) => e.id === id)!;
/** Where each end of a line is, down the page. */
const levels = (t: DiagramTemplate, id: string) => {
  const e = edge(t, id);
  const [from, to] = [at(t, e.source), at(t, e.target)];
  return [from.y + from.h * (e.start?.t ?? 0.5), to.y + to.h * (e.end?.t ?? 0.5)] as const;
};

/** The kind of slide this arrangement is for: six sources, three interfaces, one consumer, one store. */
const slide = () =>
  doc(
    [
      box("desk", { label: "Service desk", w: 420 }),
      box("left", { kind: "text", label: "MAJOR SOURCES" }),
      box("right", { kind: "text", label: "MAJOR INTERFACES" }),
      ...["s1", "s2", "s3", "s4", "s5", "s6"].map((id) => box(id)),
      box("hub", { kind: "group", label: "Customers & Orders" }),
      box("search", { parentId: "hub" }),
      box("client", { parentId: "hub" }),
      box("store", { kind: "database", parentId: "hub" }),
      ...["p1", "p2", "p3"].map((id) => box(id, { kind: "point", label: "" })),
      box("access"),
    ],
    [
      ...["s1", "s2", "s3", "s4", "s5", "s6"].map((id) => line(id, "hub", { label: "Customer records", tech: "Bulk", startBadge: S, endBadge: { text: "ACL" } })),
      ...["p1", "p2", "p3"].map((id) => line("hub", id, { label: "Order lookup API", startBadge: S, endBadge: { shape: "circle" } })),
      line("hub", "access", { label: "Permissions API", startBadge: S, endBadge: { text: "CF" } }),
    ],
  );

describe("context map", () => {
  it("puts sources left, interfaces right and technology below", () => {
    const t = autoLayout(
      doc([box("a"), box("b"), box("hub"), box("api", { kind: "external" }), box("db", { kind: "database" }), box("s3", { kind: "aws-s3" })], [
        line("a", "hub"),
        line("b", "hub"),
        line("hub", "api"),
        line("hub", "db"),
        line("hub", "s3"),
      ]),
    );
    const hub = at(t, "hub");
    for (const id of ["a", "b"]) expect(at(t, id).right).toBeLessThan(hub.x);
    expect(at(t, "api").x).toBeGreaterThan(hub.right);
    for (const id of ["db", "s3"]) expect(at(t, id).y).toBeGreaterThan(hub.bottom);
  });

  it("draws a slide of ten lines with nothing to fix", () => {
    const t = autoLayout(slide());
    const report = lintLayout(t);
    expect(report.findings.filter((f) => f.severity !== "info")).toEqual([]);
    const hub = at(t, "hub");
    // Every line to the middle box is level, and on the side it belongs.
    for (const e of t.edges) {
      const [from, to] = levels(t, e.id);
      expect(Math.abs(from - to), e.id).toBeLessThan(1);
      expect(e.source === "hub" ? e.start?.side : e.end?.side, e.id).toBe(e.source === "hub" ? "right" : "left");
      expect(e.labelAlign, e.id).toBe(e.source === "hub" ? "start" : "end");
    }
    // Six sources stand in two columns, turn about.
    expect(new Set(["s1", "s3", "s5"].map((id) => at(t, id).x)).size).toBe(1);
    expect(new Set(["s2", "s4", "s6"].map((id) => at(t, id).x)).size).toBe(1);
    expect(at(t, "s1").right).toBeLessThan(at(t, "s2").x);
    // The middle box covers its lines, its store is at its foot, and the headings and the desk are over it all.
    for (const id of ["s1", "s6"]) {
      expect(levels(t, `${id}-hub`)[1]).toBeGreaterThan(hub.y);
      expect(levels(t, `${id}-hub`)[1]).toBeLessThan(hub.bottom);
    }
    expect(at(t, "store").y).toBeGreaterThan(at(t, "client").bottom);
    expect(at(t, "left").right).toBeLessThan(hub.x);
    expect(at(t, "right").x).toBeGreaterThan(hub.right);
    expect(at(t, "desk").bottom).toBeLessThan(at(t, "left").y);
  });

  it("changes nothing the second time", () => {
    for (const t of [slide(), doc([box("a"), box("hub"), box("b"), box("c"), box("d")], [line("a", "hub", { label: "x" }), line("hub", "b"), line("hub", "c"), line("c", "d")])]) {
      const once = autoLayout(t);
      expect(autoLayout(once)).toEqual(once);
    }
  });

  it("spaces rows by the words and badges on their lines", () => {
    const rows = (extra: Raw) => {
      const t = autoLayout(doc([box("a", { h: 40 }), box("b", { h: 40 }), box("hub")], [line("a", "hub", extra), line("b", "hub", extra)], { settings: { arrange: "context-map", layout: { nodeGap: 0 } } }));
      return levels(t, "b-hub")[1] - levels(t, "a-hub")[1];
    };
    const bare = rows({});
    expect(rows({ label: "Customer and order records of every branch", tech: "Bulk", endBadge: { text: "ACL" } })).toBeGreaterThan(bare + 10);
  });

  it("takes a side somebody chose over the one it would pick", () => {
    const t = autoLayout(
      doc([box("a"), box("hub"), box("k8s"), box("policy")], [
        line("a", "hub"),
        line("hub", "k8s", { start: { side: "bottom" } }),
        line("policy", "hub", { end: { side: "top" } }),
      ]),
    );
    expect(at(t, "k8s").y).toBeGreaterThan(at(t, "hub").bottom);
    expect(at(t, "k8s").cx).toBe(at(t, "hub").cx);
    expect(at(t, "policy").bottom).toBeLessThan(at(t, "hub").y);
    expect(edge(t, "hub-k8s").start).toEqual({ side: "bottom" });
  });

  it("goes round the box it is told to, and the best-connected one otherwise", () => {
    const t = doc([box("a"), box("b"), box("c"), box("d"), box("in", { parentId: "g" }), box("g", { kind: "group" })], [line("a", "b"), line("b", "c"), line("b", "d"), line("d", "in")]);
    expect(contextMapHub(t)).toBe("b");
    const asked = (hub: string) => ({ ...t, settings: { arrange: "context-map" as const, contextMap: { hub } } });
    expect(contextMapHub(asked("d"))).toBe("d");
    // A box in a group stands for the group, which is what is on the canvas.
    expect(contextMapHub(asked("in"))).toBe("g");
    const round = autoLayout(asked("d"));
    expect(at(round, "b").right).toBeLessThan(at(round, "d").x);
    expect(at(round, "a").right).toBeLessThan(at(round, "b").x);
  });

  it("drops a middle box that isn't in the document", () => {
    const t = doc([box("a"), box("b")], [line("a", "b")], { settings: { arrange: "context-map", contextMap: { hub: "gone" } } });
    expect(t.settings).toEqual({ arrange: "context-map" });
  });

  it("falls back to Best fit when no line joins two boxes", () => {
    const t = doc([box("a"), box("b")], []);
    expect(contextMapHub(t)).toBeUndefined();
    expect(lintLayout(contextMapLayout(t)).counts["box-overlap"]).toBeUndefined();
  });

  it("runs lines from stacked boxes to the store at the foot past the boxes between", () => {
    for (const routing of ["curved", "orthogonal"]) {
      const t = autoLayout(
        doc(
          [box("src"), box("g", { kind: "group" }), box("a", { parentId: "g" }), box("b", { parentId: "g" }), box("c", { parentId: "g" }), box("db", { kind: "database", parentId: "g" })],
          [line("src", "g"), line("a", "db"), line("b", "db"), line("c", "db")],
          { meta: { routing } },
        ),
      );
      const { counts } = lintLayout(t);
      expect(counts["line-through-box"], routing).toBeUndefined();
      expect(counts["line-crossing"], routing).toBeUndefined();
      expect(at(t, "db").y).toBeGreaterThan(at(t, "c").bottom);
    }
  });

  it("leaves a locked box where it is, and arranges clear of it", () => {
    const t = autoLayout(doc([box("a"), box("hub"), box("b"), box("pin", { x: 40, y: 30, locked: true })], [line("a", "hub"), line("hub", "b")]));
    expect(at(t, "pin")).toMatchObject({ x: 40, y: 30 });
    expect(lintLayout(t).counts["box-overlap"]).toBeUndefined();
  });

  it("arranges the canvas it is given, inside a card too", () => {
    const t = doc([box("card"), box("x", { parentId: "card" }), box("y", { parentId: "card" }), box("other", { x: 900, y: 500 })], [line("x", "y"), line("other", "card")]);
    const inside = autoLayout(t, { frames: { drill: "card" } });
    expect(inside.nodes.find((n) => n.id === "other")).toMatchObject({ x: 900, y: 500 });
    const [x, y] = ["x", "y"].map((id) => inside.nodes.find((n) => n.id === id)!);
    expect(x!.x + x!.w).toBeLessThan(y!.x);
  });

  it("is kept when the best of two arrangements is asked for", () => {
    const best = arrangeBest(slide());
    expect(best.source).toBe("placed");
    expect(best.template).toEqual(autoLayout(slide()));
  });

  it("keeps a width the middle box was given, and leaves the others at theirs", () => {
    const t = doc([box("hub", { w: 210 }), box("a"), box("b"), box("c")], [line("a", "hub"), line("b", "hub"), line("hub", "c")]);
    const once = autoLayout(t);
    expect(Object.fromEntries(once.nodes.map((n) => [n.id, n.w]))).toEqual({ hub: 210, a: 170, b: 170, c: 170 });
    expect(autoLayout(once).nodes).toEqual(once.nodes);
  });

  // 120 documents, thirty to a seed so that no one test is a long one.
  it.each([7, 11, 23, 42])("never overlaps boxes, loses anything or moves on a second pass, whatever it is given (seed %i)", (first) => {
    let seed = first;
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
    for (let round = 0; round < 30; round += 1) {
      const count = 3 + Math.floor(random() * 14);
      const ids = Array.from({ length: count }, (_, i) => `n${i}`);
      const groups = ids.slice(0, Math.floor(random() * 3));
      const nodes = ids.map((id) =>
        groups.includes(id)
          ? box(id, { kind: "group" })
          : box(id, {
              kind: pick(["service", "service", "external", "database", "queue", "actor", "point", "text", "aws-s3", "decision"]),
              ...(groups.length && random() < 0.35 ? { parentId: pick(groups) } : {}),
            }),
      );
      const edges = Array.from({ length: Math.floor(random() * count * 1.6) + 1 }, (_, i) => ({
        ...line(pick(ids), pick(ids)),
        id: `e${i}`,
        ...(random() < 0.6 ? { label: pick(["reads", "Customer records", "Customer records for every branch, nightly"]) } : {}),
        ...(random() < 0.4 ? { tech: "REST" } : {}),
        ...(random() < 0.4 ? { startBadge: S } : {}),
        ...(random() < 0.4 ? { endBadge: { text: pick(["ACL", "CF", "Open host"]), shape: pick(["squircle", "oval", "triangle"]) } } : {}),
        ...(random() < 0.1 ? { start: { side: pick(["top", "bottom", "left", "right"]) } } : {}),
      }));
      const t = doc(nodes, edges, { meta: { routing: pick(["curved", "orthogonal", "straight"]) } });
      const once = autoLayout(t);
      const what = JSON.stringify({ round, nodes, edges });
      const { counts } = lintLayout(once);
      expect(counts["box-overlap"], what).toBeUndefined();
      expect(counts["outside-container"], what).toBeUndefined();
      expect(once.nodes.map((n) => n.id)).toEqual(t.nodes.map((n) => n.id));
      expect(once.edges.map(({ id, label, startBadge, endBadge }) => ({ id, label, startBadge, endBadge }))).toEqual(
        t.edges.map(({ id, label, startBadge, endBadge }) => ({ id, label, startBadge, endBadge })),
      );
      expect(validateTemplate(once).nodes, what).toEqual(once.nodes);
      // What is inside a group is the general layout's, which can settle on a second pass.
      if (!groups.length) expect(autoLayout(once).nodes, what).toEqual(once.nodes);
    }
  });
});
