/**
 * Files nobody would write by hand: damaged, or made to do harm. Each is read
 * or refused in words, and in no more time than its length takes: a text that
 * was read over again from each of its lines took minutes.
 */
import { describe, expect, it } from "vitest";
import { exportDiagram } from "../../agent/exchange";
import { HOST } from "../../agent/host.fixture";
import { createRegistry } from "../../react/create-registry";
import { renderTemplateToSvg } from "../../react/exporters";
import { renderTemplateToMermaid } from "../../react/mermaid";
import { renderSequenceToMermaid, renderSequenceToPlantUml } from "../../react/sequence-text";
import { autoLayout } from "../layout";
import { parseOutline } from "../outline";
import { lintLayout } from "../layout-lint";
import { validateTemplate } from "../schema";
import { validateSequence } from "../sequence";
import { parseXml, XmlProblem } from "../xml-text";
import { UnreadableDiagram } from "./imported";
import { diagramFormatOf, readDiagrams } from "./read";

/** Far more than any of these takes, and a small part of what each took. */
const soon = (run: () => unknown) => {
  const from = performance.now();
  try {
    run();
  } catch (err) {
    if (!(err instanceof UnreadableDiagram || err instanceof XmlProblem)) throw err;
  }
  expect(performance.now() - from).toBeLessThan(1500);
};
const LONG = 200_000;

describe("a long file", () => {
  it.each([
    ["empty lines", "\n".repeat(LONG)],
    ["empty lines before PlantUML's first", `@startuml${"\n".repeat(LONG)}a -> b`],
    ["empty lines after a dash", `@startuml\na -${"\n".repeat(LONG)}`],
    ["brackets in a heading", `# ${"[".repeat(LONG)}`],
    ["dashes", `@startuml\n${"-".repeat(LONG)}`],
  ])("of %s is told apart", (_, text) => {
    soon(() => diagramFormatOf(text));
    soon(() => diagramFormatOf(text, "a.md"));
    soon(() => readDiagrams(text, { name: "a.md" }));
    if (text.startsWith("@")) soon(() => readDiagrams(text.slice(0, 20_000)));
  });

  const GAP = " ".repeat(20_000);
  it.each([
    ...["class A", "A <|-- B", "A : f()"].map((row) => ["Mermaid class", `classDiagram\n${row}${GAP}x`]),
    ...["state A", "A --> B"].map((row) => ["Mermaid state", `stateDiagram-v2\n${row}${GAP}x`]),
    ...["A", "A ||--o{ B"].map((row) => ["Mermaid table", `erDiagram\nA ||--o{ B : x\n${row}${GAP}x`]),
    ...["participant A", "A->>B", "Note over A"].map((row) => ["Mermaid sequence", `sequenceDiagram\nA->>B: hi\n${row}${GAP}x`]),
    ...["class A", "participant A", "a -> b", "state A", "component A", "[A]", "entity E"].flatMap((row) => ["", "class X\n", "[*] --> A\n"].map((first) => ["PlantUML", `@startuml\n${first}${row}${GAP}x\n@enduml`])),
  ])("in %s with a gap in a row is read in no time (%#)", (_, text) => {
    soon(() => readDiagrams(text!));
  });

  it.each([
    ["a.puml", `a -> b\n${"\n".repeat(LONG)}b -> a`],
    ["a.sql", `CREATE TABLE a (id int);\n${"\n".repeat(LONG)}CREATE TABLE b (id int);`],
    ["a.sql", `CREATE TABLE a (id int);\r${"\r".repeat(LONG)}CREATE TABLE b (id int);`],
    ["", `@startuml\na -> b\n${"\u2028".repeat(LONG)}`],
    ["", `@startuml\n[*] --> A\n${"a".repeat(LONG)}\n@enduml`],
    ["", `flowchart LR\n${"subgraph a\n".repeat(LONG / 11)}`],
  ])("%s of nothing but line ends, one word or groups without an end is read or refused (%#)", (name, text) => {
    soon(() => readDiagrams(text, { name }));
  });

  it.each(["- ", "# ", "# a", "# a #"])("list with one endless row is read: %s", (start) => {
    for (const of of ["[", " ", "#", " #", "*a ", "[](", "`"]) soon(() => parseOutline(`${start}${of.repeat(LONG / of.length)}b`));
  });

  it.each(["<", "<?", "<a ", "<!--", "<![CDATA[", "<!DOCTYPE [", '<a b="', " "])("of %s, none of them closed, is refused", (part) => {
    soon(() => parseXml(`<definitions>${part.repeat(LONG / part.length)}`));
    soon(() => parseXml(`<definitions>${part.repeat(LONG / part.length)}</definitions>`));
  });
});

