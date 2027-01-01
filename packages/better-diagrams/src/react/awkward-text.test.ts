/**
 * What people really have in their files, and what somebody else could put in
 * one: names that are words of the format, text that takes a reader for ever,
 * a name with a new line in it, and everything a diagram can say of itself.
 */
import { describe, expect, it } from "vitest";
import { writeArchimate } from "../contract/export/archimate-xml";
import { renderTemplateToBpmn } from "../contract/export/bpmn-xml";
import { renderTemplateToDbml } from "../contract/export/dbml";
import { renderTemplateToSql } from "../contract/export/sql-ddl";
import { diagramFormatOf, noteText, readDiagrams } from "../contract/import/read";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";
import { validateSequence, type SequenceTemplate } from "../contract/sequence";
import { renderTemplateToC4Puml } from "./c4-plantuml";
import { renderTemplateToMermaid } from "./mermaid";
import { renderTemplateToPlantUml } from "./plantuml";
import { renderSequenceToMermaid, renderSequenceToPlantUml } from "./sequence-text";

const read = (text: string, name: string) => {
  const { doc, notes } = readDiagrams(text, { name }).diagrams[0]!;
  return { doc: doc as DiagramTemplate, said: doc as unknown as SequenceTemplate, notes: notes.map(noteText) };
};
const make = (raw: object): DiagramTemplate => validateTemplate({ version: 1, edges: [], ...raw } as unknown as DiagramTemplate);
/** Read in a moment, or the pattern that reads it has more ways than one to do so. */
const soon = (act: () => unknown) => {
  const from = performance.now();
  try {
    act();
  } catch {
    // That it can't be read is an answer too.
  }
  expect(performance.now() - from).toBeLessThan(2500);
};

describe("a text made to hold a reader up", () => {
  it("is still read at once", () => {
    soon(() => diagramFormatOf(`${"\n".repeat(40_000)}!`, "x.mmd"));
    soon(() => diagramFormatOf(`${"%% x\n \n".repeat(20_000)}!`, "x.txt"));
    soon(() => readDiagrams(`# ${"# ".repeat(30_000)}x\n\n\`\`\`mermaid\nflowchart LR\na-->b\n\`\`\``, { name: "x.md" }));
    soon(() => readDiagrams(`<!DOCTYPE ${"a".repeat(60_000)}`, { name: "x.bpmn" }));
    soon(() => readDiagrams(`<?xml version="1.0"?><!DOCTYPE a [${"x".repeat(60_000)}`, { name: "x.xml" }));
    soon(() => readDiagrams(`gantt\n  dateFormat ${"D".repeat(40)}X\n  A :a, ${"1".repeat(60)}, 3d`, { name: "x.mmd" }));
  });

  it("asks for a million lines and gets a note", () => {
    const names = (letter: string) => Array.from({ length: 400 }, (_, i) => `${letter}${i}`).join(" & ");
    const { doc, notes } = read(`flowchart LR\n  a0 --> b0\n  ${names("a")} --> ${names("b")}`, "x.mmd");
    expect(doc.edges).toHaveLength(1);
    expect(notes.join()).toContain("More than 20,000 lines, so the rest were left out");
  });

  it("puts a subgraph inside itself", () => {
    const { doc } = read("flowchart LR\n  subgraph a\n    subgraph a\n      x\n    end\n  end\n  a --> y", "x.mmd");
    const groups = doc.nodes.filter((n) => n.kind === "group");
    expect(groups).toHaveLength(2);
    expect(groups.filter((g) => !g.parentId)).toHaveLength(1);
    expect(doc.nodes.find((n) => n.label === "x")!.parentId).toBe(groups.find((g) => g.parentId)!.id);
  });
});

