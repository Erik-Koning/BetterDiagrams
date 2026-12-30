/** Best fit on systems of groups: rows of frames, found by trying (tiers.ts), and lines that meet a wide side where they are heading. */
import { describe, expect, it } from "vitest";
import { autoLayout } from "./layout";
import { buildScene, lintLayout } from "./layout-lint";
import { settleLines } from "./route-lines";
import { validateTemplate, type DiagramTemplate } from "./schema";
import { tiersLayout } from "./tiers";

type Line = [string, string] | [string, string, object];
/** Groups by name with what is in them, boxes in none under "", and the lines between boxes. */
function system(groups: Record<string, string[]>, lines: Line[], extra: Record<string, object> = {}): DiagramTemplate {
  const nodes = Object.entries(groups).flatMap(([group, ids]) => [
    ...(group ? [{ id: group, label: group, kind: "group", ...extra[group] }] : []),
    ...ids.map((id) => ({ id, label: id, kind: "service", ...(group ? { parentId: group } : {}), ...extra[id] })),
  ]);
  return validateTemplate({ version: 1, nodes, edges: lines.map(([source, target, more], i) => ({ id: `e${i}`, source, target, ...more })) });
}

const shop = () =>
  system(
    {
      "": ["people", "bank"],
      edge: ["site", "api"],
      core: ["orders", "stock", "prices", "basket"],
      data: ["ordersDb", "stockDb", "cache"],
      office: ["billing", "mailer", "reports"],
    },
    [
      ["people", "site"], ["site", "api"], ["api", "orders"], ["api", "stock"], ["api", "prices"], ["api", "basket"],
      ["orders", "ordersDb"], ["stock", "stockDb"], ["basket", "cache"], ["orders", "billing"], ["orders", "mailer"], ["reports", "ordersDb"], ["billing", "bank"],
    ],
  );

const boxOf = (t: DiagramTemplate, id: string) => buildScene(t).boxes.find((b) => b.id === id)!;
const inside = (t: DiagramTemplate) => {
  for (const n of t.nodes) {
    if (!n.parentId) continue;
    const [box, frame] = [boxOf(t, n.id), boxOf(t, n.parentId)];
    expect(box.x >= frame.x && box.y >= frame.y && box.x + box.w <= frame.x + frame.w && box.y + box.h <= frame.y + frame.h, `${n.id} in ${n.parentId}`).toBe(true);
  }
};

describe("a system of groups", () => {
  it("is set out in rows with nothing overlapping, spilling out or run through", () => {
    const laid = autoLayout(shop());
    const { counts, score } = lintLayout(laid);
    for (const rule of ["box-overlap", "outside-container", "line-through-box", "intruder", "region-collision", "line-through-group"] as const) expect(counts[rule] ?? 0, rule).toBe(0);
    expect(score).toBeGreaterThan(85);
    inside(laid);
  });

  it("comes out the same every time, and stays put when it is arranged again", () => {
    const once = autoLayout(shop());
    expect(JSON.stringify(autoLayout(shop()))).toBe(JSON.stringify(once));
    expect(lintLayout(autoLayout(once)).cost).toBeLessThanOrEqual(lintLayout(once).cost * 1.1 + 1);
  });

  it("runs down the page: what starts it is above what it feeds", () => {
    const laid = tiersLayout(shop())!;
    expect(boxOf(laid, "api").y).toBeLessThan(boxOf(laid, "ordersDb").y);
    expect(boxOf(laid, "people").y).toBeLessThan(boxOf(laid, "core").y);
  });

  it("keeps a list of things nothing is joined to in the order it was written, in even columns", () => {
    const tasks = ["one", "two", "three", "four", "five", "six", "seven"];
    const laid = tiersLayout(system({ "": ["start"], list: tasks, next: ["a", "b"] }, [["start", "a"], ["a", "b"], ["start", "list"]]))!;
    const at = tasks.map((id) => laid.nodes.find((n) => n.id === id)!);
    const read = [...at].sort((a, b) => a.y - b.y || a.x - b.x).map((n) => n.id);
    expect(read).toEqual(tasks);
    expect(new Set(at.map((n) => n.x)).size).toBeLessThanOrEqual(Math.ceil(tasks.length / new Set(at.map((n) => n.y)).size));
  });

  it("isn't tried on a canvas without two groups, or with something locked on it", () => {
    expect(tiersLayout(system({ "": ["a", "b"], one: ["c", "d"] }, [["a", "b"], ["b", "c"]]))).toBeNull();
    const held = shop();
    held.nodes.find((n) => n.id === "orders")!.locked = true;
    expect(tiersLayout(held)).toBeNull();
  });

  it("gives way to a direction somebody asked for", () => {
    const asked = autoLayout({ ...shop(), settings: { layout: { direction: "right" } } } as DiagramTemplate);
    expect(boxOf(asked, "people").x).toBeLessThan(boxOf(asked, "api").x);
    expect(boxOf(asked, "api").x).toBeLessThan(boxOf(asked, "orders").x);
  });

  it("sets out what is inside a card too, when every canvas is asked for", () => {
    const t = system(
      { "": ["app", "other"] },
      [["g1a", "g2a"], ["g1b", "g2b"], ["g1a", "g1b"], ["other", "g1a"]],
    );
    const nodes = [...t.nodes, ...["g1", "g2"].flatMap((g) => [{ id: g, label: g, kind: "group", parentId: "app" }, { id: `${g}a`, label: `${g}a`, kind: "service", parentId: g }, { id: `${g}b`, label: `${g}b`, kind: "service", parentId: g }])];
    const doc = validateTemplate({ ...t, nodes, edges: [["g1a", "g2a"], ["g1b", "g2b"], ["g1a", "g1b"], ["other", "g1a"]].map(([source, target], i) => ({ id: `e${i}`, source, target })) });
    const laid = tiersLayout(doc, { frames: "all" })!;
    const scene = buildScene(laid, { frame: "app" });
    const [a, b] = ["g1", "g2"].map((id) => scene.boxes.find((box) => box.id === id)!) as [(typeof scene.boxes)[number], (typeof scene.boxes)[number]];
    expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
  });
});

