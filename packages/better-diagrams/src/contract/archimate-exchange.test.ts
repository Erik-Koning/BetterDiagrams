/**
 * ArchiMate models in The Open Group's exchange file: out, in as another tool
 * wrote one, and out and in again.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ARCHIMATE_KINDS, ARCHIMATE_RELATIONS, archimateTypes } from "./archimate-elements";
import { ELEMENT_TYPES, exchangeProblems, RELATION_TYPES } from "./export/archimate-check.fixture";
import { renderTemplateToArchimate, writeArchimate } from "./export/archimate-xml";
import { diagramFormatOf, noteText, readDiagrams } from "./import/read";
import { NODE_KINDS, validateTemplate, type DiagramTemplate } from "./schema";

const LIBRARY = readFileSync(join(__dirname, "import/fixtures/library.archimate.xml"), "utf8");
const example = (name: string): DiagramTemplate => validateTemplate(JSON.parse(readFileSync(join(__dirname, "../../../../templates/examples/methods", `${name}.json`), "utf8")));
const read = (xml: string, name = "model.xml") => readDiagrams(xml, { name }).diagrams;
const back = (doc: DiagramTemplate) => read(renderTemplateToArchimate(doc))[0]!.doc as DiagramTemplate;
const make = (raw: object): DiagramTemplate => validateTemplate({ version: 1, edges: [], ...raw } as unknown as DiagramTemplate);
/** Where a line meets its boxes, and turns, is the router's to say again. */
const bare = ({ nodes, edges, ...doc }: DiagramTemplate) => ({ ...doc, nodes, edges: edges.map(({ start: _s, end: _e, points: _p, ...e }) => e) });

describe("the elements of the file", () => {
  it("each have a kind, and every kind its element", () => {
    const layered = ELEMENT_TYPES.filter((t) => !ARCHIMATE_KINDS[t]);
    expect(layered).toEqual([]);
    expect(Object.keys(ARCHIMATE_KINDS).filter((t) => !ELEMENT_TYPES.includes(t))).toEqual([]);
    expect(Object.keys(ARCHIMATE_RELATIONS).sort()).toEqual([...RELATION_TYPES].sort());
  });

  it("put what version 4 has once into the layer of who does it", () => {
    const { nodes, edges } = example("archimate-layers");
    const types = archimateTypes(nodes, edges);
    expect(types.get("handle")!.type).toBe("BusinessProcess");
    expect(types.get("claimsvc")!.type).toBe("ApplicationService");
    expect(types.get("handler")!.type).toBe("BusinessRole");
    const nested = make({ nodes: [{ id: "n", kind: "archimate-node-frame", label: "Host" }, { id: "p", kind: "archimate-process", label: "Back up", parentId: "n" }] });
    expect(archimateTypes(nested.nodes, nested.edges).get("p")!.type).toBe("TechnologyProcess");
  });
});

