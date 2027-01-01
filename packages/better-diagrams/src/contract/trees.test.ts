import { describe, expect, it } from "vitest";
import { addConnected } from "./add-connected";
import { addSibling } from "./add-sibling";
import { arrangeBest } from "./arrange";
import { directedLayout } from "./directed";
import { connectBoxes, groupBoxes, moveUnder } from "./hierarchy-edit";
import { insertOnLine } from "./insert-on-line";
import { addOutline, parseOutline } from "./outline";
import { validateTemplate, type DiagramNode, type DiagramTemplate } from "./schema";
import { addTopic, balanceTree, detachTopic, foldToLevel, liftTopic, moveTopics, newTree, outlineOf, removeTopics, reorderTopics, restyleTree, topicToward } from "./tree-edit";
import { TREE_STYLES, foldedTopics, personWidth, topicsOf, treeLooks, treesOf, type TreeStyle } from "./trees";

type Item = string | [string, Item[]];

/** A tree written as nested lists, as a document with no places in it. */
function doc(style: TreeStyle, root: string, items: Item[], extra: Partial<Record<string, object>> = {}): DiagramTemplate {
  const { kind, branch } = TREE_STYLES[style];
  const nodes: object[] = [];
  const edges: object[] = [];
  const add = (item: Item, parent?: string) => {
    const [label, under] = typeof item === "string" ? [item, []] : item;
    nodes.push({ id: label, label, kind, ...extra[label] });
    if (parent) edges.push({ id: `${parent}>${label}`, source: parent, target: label, relation: branch });
    under.forEach((u) => add(u, label));
  };
  add([root, items]);
  return validateTemplate({ version: 1, name: "t", nodes, edges } as unknown as DiagramTemplate);
}

const many = (style: TreeStyle, mains: number, subs: number, leaves: number) =>
  doc(style, "The middle of it", Array.from({ length: mains }, (_, i): Item => [`Main branch ${i}`, Array.from({ length: subs }, (_, j): Item => [`Something under ${i}.${j}`, Array.from({ length: leaves }, (_, k) => `A smaller point ${i}.${j}.${k}`)])]));

const overlaps = (t: DiagramTemplate, gap = 0) =>
  t.nodes.flatMap((a, i) => t.nodes.slice(i + 1).flatMap((b) => (a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap ? [`${a.label} / ${b.label}`] : [])));

describe.each(["mind", "fish"] as const)("a %s tree", (style) => {
  it("lays out sixty topics with none on another", () => {
    const t = many(style, 6, 3, 2);
    expect(t.nodes.length).toBe(61);
    expect(overlaps(t)).toEqual([]);
  });

  it("is the same read twice, and through JSON", () => {
    const once = many(style, 5, 3, 2);
    expect(validateTemplate(JSON.parse(JSON.stringify(once)))).toEqual(once);
  });

  it("copes with lopsided trees", () => {
    const t = doc(style, "Root", [["A", Array.from({ length: 14 }, (_, i) => `a cause that goes on for quite a while ${i}`)], "B", ["C", [["c1", [["c2", ["c3", "c4"]]]]]], "D", "E"]);
    expect(overlaps(t)).toEqual([]);
  });
});

describe("treesOf", () => {
  it("shares main branches between the sides, in the order written", () => {
    const [tree] = treesOf(...both(doc("mind", "R", ["a", "b", "c", "d"])));
    expect([...tree!.side]).toEqual([["a", "right"], ["b", "right"], ["c", "left"], ["d", "left"]]);
    expect(tree!.children.get("R")).toEqual(["a", "b", "c", "d"]);
  });

  it("reads the order and the side off the page", () => {
    const t = doc("mind", "R", ["a", "b", "c", "d"]);
    const at = (id: string) => t.nodes.find((n) => n.id === id)!;
    at("b").y = at("a").y - 30;
    at("c").x = at("a").x;
    at("c").y = at("a").y + 500;
    const again = validateTemplate(t);
    const [tree] = treesOf(...both(again));
    expect(tree!.children.get("R")).toEqual(["b", "a", "c", "d"]);
    expect(tree!.side.get("c")).toBe("right");
  });

  it("makes a circle or a second parent a link", () => {
    const t = validateTemplate({
      version: 1,
      name: "t",
      nodes: ["a", "b", "c"].map((id) => ({ id, label: id, kind: "mind-topic" })),
      edges: [["a", "b"], ["b", "c"], ["c", "a"], ["a", "c"]].map(([source, target], i) => ({ id: `e${i}`, source, target, relation: "mind-branch" })),
    } as unknown as DiagramTemplate);
    expect(t.edges.map((e) => e.relation)).toEqual(["mind-branch", "mind-branch", "mind-link", "mind-link"]);
    expect(topicsOf(treesOf(...both(t))[0]!)).toEqual(["a", "b", "c"]);
  });
});

