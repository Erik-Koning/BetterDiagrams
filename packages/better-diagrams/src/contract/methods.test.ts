import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { NODE_KINDS } from "./schema";
import { ICON_NAMES, KIND_SHAPES, buildSystemPrompt, defaultTextAlign, validateTemplate, type DiagramTemplate } from "./schema";
import { ALL_CLOUD_KIND_IDS } from "./cloud";
import { storesFields } from "./coverage";
import { levelLabelAt } from "./c4";
import { insertOnLine } from "./insert-on-line";
import { lintTemplate } from "./lint";
import { validateSequence } from "./sequence";
import { lintSequence } from "./sequence-lint";
import { methodNumbers } from "./method-numbers";
import { METHODS, METHOD_FAMILIES, METHOD_PACKS, METHOD_PACK_IDS, buildMethodPromptSections, mainMethod, methodRelationFor, methodsNamedIn, referencedMethods } from "./methods";
import { RELATION_KINDS, knownRelation, relationChange, relationTurned, resolveRelationKinds, sidesMeant } from "./relations";
import { NODE_SHAPES } from "./shapes";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const example = (name: string) => validateTemplate(JSON.parse(readFileSync(`${root}templates/examples/${name}.json`, "utf8")));
const packs = METHOD_PACK_IDS.map((id) => METHOD_PACKS[id]);
const kinds = packs.flatMap((p) => p.kinds.map((k) => ({ ...k, pack: p })));
const relations = packs.flatMap((p) => p.relations.map((r) => ({ ...r, pack: p })));
const doc = (nodes: object[], edges: object[] = []): DiagramTemplate => validateTemplate({ version: 1, nodes, edges });
const node = (id: string, kind: string, extra: object = {}) => ({ id, kind, label: id, ...extra });

describe("method packs", () => {
  it("have ids of their own, spelled with their pack's prefix", () => {
    const ids = [...kinds, ...relations].map((k) => k.id);
    expect(new Set(ids).size).toBe(ids.length);
    const taken = new Set<string>([...NODE_KINDS, ...ALL_CLOUD_KIND_IDS, ...Object.keys(RELATION_KINDS)]);
    for (const k of [...kinds, ...relations]) {
      expect(k.id.startsWith(k.pack.prefix), k.id).toBe(true);
      expect(taken.has(k.id), k.id).toBe(false);
    }
  });

  it("use only icons and silhouettes there are", () => {
    for (const k of kinds) {
      if (k.icon) expect(ICON_NAMES, k.id).toContain(k.icon);
      if (k.shape) expect(NODE_SHAPES, k.id).toContain(k.shape);
      expect(KIND_SHAPES[k.id], k.id).toBe(k.shape);
    }
  });

  it("are valid data with no registry, and centre their words where the notation does", () => {
    const t = doc(kinds.map((k) => node(k.id, k.id)));
    expect(t.nodes.map((n) => n.kind)).toEqual(kinds.map((k) => k.id));
    expect(defaultTextAlign("dfd-process")).toBe("center");
    expect(defaultTextAlign("uml-class")).not.toBe("center");
  });

  it("store no columns, so the data-model checks pass a class by; a data store with rows does", () => {
    const fields = [{ id: "a", name: "customer_id", type: "x" }];
    for (const k of kinds.filter((x) => x.record)) expect(storesFields({ id: "n", kind: k.id, fields } as never), k.id).toBe(false);
    expect(storesFields({ id: "n", kind: "dfd-store", fields } as never)).toBe(true);
  });
});