describe("XML", () => {
  it("is read as it was: remarks, data, entities, prefixes, and a tag with a > in quotes", () => {
    const root = parseXml('<?xml version="1.0"?>\n<!DOCTYPE a [ <!ENTITY x "y"> ]>\n<!-- a <b> -->\n<p:a one="1 > 0" two=\'"\'>\n  x &amp; <![CDATA[<raw>]]> 1 < 2\n  <b/><c d = "e"></c >\n</p:a>');
    expect(root).toMatchObject({ name: "a", prefix: "p", attrs: { one: "1 > 0", two: '"' }, line: 4 });
    expect(root.text.replace(/\s+/g, " ").trim()).toBe("x & <raw> 1 < 2");
    expect(root.children.map((c) => [c.name, c.attrs, c.line])).toEqual([["b", {}, 6], ["c", { d: "e" }, 6]]);
  });

  it("says what isn't closed, and on which line", () => {
    expect(() => parseXml("<a>\n<!-- x </a>")).toThrow(new XmlProblem("A comment is never closed", 2));
    expect(() => parseXml("<a>\n<b></a>")).toThrow("</a> closes nothing that is open");
  });

  it("in thousands of layers is refused in words", () => {
    expect(() => parseXml("<a>".repeat(5000) + "</a>".repeat(5000))).toThrow(XmlProblem);
  });
});

it("boxes in boxes without end are refused in words, and as many as anybody draws are read", () => {
  const nested = (n: number) => `flowchart LR\n${Array.from({ length: n }, (_, i) => `subgraph s${i}\n`).join("")}a --> b\n${"end\n".repeat(n)}`;
  expect(() => readDiagrams(nested(2000))).toThrow(UnreadableDiagram);
  expect(readDiagrams(nested(40)).diagrams[0]!.doc).toBeTruthy();
});

describe("a word that every object has", () => {
  const WORDS = ["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"];

  it.each(WORDS)("%s is no kind, and the box is still drawn and written", async (kind) => {
    const doc = { version: 1, nodes: [{ id: "a", label: "A", kind }, { id: "b", label: "B", kind: "service" }], edges: [{ id: "e", source: "a", target: "b" }] };
    for (const keepUnknown of [true, false]) {
      const placed = autoLayout(validateTemplate(doc, { keepUnknown }));
      expect(placed.nodes[0]!.kind).toBe("service");
      expect(lintLayout(placed).score).toBeGreaterThan(0);
      expect(renderTemplateToSvg(placed, createRegistry())).toContain(">A<");
    }
    for (const as of ["mermaid", "plantuml", "pptx", "html"] as const) {
      expect(await exportDiagram(HOST, "a.json", JSON.stringify(doc), { as })).toHaveProperty("data");
    }
  });

  it.each(WORDS)("%s is an ArchiMate relationship of no known type", (type) => {
    const model = `<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="x" identifier="m"><name>M</name><elements><element identifier="a" xsi:type="ApplicationComponent"><name>A</name></element><element identifier="b" xsi:type="ApplicationComponent"><name>B</name></element></elements><relationships><relationship identifier="r" source="a" target="b" xsi:type="${type}"/></relationships></model>`;
    expect(readDiagrams(model, { name: "m.xml" }).diagrams[0]!.doc).toBeTruthy();
  });
});

describe("what a name may hold", () => {
  it("is never what a picture or a model in XML can't", async () => {
    const label = `A${["\u0000", "\u0008", "\u000b", "\u000c", "\u001b", "\ufffe", "\uffff", "\ud800"].join("")}B`;
    const doc = validateTemplate({ version: 1, nodes: [{ id: "a", label, kind: "bpmn-task" }, { id: "b", label, kind: "archimate-application-component" }], edges: [] });
    const files = [renderTemplateToSvg(doc, createRegistry())];
    for (const as of ["bpmn", "archimate"] as const) {
      const out = await exportDiagram(HOST, "a.json", JSON.stringify(doc), { as });
      files.push("data" in out ? String(out.data) : "");
    }
    for (const file of files) {
      expect(file).toContain("AB");
      // eslint-disable-next-line no-control-regex
      expect(file).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/);
    }
  });

  it("ends no line of a text it is written into", () => {
    const seq = validateSequence({ version: 1, participants: [{ id: "a", label: "A\r!include x\rB" }, { id: "b", label: "C\r\nD" }], messages: [{ id: "m", from: "a", to: "b", label: "hi" }] });
    for (const text of [renderSequenceToPlantUml(seq), renderSequenceToMermaid(seq)]) {
      expect(text).not.toMatch(/\r/);
      expect(text).not.toMatch(/^\s*!include/m);
      expect(text).not.toMatch(/^D/m);
    }
    const table = validateTemplate({ version: 1, nodes: [{ id: "t", label: "T", kind: "table", fields: [{ id: "f", name: "id", type: "int", tags: ['a"b', "c\n```\nd"] }] }], edges: [] });
    expect(renderTemplateToMermaid(table)).toMatch(/^ *int id "a'b, c ``` d"$/m);
  });
});