describe("folding and looks", () => {
  const folded = doc("mind", "R", [["a", [["a1", ["a2"]], "a3"]], "b"], { a: { collapsed: true } });
  it("hides what is under a folded topic, and counts it", () => {
    expect([...foldedTopics(...both(folded))].sort()).toEqual(["a1", "a2", "a3"]);
    expect(treeLooks(...both(folded)).nodes.get("a")).toMatchObject({ level: 1, folded: 3, under: 3 });
  });
  it("gives a branch one colour all the way out", () => {
    const { nodes, edges } = treeLooks(...both(folded));
    expect(nodes.get("a2")!.color).toBe(nodes.get("a")!.color);
    expect(nodes.get("b")!.color).not.toBe(nodes.get("a")!.color);
    expect(edges.get("a1>a2")).toBe(nodes.get("a")!.color);
  });
});

function both(t: DiagramTemplate) {
  return [t.nodes, t.edges] as const;
}

describe("editing a tree", () => {
  const map = () => doc("mind", "R", [["a", ["a1", "a2"]], "b", "c", "d"]);
  const under = (t: DiagramTemplate, id: string) => treesOf(...both(t)).find((x) => x.root === id || x.children.has(id))?.children.get(id);
  /** Read again, everything stands where the edit left it. */
  const stand = (t: DiagramTemplate) => [t.nodes.map((n) => [n.id, n.kind, n.x, n.y, n.w, n.h, n.parentId]), t.edges.map((e) => [e.id, e.relation, e.start, e.end, e.points])];
  const settled = (t: DiagramTemplate) => expect(stand(validateTemplate(t))).toEqual(stand(t));

  it("adds under, before, after and over a topic", () => {
    const one = addTopic(map(), "a", "under", { label: "a3" })!;
    expect(under(one.template, "a")).toEqual(["a1", "a2", "a3"]);
    const two = addTopic(one.template, "a2", "before", { label: "mid" })!;
    expect(under(two.template, "a")).toEqual(["a1", "mid", "a2", "a3"]);
    const three = addTopic(two.template, "b", "over", { label: "above b" })!;
    expect(under(three.template, "above-b")).toEqual(["b"]);
    expect(under(three.template, "R")!.includes("above-b")).toBe(true);
    settled(three.template);
    expect(overlaps(three.template)).toEqual([]);
  });

  it("moves a branch under another, with all of it, and refuses its own", () => {
    const moved = moveTopics(map(), ["a"], "d", "under")!;
    expect(under(moved.template, "d")).toEqual(["a"]);
    expect(under(moved.template, "a")).toEqual(["a1", "a2"]);
    expect(moved.template.edges).toHaveLength(6);
    settled(moved.template);
    expect(moveTopics(map(), ["a"], "a1", "under")).toBeNull();
  });

  it("moves several, in the order given", () => {
    const moved = moveTopics(map(), ["d", "b"], "a1", "after")!;
    expect(under(moved.template, "a")).toEqual(["a1", "d", "b", "a2"]);
  });

  it("puts siblings in an order, across both sides", () => {
    const t = reorderTopics(map(), ["d", "c", "b", "a"])!;
    expect(under(t.template, "R")).toEqual(["d", "c", "b", "a"]);
    settled(t.template);
  });

  it("removes a branch, or one topic out of the middle of it", () => {
    expect(removeTopics(map(), ["a"]).nodes.map((n) => n.id)).toEqual(["R", "b", "c", "d"]);
    const lifted = liftTopic(map(), "a")!;
    expect(lifted.nodes).toHaveLength(6);
    expect(under(lifted, "R")).toEqual(expect.arrayContaining(["a1", "a2"]));
    settled(lifted);
  });

  it("detaches a branch as a map of its own, clear of the first", () => {
    const t = detachTopic(map(), "a")!;
    expect(treesOf(...both(t)).map((x) => x.root)).toEqual(["R", "a"]);
    expect(overlaps(t)).toEqual([]);
    settled(t);
  });

  it("folds to a level and opens again", () => {
    const shut = foldToLevel(map(), "R", 1);
    expect([...foldedTopics(...both(shut))]).toEqual(["a1", "a2"]);
    const { nodes: a } = foldToLevel(shut, "R", null);
    expect(a).toEqual(map().nodes);
  });

  it("shares branches out again, or puts them on one side", () => {
    const right = balanceTree(map(), "R", "right");
    expect(new Set(treesOf(...both(right))[0]!.side.values())).toEqual(new Set(["right"]));
    expect(under(right, "R")).toEqual(["a", "b", "c", "d"]);
    // One added keeps to the side they are all on.
    const more = addTopic(right, "R", "under", { label: "e" })!;
    expect(treesOf(...both(more.template))[0]!.side.get("e")).toBe("right");
    expect(under(balanceTree(right, "R"), "R")).toEqual(["a", "b", "c", "d"]);
  });

  it("turns a map into a fishbone and back", () => {
    const fish = restyleTree(map(), "R", "fish");
    expect(new Set(fish.nodes.map((n) => n.kind))).toEqual(new Set(["fish-cause"]));
    expect(fish.edges.every((e) => e.relation === "fish-bone" && e.routing === "straight")).toBe(true);
    settled(fish);
    const back = restyleTree(fish, "R", "mind");
    expect(back.nodes.map((n) => [n.id, n.kind])).toEqual(map().nodes.map((n) => [n.id, n.kind]));
    settled(back);
  });

  it("keeps the order topics were dragged into when it is drawn the other way", () => {
    const t = reorderTopics(map(), ["a2", "a1"])!.template;
    const [fish] = treesOf(...both(restyleTree(t, "R", "fish")));
    expect(fish!.children.get("a")).toEqual(["a2", "a1"]);
    expect(fish!.children.get("R")).toEqual(treesOf(...both(t))[0]!.children.get("R"));
  });

  it("writes an outline that reads back as the same map", () => {
    const text = outlineOf(map(), "R");
    expect(text).toBe("- R\n  - a\n    - a1\n    - a2\n  - b\n  - c\n  - d\n");
    const made = newTree(validateTemplate({ version: 1, nodes: [], edges: [] }), "mind", parseOutline(text));
    expect(outlineOf(made.template, made.rootId)).toBe(text);
    settled(made.template);
  });

  it("is what the ordinary edits do to a topic", () => {
    const beside = addSibling(map(), "a1", { node: { label: "new" } })!;
    expect(under(beside.template, "a")).toEqual(["a1", "new", "a2"]);
    const below = addConnected(map(), "b", { direction: "after", node: { label: "new" } })!;
    expect(under(below.template, "b")).toEqual(["new"]);
    expect(moveUnder(map(), "b", "c")!.placed).toEqual(["b"]);
    expect(addOutline(map(), parseOutline("- x\n  - y"), { under: "c" })!.nodeIds).toEqual(["x", "y"]);
    const link = connectBoxes(map(), "a1", "d")!;
    expect(link.template.edges.at(-1)!.relation).toBe("mind-link");
    const into = insertOnLine(map(), "R>b", { node: { label: "new" } })!;
    expect(under(into.template, "new")).toEqual(["b"]);
  });

  it("walks from topic to topic", () => {
    const t = map();
    expect(topicToward(t, "R", "right")).toBe("a");
    expect(topicToward(t, "a", "right")).toMatch(/^a[12]$/);
    expect(topicToward(t, "a1", "down")).toBe("a2");
    expect(topicToward(t, "a1", "left")).toBe("a");
    expect(topicToward(t, "c", "right")).toBe("R");
  });
});