describe("out, and in again", () => {
  it.each(["archimate-layers", "archimate-nested"])("%s holds to the schema and comes back the same", (name) => {
    const doc = example(name);
    const xml = renderTemplateToArchimate(doc);
    expect(exchangeProblems(xml)).toEqual([]);
    expect(diagramFormatOf(xml, "a.xml")).toBe("archimate");
    expect(bare(back(doc))).toEqual(bare(doc));
  });

  it("a level down, a drill-in's boxes, what has no word in the file, and words that need escaping", () => {
    const doc = make({
      meta: { title: 'Shop & "stock"', description: "Two\nlines", routing: "orthogonal" },
      settings: { dataFields: [{ key: "cost", label: "Yearly cost", type: "number" }], legend: { show: false } },
      nodes: [
        { id: "app one", kind: "archimate-application-component", label: "Shop <1>", x: 100, y: 80, w: 220, h: 80, description: "Sells\nthings", data: { cost: 12, live: true, note: "a", more: { deep: [1] } }, team: "Web", status: "active", url: "https://example.com/a?b=1&c=2", tags: ["core", "eu"], fillColor: "#ff8800", opacity: 0.5, color: "#112233", threats: [{ id: "t", label: "Stolen card", severity: "high" }] },
        { id: "part", kind: "archimate-application-function", label: "Basket", parentId: "app one", x: 40, y: 40, w: 200, h: 80, wrap: true },
        { id: "part2", kind: "archimate-application-function", label: "Till", parentId: "app one", x: 400, y: 40, w: 200, h: 80, icon: "none" },
        { id: "note", kind: "text", label: "Only a note", x: -200, y: -40, w: 160, h: 40 },
        { id: "db", kind: "database", label: "Orders", x: 500, y: 80, w: 200, h: 80 },
        { id: "goal", kind: "archimate-goal", label: "Sell more", x: 500, y: 300, w: 200, h: 80 },
        { id: "empty", kind: "archimate-node-frame", label: "Nothing in it", x: 900, y: 80, w: 220, h: 160 },
      ],
      edges: [
        { id: "e1", source: "part", target: "part2", relation: "archimate-triggering", points: [[420, 200], [420, 260]] },
        { id: "e2", source: "app one", target: "db", label: "SQL", color: "rose", style: "dashed", data: { rate: 5 } },
        { id: "e3", source: "note", target: "app one", relation: "uml-anchor" },
        { id: "e4", source: "part2", target: "goal", relation: "archimate-influence", label: "+ faster" },
        { id: "e5", source: "app one", target: "goal", relation: "archimate-influence", label: "−−", start: { side: "bottom", t: 0.25 } },
      ],
    });
    const { xml, notes } = writeArchimate(doc);
    expect(exchangeProblems(xml)).toEqual([]);
    expect(xml).toContain('modifier="--"');
    expect(xml).toContain('modifier="+"');
    expect(read(xml)).toHaveLength(1);
    const again = back(doc);
    // Nothing stands left of the file's corner: the whole drawing moves, and all of it together.
    const top = again.nodes.find((n) => n.id === "note")!;
    expect([top.x, top.y]).toEqual([0, 0]);
    const moved = { ...doc, nodes: doc.nodes.map((n) => (n.parentId ? n : { ...n, x: n.x + 200, y: n.y + 40 })), edges: doc.edges.map((e) => (e.points ? { ...e, points: e.points.map(([x, y]) => [x + 200, y + 40]) } : e)) } as DiagramTemplate;
    const inOrder = <T extends { id: string }>(list: T[]) => [...list].sort((a, b) => a.id.localeCompare(b.id));
    expect(inOrder(again.nodes)).toEqual(inOrder(moved.nodes));
    // An end somebody put where it is stays there; the rest are the router's.
    const pinned = (edges: DiagramTemplate["edges"]) => edges.map(({ start, end, ...e }) => ({ ...e, start: start?.auto ? undefined : start, end: end?.auto ? undefined : end }));
    expect(inOrder(pinned(again.edges))).toEqual(inOrder(pinned(moved.edges)));
    expect(again.meta).toEqual(doc.meta);
    expect(again.settings).toEqual(doc.settings);
    expect(notes.join("\n")).toMatch(/Orders \(system software\)/);
    expect(notes.join("\n")).toMatch(/no ArchiMate relationship, and is written as an association/);
    expect(notes.join("\n")).toMatch(/A line runs between levels/);
  });

  it("says in the model what drawing one in another means, once", () => {
    const xml = renderTemplateToArchimate(example("archimate-nested"));
    expect(xml).toMatch(/source="handle" target="register" xsi:type="Composition"/);
    expect(xml).toMatch(/source="claims" target="intake" xsi:type="Assignment"/);
    // A junction is where lines meet, and part of nothing.
    expect(xml).not.toMatch(/target="either" xsi:type="(?:Composition|Assignment)"/);
  });

  it("an access goes the way its arrow does, or its words", () => {
    const access = (more: object) => /accessType="(\w+)"/.exec(renderTemplateToArchimate(make({ nodes: [{ id: "a", kind: "archimate-application-function", label: "A" }, { id: "b", kind: "archimate-data-object", label: "B" }], edges: [{ id: "e", source: "a", target: "b", relation: "archimate-access", ...more }] })))?.[1];
    expect(access({})).toBe("Write");
    expect(access({ label: "reads" })).toBe("Read");
    expect(access({ label: "reads and writes" })).toBe("ReadWrite");
    expect(access({ direction: "both", startHead: "open" })).toBe("ReadWrite");
    expect(access({ direction: "none", startHead: "open" })).toBe("Read");
  });

  it("is ours until another tool changes it: then what it says there is so", () => {
    const xml = renderTemplateToArchimate(example("archimate-layers"));
    const changed = xml.replace('identifier="handle" xsi:type="BusinessProcess"', 'identifier="handle" xsi:type="BusinessFunction"').replace("<name>Claim file</name>", "<name>Claim folder</name>");
    const doc = read(changed)[0]!.doc as DiagramTemplate;
    expect(doc.nodes.find((n) => n.id === "handle")!.kind).toBe("archimate-business-function");
    expect(doc.nodes.find((n) => n.id === "handler")!.kind).toBe("archimate-role");
    expect(doc.nodes.find((n) => n.id === "claim")!.label).toBe("Claim folder");
  });
});

