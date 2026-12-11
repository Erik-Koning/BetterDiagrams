import { describe, expect, it } from "vitest";
import { insertOnLine } from "./insert-on-line";
import { validateTemplate, type DiagramNode, type DiagramTemplate } from "./schema";

const doc = (raw: Record<string, unknown>): DiagramTemplate => validateTemplate({ version: 1, ...raw });
const node = (t: DiagramTemplate, id: string): DiagramNode => t.nodes.find((n) => n.id === id)!;
const box = (t: DiagramTemplate, id: string) => {
  const n = node(t, id);
  return { x: n.x, y: n.y, w: n.w, h: n.h };
};

/** Two boxes a rank gap apart, and a second row under them. */
function tightRow(): DiagramTemplate {
  return doc({
    nodes: [
      { id: "a", label: "A", kind: "service", x: 0, y: 0, w: 170, h: 76 },
      { id: "b", label: "B", kind: "service", x: 266, y: 0, w: 170, h: 76 },
      { id: "c", label: "C", kind: "service", x: 266, y: 200, w: 170, h: 76 },
      { id: "d", label: "D", kind: "service", x: 0, y: 200, w: 170, h: 76 },
    ],
    edges: [
      { id: "ab", source: "a", target: "b", label: "orders", style: "dashed", color: "sky" },
      { id: "dc", source: "d", target: "c" },
    ],
  });
}

