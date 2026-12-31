/** Every kind of diagram as PlantUML's own of it, and back again the same. */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readDiagrams } from "../contract/import/read";
import { validateTemplate, visibleElements, type DiagramTemplate } from "../contract/schema";
import { validateSequence, type SequenceTemplate } from "../contract/sequence";
import { renderTemplateToPlantUml } from "./plantuml";
import { renderSequenceToMermaid, renderSequenceToPlantUml } from "./sequence-text";
import { rootLevelProjection } from "./text-level";

const EXAMPLES = resolve(process.cwd(), "../../templates/examples");
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(resolve(dir, f)).isDirectory() ? files(resolve(dir, f)) : f.endsWith(".json") ? [resolve(dir, f)] : []));
const example = (name: string) => validateTemplate(JSON.parse(readFileSync(resolve(EXAMPLES, `${name}.json`), "utf8")));
const words = (text: unknown) => String(text ?? "").replace(/\s+/g, " ").trim();

/** What a diagram says, whatever its boxes' ids are and wherever they stand. */
function said(t: DiagramTemplate): string[] {
  const top = rootLevelProjection(t);
  const seen = visibleElements(top);
  const name = (id: string | null | undefined) => words(top.nodes.find((n) => n.id === id)?.label ?? "");
  return [
    ...top.nodes.filter((n) => seen.nodes.has(n.id)).map((n) => [words(n.label), n.kind, words(n.description), n.team, n.status, n.date, name(n.parentId), (n.fields ?? []).map((f) => [f.name, f.type, f.key, f.required].join(":")).join()].join("|")),
    ...top.edges.filter((e) => seen.edges.has(e.id)).map((e) => [name(e.source), name(e.target), words(e.label), e.relation, e.direction, e.startLabel, e.endLabel].join("|")),
  ].sort();
}

