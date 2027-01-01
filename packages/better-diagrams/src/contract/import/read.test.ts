/** Diagrams in from other formats: every fixture read, by what comes of it, and what is said of the rest. */
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { DiagramTemplate } from "../schema";
import type { SequenceTemplate } from "../sequence";
import { UnreadableDiagram } from "./imported";
import { readList } from "./list";
import { diagramFormatOf, noteText, readDiagrams } from "./read";

const fixture = (name: string) => readFileSync(resolve(process.cwd(), "src/contract/import/fixtures", name), "utf8");
const read = (name: string) => readDiagrams(fixture(name), { name });
const one = (name: string) => read(name).diagrams[0]!;
const arch = (name: string) => one(name).doc as DiagramTemplate;
const from = (text: string) => readDiagrams(text).diagrams[0]!;
const boxes = (doc: DiagramTemplate) => Object.fromEntries(doc.nodes.map((n) => [n.id, n]));
const line = (doc: DiagramTemplate, source: string, target: string) => doc.edges.find((e) => e.source === source && e.target === target);

describe("which format a text is in", () => {
  it("goes by the file's name, then by what the text says", () => {
    expect(diagramFormatOf("anything", "a/b/flow.mmd")).toBe("mermaid");
    expect(diagramFormatOf("flowchart LR\n a --> b")).toBe("mermaid");
    expect(diagramFormatOf("---\ntitle: X\n---\nsequenceDiagram\n a->>b: hi")).toBe("mermaid");
    expect(diagramFormatOf("@startuml\na -> b : hi\n@enduml")).toBe("plantuml");
    expect(diagramFormatOf(fixture("order.bpmn"))).toBe("bpmn");
    expect(diagramFormatOf(fixture("shop.dbml"))).toBe("dbml");
    expect(diagramFormatOf(fixture("shop.prisma"))).toBe("prisma");
    expect(diagramFormatOf(fixture("postgres.sql"))).toBe("sql");
    expect(diagramFormatOf(fixture("notes.md"), "README.md")).toBe("markdown");
    expect(diagramFormatOf("Title,Status,Blocked by\nA,Todo,\nB,Todo,A")).toBe("tasks");
  });

  it("is none for a diagram of this editor's own, a list, or prose", () => {
    expect(diagramFormatOf('{"nodes":[],"edges":[]}', "x.json")).toBeNull();
    expect(diagramFormatOf("- a\n  - b", "list.md")).toBeNull();
    expect(diagramFormatOf("The graph shows how it went.")).toBeNull();
    // A document that was cut short is no mind map of its own lines, and a list that starts with a bracket is still one.
    const cut = '{"nodes":[{"id":"a","label":"A"},{"id":"b","lab';
    expect(readList(cut)).toBeNull();
    expect(() => readDiagrams(cut, { name: "x.json" })).toThrow(/it is JSON, and not a whole diagram/);
    for (const list of ["[a](b)\n[c](d)", "[ ] one\n[x] two", "[[Home]]\n[[Work]]"]) expect(readList(list)?.items, list).toBe(2);
    expect(() => readDiagrams("just words", { name: "a.txt" })).toThrow(/isn't in a format this reads: Mermaid, PlantUML/);
    expect(() => readDiagrams("sequenceDiagram\n")).toThrow("there is nothing in this Mermaid sequence diagram");
    expect(() => readDiagrams("classDiagram\n  ??? !!!\n")).toThrow(/line 2: Couldn't read/);
    expect(() => readDiagrams("# Notes\n\nNothing here.", { name: "a.md" })).toThrow(/no diagram in it/);
  });
});

describe("Mermaid", () => {
  it.each(["flow", "sequence", "classes", "er", "states", "gantt", "mindmap", "quadrant", "journey", "architecture", "c4", "wardley"])("reads the whole of %s.mmd", (name) => {
    const { doc, said } = one(`mermaid/${name}.mmd`);
    expect(said).not.toBe("nothing");
    const parts = "nodes" in doc ? doc.nodes.length : doc.participants.length;
    expect(parts).toBeGreaterThan(2);
    expect({ said, notes: one(`mermaid/${name}.mmd`).notes.map(noteText) }).toMatchSnapshot();
  });

  // One of everything the pages of Mermaid's own documentation show, in words of our own.
  const documented = readdirSync(resolve(process.cwd(), "src/contract/import/fixtures/mermaid-docs")).sort();
  it.each(documented)("reads what Mermaid documents: %s", (name) => {
    const { doc, said, notes } = one(`mermaid-docs/${name}`);
    expect("nodes" in doc ? doc.nodes.length : doc.participants.length).toBeGreaterThan(0);
    const all = notes.map(noteText);
    // The one thing in them that is wrong by Mermaid's own rules as well.
    expect(all.filter((n) => /Couldn't read/.test(n) && !/"3dX"/.test(n))).toEqual([]);
    expect({ said, notes: all }).toMatchSnapshot();
  });

  it("a flow chart: shapes, words on lines, chains, frames, classes and colours", () => {
    const { doc, what } = from(`flowchart TD
      A([Start]) --> B{Paid?}
      B -- yes --> C[(Orders)] & D[[Queue]]
      B -. no .-> E((End))
      subgraph Shop["The shop"]
        C
      end
      classDef hot fill:#f00
      class D hot
      click A "https://example.com" "Docs"`);
    expect(what).toBe("Mermaid flow chart");
    const n = boxes(doc as DiagramTemplate);
    expect(n.B).toMatchObject({ kind: "decision", label: "Paid?" });
    expect(n.C).toMatchObject({ kind: "database", label: "Orders" });
    expect(n.Shop).toMatchObject({ kind: "group", label: "The shop" });
    expect(n.C!.parentId).toBe("Shop");
    expect(n.A!.url).toBe("https://example.com");
    expect(line(doc as DiagramTemplate, "B", "D")).toMatchObject({ label: "yes" });
    expect(line(doc as DiagramTemplate, "B", "E")).toMatchObject({ label: "no", style: "dashed" });
    expect((doc as DiagramTemplate).settings).toMatchObject({ layout: { direction: "down" } });
  });

  it("a sequence: who, what, frames, notes and bars", () => {
    const seq = one("mermaid/sequence.mmd").doc as SequenceTemplate;
    expect(seq.participants.some((p) => p.kind === "actor")).toBe(true);
    expect(seq.fragments!.length).toBeGreaterThan(1);
    expect(seq.notes!.length).toBeGreaterThan(0);
  });

  it("an ER diagram: tables, their keys, and how many of each", () => {
    const { doc } = from("erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  CUSTOMER {\n    int id PK\n    string email UK \"How we reach them\"\n  }");
    const n = boxes(doc as DiagramTemplate);
    expect(n.CUSTOMER).toMatchObject({ kind: "table" });
    expect(n.CUSTOMER!.fields).toMatchObject([{ name: "id", type: "int", key: "pk" }, { name: "email", unique: true, description: "How we reach them" }]);
    expect(line(doc as DiagramTemplate, "CUSTOMER", "ORDER")).toMatchObject({ label: "places", startLabel: "1", endLabel: "0..*" });
  });

  it("states: a state with states of its own is drawn open round them", () => {
    const { doc } = from("stateDiagram-v2\n  [*] --> On\n  state On {\n    [*] --> Slow\n    Slow --> Fast : push\n  }\n  On --> [*]");
    const n = boxes(doc as DiagramTemplate);
    expect(n.On!.kind).toBe("state-frame");
    expect(n.Slow!.parentId).toBe("On");
    expect(line(doc as DiagramTemplate, "Slow", "Fast")!.label).toBe("push");
  });

  it("a Gantt chart: dates worked out, and what waits on what", () => {
    const { doc } = from("gantt\n  dateFormat YYYY-MM-DD\n  excludes weekends\n  section Build\n  First :a, 2027-01-07, 3d\n  Second :after a, 2d\n  Done :milestone, after a, 0d");
    const [first, second] = (doc as DiagramTemplate).nodes.filter((n) => n.kind === "task");
    expect(first).toMatchObject({ startDate: "2027-01-07", date: "2027-01-11" });
    expect(second).toMatchObject({ startDate: "2027-01-12", date: "2027-01-13" });
    expect((doc as DiagramTemplate).edges).toMatchObject([{ source: first!.id, target: second!.id }, { source: first!.id }]);
  });

  it("says which line it couldn't read, and reads the rest", () => {
    const { doc, notes } = from("flowchart LR\n  a --> b\n  )( what\n  b --> c");
    expect((doc as DiagramTemplate).nodes).toHaveLength(3);
    expect(notes.map(noteText)).toEqual([expect.stringMatching(/^line 3: Couldn't read/)]);
  });

  it("says so of a type that isn't one of this editor's", () => {
    expect(() => from('pie title Pets\n "Dogs" : 3')).toThrow(UnreadableDiagram);
    expect(() => from("gitGraph\n commit")).toThrow(/isn't a diagram this editor draws/);
  });
});

describe("a state's name", () => {
  it("may have a brace in it, and a state on one line still holds what is in its own", () => {
    const { doc, notes } = from('stateDiagram-v2\n  state "Wait {ms}" as a\n  state "Busy {n}" as c { [*] --> b }\n  [*] --> a\n  a --> c');
    expect(notes.map(noteText)).toEqual([]);
    const all = boxes(doc as DiagramTemplate);
    expect([all.a!.label, all.c!.label, all.b!.parentId]).toEqual(["Wait {ms}", "Busy {n}", "c"]);
  });
});

describe("schemas", () => {
  it("DBML: tables, groups, lists of values, and tables with many of each other", () => {
    const doc = arch("shop.dbml");
    expect(doc.nodes.filter((n) => n.kind === "table")).toHaveLength(6);
    expect(doc.nodes.filter((n) => n.kind === "enum")).toHaveLength(1);
    expect(doc.edges.some((e) => e.startLabel === "*" && e.endLabel === "*")).toBe(true);
  });

  it("DBML keeps a type as it is written, a list of one too", () => {
    const doc = from("Table a {\n  id int [pk]\n  tags text[] [not null]\n  total numeric(12,2)\n  state \"enum('new', 'paid')\"\n}").doc as DiagramTemplate;
    expect(doc.nodes[0]!.fields!.map((f) => f.type)).toEqual(["int", "text[]", "numeric(12,2)", "enum('new', 'paid')"]);
  });

  it("a table whose own name has a dot in it keeps its references, in DBML and in SQL", () => {
    const dbml = from('Table "raw.orders" {\n  id int [pk]\n}\nTable lines {\n  id int [pk]\n  order_id int [ref: > "raw.orders".id]\n}\nRef: lines.id > "raw.orders".id');
    const sql = from('CREATE TABLE "raw.orders" (id int PRIMARY KEY);\nCREATE TABLE lines (id int PRIMARY KEY, order_id int REFERENCES "raw.orders"(id));');
    // In SQL a quoted name with a dot is a schema and a table, as BigQuery writes them.
    for (const [{ doc, notes }, label, lines] of [[dbml, "raw.orders", 2], [sql, "orders", 1]] as const) {
      const { nodes, edges } = doc as DiagramTemplate;
      const orders = nodes.find((n) => n.label === label)!;
      expect(notes.map(noteText)).toEqual([]);
      expect(edges.map((e) => [e.source, e.target])).toEqual(Array(lines).fill(["lines", orders.id]));
    }
  });

  it("Prisma: what a relation is named for, and what it says to do on delete", () => {
    const doc = arch("shop.prisma");
    expect(doc.nodes.filter((n) => n.kind === "table").map((n) => n.label)).toEqual(expect.arrayContaining(["customers", "Order", "Product"]));
    expect(doc.nodes.find((n) => n.kind === "enum")!.fields!.map((f) => f.name)).toEqual(["BASIC", "GOLD"]);
  });

  it("SQL: a list of allowed values is a box, joined to the column that holds one", () => {
    const doc = from("CREATE TYPE mood AS ENUM ('ok', 'bad');\nCREATE TABLE people (id int PRIMARY KEY, feels mood);\nCOMMENT ON TYPE mood IS 'How it goes';").doc as DiagramTemplate;
    const list = doc.nodes.find((n) => n.kind === "enum")!;
    expect(list).toMatchObject({ label: "mood", description: "How it goes" });
    expect(list.fields!.map((f) => f.name)).toEqual(["ok", "bad"]);
    expect(doc.edges).toMatchObject([{ source: "people", target: list.id, startField: "feels" }]);
  });
});

describe("BPMN", () => {
  it("another tool's file: pools, lanes, what each element is, and where it stands", () => {
    const doc = arch("order.bpmn");
    const kinds = new Set(doc.nodes.map((n) => n.kind));
    for (const kind of ["group", "lane", "bpmn-start", "bpmn-task", "bpmn-end", "exclusive"]) expect(kinds, kind).toContain(kind);
    expect(doc.nodes.some((n) => n.x !== 0 || n.y !== 0)).toBe(true);
    expect(doc.edges.some((e) => e.relation === "bpmn-message")).toBe(true);
  });

  it("says what is wrong with one that isn't whole", () => {
    expect(() => readDiagrams("<bpmn:definitions", { name: "a.bpmn" })).toThrow(UnreadableDiagram);
  });
});

describe("Markdown with several", () => {
  it("each comes back named by the heading over it, its notes by the file's own lines", () => {
    const { format, diagrams, unread } = read("notes.md");
    expect(format).toBe("markdown");
    expect(diagrams.map((d) => [d.name, d.what])).toEqual([
      ["How an order goes", "Mermaid flow chart"],
      ["Who talks to whom", "PlantUML sequence diagram"],
      ["The tables", "SQL schema"],
      ["The tables 2", "Prisma schema"],
    ]);
    const at = diagrams[0]!.notes[0]!.line!;
    expect(fixture("notes.md").split("\n")[at - 1]).toContain("here )(");
    expect(unread.map(noteText)).toEqual(["line 22: a Mermaid pie chart isn't a diagram this editor draws"]);
  });

  it("a block of code that is no diagram is passed over", () => {
    expect(readDiagrams("```js\nconst a = 1\n```\n\n~~~mermaid\nflowchart LR\n a --> b\n~~~").diagrams).toHaveLength(1);
    expect(readDiagrams("1. First\n   ```mermaid\n   flowchart LR\n    a --> b\n   ```").diagrams).toHaveLength(1);
    expect(readDiagrams("::: mermaid\nflowchart LR\n a --> b\n:::").diagrams).toHaveLength(1);
  });
});