describe("a model another tool wrote", () => {
  const diagrams = read(LIBRARY);
  const [lending, runs] = diagrams.map((d) => d.doc as DiagramTemplate);
  const at = (doc: DiagramTemplate, id: string) => doc.nodes.find((n) => n.id === id)!;
  const spot = (doc: DiagramTemplate, id: string) => {
    let n = at(doc, id);
    const r = { x: n.x, y: n.y, w: n.w, h: n.h };
    while (n.parentId) {
      n = at(doc, n.parentId);
      r.x += n.x;
      r.y += n.y;
    }
    return r;
  };

  it("is itself one that holds together", () => {
    expect(exchangeProblems(LIBRARY)).toEqual([]);
  });

  it("is a diagram for each view, named and described as there", () => {
    expect(diagrams.map((d) => d.name)).toEqual(["Lending", "What it runs on"]);
    expect(lending!.meta).toMatchObject({ title: "Lending", description: "From the desk to the database." });
    expect(at(lending!, "id-reader")).toMatchObject({ kind: "archimate-business-actor", label: "Reader", description: "Anybody with a card.\nChildren need a parent's." });
    expect(at(lending!, "id-lend").kind).toBe("archimate-business-process-frame");
    expect(at(lending!, "id-find").parentId).toBe("id-lend");
    expect(at(lending!, "in-the-cellar")).toMatchObject({ kind: "group", label: "In the cellar" });
    expect(at(lending!, "note")).toMatchObject({ kind: "uml-note", label: "The desk closes at five.\nLoans don't." });
    // A picture of another view opens it.
    expect(lending!.nodes.find((n) => n.url)).toMatchObject({ label: "What it runs on", url: "file:What it runs on" });
  });

  it("keeps each relationship's words and arrows, and each property", () => {
    const line = (id: string) => lending!.edges.find((e) => e.id === id)!;
    expect(line("id-r1")).toMatchObject({ source: "id-reader", target: "id-lend", relation: "archimate-triggering", label: "asks at the desk" });
    expect(line("id-r7")).toMatchObject({ relation: "archimate-access", direction: "none", startHead: "open" });
    expect(line("id-r7").endHead).toBeUndefined();
    expect(at(lending!, "id-system")).toMatchObject({ status: "active", data: { portfolioGroup: "Core", Cost: 12500 } });
    expect(lending!.settings!.dataFields).toEqual([{ key: "portfolioGroup", label: "Portfolio group" }, { key: "Cost", label: "Cost", type: "number" }].map((f) => expect.objectContaining(f)));
  });

  it("brings the one colour that says something, and not the tool's own", () => {
    expect(lending!.nodes.filter((n) => n.fillColor || n.color).map((n) => [n.id, n.fillColor])).toEqual([["id-stamp", "#ff8080"]]);
  });

  it("stands as it was drawn, with room for every name", () => {
    for (const doc of [lending!, runs!]) {
      for (const n of doc.nodes) {
        if (!n.parentId) continue;
        const p = at(doc, n.parentId);
        expect(n.x, n.id).toBeGreaterThanOrEqual(12);
        expect(n.y, n.id).toBeGreaterThanOrEqual(40);
        expect(n.x + n.w, n.id).toBeLessThanOrEqual(p.w - 8);
        expect(n.y + n.h, n.id).toBeLessThanOrEqual(p.h - 8);
      }
    }
    const [reader, lend, loan, system, note] = ["id-reader", "id-lend", "id-loan", "id-system", "note"].map((id) => spot(lending!, id));
    expect(reader!.x + reader!.w).toBeLessThan(lend!.x);
    expect(lend!.y + lend!.h).toBeLessThan(loan!.y);
    expect(loan!.y + loan!.h).toBeLessThan(system!.y);
    expect(reader!.y + reader!.h).toBeLessThan(note!.y);
  });

  it("says what isn't here as it was", () => {
    const notes = diagrams[0]!.notes.map(noteText).join("\n");
    expect(notes).toMatch(/as aggregation isn't kept/);
    expect(notes).toMatch(/its viewpoint is "Layered"/);
    expect(notes).toMatch(/A relationship to another relationship/);
    expect(notes).toMatch(/3 elements of the model are in none of its views, and not brought in: No queue at the desk, OrJunction, Branch in the park/);
    expect(diagrams[1]!.notes).toEqual([{ message: expect.stringMatching(/as assignment isn't kept/), line: expect.any(Number) }]);
  });

  it("without its views is all one diagram, in its folders", () => {
    const [one] = read(LIBRARY.replace(/<views>[\s\S]*<\/views>/, ""));
    const doc = one!.doc as DiagramTemplate;
    expect(one!.name).toBe("City library");
    expect(doc.nodes.filter((n) => n.kind === "group").map((n) => n.label)).toEqual(["Business", "Application", "What is kept", "Technology"]);
    expect(at(doc, "id-books").parentId).toBe("what-is-kept");
    expect(at(doc, "id-either").kind).toBe("archimate-or-junction");
    expect(doc.edges).toHaveLength(11);
    expect(doc.edges.find((e) => e.id === "id-r10")!.label).toBe("+");
    expect(doc.edges.find((e) => e.id === "id-r11")).toMatchObject({ endHead: "open", style: "solid" });
    expect(doc.edges.find((e) => e.id === "id-r11")!.direction).toBeUndefined();
  });

  it("goes out again as a model that holds together", () => {
    for (const d of diagrams) expect(exchangeProblems(renderTemplateToArchimate(d.doc as DiagramTemplate))).toEqual([]);
  });

  it("whose tool counts a box's place from the one round it reads the same", () => {
    const relative = LIBRARY.replace(/(elementRef="id-(?:find|stamp)" )x="(\d+)" y="(\d+)"/g, (_, a: string, x: string, y: string) => `${a}x="${Number(x) - 204}" y="${Number(y) - 12}"`).replace(/(elementRef="id-(?:system|books)" )x="(420|216)" y="288"/g, (_, a: string, x: string) => `${a}x="${Number(x) - 204}" y="36"`);
    expect(relative).not.toBe(LIBRARY);
    expect((read(relative)[0]!.doc as DiagramTemplate).nodes).toEqual(lending!.nodes);
  });
});

describe("what isn't one", () => {
  it("Archi's own file is told where its export is, and other XML is no diagram", () => {
    const own = '<?xml version="1.0"?>\n<archimate:model xmlns:xsi="x" xmlns:archimate="http://www.archimatetool.com/archimate" name="A"><folder name="Business"/></archimate:model>';
    expect(() => read(own, "a.archimate")).toThrow(/Model To Open Exchange File/);
    expect(diagramFormatOf("<project><modelVersion>4</modelVersion></project>", "pom.xml")).toBeNull();
    expect(diagramFormatOf('<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL">', "a.xml")).toBe("bpmn");
    expect(() => read(LIBRARY.replace("</views>", ""))).toThrow(/closes nothing|never closed/);
    expect(() => read('<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" identifier="m"><name>Nothing</name></model>')).toThrow(/there is nothing in this ArchiMate model/);
  });

  it("every built-in kind goes out as something the file has", () => {
    const doc = make({ nodes: [{ id: "a", kind: "archimate-goal", label: "Goal" }, ...NODE_KINDS.map((kind, i) => ({ id: `k${i}`, kind, label: kind }))] });
    expect(exchangeProblems(renderTemplateToArchimate(doc))).toEqual([]);
    expect(back(doc).nodes.map((n) => [n.id, n.kind])).toEqual(doc.nodes.map((n) => [n.id, n.kind]));
  });
});