describe("a tree among other boxes", () => {
  const mixed = () => {
    const map = doc("mind", "R", [["a", ["a1", "a2"]], "b", "c", "d"]);
    return validateTemplate({
      ...map,
      nodes: [...map.nodes, { id: "s1", label: "Service one", kind: "service" }, { id: "s2", label: "Service two", kind: "service" }],
      edges: [...map.edges, { id: "x", source: "s1", target: "s2" }, { id: "y", source: "s2", target: "a1" }],
    } as unknown as DiagramTemplate);
  };
  it("is moved whole by every arrangement, and nothing lands on it", () => {
    for (const method of ["best", "directed"] as const) {
      const t = method === "best" ? arrangeBest(mixed()).template : directedLayout(mixed());
      expect(overlaps(t), method).toEqual([]);
      expect(validateTemplate(t).nodes, method).toEqual(t.nodes);
      expect(topicsOf(treesOf(...both(t))[0]!), method).toEqual(topicsOf(treesOf(...both(mixed()))[0]!));
    }
  });
  it("goes in a group whole, and the group holds all of it", () => {
    const placed = arrangeBest(mixed()).template;
    expect(groupBoxes(placed, ["a1"])).toBeNull();
    const { template, groupId } = groupBoxes(placed, ["R"], { label: "Ideas" })!;
    const inside = template.nodes.filter((n) => n.parentId === groupId);
    expect(inside.map((n) => n.id).sort()).toEqual(["R", "a", "a1", "a2", "b", "c", "d"]);
    const frame = template.nodes.find((n) => n.id === groupId)!;
    expect(inside.every((n) => n.x >= 0 && n.y >= 0 && n.x + n.w <= frame.w && n.y + n.h <= frame.h)).toBe(true);
    const again = validateTemplate(template);
    expect(again.nodes.filter((n) => n.parentId === groupId).map((n) => [n.id, n.x, n.y])).toEqual(inside.map((n) => [n.id, n.x, n.y]));
  });
});

