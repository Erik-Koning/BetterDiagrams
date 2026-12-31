/** What is exported as text opens again as the same diagram: every one of the examples this package ships. */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { renderTemplateToBpmn } from "../contract/export/bpmn-xml";
import { renderTemplateToDbml } from "../contract/export/dbml";
import { renderTemplateToSql } from "../contract/export/sql-ddl";
import { noteText, readDiagrams } from "../contract/import/read";
import { hiddenInline, validateTemplate, visibleElements, type DiagramTemplate } from "../contract/schema";
import { validateSequence, type SequenceTemplate } from "../contract/sequence";
import { renderTemplateToMermaid } from "./mermaid";
import { renderTemplateToPlantUml } from "./plantuml";
import { renderSequenceToMermaid } from "./sequence-text";
import { renderTemplateToMarkdown } from "./text-exports";

const EXAMPLES = resolve(process.cwd(), "../../templates/examples");
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : f.endsWith(".json") ? [join(dir, f)] : []));
const raw = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const docs = files(EXAMPLES).map((file) => ({ name: file.slice(EXAMPLES.length + 1), doc: raw(file) }));
const architectures = docs.filter(({ doc }) => Array.isArray(doc.nodes)).map(({ name, doc }) => ({ name, doc: validateTemplate(doc) }));
const sequences = docs.filter(({ doc }) => Array.isArray(doc.participants)).map(({ name, doc }) => ({ name, doc: validateSequence(doc) }));

