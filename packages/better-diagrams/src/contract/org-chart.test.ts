import { describe, expect, it } from "vitest";
import { validateTemplate, type DiagramTemplate } from "./schema";
import { validateTemplateReport } from "./validation-report";
import { PERSON_KIND, foldedTopics, placedNowhere, teamKey, treeLooks, treesOf } from "./trees";
import { addTopic, addTopics, foldTopics, inColumn, moveTopics, newTree, outlineOf, reorderTopics, restyleTree, topicDropAt, topicToward, treeHolding } from "./tree-edit";
import { parseOutline } from "./outline";
import { readPerson, writePerson } from "./people";
import { lintTemplate } from "./lint";
import { EMPTY_TEMPLATE } from "./schema";

/** "a: b c / b: d e" as people, each called by their id. */
const chart = (text: string, extra: Record<string, Record<string, unknown>> = {}, links: string[] = []): DiagramTemplate => {
  const pairs = text.split("/").flatMap((part) => {
    const [boss, under] = part.split(":").map((s) => s.trim());
    return under!.split(/\s+/).map((id) => [boss!, id] as const);
  });
  const ids = [...new Set(pairs.flat())];
  return validateTemplate({
    version: 1,
    nodes: ids.map((id) => ({ id, label: id.toUpperCase(), kind: PERSON_KIND, ...extra[id] })),
    edges: [...pairs.map(([source, target]) => ({ id: `${source}-${target}`, source, target, relation: "org-line" })), ...links.map((l, i) => ({ id: `d${i}`, source: l.split(">")[0]!, target: l.split(">")[1]!, relation: "org-dotted" }))],
  });
};
const at = (t: DiagramTemplate, id: string) => t.nodes.find((n) => n.id === id)!;
const line = (t: DiagramTemplate, id: string) => t.edges.find((e) => e.target === id && e.relation === "org-line")!;
const under = (t: DiagramTemplate, id: string) => treeHolding(t, id)!.children.get(id) ?? [];
const many = (n: number, by = 5) => Array.from({ length: n }, (_, i) => `p${Math.floor(i / by)}: p${i + 1}`).join(" / ");