describe("a name in a wider font than the one it was measured in", () => {
  // As Chromium on Linux draws them, in DejaVu Sans Bold: 17px in the middle, 13px on a main branch.
  const DRAWN = { "Bread comes out dense": 225, "Community garden": 183, Measurement: 101, Surroundings: 99 };
  /** What a topic's padding and border take of its width. */
  const EDGES = 26;

  it.each([
    ["mind-topic", "mind-branch"],
    ["fish-cause", "fish-bone"],
  ])("shows whole in the middle and on a main branch of a %s", (kind, relation) => {
    for (const middle of ["Bread comes out dense", "Community garden"] as const) {
      const t = validateTemplate({
        version: 1,
        nodes: [middle, "Measurement", "Surroundings", "Plots"].map((label) => ({ id: label, label, kind })),
        edges: ["Measurement", "Surroundings", "Plots"].map((target) => ({ id: target, source: middle, target, relation })),
      } as unknown as DiagramTemplate);
      for (const n of t.nodes) if (n.label in DRAWN) expect(n.w - EDGES, n.label).toBeGreaterThanOrEqual(DRAWN[n.label as keyof typeof DRAWN]);
      // A short name is still the least box there is.
      expect(t.nodes.find((n) => n.id === "Plots")!.w).toBe(84);
    }
  });

  it("shows whole further out, once it has a colour behind it", () => {
    const w = (extra: object) =>
      validateTemplate({
        version: 1,
        nodes: [{ id: "a", label: "Map", kind: "mind-topic" }, { id: "b", label: "Branch", kind: "mind-topic" }, { id: "c", label: "Measurement", kind: "mind-topic", ...extra }],
        edges: [{ id: "ab", source: "a", target: "b", relation: "mind-branch" }, { id: "bc", source: "b", target: "c", relation: "mind-branch" }],
      } as unknown as DiagramTemplate).nodes.find((n) => n.id === "c")!.w;
    expect(w({ fillColor: "#fde68a" }) - EDGES).toBeGreaterThanOrEqual(DRAWN.Measurement);
    expect(w({})).toBeLessThan(w({ fillColor: "#fde68a" }));
  });

  it("stays on one line of a person's card, which is as wide as the longest name needs", () => {
    const label = "Bread comes out dense";
    expect(personWidth([{ label, kind: "org-person" } as DiagramNode]) - EDGES).toBeGreaterThanOrEqual(Math.ceil((DRAWN[label] * 13) / 17));
  });
});