const words = (text: unknown) => String(text ?? "").replace(/\s+/g, " ").trim();
const near = (value: unknown) => JSON.stringify(value ?? null, (_, v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

/** What of a document's settings is more than how it looks. */
const KEPT = ["arrange", "taskStates", "capacity", "baseline", "dataFields", "notation"] as const;
/** The values a box keeps that are a word or a number each: the rest is some program's. */
const plainOf = (data: Record<string, unknown> | undefined) => {
  const plain = Object.entries(data ?? {}).filter(([, v]) => typeof v !== "object");
  return plain.length ? Object.fromEntries(plain) : null;
};

/** A diagram as what it says, box by box and line by line, whatever its boxes are called inside. */
function sayings(doc: DiagramTemplate): string[] {
  const by = new Map(doc.nodes.map((n) => [n.id, n]));
  const name = (id: string | null | undefined) => (id ? words(by.get(id)?.label) || by.get(id)?.kind : "");
  return [
    ...doc.nodes.map((n) => `box ${words(n.label)} | ${n.kind} in ${name(n.parentId)} | ${words(n.description)} | ${n.icon === "none" ? "" : (n.icon ?? "")} | ${near([n.date, n.startDate, n.done, n.stage, n.priority, n.status, n.tags, n.team, n.assignees, n.storyPoints, n.markers, n.at, plainOf(n.data)])} | ${(n.fields ?? []).map((f) => near([f.name, f.type, f.key, f.required, f.unique, f.tags, f.description])).join()}`),
    ...doc.edges.map((e) => `line ${name(e.source)} -> ${name(e.target)} | ${words(e.label)} | ${near([e.relation, e.direction, e.seq, e.startLabel, e.endLabel, e.dependency, e.lag])}`),
    `set ${near(KEPT.map((key) => doc.settings?.[key]))}`,
  ].sort();
}

/** The one level a picture shows: a line to what is inside a box is drawn to the box. */
function shown(doc: DiagramTemplate): DiagramTemplate {
  const hidden = hiddenInline(doc);
  const visible = visibleElements(doc);
  const parent = new Map(doc.nodes.map((n) => [n.id, n.parentId]));
  const up = (id: string): string => (hidden.has(id) ? up(parent.get(id)!) : id);
  return {
    ...doc,
    nodes: doc.nodes.filter((n) => !hidden.has(n.id) && visible.nodes.has(n.id)),
    edges: doc.edges.filter((e) => visible.edges.has(e.id)).flatMap((e) => (e.source !== e.target && up(e.source) === up(e.target) ? [] : [{ ...e, source: up(e.source), target: up(e.target) }])),
  };
}

describe("out as Mermaid and in again", () => {
  it.each(architectures)("$name", ({ name, doc }) => {
    const text = renderTemplateToMermaid(doc);
    const { diagrams } = readDiagrams(text, { name: "x.mmd" });
    expect(diagrams[0]!.notes.map(noteText).filter((n) => !/more inside it/.test(n)), name).toEqual([]);
    expect(sayings(diagrams[0]!.doc as DiagramTemplate)).toEqual(sayings(shown(doc)));
  });

  it("doesn't grow, going round again", () => {
    for (const { name, doc } of architectures) {
      const once = renderTemplateToMermaid(doc);
      const twice = renderTemplateToMermaid(readDiagrams(once, { name: "x.mmd" }).diagrams[0]!.doc as DiagramTemplate);
      expect(twice.split("\n").length, name).toBeLessThanOrEqual(once.split("\n").length + 2);
    }
  });

  it.each(sequences)("$name", ({ doc }) => {
    const back = readDiagrams(renderSequenceToMermaid(doc), { name: "x.mmd" }).diagrams[0]!.doc as SequenceTemplate;
    const said = (t: SequenceTemplate) => ({
      who: t.participants.map((p) => [p.id, p.label, p.kind]),
      what: t.messages.map((m) => [m.from, m.to, m.label, m.style]),
      frames: (t.fragments ?? []).map((f) => [f.kind, f.label, (f.elses ?? []).map((e) => e.label)]),
      notes: (t.notes ?? []).map((n) => [n.text, n.participant]),
    });
    expect(said(back)).toEqual(said(doc));
  });
});

describe("a data model as Mermaid and as PlantUML", () => {
  /** Rows whose ids are nothing like their names, as one brought in from SQL has. */
  const model = validateTemplate({
    nodes: [
      { id: "orders", label: "orders", kind: "table", fields: [{ id: "c1", name: "id", type: "int", key: "pk" }, { id: "c2", name: "customer_id", type: "int", key: "fk" }, { id: "c3", name: "total", type: "numeric(10,2)" }, { id: "c4", name: "code", type: "varchar(20)" }] },
      { id: "customers", label: "customers", kind: "table", fields: [{ id: "k1", name: "id", type: "int", key: "pk" }] },
    ],
    edges: [{ id: "e", source: "orders", target: "customers", startField: "c2", endField: "k1", startLabel: "0..*", endLabel: "1" }],
  });

  it("a line goes by what its columns are called, and joins those columns when it is back", () => {
    const text = renderTemplateToMermaid(model);
    expect(text).toContain('"customer_id → id"');
    expect(renderTemplateToPlantUml(model)).toContain("customer_id → id");
    expect(text).not.toMatch(/%% (?:start|end)Field/);
    const { nodes, edges } = readDiagrams(text, { name: "x.mmd" }).diagrams[0]!.doc as DiagramTemplate;
    const called = (of: string, id: string | undefined) => nodes.find((n) => n.id === of)!.fields!.find((f) => f.id === id)?.name;
    expect([called(edges[0]!.source, edges[0]!.startField), called(edges[0]!.target, edges[0]!.endField)]).toEqual(["customer_id", "id"]);
  });

  it("joins the right columns when the line has words of its own", () => {
    const worded = { ...model, edges: model.edges.map((e) => ({ ...e, label: "placed by" })) };
    const { nodes, edges } = readDiagrams(renderTemplateToMermaid(worded), { name: "x.mmd" }).diagrams[0]!.doc as DiagramTemplate;
    expect(edges[0]!.label).toBe("placed by");
    expect(nodes.find((n) => n.id === edges[0]!.source)!.fields!.find((f) => f.id === edges[0]!.startField)?.name).toBe("customer_id");
  });

  it("never makes one number of a size that has two", () => {
    const text = renderTemplateToMermaid(model);
    expect(text).not.toContain("102");
    expect(text).toMatch(/^\s+numeric total/m);
    expect(text).toContain("varchar(20) code");
    const back = readDiagrams(text, { name: "x.mmd" }).diagrams[0]!.doc as DiagramTemplate;
    expect(back.nodes[0]!.fields!.map((f) => f.type)).toEqual(["int", "int", "numeric(10,2)", "varchar(20)"]);
  });
});

describe("a page of Mermaid", () => {
  const nested = architectures.find(({ name }) => name.includes("inside-a-box"))!.doc;

  it("has the diagram, then the inside of each box that has one, under its name", () => {
    const page = renderTemplateToMarkdown(nested);
    expect(page.match(/^#+ .*/gm)).toEqual(["# Customer & Orders, opened", "## Customer & Orders"]);
    expect(readDiagrams(page, { name: "x.md" }).diagrams.map((d) => d.name)).toEqual(["Customer & Orders, opened", "Customer & Orders"]);
  });

  it("a level's frame holds what is in the box, and not what it is wired to", () => {
    const [, inside] = readDiagrams(renderTemplateToMarkdown(nested), { name: "x.md" }).diagrams;
    const { nodes } = inside!.doc as DiagramTemplate;
    const frame = nodes.find((n) => n.kind === "group")!;
    expect(nodes.filter((n) => n.parentId === frame.id).map((n) => n.label)).toEqual(["Order Search", "Customer Profile", "Order History", "Sales Intake"]);
    expect(nodes.find((n) => n.label === "Till System")!.parentId ?? null).toBeNull();
  });

  it("a person's words stay words", () => {
    const page = renderTemplateToMarkdown(validateTemplate({ version: 1, meta: { title: "a_b*c", description: "# not a heading\n- nor a list" }, nodes: [{ id: "a", label: "A" }], edges: [] }));
    expect(page).toMatch(/^# a\\_b\\\*c\n\n\\# not a heading\n\\- nor a list\n/);
  });
});

describe("out as BPMN and in again", () => {
  const process = architectures.filter(({ name }) => name.includes("bpmn"));
  it.each(process)("$name, where everything stands too", ({ doc }) => {
    const back = readDiagrams(renderTemplateToBpmn(doc), { name: "x.bpmn" }).diagrams[0]!.doc as DiagramTemplate;
    expect(sayings(back)).toEqual(sayings(doc));
    for (const n of doc.nodes) expect(back.nodes.find((b) => b.id === n.id), n.id).toMatchObject({ x: expect.closeTo(n.x, 0), y: expect.closeTo(n.y, 0) });
  });
});

describe("a data model as SQL and as DBML", () => {
  const model = validateTemplate({
    version: 1,
    meta: { title: "Shop" },
    nodes: [
      { id: "c", label: "customers", kind: "table", description: "Who buys", fields: [{ id: "id", name: "id", type: "uuid", key: "pk" }, { id: "email", name: "email", type: "varchar(80)", required: true, unique: true, description: "It's how we reach them" }, { id: "tier", name: "tier", type: "tier" }] },
      { id: "o", label: "orders", kind: "table", fields: [{ id: "id", name: "id", type: "uuid", key: "pk" }, { id: "customer_id", name: "customer_id", type: "→ customers", key: "fk", required: true }, { id: "tags", name: "tags", type: "text[]" }] },
      { id: "l", label: "Order line", kind: "table", fields: [{ id: "order_id", name: "order_id", type: "uuid", key: "pfk" }, { id: "n", name: "n", type: "int", key: "pk" }] },
      { id: "t", label: "tier", kind: "enum", fields: [{ id: "a", name: "basic" }, { id: "b", name: "gold" }] },
      { id: "s", label: "Mailer", kind: "service" },
    ],
    edges: [
      { id: "1", source: "o", target: "c", relation: "reference", startField: "customer_id", endField: "id" },
      { id: "2", source: "l", target: "o", relation: "composition" },
      { id: "3", source: "o", target: "s", label: "sends" },
      { id: "4", source: "c", target: "t", startField: "tier" },
    ],
  });
  const tables = (doc: DiagramTemplate) => doc.nodes.filter((n) => n.fields).map((n) => [n.label, n.description, n.fields!.map((f) => [f.name, f.type ?? "", f.key ?? "", !!f.required || f.key === "pk" || f.key === "pfk", !!f.unique, f.description ?? ""])]);
  const keys = (doc: DiagramTemplate) => doc.edges.map((e) => [e.source, e.startField, e.target].map((id) => doc.nodes.find((n) => n.id === id)?.label ?? id).join(" ")).sort();

  it.each([["sql", renderTemplateToSql], ["dbml", renderTemplateToDbml]] as const)("%s: the tables, their keys and the lists come back", (ending, write) => {
    const back = readDiagrams(write(model), { name: `shop.${ending}` }).diagrams[0]!.doc as DiagramTemplate;
    // A key's column that only pointed has the type of what it points at.
    const typed = tables(model).map(([label, about, rows]) => [label, about, (rows as string[][]).map((r) => r.map((v) => (v === "→ customers" ? "uuid" : v)))]);
    expect(tables(back)).toEqual(expect.arrayContaining(typed));
    expect(tables(back)).toHaveLength(4);
    expect(keys(back)).toEqual(["Order line order_id orders", "customers tier tier", "orders customer_id customers"]);
  });

  it("SQL quotes what it has to, and says what it changed or couldn't say", () => {
    const sql = renderTemplateToSql(model);
    expect(sql).toContain('CREATE TABLE "Order line" (\n  order_id uuid,\n  n int,\n  PRIMARY KEY (order_id, n)\n);');
    expect(sql).toContain("COMMENT ON COLUMN customers.email IS 'It''s how we reach them';");
    expect(sql).toContain("CREATE TYPE tier AS ENUM ('basic', 'gold');");
    const odd = renderTemplateToSql(validateTemplate({ version: 1, nodes: [{ id: "a", label: "a", kind: "table", fields: [{ id: "x", name: "x", type: "→ something" }] }, { id: "b", label: "b", kind: "table", fields: [{ id: "y", name: "y", type: "string" }] }], edges: [{ id: "1", source: "a", target: "b", label: "knows" }] }));
    expect(odd).toContain("x text -- the drawing says → something");
    expect(odd).toContain("-- No column says how this is held: a -> b: knows");
  });
});