describe("a pack's lines", () => {
  it("are dressed as they are read, unless the document dresses them itself", () => {
    const nodes = [node("a", "uml-class"), node("b", "uml-class")];
    const [plain, own] = doc(nodes, [
      { source: "a", target: "b", relation: "uml-realization" },
      { source: "a", target: "b", relation: "uml-realization", style: "solid", color: "rose" },
    ]).edges;
    expect(plain).toMatchObject({ style: "dashed", endHead: "triangle" });
    expect(own).toMatchObject({ style: "solid", color: "rose" });
    expect(own!.endHead).toBeUndefined();
  });

  it("keep the one thing said of them, and take the rest from their kind", () => {
    const nodes = [node("a", "uml-class"), node("b", "uml-class")];
    const [coloured, dotted] = doc(nodes, [
      { source: "a", target: "b", relation: "uml-realization", color: "rose" },
      { source: "a", target: "b", relation: "uml-realization", style: "dotted" },
    ]).edges;
    expect(coloured).toMatchObject({ color: "rose", style: "dashed", endHead: "triangle" });
    expect(dotted).toMatchObject({ style: "dotted", endHead: "triangle" });
  });

  it("say their word beside the words they are given, once", () => {
    const words = packs.flatMap((p) => p.relations).filter((r) => r.keyword);
    expect(words.length).toBeGreaterThan(0);
    const { id, keyword } = words[0]!;
    const line = (label: string) => doc([node("a", "service"), node("b", "service")], [{ source: "a", target: "b", relation: id, label }]);
    expect(line("").edges[0]!.label).toBe(keyword);
    expect(line("[overdue]").edges[0]!.label).toBe(`${keyword} [overdue]`);
    expect(line(`${keyword} twice`).edges[0]!.label).toBe(`${keyword} twice`);
    expect(validateTemplate(line("[overdue]")).edges[0]!.label).toBe(`${keyword} [overdue]`);
  });

  it("enter an IDEF0 function on the side that says what they are", () => {
    const nodes = [node("a", "idef0-function"), node("b", "idef0-function")];
    const side = (relation: string) => doc(nodes, [{ source: "a", target: "b", relation }]).edges[0]!.end?.side;
    expect(["idef0-input", "idef0-control", "idef0-mechanism"].map(side)).toEqual(["left", "top", "bottom"]);
    expect(["left", "top", "bottom", undefined].map((s) => methodRelationFor("idef0-boundary", "idef0-function", s as never))).toEqual(["idef0-input", "idef0-control", "idef0-mechanism", "idef0-input"]);
    expect(methodRelationFor("service", "idef0-function", "top")).toBeUndefined();
  });

  it("have their sides back when something that makes lines leaves them out", () => {
    const t = doc([node("a", "idef0-function"), node("b", "idef0-function", { x: 420, y: 260 })], [{ id: "e", source: "a", target: "b", relation: "idef0-control" }]);
    const split = validateTemplate(insertOnLine(t, "e", { node: { id: "new", kind: "idef0-function", label: "New" } })!.template);
    expect(split.edges.map((e) => [e.source, e.target, e.start?.side, e.end?.side])).toEqual([["a", "new", "right", "top"], ["new", "b", "right", "top"]]);
    // One somebody placed is left alone, and so is any other line.
    const own = doc(t.nodes, [{ source: "a", target: "b", relation: "idef0-control", style: "solid", color: "amber", end: { side: "left", t: 0.2 } }, { source: "a", target: "b" }]);
    expect(own.edges[0]!.end).toEqual({ side: "left", t: 0.2 });
    expect(own.edges[1]!.end).toBeUndefined();
  });

  it("mean what the side their end is put on says, and go back to it when let go of", () => {
    const f = { source: "idef0-function", target: "idef0-function" };
    const control = doc([node("a", "idef0-function"), node("b", "idef0-function")], [{ source: "a", target: "b", relation: "idef0-control" }]).edges[0]!;
    // Put on the left by hand it is an input, and stays where it was put.
    const moved = { ...control, end: { side: "left" as const, t: 0.3 } };
    expect({ ...moved, ...sidesMeant(moved, f) }).toMatchObject({ relation: "idef0-input", color: "slate", end: { side: "left", t: 0.3 }, start: { side: "right" } });
    // Along the same side, or out of the right where nothing comes in, it is what it was.
    for (const end of [{ side: "top" as const, t: 0.9 }, { side: "right" as const }]) expect(sidesMeant({ ...control, end }, f)).toEqual({});
    // Dropped on another box: its end was let go of.
    const { end: _end, ...loose } = control;
    expect(sidesMeant(loose, f)).toEqual({ end: { side: "top", auto: true } });
    expect(sidesMeant(loose, { ...f, target: "idef0-boundary" })).toMatchObject({ relation: "idef0-output", color: "emerald" });
    // Any other line's side is only where it is.
    expect(sidesMeant({ relation: "uml-dependency", end: { side: "left" } }, { source: "uml-class", target: "uml-class" })).toEqual({});
    expect(sidesMeant({ end: { side: "left" } }, f)).toEqual({});
  });

  it("turn round with their direction, and take what a person gave an end with its box", () => {
    const swap = (e: DiagramTemplate["edges"][number]) => ({ ...e, source: e.target, target: e.source, start: e.end, end: e.start, startHead: e.endHead, endHead: e.startHead, startBadge: e.endBadge, endBadge: e.startBadge });
    const turn = (a: string, b: string, edge: object) => {
      const e = doc([node("a", a), node("b", b)], [{ source: "a", target: "b", ...edge }]).edges[0]!;
      return relationTurned(e, swap(e), { source: b, target: a })!;
    };
    expect(turn("idef0-function", "idef0-function", { relation: "idef0-control" })).toMatchObject({ relation: "idef0-control", start: { side: "right" }, end: { side: "top" } });
    expect(turn("idef0-boundary", "idef0-function", { relation: "idef0-control" })).toMatchObject({ relation: "idef0-output", start: { side: "right" } });
    expect(turn("idef0-function", "idef0-boundary", { relation: "idef0-output" })).toMatchObject({ relation: "idef0-input", end: { side: "left" } });
    const realizes = turn("uml-class", "uml-interface", { relation: "uml-realization" });
    expect(realizes.endHead).toBe("triangle");
    expect(realizes.startHead).toBeUndefined();
    const badge = { text: "!", shape: "circle" };
    expect(turn("uml-class", "uml-class", { relation: "uml-realization", startBadge: badge }).endBadge).toMatchObject({ text: "!" });
    const e = doc([node("a", "table"), node("b", "table")], [{ source: "a", target: "b", relation: "composition" }]).edges[0]!;
    expect(relationTurned(e, swap(e), { source: "table", target: "table" })).toBeUndefined();
  });

  it("take off what the last kind put on, and leave the rest", () => {
    const t = doc([node("a", "ddd-context"), node("b", "ddd-context")], [{ source: "a", target: "b", relation: "ddd-shared-kernel", label: "money" }]);
    const change = relationChange(t.edges[0]!, knownRelation("ddd-separate-ways")!, knownRelation("ddd-shared-kernel"));
    const next = { ...t.edges[0]!, ...change };
    expect([next.startBadge?.text, next.endBadge?.text]).not.toContain("SK");
    expect(next.label).toBe("money");
  });

  it("are known to a registry but not in its list, which a host may show whole", () => {
    const { kinds: known, order } = resolveRelationKinds(undefined);
    for (const r of relations) {
      expect(known[r.id], r.id).toBeDefined();
      expect(order).not.toContain(r.id);
    }
    expect(resolveRelationKinds({ "gsn-supported-by": null }).kinds["gsn-supported-by"]).toBeUndefined();
  });
});

