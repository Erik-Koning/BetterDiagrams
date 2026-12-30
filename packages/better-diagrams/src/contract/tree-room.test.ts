import { describe, expect, it } from "vitest";
import { copyFragment, duplicateWithConnections, pasteFragment } from "./clipboard";
import { removeElements } from "./edit";
import { hierarchyView } from "./hierarchy";
import { lintLayout } from "./layout-lint";
import { fromReactFlow, toReactFlow, validateTemplate, type DiagramTemplate } from "./schema";
import { addTopic, addTopics, foldTopics, topicDropAt } from "./tree-edit";
import { roomForTrees } from "./tree-room";
import { readTrees, topicsOf, treesOf } from "./trees";
import { validateTemplateReport } from "./validation-report";

const topic = (id: string, x?: number, y?: number) => ({ id, label: id, kind: "mind-topic", ...(x === undefined ? {} : { x, y }) });
const box = (id: string, x: number, y: number, extra: object = {}) => ({ id, label: id, kind: "service", x, y, w: 170, h: 76, ...extra });
const map = (under: Record<string, string[]>) =>
  Object.entries(under).flatMap(([parent, kids]) => kids.map((kid) => ({ id: `${parent}>${kid}`, source: parent, target: kid, relation: "mind-branch" })));
const doc = (nodes: object[], edges: object[]) => validateTemplate({ version: 1, nodes, edges } as unknown as DiagramTemplate);

const plan = (extra: object[] = []) =>
  doc([topic("Plan", 0, 0), topic("Costs"), topic("Dates"), topic("People"), topic("Fees"), topic("Grants"), ...extra], map({ Plan: ["Costs", "Dates", "People"], Costs: ["Fees", "Grants"] }));
const at = (t: DiagramTemplate, id: string) => t.nodes.find((n) => n.id === id)!;
const parentOf = (t: DiagramTemplate, id: string) => treesOf(t.nodes, t.edges).map((tree) => tree.parent.get(id)).find(Boolean);
const overlaps = (t: DiagramTemplate) =>
  t.nodes.flatMap((a, i) => t.nodes.slice(i + 1).flatMap((b) => (a.parentId === b.parentId && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h ? [`${a.id} / ${b.id}`] : [])));

describe("room for a map that grows", () => {
  const right = (t: DiagramTemplate) => Math.max(...t.nodes.filter((n) => n.kind === "mind-topic").map((n) => n.x + n.w));

  it("moves a box it runs into, and no other", () => {
    const bare = plan();
    const before = plan([box("near", right(bare) + 30, at(bare, "Fees").y - 20), box("far", 0, 900)]);
    const grown = addTopic(before, "Fees", "under", { label: "Paid once a year in the spring" })!.template;
    const roomy = roomForTrees(before, grown);
    expect(overlaps(roomy)).toEqual([]);
    expect(at(roomy, "near").x).toBeGreaterThan(at(before, "near").x);
    expect(at(roomy, "far")).toEqual(at(before, "far"));
  });

  it("leaves a box somebody set on the map where they set it", () => {
    const bare = plan();
    const fees = at(bare, "Fees");
    const before = plan([box("note", fees.x, fees.y)]);
    const after = addTopic(before, "People", "under", { label: "Ana" })!.template;
    expect(at(roomForTrees(before, after), "note")).toMatchObject({ x: fees.x, y: fees.y });
  });

  it("is the same document when nothing is in the way, or there was no map", () => {
    const before = plan([box("far", 0, 900)]);
    const after = addTopic(before, "Fees", "under", { label: "More" })!.template;
    expect(roomForTrees(before, after)).toBe(after);
    expect(roomForTrees(doc([box("a", 0, 0)], []), after)).toBe(after);
  });
});

describe("where a held topic goes", () => {
  const t = plan();
  const boxes = new Map(t.nodes.map((n) => [n.id, n]));
  const inside = (id: string, share: number) => ({ x: at(t, id).x + at(t, id).w / 2, y: at(t, id).y + at(t, id).h * share });

  it("goes under the one it is over, and beside one near its top or bottom", () => {
    expect(topicDropAt(t, boxes, inside("Costs", 0.5))).toEqual({ at: "Costs", place: "under" });
    expect(topicDropAt(t, boxes, inside("Costs", 0.1))).toEqual({ at: "Costs", place: "before" });
    expect(topicDropAt(t, boxes, inside("Costs", 0.9))).toEqual({ at: "Costs", place: "after" });
  });

  it("goes under the middle wherever on it, and nowhere over open canvas", () => {
    expect(topicDropAt(t, boxes, inside("Plan", 0.05))).toEqual({ at: "Plan", place: "under" });
    expect(topicDropAt(t, boxes, { x: 0, y: 5000 })).toBeNull();
  });

  it("counts just past the outer end of a topic as going under it, on either side", () => {
    const [r, l] = [at(t, "Fees"), at(t, "People")];
    expect(treesOf(t.nodes, t.edges)[0]!.side.get("People")).toBe("left");
    expect(topicDropAt(t, boxes, { x: r.x + r.w + 20, y: r.y + r.h / 2 })).toEqual({ at: "Fees", place: "under" });
    expect(topicDropAt(t, boxes, { x: l.x - 20, y: l.y + l.h / 2 })).toEqual({ at: "People", place: "under" });
  });
});

