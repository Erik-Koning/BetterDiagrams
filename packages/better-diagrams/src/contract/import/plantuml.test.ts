/** PlantUML of every type there is a reader for, in words of our own, and what is said of the rest. */
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { DiagramTemplate } from "../schema";
import type { SequenceTemplate } from "../sequence";
import { kindOfText, plantUmlTypeOf } from "./format-of";
import { UnreadableDiagram } from "./imported";
import { diagramFormatOf, noteText, readDiagrams } from "./read";

const dir = resolve(process.cwd(), "src/contract/import/fixtures/plantuml");
const fixture = (name: string) => readFileSync(resolve(dir, `${name}.puml`), "utf8");
const from = (text: string) => readDiagrams(text).diagrams[0]!;
const arch = (name: string) => from(fixture(name)).doc as DiagramTemplate;
const box = (doc: DiagramTemplate, label: string) => doc.nodes.find((n) => n.label === label)!;
const line = (doc: DiagramTemplate, source: string, target: string) => doc.edges.find((e) => e.source === box(doc, source).id && e.target === box(doc, target).id);

describe("which of PlantUML's diagrams a text is", () => {
  it.each([
    ["classes", "classes"], ["states", "states"], ["tables", "tables"], ["use-cases", "boxes"], ["components", "boxes"], ["mindmap", "mindmap"], ["wbs", "wbs"], ["sequence", "sequence"],
  ])("%s.puml", (name, type) => {
    expect(plantUmlTypeOf(fixture(name))).toBe(type);
    expect(diagramFormatOf(fixture(name))).toBe("plantuml");
    expect(kindOfText(fixture(name))).toBe(type === "sequence" ? "sequence" : "architecture");
  });

  it("isn't misled by what a message says", () => {
    for (const said of ["a -> b : call (x)", "a -> b : class Foo {", "a ->o b : <|-- up", "a -> b : [*] --> c", "database d\na -> d : state x", "entity e\nactor a\na -> e : hi", "file -> worker : read\nworker --> file : done", "participant File as file\nfile --> file : x", "state -> node : go"]) expect(plantUmlTypeOf(`@startuml\n${said}\n@enduml`), said).toBe("sequence");
  });
});