describe("which methods", () => {
  it("a document uses, and which it is mostly drawn with", () => {
    const t = doc([node("a", "dfd-process"), node("b", "dfd-store"), node("c", "service")], [{ source: "a", target: "c", relation: "tt-facilitating" }]);
    expect(referencedMethods(t)).toEqual(["dfd", "team-topologies"]);
    expect(mainMethod(t)?.id).toBe("dfd");
    expect(mainMethod(doc([node("a", "service")]))).toBeUndefined();
  });

  it("a request names", () => {
    expect(methodsNamedIn("Draw an IDEF0 of our intake")).toEqual(["idef0"]);
    expect(methodsNamedIn("threat model the checkout, as a data flow diagram")).toEqual(["dfd"]);
    expect(methodsNamedIn("draw our checkout service")).toEqual([]);
  });

  it("the prompt teaches: none unless asked", () => {
    const base = buildSystemPrompt();
    for (const k of kinds) expect(base.includes(k.id), k.id).toBe(false);
    expect(buildMethodPromptSections([])).toBe("");
    const section = buildMethodPromptSections(["idef0", "nonsense"]);
    for (const k of [...METHOD_PACKS.idef0.kinds, ...METHOD_PACKS.idef0.relations]) expect(section).toContain(k.id);
  });
});

describe("methodNumbers", () => {
  it("numbers functions and processes by their order, the whole subject first", () => {
    const f = (id: string, parentId?: string) => node(id, "idef0-function", parentId ? { parentId } : {});
    const t = doc([f("whole"), f("x", "whole"), f("y", "whole"), f("x1", "x"), f("x2", "x")]);
    expect(Object.fromEntries(methodNumbers(t))).toEqual({ whole: "A0", x: "A1", y: "A2", x1: "A11", x2: "A12" });
    const p = (id: string, parentId?: string) => node(id, "dfd-process", parentId ? { parentId } : {});
    const d = doc([p("one"), node("frame", "group"), p("two", "frame"), p("in", "two")]);
    expect(Object.fromEntries(methodNumbers(d))).toEqual({ one: "1", two: "2", in: "2.1" });
    expect(methodNumbers(doc([node("a", "service")])).size).toBe(0);
  });

  it("names the levels the way the method does", () => {
    const t = example("methods/idef0-order-fulfilment");
    expect(levelLabelAt(t, 0)).toBe("A-0 · Context");
    expect(levelLabelAt(t, 1, {}, "fulfil")).toBe("A0 · Decomposition");
    expect(levelLabelAt(doc([node("s", "dfd-process"), node("e", "dfd-entity")]), 0)).toBe("Level 0 · Context");
  });
});