describe("a map is taken whole by the ordinary edits", () => {
  it("copies a topic with its branch, and pastes it under another", () => {
    const t = plan();
    const fragment = copyFragment(t, ["Costs"]);
    expect(fragment.nodes.map((n) => n.id).sort()).toEqual(["Costs", "Fees", "Grants"]);
    const pasted = pasteFragment(t, fragment, { under: "People" });
    const copy = pasted.idMap["Costs"]!;
    expect(parentOf(pasted.template, copy)).toBe("People");
    expect(parentOf(pasted.template, pasted.idMap["Fees"]!)).toBe(copy);
    expect(overlaps(pasted.template)).toEqual([]);
  });

  it("sets a whole map pasted or duplicated down clear of the first", () => {
    const t = plan();
    const all = copyFragment(t, ["Plan"]);
    expect(all.nodes).toHaveLength(6);
    const pasted = pasteFragment(t, all).template;
    expect(treesOf(pasted.nodes, pasted.edges)).toHaveLength(2);
    expect(overlaps(pasted)).toEqual([]);
    const twice = duplicateWithConnections(t, ["Plan"]).template;
    expect(twice.nodes).toHaveLength(12);
    expect(overlaps(twice)).toEqual([]);
  });

  it("deletes a branch with its topic", () => {
    expect(removeElements(plan(), { nodes: ["Costs"] }).nodes.map((n) => n.id)).toEqual(["Plan", "Dates", "People"]);
  });
});

describe("a map dragged on the canvas", () => {
  const moveMiddle = (t: DiagramTemplate, to: Partial<{ x: number; y: number; parentId: string | null }>) =>
    readTrees(t.nodes, t.nodes.map((n) => (n.id === "Plan" ? { ...n, ...to } : n)), t.edges);

  it("takes its topics along when only the middle moved", () => {
    const t = plan();
    const next = moveMiddle(t, { x: at(t, "Plan").x + 100, y: at(t, "Plan").y + 40 });
    for (const n of t.nodes) expect(next.find((m) => m.id === n.id)).toMatchObject({ x: n.x + 100, y: n.y + 40 });
  });

  it("goes into a frame whole, with every branch on the side it was", () => {
    const t = plan([{ id: "g", kind: "group", label: "G", x: 1200, y: 600, w: 900, h: 600 }]);
    const [dx, dy] = [1500, 800];
    // As a canvas hands it over: the middle re-homed, the rest dragged along beside it.
    const dragged = t.nodes.map((n) => (n.kind !== "mind-topic" ? n : n.id === "Plan" ? { ...n, x: n.x + dx - 1200, y: n.y + dy - 600, parentId: "g" } : { ...n, x: n.x + dx, y: n.y + dy }));
    const read = validateTemplate({ ...t, nodes: readTrees(t.nodes, dragged, t.edges) } as DiagramTemplate);
    const sides = (d: DiagramTemplate) => [...treesOf(d.nodes, d.edges)[0]!.side];
    expect(read.nodes.filter((n) => n.kind === "mind-topic").map((n) => n.parentId)).toEqual(Array(6).fill("g"));
    expect(sides(read)).toEqual(sides(t));
  });

  it("comes back from the canvas as it went in", () => {
    const t = plan([box("api", 0, 600)]);
    const { nodes, edges } = toReactFlow(t);
    expect(fromReactFlow(nodes, edges, { base: t }).nodes).toEqual(t.nodes);
  });
});

describe("what is folded away", () => {
  it("is in nobody's way: no overlap is counted against it", () => {
    let t = plan();
    t = addTopics(t, Array.from({ length: 5 }, (_, i) => ({ label: `Fee number ${i}`, children: [] })), "Costs")!.template;
    const folded = foldTopics(t, ["Costs"], true);
    expect(lintLayout(folded).findings).toEqual([]);
    expect(lintLayout(folded).metrics.boxes).toBe(4);
  });

  it("is saved without a complaint", () => {
    expect(validateTemplateReport(foldTopics(plan(), ["Costs"], true)).issues).toEqual([]);
  });
});

it("stands in the hierarchy in the order the map reads, one side and then the other", () => {
  const t = plan();
  const [tree] = treesOf(t.nodes, t.edges);
  const cells = hierarchyView(t).cells.filter((c) => ["Costs", "Dates", "People"].includes(c.id)).sort((a, b) => a.x - b.x);
  expect(cells.map((c) => c.id)).toEqual(topicsOf(tree!).filter((id) => tree!.parent.get(id) === "Plan"));
});