describe("names a program has for itself", () => {
  const NAMES = ["constructor", "toString", "__proto__", "hasOwnProperty", "valueOf"];
  it.each(NAMES)("%s is a name like any other", (name) => {
    expect(read(`flowchart LR\n  ${name} --> b`, "x.mmd").doc.nodes.map((n) => n.label)).toContain(name);
    expect(read(`stateDiagram-v2\n  ${name} --> b`, "x.mmd").doc.nodes.map((n) => n.label)).toContain(name);
    expect(read(`sequenceDiagram\n  ${name}->>b: ${name}`, "x.mmd").said.participants.map((p) => p.label)).toEqual([name, "b"]);
    expect(read(`classDiagram\n  class ${name}`, "x.mmd").doc.nodes.map((n) => n.label)).toEqual([name]);
    expect(read(`Table ${name} {\n  ${name} ${name}\n}`, "x.dbml").doc.nodes[0]!.fields![0]).toMatchObject({ name, type: name });
    expect(read(`model A {\n  id ${name}\n}`, "x.prisma").doc.nodes[0]!.fields![0]!.name).toBe("id");
    expect(() => read(`Name,Status\nWrite,${name}`, "x.csv")).not.toThrow();
    expect(diagramFormatOf(`${name} x`, "x.txt")).toBeNull();
  });
});

describe("a sequence's own words as names", () => {
  it("opens a frame whose condition has an arrow in it", () => {
    const { said } = read("sequenceDiagram\n  a->>b: go\n  alt order -> paid: yes\n    b->>a: ok\n  else order -> late\n    b->>a: no\n  end", "x.mmd");
    expect(said.fragments).toMatchObject([{ kind: "alt", label: "order -> paid: yes" }]);
    expect(said.participants.map((p) => p.label)).toEqual(["a", "b"]);
    expect(said.messages).toHaveLength(3);
  });
  it("and lets somebody be called one", () => {
    const { said } = read("sequenceDiagram\n  participant alt\n  participant b\n  alt->>b: go\n  loop->>b: again", "x.mmd");
    expect(said.participants.map((p) => p.label)).toEqual(["alt", "b", "loop"]);
    expect(said.fragments ?? []).toEqual([]);
  });
});

describe("a state called start", () => {
  it("is not the dot a machine starts from", () => {
    const { doc } = read("stateDiagram-v2\n  [*] --> start\n  start --> end1\n  end1 --> [*]", "x.mmd");
    expect(doc.nodes.map((n) => [n.label, n.kind]).filter(([, kind]) => kind === "state")).toEqual([["start", "state"], ["end1", "state"]]);
    expect(doc.nodes).toHaveLength(4);
    expect(doc.nodes.find((n) => n.label === "start")!.id).toBe("start");
  });
});

describe("a list with a column called Filled", () => {
  it("takes a no for an open post, and a yes for a person", () => {
    const { doc } = read("Name,Title,Manager,Filled\nAna,Lead,,Yes\nBo,Engineer,Ana,yes\n,Designer,Ana,No\n", "team.csv");
    expect(doc.nodes.map((n) => [n.label, n.status ?? "active"])).toEqual([["Ana", "active"], ["Bo", "active"], [expect.any(String), "planned"]]);
  });
});