describe("a side too wide to be one place", () => {
  const wide = (settings?: object) =>
    validateTemplate({
      version: 1,
      ...(settings ? { settings } : {}),
      nodes: [
        { id: "hub", label: "Hub", kind: "service", x: 0, y: 400, w: 1200, h: 200 },
        ...[0, 1, 2, 3, 4].map((i) => ({ id: `n${i}`, label: `N${i}`, kind: "service", x: i * 250, y: 0, w: 170, h: 76 })),
      ],
      edges: [3, 0, 4, 1, 2].map((i) => ({ id: `e${i}`, source: `n${i}`, target: "hub" })),
    });
  const endsOn = (t: DiagramTemplate) => Object.fromEntries(buildScene(t).lines.map((l) => [l.edge.id, l.samples[l.samples.length - 1]!.x]));

  it("is met where each line is heading, arranged or not", () => {
    for (const t of [wide(), settleLines(wide())]) {
      const ends = endsOn(t);
      for (const i of [0, 1, 2, 3, 4]) expect(ends[`e${i}`], `line ${i}`).toBeCloseTo(i * 250 + 85, 0);
      expect(lintLayout(t).counts["line-crossing"] ?? 0).toBe(0);
    }
  });

  it("holds the ends together when the document asks for bundled ends", () => {
    const ends = Object.values(endsOn(wide({ layout: { ends: "bundled" } })));
    expect(Math.max(...ends) - Math.min(...ends)).toBeLessThan(80);
    expect((Math.max(...ends) + Math.min(...ends)) / 2).toBeCloseTo(600, 0);
  });

  it("leaves an end somebody put on that side where they put it", () => {
    const t = wide();
    t.edges[0] = { ...t.edges[0]!, end: { side: "top", t: 0.05 } };
    expect(endsOn(settleLines(t)).e3).toBeCloseTo(60, 0);
  });

  it("is where a line to something inside a card meets the card, and nothing about that end is stored", () => {
    const t = wide();
    const doc = validateTemplate({ ...t, nodes: [...t.nodes, { id: "part", label: "Part", kind: "service", parentId: "hub", x: 20, y: 20, w: 170, h: 76 }], edges: t.edges.map((e) => ({ ...e, target: "part" })) });
    const settled = settleLines(doc);
    expect(settled.edges.every((e) => !e.start && !e.end && !e.points)).toBe(true);
    const lines = buildScene(settled).lines;
    expect(lines.every((l) => l.lifted && l.target.id === "hub")).toBe(true);
    for (const l of lines) expect(l.samples[l.samples.length - 1]!.x).toBeCloseTo(l.source.x + 85, 0);
  });
});

describe("a line through a group neither of its ends is in", () => {
  const through = (parent: string | undefined) =>
    validateTemplate({
      version: 1,
      nodes: [
        { id: "g", label: "G", kind: "group", x: 0, y: 200, w: 500, h: 300 },
        { id: "in", label: "In", kind: "service", parentId: "g", x: 20, y: 150, w: 170, h: 76 },
        { id: "a", label: "A", kind: "service", x: 300, y: 0, w: 170, h: 76 },
        parent ? { id: "b", label: "B", kind: "service", parentId: parent, x: 300, y: 180, w: 170, h: 76 } : { id: "b", label: "B", kind: "service", x: 300, y: 700, w: 170, h: 76 },
      ],
      edges: [{ id: "e", source: "a", target: "b" }],
    });

  it("is found, and one that ends in the group isn't", () => {
    const found = lintLayout(through(undefined)).findings.filter((f) => f.rule === "line-through-group");
    expect(found.map((f) => f.message)).toEqual(['The line from "A" to "B" runs through "G", which neither is in']);
    expect(lintLayout(through("g")).counts["line-through-group"] ?? 0).toBe(0);
  });
});