const overlaps = (t: DiagramTemplate) => {
  const away = foldedTopics(t.nodes, t.edges);
  const shown = t.nodes.filter((n) => !away.has(n.id));
  return shown.flatMap((a, i) => shown.slice(i + 1).filter((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).map((b) => `${a.id}/${b.id}`));
};

describe("where people stand", () => {
  it("puts a manager over the middle of a row, in the order they were written", () => {
    const t = chart("a: b c d / b: e f");
    expect([at(t, "b").x < at(t, "c").x, at(t, "c").x < at(t, "d").x]).toEqual([true, true]);
    expect(new Set(["b", "c", "d"].map((id) => at(t, id).y)).size).toBe(1);
    expect(at(t, "a").x + at(t, "a").w / 2).toBe((at(t, "b").x + at(t, "d").x + at(t, "d").w) / 2);
    expect(line(t, "b")).toMatchObject({ start: { side: "bottom" }, end: { side: "top" }, routing: "orthogonal" });
  });

  it("gives everybody a card of one width, wide enough for the longest job", () => {
    const t = chart("a: b c", { b: { description: "Head of International Partnerships and Events" } });
    expect(new Set(t.nodes.map((n) => n.w)).size).toBe(1);
    expect(at(t, "a").w).toBeGreaterThan(at(chart("a: b c"), "a").w);
  });

  it("hangs a team with nobody under it in a column, and a large one in two", () => {
    const five = chart("a: b c / b: d e f g h i / c: j k l m n o");
    expect(new Set(["d", "e", "f"].map((id) => at(five, id).x)).size).toBe(1);
    expect(line(five, "d").end!.side).toBe("left");
    const twelve = chart(`a: ${Array.from({ length: 12 }, (_, i) => `p${i}`).join(" ")}`);
    expect(new Set(twelve.nodes.filter((n) => n.id !== "a").map((n) => n.x)).size).toBe(2);
    expect(inColumn(treeHolding(twelve, "p3")!, twelve.edges, "p3")).toBe(true);
  });

  it("never sets one person on another, and stands still when it is read again", () => {
    for (const n of [3, 8, 17, 40, 90, 200]) {
      for (const by of [2, 5, 9]) {
        const t = chart(many(n, by));
        expect(overlaps(t), `${n} by ${by}`).toEqual([]);
        expect(validateTemplate(t), `${n} by ${by}`).toEqual(t);
        // The order they were written in is the order they are read in.
        expect(under(t, "p0"), `${n} by ${by}`).toEqual(Array.from({ length: Math.min(n, by) }, (_, i) => `p${i + 1}`));
      }
    }
  });

  it("shows sixty people at a size that can be read", () => {
    const t = chart(many(62, 4));
    const [w, h] = [Math.max(...t.nodes.map((n) => n.x + n.w)) - Math.min(...t.nodes.map((n) => n.x)), Math.max(...t.nodes.map((n) => n.y + n.h)) - Math.min(...t.nodes.map((n) => n.y))];
    expect(Math.min(1440 / w, 820 / h)).toBeGreaterThan(0.55);
  });

  it("knows several charts that nobody has placed from one that is", () => {
    const two = chart("a: b / c: d");
    expect(placedNowhere(two)).toBe(true);
    expect(placedNowhere(chart("a: b c"))).toBe(false);
    expect(placedNowhere({ ...two, nodes: two.nodes.map((n) => (n.id === "c" ? { ...n, x: 400 } : n)) })).toBe(false);
  });
});

describe("the lines", () => {
  it("runs a dashed line round everybody, and keeps two of them apart", () => {
    const t = chart("a: b c d / b: e f / c: g h / d: i j", {}, ["b>j", "d>e"]);
    const segments = (id: string) => {
      const e = t.edges.find((x) => x.id === id)!;
      const pts = e.points!;
      expect(e.routing).toBe("orthogonal");
      return pts.slice(1).map((b, i) => [pts[i]!, b] as const);
    };
    const all = [...segments("d0"), ...segments("d1")];
    for (const [[x1, y1], [x2, y2]] of all) {
      for (const n of t.nodes) expect(Math.max(x1, x2) > n.x && Math.min(x1, x2) < n.x + n.w && Math.max(y1, y2) > n.y && Math.min(y1, y2) < n.y + n.h, n.id).toBe(false);
    }
    const along = segments("d0").some(([a, b]) => segments("d1").some(([c, d]) => a[1] === b[1] && c[1] === d[1] && a[1] === c[1] && Math.min(a[0], b[0]) < Math.max(c[0], d[0]) && Math.min(c[0], d[0]) < Math.max(a[0], b[0])));
    expect(along).toBe(false);
  });

  it("leaves a dashed line whose way somebody chose", () => {
    const t = chart("a: b c", {}, ["b>c"]);
    const mine = validateTemplate({ ...t, edges: t.edges.map((e) => (e.id === "d0" ? { ...e, routing: "curved", points: undefined, start: { side: "bottom" }, end: { side: "bottom" } } : e)) });
    expect(mine.edges.find((e) => e.id === "d0")).toMatchObject({ routing: "curved", start: { side: "bottom" } });
  });

  it("makes a second line to somebody a dashed one, and says so", () => {
    const { template, issues } = validateTemplateReport({
      version: 1,
      nodes: ["a", "b", "c"].map((id) => ({ id, label: id, kind: PERSON_KIND })),
      edges: [["a", "b"], ["a", "c"], ["b", "c"]].map(([source, target]) => ({ id: `${source}${target}`, source, target, relation: "org-line" })),
    });
    expect(template.edges.find((e) => e.id === "bc")!.relation).toBe("org-dotted");
    expect(issues.map((i) => i.message).join()).toMatch(/reports to "a" already, and somebody reports to one person/);
  });
});

describe("what people look like", () => {
  it("colours them by team, and otherwise by who they are under", () => {
    const t = chart("a: b c / b: d", { b: { team: "Kitchen" }, d: { team: "Kitchen" }, c: { team: "Front" } });
    const looks = treeLooks(t.nodes, t.edges).nodes;
    expect(looks.get("d")!.color).toBe(looks.get("b")!.color);
    expect(looks.get("c")!.color).not.toBe(looks.get("b")!.color);
    expect(teamKey(t.nodes, (id) => id !== "d")).toEqual([{ team: "Kitchen", color: looks.get("b")!.color, count: 1 }, { team: "Front", color: looks.get("c")!.color, count: 1 }]);
    const plain = treeLooks(chart("a: b c / b: d").nodes, chart("a: b c / b: d").edges).nodes;
    // Somebody with nobody under them is no branch of their own.
    expect(plain.get("c")!.color).toBe(plain.get("a")!.color);
    expect(plain.get("d")!.color).toBe(plain.get("b")!.color);
    expect(plain.get("b")!.color).not.toBe(plain.get("a")!.color);
    expect(plain.get("b")!.outward).toBe("down");
  });

  it("finds somebody who is on no chart", () => {
    const t = chart("a: b");
    const loose = { ...t, nodes: [...t.nodes, { ...at(t, "b"), id: "z", label: "Zoe", x: 600 }] };
    expect(lintTemplate(loose).filter((f) => f.rule === "map-loose").map((f) => f.message)).toEqual(['"Zoe" reports to nobody, and nobody reports to them']);
  });
});

describe("one line for one person", () => {
  it("reads a name and a job", () => {
    for (const [text, label, description] of [
      ["Ana Ruiz, Head of Operations", "Ana Ruiz", "Head of Operations"],
      ["Ana Ruiz - Head of Operations", "Ana Ruiz", "Head of Operations"],
      ["Ana Ruiz — Head, Operations", "Ana Ruiz", "Head, Operations"],
      ["Ana Ruiz: Head of Operations", "Ana Ruiz", "Head of Operations"],
      ["Ana Ruiz (Head of Operations)", "Ana Ruiz", "Head of Operations"],
      ["Jean-Luc O'Neil, Host", "Jean-Luc O'Neil", "Host"],
      ["Sam Hale, Jr., Host", "Sam Hale, Jr.", "Host"],
      ["Sam Hale, Jr.", "Sam Hale, Jr.", undefined],
      ["Ana Ruiz", "Ana Ruiz", undefined],
    ] as const)
      expect(readPerson(text), text).toEqual({ label, ...(description ? { description } : {}) });
  });

  it("knows a post nobody is in, whichever is written first", () => {
    for (const text of ["Vacant, Line cook", "TBH, Line cook", "Line cook (vacant)", "Open role - Line cook"]) expect(readPerson(text), text).toEqual({ label: "Vacant", description: "Line cook", status: "planned" });
  });

  it("writes one it reads the same", () => {
    for (const person of [{ label: "Ana Ruiz", description: "Head, Operations" }, { label: "Sam Hale, Jr.", description: "Host" }, { label: "Lee, Kim", description: "Host" }, { label: "Bo" }]) {
      const back = readPerson(writePerson(person));
      expect({ label: back.label, ...(back.description ? { description: back.description } : {}) }).toEqual(person);
    }
  });
});

describe("changing a chart", () => {
  const list = "- Ada Quist, Director\n  - Omar Haddad, Head baker\n    - Kit Moss, Baker\n    - Vacant, Night baker\n  - Grace Lim, Shop manager\n";

  it("is made from a list and gives it back", () => {
    const { template, rootId } = newTree(EMPTY_TEMPLATE, "org", parseOutline(list));
    expect(at(template, "omar-haddad")).toMatchObject({ kind: PERSON_KIND, label: "Omar Haddad", description: "Head baker" });
    expect(at(template, "vacant").status).toBe("planned");
    expect(outlineOf(template, rootId)).toBe(list);
  });

  it("adds somebody under, beside and over, in rows and in columns", () => {
    const row = chart("a: b c");
    const added = (t: DiagramTemplate, id: string, place: "under" | "before" | "after" | "over") => addTopic(t, id, place, { id: "new", label: "Zoe Kerr, Host" })!.template;
    expect(under(added(row, "c", "before"), "a")).toEqual(["b", "new", "c"]);
    expect(under(added(row, "c", "after"), "a")).toEqual(["b", "c", "new"]);
    expect(under(added(row, "b", "over"), "a")).toEqual(["new", "c"]);
    expect(under(added(row, "a", "under"), "a")).toEqual(["b", "c", "new"]);
    expect(at(added(row, "b", "under"), "new")).toMatchObject({ label: "Zoe Kerr", description: "Host" });
    const column = chart("a: b c / b: d e f g h i / c: j k l m n o");
    expect(under(added(column, "e", "before"), "b")).toEqual(["d", "new", "e", "f", "g", "h", "i"]);
    expect(under(added(column, "f", "after"), "b")).toEqual(["d", "e", "f", "new", "g", "h", "i"]);
    // A list under somebody goes after who is there, in the order it is in.
    expect(under(addTopics(row, parseOutline("- X\n- Y"), "a")!.template, "a")).toEqual(["b", "c", "x", "y"]);
  });

  it("moves a team with whoever leads it, and puts people in another order", () => {
    const t = chart("a: b c / b: d e");
    const moved = moveTopics(t, ["d"], "c", "under")!.template;
    expect([under(moved, "b"), under(moved, "c")]).toEqual([["e"], ["d"]]);
    expect(moveTopics(t, ["b"], "d", "under")).toBeNull();
    expect(under(reorderTopics(t, ["c", "b"])!.template, "a")).toEqual(["c", "b"]);
    const column = chart("a: b c / b: d e f g h i / c: j k l m n o");
    expect(under(reorderTopics(column, ["f", "e", "d", "g", "h", "i"])!.template, "b")).toEqual(["f", "e", "d", "g", "h", "i"]);
  });

  it("puts whoever joins somebody in their team, and leaves a team of their own", () => {
    const t = chart("a: b c / b: d e", { b: { team: "Kitchen" }, d: { team: "Kitchen" }, e: { team: "Night" }, c: { team: "Front" } });
    const team = (doc: DiagramTemplate, id: string) => at(doc, id).team;
    expect(team(addTopic(t, "d", "after", { id: "new" })!.template, "new")).toBe("Kitchen");
    expect(team(addTopic(t, "b", "after", { id: "new" })!.template, "new")).toBeUndefined();
    expect(team(addTopic(t, "d", "after", { id: "new", team: "Bar" })!.template, "new")).toBe("Bar");
    expect(team(addTopics(t, parseOutline("- X\n  - Y"), "c")!.template, "y")).toBe("Front");
    const moved = moveTopics(t, ["d", "e"], "c", "under")!.template;
    expect([team(moved, "d"), team(moved, "e")]).toEqual(["Front", "Night"]);
    // A whole team goes under another manager as the team it is, and only those of that manager's own change.
    const whole = moveTopics(t, ["b"], "c", "under")!.template;
    expect(["b", "d", "e"].map((id) => team(whole, id))).toEqual(["Kitchen", "Kitchen", "Night"]);
    expect(team(reorderTopics(t, ["e", "d"])!.template, "d")).toBe("Kitchen");
  });

  it("turns into a mind map and back, with everybody and every job", () => {
    const { template, rootId } = newTree(EMPTY_TEMPLATE, "org", parseOutline(list));
    const map = restyleTree(template, rootId, "mind");
    expect(treesOf(map.nodes, map.edges)[0]!.style).toBe("mind");
    expect(map.edges.every((e) => e.relation === "mind-branch")).toBe(true);
    const back = restyleTree(map, rootId, "org");
    expect(outlineOf(back, rootId)).toBe(list);
    // A map whose topics say both is read as people.
    const said = newTree(EMPTY_TEMPLATE, "mind", parseOutline(list));
    expect(at(restyleTree(said.template, said.rootId, "org"), "ada-quist-director")).toMatchObject({ label: "Ada Quist", description: "Director" });
  });

  it("folds who reports to somebody, and closes up round them", () => {
    const t = chart("a: b c / b: d e f");
    const shut = foldTopics(t, ["b"], true);
    expect([...foldedTopics(shut.nodes, shut.edges)].sort()).toEqual(["d", "e", "f"]);
    expect(at(shut, "c").x - at(shut, "b").x).toBeLessThan(at(t, "c").x - at(t, "b").x);
    expect(treeLooks(shut.nodes, shut.edges).nodes.get("b")!.folded).toBe(3);
  });

  it("walks to whoever is over, under or beside somebody", () => {
    const t = chart("a: b c / b: d e / c: f g");
    expect(["up", "down", "left", "right"].map((way) => topicToward(t, "b", way as "up"))).toEqual(["a", "d", undefined, "c"]);
    expect(topicToward(t, "e", "right")).toBe("f");
    expect(topicToward(t, "f", "up")).toBe("c");
    const column = chart("a: b c / b: d e f g h i / c: j k l m n o");
    expect([topicToward(column, "e", "up"), topicToward(column, "e", "down"), topicToward(column, "d", "up"), topicToward(column, "i", "down")]).toEqual(["d", "f", "b", undefined]);
  });

  it("reads where somebody is let go of: on a person, or between two", () => {
    const row = chart("a: b c");
    const boxes = new Map(row.nodes.map((n) => [n.id, n]));
    const on = (t: DiagramTemplate, id: string, fx: number, fy: number) => topicDropAt(t, new Map(t.nodes.map((n) => [n.id, n])), { x: at(t, id).x + at(t, id).w * fx, y: at(t, id).y + at(t, id).h * fy });
    expect(on(row, "b", 0.5, 0.5)).toEqual({ at: "b", place: "under" });
    expect(on(row, "b", 0.05, 0.5)).toEqual({ at: "b", place: "before", across: true });
    expect(on(row, "c", 0.97, 0.5)).toEqual({ at: "c", place: "after", across: true });
    expect(on(row, "a", 0.05, 0.5)).toEqual({ at: "a", place: "under" });
    expect(topicDropAt(row, boxes, { x: 4000, y: 4000 })).toBeNull();
    const column = chart("a: b c / b: d e f g h i / c: j k l m n o");
    expect(on(column, "e", 0.5, 0.1)).toEqual({ at: "e", place: "before" });
    expect(on(column, "e", 0.5, 0.9)).toEqual({ at: "e", place: "after" });
    expect(on(column, "e", 0.05, 0.5)).toEqual({ at: "e", place: "under" });
  });
});

describe("a very large chart", () => {
  const tree = (n: number, above: (i: number) => number, kind: string = PERSON_KIND, relation = "org-line") =>
    validateTemplate({ version: 1, nodes: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, label: `P ${i}`, kind })), edges: Array.from({ length: n - 1 }, (_, i) => ({ id: `e${i}`, source: `p${above(i + 1)}`, target: `p${i + 1}`, relation })) } as unknown as DiagramTemplate);
  it("of two thousand people under one is drawn, each clear of the rest", () => {
    const { nodes } = tree(2000, () => 0);
    const spots = new Set(nodes.map((n) => `${n.x},${n.y}`));
    expect(spots.size).toBe(2000);
  });
  it("of a thousand levels, one under another, is drawn too", () => {
    expect(tree(1000, (i) => i - 1).nodes).toHaveLength(1000);
    expect(tree(3000, (i) => i - 1, "mind-topic", "mind-branch").nodes).toHaveLength(3000);
  });
  it("finds dotted lines a way in a moment, or lets them run as any line does", () => {
    const from = performance.now();
    chart(Array.from({ length: 149 }, (_, i) => `p${i}: p${i + 1}`).join(" / "), {}, ["p75>p149", "p82>p138"]);
    expect(performance.now() - from).toBeLessThan(5000);
  });
});
