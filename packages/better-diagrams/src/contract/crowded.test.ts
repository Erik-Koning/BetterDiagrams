/** A level with too much on it: when it is said, what is offered, and what is left alone. */
import { describe, expect, it } from "vitest";
import { crowdedLevel, crowdedLevels } from "./crowded";
import { lintTemplate } from "./lint";
import { applyLintFix, applyLintFixes } from "./lint-fix";
import { validateTemplate, type DiagramTemplate } from "./schema";

/** `groups` frames of `each` boxes: every box in a group joined to `inside` others there, and each group to the next. */
function system({ groups = 6, each = 6, inside = 2, across = 2, busier = 1, under = null as string | null } = {}): DiagramTemplate {
  const nodes: object[] = under ? [{ id: under, label: "Shop", kind: "service", x: 0, y: 0, w: 170, h: 76 }] : [];
  const edges: object[] = [];
  for (let g = 0; g < groups; g++) {
    // The later the group, the busier.
    nodes.push({ id: `g${g}`, label: `Group ${g}`, kind: "group", parentId: under, x: (g % 3) * 1100, y: Math.floor(g / 3) * 900, w: 960, h: 760 });
    for (let i = 0; i < each; i++) {
      nodes.push({ id: `g${g}n${i}`, label: `Box ${g}.${i}`, kind: "service", parentId: `g${g}`, x: 40 + (i % 3) * 300, y: 60 + Math.floor(i / 3) * 200, w: 170, h: 76 });
      for (let k = 1; k <= inside; k++) edges.push({ id: `i${g}-${i}-${k}`, source: `g${g}n${i}`, target: `g${g}n${(i + k) % each}`, label: "" });
    }
    for (let k = 0; k < across + g * busier; k++) edges.push({ id: `a${g}-${k}`, source: `g${g}n${k % each}`, target: `g${(g + 1) % groups}n0`, label: "" });
  }
  return validateTemplate({ version: 1, nodes, edges });
}
const rule = (t: DiagramTemplate) => lintTemplate(t).filter((f) => f.rule === "crowded-level");

describe("a level with too much on it", () => {
  it("is one whose names can't be read whole and whose lines go round", () => {
    const top = crowdedLevel(system(), null)!;
    expect(top).toMatchObject({ level: null, boxes: 36 });
    expect(top.lines).toBeGreaterThan(80);
    // The same boxes with one line each: a chain, however long.
    expect(crowdedLevel(system({ inside: 1, across: 0, busier: 0 }), null)).toBeNull();
    // A few boxes, all joined to each other.
    expect(crowdedLevel(system({ groups: 2, each: 6, inside: 5 }), null)).toBeNull();
    // Small enough to be seen whole.
    const small = system();
    expect(crowdedLevel({ ...small, nodes: small.nodes.map((n) => ({ ...n, x: n.x / 3, y: n.y / 4, w: n.w / 3, h: n.h / 3 })) }, null)).toBeNull();
  });

  it("is told of boxes nobody has placed yet", () => {
    const t = system();
    expect(crowdedLevel({ ...t, nodes: t.nodes.map((n) => ({ ...n, x: 0, y: 0 })) }, null)).not.toBeNull();
  });

  it("offers the group whose folding takes the most lines away, and says what that leaves", () => {
    const t = system();
    const { fold, boxes, lines } = crowdedLevel(t, null)!;
    expect(fold!.id).toBe("g5");
    expect(fold!.boxes).toBe(boxes - 5);
    // Twelve inside; seven out to the next, and six in, each drawn once now.
    expect(fold!.lines).toBeLessThan(lines - 12);
    const [finding] = rule(t);
    expect(finding).toMatchObject({ severity: "info", nodeIds: ["g5"], fix: { choice: true, label: `Fold "Group 5", leaving ${fold!.boxes} boxes and ${fold!.lines} lines` } });
    const folded = applyLintFix(t, finding!.fix!);
    expect(folded.nodes.find((n) => n.id === "g5")!.collapsed).toBe(true);
    // What it said is what there is.
    const after = crowdedLevel(folded, null);
    if (after) expect(after).toMatchObject({ boxes: fold!.boxes, lines: fold!.lines });
  });

  it("says nothing more once enough is folded", () => {
    let t = system();
    for (let i = 0; i < 6 && rule(t).length; i++) t = applyLintFix(t, rule(t)[0]!.fix!);
    expect(rule(t)).toEqual([]);
    expect(t.nodes.filter((n) => n.collapsed).length).toBeLessThan(5);
  });

  it("offers no lane, no chart, and no group that is nearly all of it", () => {
    const lanes = system();
    expect(crowdedLevel({ ...lanes, nodes: lanes.nodes.map((n) => (n.kind === "group" ? { ...n, kind: "lane" } : n)) }, null)?.fold).toBeUndefined();
    const one = system({ groups: 1, each: 36, inside: 3, across: 0 });
    const said = rule({ ...one, nodes: one.nodes.map((n) => (n.id === "g0" ? { ...n, w: 3000, h: 3000 } : n)) });
    expect(said).toHaveLength(1);
    expect(said[0]!.fix).toBeUndefined();
    expect(said[0]!.message).toContain("Put what belongs together in a group");
  });

  it("is said of a level inside a box, where groups are folded already", () => {
    expect(crowdedLevels(system({ under: "shop" }))).toEqual([]);
    // The same boxes there with no groups round them.
    const t = system({ under: "shop" });
    const at = new Map(t.nodes.map((n) => [n.id, n]));
    const flat = validateTemplate({ ...t, nodes: t.nodes.filter((n) => n.kind !== "group").map((n) => (n.parentId ? { ...n, parentId: "shop", x: n.x + at.get(n.parentId)!.x, y: n.y + at.get(n.parentId)!.y } : n)) });
    expect(crowdedLevels(flat)).toEqual([expect.objectContaining({ level: "shop", boxes: 36 })]);
    const [finding] = rule(flat);
    expect(finding!.message).toContain('inside "Shop"');
    expect(finding!.fix).toBeUndefined();
  });

  it("is settled by a tag on anything there", () => {
    const t = system();
    expect(rule({ ...t, nodes: t.nodes.map((n) => (n.id === "g5" ? { ...n, tags: ["lint-ignore:crowded-level"] } : n)) })).toEqual([]);
  });

  it("is never folded with the rest of the fixes, unless that is asked for", () => {
    const t = system();
    const check = (d: DiagramTemplate) => rule(d);
    expect(applyLintFixes(t, check).made).toEqual([]);
    const { doc, made } = applyLintFixes(t, check, { choices: true });
    expect(made.length).toBeGreaterThan(0);
    expect(rule(doc)).toEqual([]);
  });

  it("takes little time over a large diagram", () => {
    const t = system({ groups: 40, each: 25, inside: 2, across: 3 });
    const began = performance.now();
    expect(crowdedLevel(t, null)!.boxes).toBe(1000);
    expect(performance.now() - began).toBeLessThan(400);
  });
});