describe("every type, as somebody might write it", () => {
  it.each(readdirSync(dir).map((f) => f.replace(".puml", "")).sort())("%s.puml", (name) => {
    const { doc, said, notes, what } = from(fixture(name));
    expect(notes.map(noteText).filter((n) => /Couldn't read/.test(n))).toEqual([]);
    expect("nodes" in doc ? doc.nodes.length : doc.participants.length).toBeGreaterThan(2);
    expect({ what, said, notes: notes.map(noteText) }).toMatchSnapshot();
  });
});

describe("what comes of it", () => {
  it("classes: what is above each, what they hold, and which way a line means", () => {
    const doc = arch("classes");
    expect(doc.meta?.title).toBe("Lending library");
    expect(box(doc, "Item")).toMatchObject({ kind: "uml-class", tags: ["abstract"] });
    expect(box(doc, "Item").fields!.map((f) => [f.name, f.type, f.tags])).toEqual([["+ loanDays()", "int", ["abstract"]], ["- title", "String", undefined], ["count", "int", ["static"]], ["# shelf", "Shelf", undefined]]);
    expect(box(doc, "Playable").kind).toBe("uml-interface");
    expect(box(doc, "Format").fields!.map((f) => f.name)).toEqual(["PAPER", "HARDBACK"]);
    expect(box(doc, "Audio book").parentId).toBe(box(doc, "Catalogue").id);
    expect(line(doc, "Audio book", "Item")!.relation).toBe("uml-generalization");
    expect(line(doc, "Audio book", "Playable")!.relation).toBe("uml-realization");
    // The diamond is on the item, so the line runs from it.
    expect(line(doc, "Item", "Copy")).toMatchObject({ relation: "uml-aggregation", startLabel: "1", endLabel: "0..*", label: "copies" });
    expect(line(doc, "Printed ones only", "Book<T extends Format>")!.relation).toBe("uml-anchor");
  });

  it("tables: the key above the rule, types with spaces in them, and how many at each end", () => {
    const doc = arch("tables");
    expect(box(doc, "Member").fields!.map((f) => [f.name, f.type, f.key, f.required])).toEqual([["member_id", "number", "pk", true], ["full name", "varchar(80,2)", undefined, true], ["joined on", "timestamp with time zone", undefined, undefined]]);
    expect(line(doc, "Member", "loan")).toMatchObject({ startLabel: "1", endLabel: "0..*", label: "borrows", relation: "reference" });
  });

  it("states: open ones, those side by side, a history, and what is said of one", () => {
    const doc = arch("states");
    expect(box(doc, "Published")).toMatchObject({ kind: "state-frame", description: "seen by everybody" });
    expect(box(doc, "Draft").description).toBe("being written");
    expect(doc.nodes.filter((n) => n.kind === "group" && n.parentId === box(doc, "Published").id)).toHaveLength(2);
    expect(box(doc, "H").parentId).toBe(box(doc, "Live").parentId);
    expect(line(doc, "Waiting for review", "Draft")!.label).toBe("changes asked for");
  });

  it("use cases: who does what, in the system, and what a case includes or adds to", () => {
    const doc = arch("use-cases");
    expect(box(doc, "Front desk").kind).toBe("actor");
    expect(box(doc, "Sign in")).toMatchObject({ kind: "uml-usecase", parentId: box(doc, "Library").id });
    expect(line(doc, "Borrow a book", "Sign in")!.relation).toBe("uml-include");
    expect(line(doc, "Pay a fine", "Return a book")!.relation).toBe("uml-extend");
    expect(line(doc, "Honorary member", "Member")!.relation).toBe("uml-generalization");
    expect(line(doc, "Member", "Return a book")!.direction).toBe("none");
  });

  it("components and a deployment: each keyword's box, and what stands in what", () => {
    const doc = arch("components");
    expect(box(doc, "Order service")).toMatchObject({ kind: "uml-component", parentId: box(doc, "Server room").id, tags: ["Java"] });
    expect(box(doc, "Server room").kind).toBe("uml-node-frame");
    expect(box(doc, "Bank").kind).toBe("external");
    expect(line(doc, "shop.jar", "Server room")!.relation).toBe("uml-deploy");
  });

  it("a mind map by its marks or how far in it stands, and a breakdown with a line across", () => {
    const mind = arch("mindmap");
    expect(mind.nodes.every((n) => n.kind === "mind-topic")).toBe(true);
    expect(line(mind, "Food", "Cakes")).toBeDefined();
    expect(box(mind, "Drinks hot and cold")).toBeDefined();
    const indented = from("@startmindmap\n* root\n\t* one\n\t\t* deep\n\t* two\n@endmindmap").doc as DiagramTemplate;
    expect([line(indented, "root", "one"), line(indented, "one", "deep"), line(indented, "root", "two")].every(Boolean)).toBe(true);
    expect(line(arch("wbs"), "Pack", "Move")!.relation).toBe("mind-link");
  });

  it("a sequence: who is made and ended on the way, and what is told elsewhere", () => {
    const doc = from(fixture("sequence")).doc as SequenceTemplate;
    const who = (id: string) => doc.participants.find((p) => p.id === id)!;
    const said = (id: string | undefined) => doc.messages.find((m) => m.id === id)?.label;
    expect([said(who("Worker").from), said(who("Worker").to)]).toEqual(["new", "stop"]);
    expect([said(who("Mailer").from), said(who("Mailer").to)]).toEqual(["start", "letter"]);
    expect(doc.messages.filter((m) => m.style === "ref").map((m) => [m.from, m.to, m.label])).toEqual([["api", "Worker", "How stock is counted"], ["Customer", "Customer", "Track the\nparcel"]]);
    // Whoever ends is busy no more.
    expect(said(doc.activations!.find((a) => a.participant === "Worker")!.to)).toBe("stop");
  });

  it("says what a type it can't read is called", () => {
    expect(() => from("@startgantt\n[a] lasts 3 days\n@endgantt")).toThrow();
    expect(() => readDiagrams("@startgantt\n[a] lasts 3 days\n@endgantt", { name: "a.puml" })).toThrow(/a PlantUML Gantt chart can't be read here/);
    expect(() => readDiagrams("@startuml\nstart\n:Do it;\nstop\n@enduml", { name: "a.puml" })).toThrow(UnreadableDiagram);
  });
});