describe("the checks", () => {
  const found = (t: DiagramTemplate, rule: string) => lintTemplate(t).filter((f) => f.rule === rule);

  it("IDEF0: a control, an output, and three to six functions", () => {
    const t = doc([node("w", "idef0-function"), node("a", "idef0-function", { parentId: "w" }), node("b", "idef0-function", { parentId: "w" })], [{ source: "a", target: "b", relation: "idef0-control" }]);
    expect(found(t, "idef0-arrows").map((f) => f.message)).toEqual(['"w" has no control and no output', '"a" has no control', '"b" has no output']);
    expect(found(t, "idef0-box-count")).toHaveLength(1);
  });

  it("data flow: through a process, in and out, and said at a boundary", () => {
    const t = doc(
      [node("e", "dfd-entity"), node("z", "group"), node("p", "dfd-process", { parentId: "z" }), node("s", "dfd-store", { parentId: "z" })],
      [{ source: "e", target: "s", label: "x", tech: "TLS" }, { source: "e", target: "p", label: "y" }],
    );
    expect(found(t, "dfd-flow")).toHaveLength(1);
    expect(found(t, "dfd-process-balance").map((f) => f.message)).toEqual(['"p" takes data in and gives none out']);
    expect(found(t, "dfd-boundary").map((f) => f.message)).toEqual(['"e" → "p" crosses "z", and doesn\'t say how it is protected']);
  });

  it("counts every frame as a trust boundary until one is marked, then only those", () => {
    const nodes = (marked: object) => [
      node("e", "dfd-entity"),
      node("office", "group"),
      node("p", "dfd-process", { parentId: "office" }),
      node("vault", "group", marked),
      node("s", "dfd-store", { parentId: "vault" }),
    ];
    const lines = [{ source: "e", target: "p", label: "y" }, { source: "p", target: "s", label: "z" }];
    const said = (marked: object) => found(doc(nodes(marked), lines), "dfd-boundary").map((f) => f.message.split(",")[0]);
    expect(said({})).toEqual(['"e" → "p" crosses "office"', '"p" → "s" crosses "office" and "vault"']);
    expect(said({ trustBoundary: true })).toEqual(['"p" → "s" crosses "vault"']);
    // Only a frame can be one, and it survives a save.
    const kept = validateTemplate(doc([node("a", "service", { trustBoundary: true }), node("g", "group", { trustBoundary: true })]));
    expect(kept.nodes.map((n) => n.trustBoundary)).toEqual([undefined, true]);
  });

  it("GSN and fault trees: evidence under a claim, causes under a gate", () => {
    const t = doc([node("g", "gsn-goal"), node("later", "gsn-goal", { tags: ["undeveloped"] }), node("or", "ft-or"), node("c", "ft-basic")], [{ source: "or", target: "c" }]);
    expect(found(t, "gsn-unsupported").map((f) => f.nodeIds)).toEqual([["g"]]);
    expect(found(t, "ft-gate-causes")).toHaveLength(1);
    expect(found(doc([node("g", "gsn-goal", { tags: ["lint-ignore"] })]), "gsn-unsupported")).toEqual([]);
  });
});

describe("the catalogue", () => {
  it("has a family, and an example that is there and uses its pack, for every method that says so", () => {
    expect(new Set(METHODS.map((m) => m.id)).size).toBe(METHODS.length);
    for (const m of METHODS) {
      expect(METHOD_FAMILIES).toContain(m.family);
      if (!m.example) continue;
      const raw = JSON.parse(readFileSync(`${root}templates/examples/${m.example}.json`, "utf8")) as { nodes?: unknown };
      if (m.pack) expect(referencedMethods(validateTemplate(raw)), m.id).toContain(m.pack);
      else expect(raw, m.id).toBeTruthy();
    }
    for (const id of METHOD_PACK_IDS) expect(METHODS.some((m) => m.pack === id), id).toBe(true);
  });

  it("is what the README lists", () => {
    const readme = readFileSync(`${root}README.md`, "utf8");
    expect(readme).toContain(`\n${METHODS.length} methods and notations, in ${new Set(METHODS.map((m) => m.family)).size} families.`);
    for (const m of METHODS) expect(readme, m.id).toContain(`| **${m.name}** | ${m.use} | ${m.how}`);
  });

  it("has examples with nothing for the checks to say, that read back as they were written", () => {
    for (const file of readdirSync(`${root}templates/examples/methods`)) {
      const raw = JSON.parse(readFileSync(`${root}templates/examples/methods/${file}`, "utf8")) as DiagramTemplate;
      if ("participants" in raw) {
        const sequence = validateSequence(raw);
        expect(JSON.parse(JSON.stringify(sequence)), file).toEqual(raw);
        expect(lintSequence(sequence), file).toEqual([]);
        continue;
      }
      const t = validateTemplate(raw);
      expect(JSON.parse(JSON.stringify(t)), file).toEqual(raw);
      // A threat model with nothing left to decide would show nobody what one is for.
      expect(lintTemplate(t).filter((f) => f.rule !== "threat-open").map((f) => `${f.rule}: ${f.message}`), file).toEqual([]);
    }
  });
});