describe("insertOnLine", () => {
  it("sets the box in where there is room, and moves nothing", () => {
    const t = doc({
      nodes: [
        { id: "a", label: "A", kind: "service", x: 0, y: 0, w: 170, h: 76 },
        { id: "b", label: "B", kind: "service", x: 600, y: 0, w: 170, h: 76 },
      ],
      edges: [{ id: "ab", source: "a", target: "b" }],
    });
    const r = insertOnLine(t, "ab", { node: { id: "n", kind: "service", label: "New" }, at: { x: 380, y: 38 } })!;
    expect(r.moved).toEqual([]);
    // Near the pick, and set in the middle of the gap when that is close.
    expect(box(r.template, "n")).toEqual({ x: 300, y: 0, w: 170, h: 76 });
    expect(box(r.template, "b")).toEqual(box(t, "b"));
  });

  it("splits the line: the first half keeps its id, label and start; the second its end", () => {
    const t = doc({
      nodes: [
        { id: "a", label: "A", kind: "table", x: 0, y: 0 },
        { id: "b", label: "B", kind: "table", x: 700, y: 0 },
      ],
      edges: [
        {
          id: "ab",
          source: "a",
          target: "b",
          label: "owns",
          style: "dashed",
          color: "violet",
          relation: "reference",
          startLabel: "1",
          endLabel: "0..*",
          startHead: "diamond",
          endHead: "triangle",
          tech: "FK",
        },
      ],
    });
    const r = insertOnLine(t, "ab", { node: { id: "n", kind: "table", label: "Link" } })!;
    expect(r.edgeIds[0]).toBe("ab");
    const [first, second] = r.edgeIds.map((id) => r.template.edges.find((e) => e.id === id)!);
    expect(first).toMatchObject({ source: "a", target: "n", label: "owns", tech: "FK", startLabel: "1", startHead: "diamond" });
    expect(first!.endLabel).toBeUndefined();
    expect(first!.endHead).toBeUndefined();
    expect(second).toMatchObject({ source: "n", target: "b", label: "", endLabel: "0..*", endHead: "triangle" });
    expect(second!.startLabel).toBeUndefined();
    // The line's look and meaning go to both halves.
    for (const half of [first!, second!]) expect(half).toMatchObject({ style: "dashed", color: "violet", relation: "reference" });
    // In the line's place, so the drawing order holds.
    expect(r.template.edges.map((e) => e.id)).toEqual(["ab", r.edgeIds[1]]);
  });

  it("opens the row out when there is no room: what is past the spot moves along, columns and all", () => {
    const t = tightRow();
    const r = insertOnLine(t, "ab", { node: { id: "n", kind: "service", label: "New" }, at: { x: 218, y: 38 } })!;
    // The rank gap either side, as the two ends kept it.
    expect(box(r.template, "n")).toMatchObject({ x: 266, y: 0 });
    expect(node(r.template, "b").x).toBe(266 + 170 + 96);
    // C is in B's column, so it moves with it; D is before the spot and stays.
    expect(node(r.template, "c").x).toBe(node(r.template, "b").x);
    expect(box(r.template, "d")).toEqual(box(t, "d"));
    expect(r.moved.sort()).toEqual(["b", "c"]);
  });

  it("keeps the gap the ends had when it is tighter than the arrangement's", () => {
    const t = doc({
      nodes: [
        { id: "a", label: "A", kind: "service", x: 0, y: 0, w: 170, h: 76 },
        { id: "b", label: "B", kind: "service", x: 210, y: 0, w: 170, h: 76 },
      ],
      edges: [{ id: "ab", source: "a", target: "b" }],
    });
    const r = insertOnLine(t, "ab", { node: { id: "n", kind: "service", label: "New" } })!;
    expect(node(r.template, "n").x).toBe(170 + 40);
    expect(node(r.template, "b").x).toBe(170 + 40 + 170 + 40);
  });

  it("sets a junction dot into a tight line without moving anything", () => {
    const t = tightRow();
    const r = insertOnLine(t, "ab", { node: { id: "j", kind: "point", label: "", w: 12, h: 12 } })!;
    expect(r.moved).toEqual([]);
    // In the middle of the gap, on the line.
    expect(box(r.template, "j")).toEqual({ x: 170 + 48 - 6, y: 38 - 6, w: 12, h: 12 });
  });

  it("goes down between two stacked boxes", () => {
    const t = doc({
      nodes: [
        { id: "a", label: "A", kind: "service", x: 0, y: 0, w: 170, h: 76 },
        { id: "b", label: "B", kind: "service", x: 0, y: 172, w: 170, h: 76 },
      ],
      edges: [{ id: "ab", source: "a", target: "b" }],
    });
    const r = insertOnLine(t, "ab", { node: { id: "n", kind: "service", label: "New" } })!;
    expect(box(r.template, "n")).toMatchObject({ x: 0, y: 76 + 96 });
    expect(node(r.template, "b").y).toBe(76 + 96 + 76 + 96);
    expect(node(r.template, "b").x).toBe(0);
  });

  it("sits at the pick on a diagonal line through open space", () => {
    const t = doc({
      nodes: [
        { id: "a", label: "A", kind: "service", x: 0, y: 0, w: 170, h: 76 },
        { id: "b", label: "B", kind: "service", x: 500, y: 400, w: 170, h: 76 },
      ],
      edges: [{ id: "ab", source: "a", target: "b" }],
    });
    const r = insertOnLine(t, "ab", { node: { id: "n", kind: "service", label: "New" }, at: { x: 335, y: 238 } })!;
    expect(r.moved).toEqual([]);
    expect(box(r.template, "n")).toMatchObject({ x: 250, y: 200 });
  });

  it("goes inside the group both ends are in; the group grows and pushes what is beside it", () => {
    const t = doc({
      nodes: [
        { id: "g", label: "G", kind: "group", x: 0, y: 0, w: 600, h: 200 },
        { id: "a", label: "A", kind: "service", parentId: "g", x: 24, y: 60, w: 170, h: 76 },
        { id: "b", label: "B", kind: "service", parentId: "g", x: 290, y: 60, w: 170, h: 76 },
        { id: "s", label: "S", kind: "service", x: 700, y: 0, w: 170, h: 76 },
      ],
      edges: [{ id: "ab", source: "a", target: "b" }],
    });
    const r = insertOnLine(t, "ab", { node: { id: "n", kind: "service", label: "New" } })!;
    const g = node(r.template, "g");
    expect(node(r.template, "n")).toMatchObject({ parentId: "g", x: 290, y: 60 });
    expect(node(r.template, "b").x).toBe(290 + 170 + 96);
    // The group still holds B with its padding, and S keeps its distance from the group.
    expect(g.w).toBeGreaterThanOrEqual(node(r.template, "b").x + 170 + 24);
    expect(node(r.template, "s").x - (g.x + g.w)).toBe(700 - 600);
  });

  it("goes in the frame under the pointer, not just the one both ends share", () => {
    const t = doc({
      nodes: [
        { id: "g", label: "G", kind: "group", x: 0, y: 0, w: 500, h: 200 },
        { id: "a", label: "A", kind: "service", parentId: "g", x: 24, y: 60, w: 170, h: 76 },
        { id: "b", label: "B", kind: "service", x: 900, y: 60, w: 170, h: 76 },
      ],
      edges: [{ id: "ab", source: "a", target: "b" }],
    });
    const inGroup = insertOnLine(t, "ab", { node: { id: "n", kind: "service", label: "New" }, at: { x: 400, y: 98 } })!;
    expect(node(inGroup.template, "n").parentId).toBe("g");
    const outside = insertOnLine(t, "ab", { node: { id: "n", kind: "service", label: "New" }, at: { x: 700, y: 98 } })!;
    expect(node(outside.template, "n").parentId).toBeNull();
    expect(node(outside.template, "n").y).toBe(60);
  });

  it("opens every lane of a swimlane pool at once, so the lanes stay one length", () => {
    const t = doc({
      nodes: [
        { id: "l1", label: "Sales", kind: "lane", x: 0, y: 0, w: 900, h: 170 },
        { id: "l2", label: "Ops", kind: "lane", x: 0, y: 170, w: 900, h: 170 },
        { id: "a", label: "A", kind: "process", parentId: "l1", x: 60, y: 53, w: 170, h: 64 },
        { id: "b", label: "B", kind: "process", parentId: "l1", x: 326, y: 53, w: 170, h: 64 },
        { id: "c", label: "C", kind: "process", parentId: "l2", x: 326, y: 53, w: 170, h: 64 },
        { id: "d", label: "D", kind: "process", parentId: "l2", x: 60, y: 53, w: 170, h: 64 },
      ],
      edges: [
        { id: "ab", source: "a", target: "b" },
        { id: "dc", source: "d", target: "c" },
      ],
    });
    const r = insertOnLine(t, "ab", { node: { id: "n", kind: "process", label: "New", w: 170, h: 64 } })!;
    expect(node(r.template, "n")).toMatchObject({ parentId: "l1", x: 326, y: 53 });
    const shift = node(r.template, "b").x - 326;
    expect(shift).toBeGreaterThan(0);
    expect(node(r.template, "c").x).toBe(326 + shift);
    expect(node(r.template, "d").x).toBe(60);
    expect(node(r.template, "l1").w).toBe(900 + shift);
    expect(node(r.template, "l2").w).toBe(900 + shift);
  });

  it("puts the box on the lane under the pointer for a hand-off between lanes", () => {
    const t = doc({
      nodes: [
        { id: "l1", label: "Sales", kind: "lane", x: 0, y: 0, w: 900, h: 170 },
        { id: "l2", label: "Legal", kind: "lane", x: 0, y: 170, w: 900, h: 170 },
        { id: "l3", label: "Ops", kind: "lane", x: 0, y: 340, w: 900, h: 170 },
        { id: "a", label: "A", kind: "process", parentId: "l1", x: 60, y: 53, w: 170, h: 64 },
        { id: "b", label: "B", kind: "process", parentId: "l3", x: 600, y: 53, w: 170, h: 64 },
      ],
      edges: [{ id: "ab", source: "a", target: "b" }],
    });
    const r = insertOnLine(t, "ab", { node: { id: "n", kind: "process", label: "New", w: 170, h: 64 }, at: { x: 420, y: 255 } })!;
    expect(node(r.template, "n").parentId).toBe("l2");
  });

  it("stretches the zone it lands in and joins it", () => {
    const t = doc({
      zones: [{ id: "z", label: "AWS", providers: ["aws"], provider: "aws", x: 0, y: 0, w: 700, h: 200 }],
      nodes: [
        { id: "a", label: "A", kind: "service", x: 20, y: 40, w: 170, h: 76, zoneId: "z" },
        { id: "b", label: "B", kind: "service", x: 286, y: 40, w: 170, h: 76, zoneId: "z" },
      ],
      edges: [{ id: "ab", source: "a", target: "b" }],
    });
    const r = insertOnLine(t, "ab", { node: { id: "n", kind: "service", label: "New" } })!;
    const zone = r.template.zones!.find((z) => z.id === "z")!;
    expect(node(r.template, "n").zoneId).toBe("z");
    expect(zone.w).toBe(700 + (node(r.template, "b").x - 286));
  });

  it("walks a path through the new box", () => {
    const t = doc({
      nodes: [
        { id: "a", label: "A", kind: "service", x: 0, y: 0 },
        { id: "b", label: "B", kind: "service", x: 600, y: 0 },
        { id: "c", label: "C", kind: "service", x: 1200, y: 0 },
      ],
      edges: [
        { id: "ab", source: "a", target: "b" },
        { id: "bc", source: "b", target: "c" },
      ],
      paths: [{ id: "p", title: "Flow", steps: ["a", "b", "c"] }],
    });
    const r = insertOnLine(t, "ab", { node: { id: "n", kind: "service", label: "New" } })!;
    expect(r.template.paths![0]!.steps).toEqual(["a", "n", "b", "c"]);
  });

  it("measures a drilled level's pick in that level's own coordinates", () => {
    const t = doc({
      nodes: [
        { id: "g", label: "G", kind: "group", x: 1000, y: 1000, w: 900, h: 300 },
        { id: "a", label: "A", kind: "service", parentId: "g", x: 24, y: 60, w: 170, h: 76 },
        { id: "b", label: "B", kind: "service", parentId: "g", x: 800, y: 60, w: 170, h: 76 },
      ],
      edges: [{ id: "ab", source: "a", target: "b" }],
    });
    // Read as the root canvas's, x 450 would be far left of the group and the box would hug A.
    const r = insertOnLine(t, "ab", { node: { id: "n", kind: "service", label: "New" }, at: { x: 450, y: 98 }, level: "g" })!;
    expect(node(r.template, "n")).toMatchObject({ parentId: "g", x: 450 - 85, y: 60 });
  });

  it("refuses a loop, an unknown line, and a taken id", () => {
    const t = tightRow();
    expect(insertOnLine(t, "nope")).toBeNull();
    const loop = doc({ nodes: [{ id: "a", label: "A", kind: "service", x: 0, y: 0 }], edges: [{ id: "aa", source: "a", target: "a" }] });
    expect(insertOnLine(loop, "aa")).toBeNull();
    expect(() => insertOnLine(t, "ab", { node: { id: "b" } })).toThrow(/already exists/);
  });

  it("leaves the input untouched", () => {
    const t = tightRow();
    const before = JSON.stringify(t);
    insertOnLine(t, "ab", { node: { id: "n", kind: "service", label: "New" } });
    expect(JSON.stringify(t)).toBe(before);
  });
});