describe("a name with a new line in it", () => {
  const shop = make({
    nodes: [
      { id: "a", label: "orders", kind: "table", fields: [{ id: "id", name: "id\nDROP TABLE x;", type: "int", key: "pk" }] },
      { id: "b", label: "tags\nDROP TABLE users;", kind: "table", fields: [{ id: "id", name: "id", type: "int", key: "pk" }] },
    ],
    edges: [{ id: "e", source: "a", target: "b", relation: "many-to-many", label: "tagged\nDROP TABLE users;" }],
  });
  it("doesn't go on as SQL after the remark it is in", () => {
    const sql = renderTemplateToSql(shop);
    // A name in quotes may have one in it, and is a name to the end of them.
    expect(sql.replace(/"[^"]*"/g, "name").split("\n").filter((row) => /^\s*DROP/.test(row))).toEqual([]);
    expect(sql).toContain("-- ");
  });
  it("stays inside its quotes in DBML", () => {
    const dbml = renderTemplateToDbml(shop);
    expect(dbml.split("\n").every((row) => (row.match(/"/g) ?? []).length % 2 === 0)).toBe(true);
    expect(read(dbml, "x.dbml").doc.nodes.filter((n) => n.kind === "table")).toHaveLength(2);
  });
});

describe("a backslash, as in a Windows path", () => {
  const PATH = "C:\\new\\table";
  const doc = (kind: string) => make({ meta: { title: PATH }, nodes: [{ id: "a", label: PATH, kind, description: PATH }, { id: "b", label: "B", kind }], edges: [{ id: "e", source: "a", target: "b", label: PATH }] });
  it.each([
    ["Mermaid", "service", renderTemplateToMermaid, "x.mmd"],
    ["Mermaid", "mind-topic", renderTemplateToMermaid, "x.mmd"],
    ["PlantUML", "uml-class", renderTemplateToPlantUml, "x.puml"],
    ["PlantUML", "state", renderTemplateToPlantUml, "x.puml"],
    ["PlantUML", "uml-component", renderTemplateToPlantUml, "x.puml"],
    ["PlantUML", "mind-topic", renderTemplateToPlantUml, "x.puml"],
    ["C4", "service", renderTemplateToC4Puml, "x.puml"],
  ] as const)("is no new line in %s of a %s", (_, kind, write, name) => {
    const back = read(write(doc(kind)), name).doc;
    const box = back.nodes.find((n) => n.label !== "B")!;
    expect([back.meta?.title, box.label, box.description, back.edges[0]!.label]).toEqual([PATH, PATH, PATH, PATH]);
  });
  it("is two of them for PlantUML, which draws one", () => {
    expect(renderTemplateToPlantUml(doc("uml-class"))).toContain('class "C:\\\\new\\\\table" as a');
  });
  it.each([["Mermaid", renderSequenceToMermaid, "x.mmd"], ["PlantUML", renderSequenceToPlantUml, "x.puml"]] as const)("nor in a sequence as %s", (_, write, name) => {
    const chat = validateSequence({ version: 1, meta: { title: PATH, description: "What it is for" }, participants: [{ id: "a", label: PATH, kind: "service" }, { id: "b", label: "two\nlines", kind: "service" }], messages: [{ id: "m", from: "a", to: "b", label: PATH, style: "sync" }] } as unknown as SequenceTemplate);
    const back = read(write(chat), name).said;
    expect(back.meta).toMatchObject({ title: PATH, description: "What it is for" });
    expect(back.participants.map((p) => p.label)).toEqual([PATH, "two\nlines"]);
    expect(back.messages[0]!.label).toBe(PATH);
  });
});

describe("a diagram's title and what it is about", () => {
  it.each([
    ["Mermaid", "mind-topic", renderTemplateToMermaid, "x.mmd"],
    ["Mermaid", "service", renderTemplateToMermaid, "x.mmd"],
    ["PlantUML", "uml-class", renderTemplateToPlantUml, "x.puml"],
    ["PlantUML", "org-person", renderTemplateToPlantUml, "x.puml"],
  ] as const)("are both there in %s of a %s", (_, kind, write, name) => {
    const doc = make({ meta: { title: "Our title", description: "What it is for" }, nodes: [{ id: "a", label: "A", kind }, { id: "b", label: "B", kind }], edges: [{ id: "e", source: "a", target: "b" }] });
    expect(read(write(doc), name).doc.meta).toMatchObject({ title: "Our title", description: "What it is for" });
  });
  it("are said only where the form has no place for them", () => {
    const doc = make({ meta: { title: "Our title" }, nodes: [{ id: "a", label: "A", kind: "service" }] });
    expect(renderTemplateToMermaid(doc)).not.toContain("%% title");
  });
});

describe("what a format says and a diagram has no place for", () => {
  it("is a note for the defaults of columns", () => {
    expect(read("CREATE TABLE a (id int PRIMARY KEY, at timestamp DEFAULT now(), n int DEFAULT 1);", "x.sql").notes.join()).toContain("The default value of 2 columns isn't brought in");
    expect(read("Table a {\n  id int [pk]\n  n int [default: 1]\n}", "x.dbml").notes.join()).toContain("The default value of one column isn't brought in");
    expect(read("CREATE TABLE a (id int PRIMARY KEY);", "x.sql").notes.join()).not.toContain("default");
  });
  it("is a note for a column a task has no place for", () => {
    expect(read("Name,Status,Shoe size,Empty\nWrite,Done,42,\n", "x.csv").notes.join()).toContain("A column a task has no place for: Shoe size");
  });
  it("is there after all for a DBML project and for C4's tags and links", () => {
    expect(read("Project shop {\n  database_type: 'PostgreSQL'\n  Note: 'All of the shop'\n}\nTable a {\n  id int [pk]\n}", "x.dbml").doc.meta).toMatchObject({ title: "shop", description: "All of the shop" });
    const { doc, notes } = read('@startuml\nContainer(a, "A", "Go", "Does it", $tags="planned+v1+core", $link="https://example.com/a", $sprite="go")\nContainer(b, "B")\nRel(a, b, "asks", "HTTP", "every minute")\n@enduml', "x.puml");
    expect(doc.nodes.find((n) => n.label === "A")).toMatchObject({ status: "planned", tags: ["v1", "core"], url: "https://example.com/a" });
    expect(notes.join()).toContain("A picture on a box isn't brought in");
    expect(notes.join()).toContain("What a relationship says beside its label");
  });
});

describe("a diagram in a file for other tools", () => {
  /** Everything a box and a line can say, on each. */
  const full = (kind: string, frame: string, relation: string) =>
    make({
      meta: { title: "a  b & <c>", description: "About it" },
      settings: { arrange: "flow", taskStates: true },
      nodes: [
        { id: "p", label: "Shop", kind: frame, x: 0, y: 0, w: 1200, h: 400 },
        { id: "x 1", label: 'He said "hi"\ntwice', kind, parentId: "p", x: 60, y: 80, description: "two  spaces", status: "planned", tags: ["pii", "a, b"], url: "https://example.com/a?b=1&c=2", team: "Core", data: { owner: "Ana", n: 4, Team: "x", list: [1, 2] }, color: "#336699", fillColor: "#ffeecc", icon: "star", fontSize: 16, assignees: ["Ana"], storyPoints: 3, textAlign: "left" },
        { id: "2", label: "constructor", kind, parentId: "p", x: 400, y: 80, color: "#336699" },
        { id: "note", label: "Mind this", kind: "uml-note", x: 700, y: 600 },
      ],
      edges: [
        { id: "l 1", source: "x 1", target: "2", label: "a  b", relation, tech: "HTTP & co", style: "dashed", color: "red", seq: 2, labelT: 0.7, points: [[300, 300], [340, 320]], start: { side: "top", t: 0.3 }, startLabel: "1", endLabel: "0..*" },
        { id: "l2", source: "2", target: "x 1", label: "", direction: "both", routing: "straight" },
        { id: "l3", source: "note", target: "x 1", label: "" },
      ],
    });
  const plain = (doc: DiagramTemplate) => {
    const { nodes, edges, ...rest } = JSON.parse(JSON.stringify(doc)) as DiagramTemplate;
    const by = <T extends { id: string }>(list: T[]) => Object.fromEntries(list.map((x) => [x.id, x]));
    // Which side a line leaves by is worked out again, unless somebody chose it.
    const end = (e: { auto?: boolean } | undefined) => (e?.auto === false ? e : undefined);
    return { ...rest, nodes: by(nodes), edges: by(edges.map((e) => ({ ...e, start: end(e.start), end: end(e.end) }))) };
  };
  it("comes back whole as BPMN", () => {
    const doc = full("bpmn-task", "group", "bpmn-conditional");
    expect(plain(read(renderTemplateToBpmn(doc), "x.bpmn").doc)).toEqual(plain(doc));
  });
  it("comes back whole as ArchiMate", () => {
    const doc = full("archimate-application-component", "group", "archimate-serving");
    expect(plain(read(writeArchimate(doc).xml, "x.xml").doc)).toEqual(plain(doc));
  });
});