describe("a diagram as PlantUML", () => {
  const all = files(EXAMPLES).map((f) => [f.slice(EXAMPLES.length + 1, -5), JSON.parse(readFileSync(f, "utf8"))] as const).filter(([, raw]) => !raw.participants);

  it.each(all)("%s comes back the same", (_name, raw) => {
    const t = validateTemplate(raw);
    const back = readDiagrams(renderTemplateToPlantUml(t), { name: "a.puml" }).diagrams[0]!;
    expect(back.notes.filter((n) => /Couldn't read/.test(n.message))).toEqual([]);
    expect(said(back.doc as DiagramTemplate)).toEqual(said(t));
  });

  it.each([
    ["methods/uml-class", "@startuml", 'interface "PaymentMethod" as method {'],
    ["bakery-data-model", "@startuml", 'entity "Bread" as bread {'],
    ["state-machine-turnstile", "@startuml", "[*] --> locked"],
    ["methods/uml-use-cases", "@startuml", "borrow ..> signin : <<include>>"],
    ["methods/uml-deployment", "@startuml", 'artifact "shop.jar\\n<size:11>Catalogue, basket, checkout</size>" as shop'],
    ["methods/mind-map", "@startmindmap", "left side"],
    ["methods/org-chart", "@startwbs", "*:Rosa Lindqvist"],
    ["architecture/aws-network", "@startuml", "C4_Container.puml"],
  ])("%s is written as what it is", (name, start, holds) => {
    const text = renderTemplateToPlantUml(example(name));
    expect(text.startsWith(start)).toBe(true);
    expect(text).toContain(holds);
    expect(text.trimEnd().endsWith(start.replace("start", "end"))).toBe(true);
  });

  it("a box called as a word of PlantUML's gets a name of its own", () => {
    const text = renderTemplateToPlantUml(validateTemplate({ version: 1, nodes: [{ id: "end", label: "End", kind: "uml-class" }, { id: "class", label: "Class", kind: "uml-class" }], edges: [{ id: "e", source: "end", target: "class", relation: "uml-generalization" }] }));
    expect(text).toContain('class "End" as n_end');
    expect(text).toContain("n_end --|> n_class");
  });
});

/** Everything a sequence can say. */
const FULL = validateSequence({
  meta: { title: "Resize a picture; quickly", description: "Who does what", autonumber: true },
  participants: [
    { id: "end", label: 'The "last" one', kind: "actor", team: "Front; desk", status: "planned" },
    { id: "web-xl", label: "Web; app", kind: "external", description: "Line one\nline two", date: "2027-01-02" },
    { id: "a b", label: "Worker {1}", kind: "queue", from: "m2", to: "m5", team: "Front; desk" },
    { id: "store", label: "Store", kind: "database" },
  ],
  messages: [
    { id: "m0", from: "end", to: "store", label: "Sign in", style: "ref", url: "file:Sign in" },
    { id: "m1", from: "end", to: "web-xl", label: "one; two\nthree", tech: "HTTP", date: "2027-01-02" },
    { id: "m2", from: "web-xl", to: "a b", label: "start", style: "async" },
    { id: "m3", from: "a b", to: null, label: "log it", style: "reply", tech: "AMQP", date: "2027-03-04" },
    { id: "m4", from: null, to: "store", label: "a new day", style: "async" },
    { id: "m5", from: "a b", to: "web-xl", label: "done", style: "reply" },
    { id: "m6", from: "end", to: "end", label: "" },
  ],
  activations: [{ id: "x", participant: "a b", from: "m2", to: "m5" }],
  fragments: [{ id: "f", kind: "alt", label: "small", from: "m2", to: "m5", elses: [{ label: "large", at: "m4" }] }],
  notes: [{ id: "n0", text: "Before any of it", side: "right", participant: "store" }, { id: "n1", text: "Over\ntwo", side: "over", participant: "end", across: "web-xl", at: "m1" }, { id: "n2", text: "Later: yes", side: "left", participant: "end", at: "m3" }],
});

/** A sequence with nobody's id in it: who, by their place. */
function told(t: SequenceTemplate) {
  const row = new Map(t.messages.map((m, i) => [m.id, i]));
  const who = new Map(t.participants.map((p, i) => [p.id, i]));
  const at = (id: string | undefined) => (id === undefined ? undefined : row.get(id));
  return {
    meta: t.meta ?? {},
    participants: t.participants.map(({ id: _id, from, to, ...p }) => ({ ...p, label: p.label.replace(/"/g, "'"), from: at(from), to: at(to) })),
    messages: t.messages.map(({ id: _id, from, to, ...m }) => ({ ...m, from: from && who.get(from), to: to && who.get(to) })),
    activations: t.activations?.map((a) => [who.get(a.participant), at(a.from), at(a.to)]),
    fragments: t.fragments?.map((f) => [f.kind, f.label, at(f.from), at(f.to), f.elses?.map((e) => [e.label, at(e.at)])]),
    notes: t.notes?.map((n) => [n.text, n.side, who.get(n.participant), n.across && who.get(n.across), at(n.at)]),
  };
}

describe("a sequence, with everything one can say", () => {
  it("comes back from Mermaid the same", () => {
    const back = readDiagrams(renderSequenceToMermaid(FULL)).diagrams[0]!;
    expect(back.notes).toEqual([]);
    expect(told(back.doc as SequenceTemplate)).toEqual(told(FULL));
  });

  it("and from PlantUML, but for the description of the whole, which has no line there", () => {
    const back = readDiagrams(renderSequenceToPlantUml(FULL)).diagrams[0]!;
    expect(back.notes).toEqual([]);
    const { description: _d, ...meta } = FULL.meta!;
    expect(told(back.doc as SequenceTemplate)).toEqual({ ...told(FULL), meta });
  });

  it("in the words each language has for who is made and who is ended", () => {
    const mermaid = renderSequenceToMermaid(FULL);
    expect(mermaid).toMatch(/create participant a_b as Worker \{1\}\n {2}web_xl--\)a_b: start/);
    expect(mermaid).toMatch(/destroy a_b\n {2}a_b-->>web_xl: done/);
    const uml = renderSequenceToPlantUml(FULL);
    expect(uml).toMatch(/create a_b\nweb_xl -->> a_b : start/);
    expect(uml).toMatch(/a_b --> web_xl : done\ndestroy a_b/);
    expect(uml).toContain("ref over n_end, store : Sign in");
  });

  it("a message that makes one and ends another says the second beside it, as Mermaid takes one at a time", () => {
    const t = validateSequence({ participants: [{ id: "a", to: "m" }, { id: "b", from: "m" }], messages: [{ id: "m", from: "a", to: "b", label: "take over" }] });
    const text = renderSequenceToMermaid(t);
    expect(text).not.toContain("destroy");
    expect(told(readDiagrams(text).diagrams[0]!.doc as SequenceTemplate)).toEqual(told(t));
  });
});
