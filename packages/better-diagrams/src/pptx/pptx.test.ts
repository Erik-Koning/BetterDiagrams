/**
 * @vitest-environment jsdom
 *
 * pptx.test.ts — the PowerPoint export, read back the way PowerPoint reads it.
 *
 * The file is unzipped (the writer stores, so reading it back is a few lines),
 * every XML part is parsed strictly, and the package is checked for what makes
 * PowerPoint open it without a repair prompt: every part typed in
 * [Content_Types].xml, every relationship landing on a part that exists, shape
 * ids unique on each slide, every connector glued to shapes that are there.
 * Then the content: one shape per drawn node, one connector per drawn line,
 * a slide per level with links between them — and the connectors' own
 * geometry, drawn out from the preset definitions, running where the
 * picture's lines run. Then what every deck carries besides: the title slide
 * and the speaker notes; and the two other decks — the hierarchy reading's
 * and a sequence diagram's.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scopedView } from "../contract/scope";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";
import { validateSequence } from "../contract/sequence";
import { hasThreats } from "../contract/threats";
import { createRegistry } from "../react/create-registry";
import { drawnGeometry, emitOptions, emitTemplate, LIGHT_EXPORT_PALETTE } from "../react/draw";
import { BUILTIN_EXPORTERS } from "../react/exporters";
import { BUILTIN_SEQUENCE_EXPORTERS } from "../react/sequence-exporters";
import { connectorFor, type ConnectorGeometry } from "./connector";
import { buildDeck } from "./deck";
import { buildHierarchyDeck } from "./hierarchy";
import { renderSequenceToPptx, renderTemplateToPptx } from "./index";
import { buildSequenceDeck } from "./sequence";
import { isCut, linesIn, onLines, pieceOf } from "./kit";
import { parsePath, primitiveOf, type Pt, type Seg } from "./path";
import { presetSites, presetTextRect, primitivePreset } from "./presets";

const registry = createRegistry();
// jsdom's DOMParser: a strict, namespace-aware XML parser.
const parser = new DOMParser();
const NS_P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

// ─── Reading the file back ───────────────────────────────────────────────────

/** A store-only ZIP's entries, by name, from its central directory. */
function unzip(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = bytes.length - 22;
  while (eocd >= 0 && view.getUint32(eocd, true) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error("no end of central directory");
  const count = view.getUint16(eocd + 10, true);
  let at = view.getUint32(eocd + 16, true);
  const out = new Map<string, Uint8Array>();
  const decoder = new TextDecoder();
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    expect(view.getUint16(at + 10, true)).toBe(0); // stored
    const size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLen));
    const dataAt = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    out.set(name, bytes.subarray(dataAt, dataAt + size));
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const xmlOf = (parts: Map<string, Uint8Array>, name: string) => {
  const data = parts.get(name);
  if (!data) throw new Error(`missing part ${name}`);
  return parser.parseFromString(new TextDecoder().decode(data), "application/xml");
};

/** The folder a relationships part's targets are relative to. */
const relsBase = (relsName: string) => relsName.replace(/_rels\/[^/]*\.rels$/, "");
function resolve(base: string, target: string): string {
  const parts = (base + target).split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p && p !== ".") out.push(p);
  }
  return out.join("/");
}

/** Everything PowerPoint checks before it will open a package without asking to repair it. */
function checkPackage(bytes: Uint8Array) {
  const parts = unzip(bytes);
  expect([...parts.keys()][0]).toBe("[Content_Types].xml");
  // Every part is well-formed, namespace-correct XML.
  for (const name of parts.keys()) {
    const doc = xmlOf(parts, name);
    expect(doc.getElementsByTagName("parsererror").length, name).toBe(0);
  }
  // Every part has a content type.
  const types = xmlOf(parts, "[Content_Types].xml");
  const overrides = new Set([...types.getElementsByTagName("Override")].map((o) => o.getAttribute("PartName")));
  const defaults = new Set([...types.getElementsByTagName("Default")].map((d) => d.getAttribute("Extension")));
  for (const name of parts.keys()) {
    if (name === "[Content_Types].xml") continue;
    expect(overrides.has(`/${name}`) || defaults.has(name.split(".").pop()!), name).toBe(true);
  }
  for (const part of overrides) expect(parts.has(part!.slice(1)), `${part} is listed but missing`).toBe(true);
  // Every relationship lands on a part that is there.
  for (const name of parts.keys()) {
    if (!name.endsWith(".rels")) continue;
    for (const rel of xmlOf(parts, name).getElementsByTagName("Relationship")) {
      if (rel.getAttribute("TargetMode") === "External") continue;
      const target = resolve(relsBase(name), rel.getAttribute("Target")!);
      expect(parts.has(target), `${name} → ${target}`).toBe(true);
    }
  }
  // Each slide: ids unique, connectors glued to shapes that exist, links to real slides.
  const slides = [...parts.keys()].filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  const slideDocs = slides.map((name) => {
    const doc = xmlOf(parts, name);
    const ids = [...doc.getElementsByTagNameNS(NS_P, "cNvPr")].map((c) => c.getAttribute("id"));
    expect(new Set(ids).size, `${name}: shape ids are unique`).toBe(ids.length);
    const spIds = new Set([...doc.getElementsByTagNameNS(NS_P, "sp")].map((sp) => sp.getElementsByTagNameNS(NS_P, "cNvPr")[0]!.getAttribute("id")));
    for (const cxn of doc.getElementsByTagNameNS(NS_P, "cxnSp")) {
      // PowerPoint calls the file damaged, and blanks the slide, over a connector with an outline of its own.
      expect(cxn.getElementsByTagNameNS(NS_A, "custGeom").length, `${name}: a connector is one of PowerPoint's own`).toBe(0);
      for (const tag of ["stCxn", "endCxn"]) {
        const glue = cxn.getElementsByTagNameNS(NS_A, tag)[0];
        if (glue) expect(spIds.has(glue.getAttribute("id")), `${name}: ${tag} → a shape`).toBe(true);
      }
    }
    const rels = xmlOf(parts, name.replace("slides/", "slides/_rels/") + ".rels");
    const relById = new Map([...rels.getElementsByTagName("Relationship")].map((r) => [r.getAttribute("Id"), r]));
    for (const link of doc.getElementsByTagNameNS(NS_A, "hlinkClick")) {
      const rel = relById.get(link.getAttributeNS(NS_R, "id"));
      expect(rel?.getAttribute("Type")).toMatch(/\/slide$/);
      expect(link.getAttribute("action")).toBe("ppaction://hlinksldjump");
    }
    // Nothing set below 8pt.
    for (const rPr of doc.getElementsByTagNameNS(NS_A, "rPr")) expect(Number(rPr.getAttribute("sz"))).toBeGreaterThanOrEqual(800);
    // A notes page, when there is one, is this slide's and the master's.
    const notesRels = [...rels.getElementsByTagName("Relationship")].filter((r) => r.getAttribute("Type")!.endsWith("/notesSlide"));
    expect(notesRels.length, `${name}: at most one notes page`).toBeLessThanOrEqual(1);
    for (const rel of notesRels) {
      const notesPart = resolve("ppt/slides/", rel.getAttribute("Target")!);
      const back = [...xmlOf(parts, notesPart.replace("notesSlides/", "notesSlides/_rels/") + ".rels").getElementsByTagName("Relationship")];
      expect(back.find((r) => r.getAttribute("Type")!.endsWith("/slide")) && resolve("ppt/notesSlides/", back.find((r) => r.getAttribute("Type")!.endsWith("/slide"))!.getAttribute("Target")!)).toBe(name);
      expect(back.some((r) => r.getAttribute("Type")!.endsWith("/notesMaster"))).toBe(true);
    }
    return doc;
  });
  // Notes pages bring their master — listed by the presentation, with a theme of its own — and are counted.
  const notesParts = [...parts.keys()].filter((n) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(n));
  const pres = xmlOf(parts, "ppt/presentation.xml");
  expect(pres.getElementsByTagNameNS(NS_P, "notesMasterId").length).toBe(notesParts.length ? 1 : 0);
  expect(parts.has("ppt/notesMasters/notesMaster1.xml")).toBe(notesParts.length > 0);
  if (notesParts.length) {
    const presRels = [...xmlOf(parts, "ppt/_rels/presentation.xml.rels").getElementsByTagName("Relationship")];
    const masterId = pres.getElementsByTagNameNS(NS_P, "notesMasterId")[0]!.getAttributeNS(NS_R, "id");
    const masterRel = presRels.find((r) => r.getAttribute("Id") === masterId)!;
    expect(masterRel.getAttribute("Type")).toMatch(/\/notesMaster$/);
    expect(masterRel.getAttribute("Target")).toBe("notesMasters/notesMaster1.xml");
    const masterRels = xmlOf(parts, "ppt/notesMasters/_rels/notesMaster1.xml.rels");
    expect([...masterRels.getElementsByTagName("Relationship")].some((r) => r.getAttribute("Type")!.endsWith("/theme"))).toBe(true);
  }
  expect(xmlOf(parts, "docProps/app.xml").getElementsByTagName("Notes")[0]!.textContent).toBe(String(notesParts.length));
  expect(xmlOf(parts, "docProps/app.xml").getElementsByTagName("Slides")[0]!.textContent).toBe(String(slides.length));
  return { parts, slides: slideDocs };
}

/** The paragraphs of slide `n`'s notes page, as text — empty when it has none. */
function notesOf(parts: Map<string, Uint8Array>, n: number): string[] {
  const rels = xmlOf(parts, `ppt/slides/_rels/slide${n}.xml.rels`);
  const rel = [...rels.getElementsByTagName("Relationship")].find((r) => r.getAttribute("Type")!.endsWith("/notesSlide"));
  if (!rel) return [];
  const notes = xmlOf(parts, resolve("ppt/slides/", rel.getAttribute("Target")!));
  const body = [...notes.getElementsByTagNameNS(NS_P, "sp")].find((sp) => sp.getElementsByTagNameNS(NS_P, "ph")[0]?.getAttribute("type") === "body")!;
  return [...body.getElementsByTagNameNS(NS_A, "p")].map((p) => p.textContent ?? "");
}

/** The slide a shape's click leads to, by number — or null. */
function linkTarget(parts: Map<string, Uint8Array>, n: number, shape: Element): number | null {
  const link = shape.getElementsByTagNameNS(NS_P, "cNvPr")[0]?.getElementsByTagNameNS(NS_A, "hlinkClick")[0];
  if (!link) return null;
  const rels = xmlOf(parts, `ppt/slides/_rels/slide${n}.xml.rels`);
  const rel = [...rels.getElementsByTagName("Relationship")].find((r) => r.getAttribute("Id") === link.getAttributeNS(NS_R, "id"))!;
  return Number(rel.getAttribute("Target")!.match(/slide(\d+)\.xml$/)![1]);
}

const shapeById = (doc: Document, id: number) =>
  [...doc.getElementsByTagNameNS(NS_P, "cNvPr")].filter((c) => c.getAttribute("id") === String(id)).map((c) => c.parentElement!.parentElement!);

// A path, not a URL: the jsdom environment's `URL` is jsdom's, which `fs` won't take.
const EXAMPLES = join(__dirname, "../../../../templates/examples/");
const read = (file: string) => JSON.parse(readFileSync(`${EXAMPLES}${file}`, "utf8"));
const example = (file: string) => validateTemplate(read(file));

// ─── The package ─────────────────────────────────────────────────────────────

describe("the .pptx package", () => {
  it("is complete and consistent, and the same document exports the same bytes", () => {
    const doc = example("multi-cloud-deployment.json");
    const a = renderTemplateToPptx(doc, registry);
    const b = renderTemplateToPptx(structuredClone(doc), registry);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    const { parts } = checkPackage(a);
    for (const part of [
      "_rels/.rels",
      "docProps/core.xml",
      "docProps/app.xml",
      "ppt/presentation.xml",
      "ppt/_rels/presentation.xml.rels",
      "ppt/slideMasters/slideMaster1.xml",
      "ppt/slideLayouts/slideLayout1.xml",
      "ppt/theme/theme1.xml",
      "ppt/presProps.xml",
      "ppt/viewProps.xml",
      "ppt/tableStyles.xml",
      "ppt/slides/slide1.xml",
    ]) {
      expect(parts.has(part), part).toBe(true);
    }
    const pres = xmlOf(parts, "ppt/presentation.xml");
    const size = pres.getElementsByTagNameNS(NS_P, "sldSz")[0]!;
    // 16:9, and at least PowerPoint's own widescreen size.
    expect(Number(size.getAttribute("cx")) / Number(size.getAttribute("cy"))).toBeCloseTo(16 / 9, 2);
    expect(Number(size.getAttribute("cx"))).toBeGreaterThanOrEqual(12192000);
  });

  it("writes a deck for an empty document: one slide, its title, nothing else", () => {
    const deck = buildDeck(validateTemplate({ version: 1, nodes: [], edges: [] }), registry, {}, { titleSlide: false });
    const { slides, parts } = checkPackage(deck.bytes);
    expect(slides.length).toBe(1);
    expect(slides[0]!.getElementsByTagNameNS(NS_P, "sp").length).toBe(1);
    // Nothing to say: no notes pages, and no notes master.
    expect([...parts.keys()].some((n) => n.includes("notes"))).toBe(false);
  });

  it("grows the slide rather than shrinking text below 8pt, up to PowerPoint's 56in", () => {
    const nodes = Array.from({ length: 40 }, (_, i) => ({ id: `n${i}`, label: `Service ${i}`, kind: "service", x: (i % 10) * 900, y: Math.floor(i / 10) * 600, w: 180, h: 76 }));
    const deck = buildDeck(validateTemplate({ version: 1, nodes, edges: [] }), registry);
    expect(deck.size.cx).toBeGreaterThan(12192000);
    expect(deck.size.cx).toBeLessThanOrEqual(56 * 914400);
    checkPackage(deck.bytes);
    const huge = Array.from({ length: 4 }, (_, i) => ({ id: `h${i}`, label: `Far ${i}`, kind: "service", x: i * 30000, y: 0, w: 180, h: 76 }));
    expect(buildDeck(validateTemplate({ version: 1, nodes: huge, edges: [] }), registry).size.cx).toBe(56 * 914400);
  });
});

// ─── The content ─────────────────────────────────────────────────────────────

/** The checks every deck passes: one shape per drawn node, one line per drawn line, glued where it is a connector. */
function checkContent(doc: DiagramTemplate, palette = {}, options = {}) {
  const deck = buildDeck(doc, registry, palette, options);
  const checked = checkPackage(deck.bytes);
  // The title slide first, then a slide a level, then what threatens it as a table.
  const tables = checked.slides.slice(deck.slides.length + 1);
  expect(tables.length > 0).toBe(hasThreats(doc));
  for (const slide of tables) expect(slide.getElementsByTagNameNS(NS_A, "tbl").length).toBe(1);
  expect(deck.slides.map((s) => s.number)).toEqual(deck.slides.map((_, i) => i + 2));
  const slides = checked.slides.slice(1, deck.slides.length + 1);
  deck.slides.forEach((slide, i) => {
    const view = slide.focus === null ? doc : scopedView(doc, slide.focus, { containerKinds: registry.containerKinds });
    const drawn = drawnGeometry(view, registry);
    expect([...slide.nodeShapes.keys()].sort()).toEqual(drawn.nodes.map((n) => n.node.id).sort());
    for (const [nodeId, shapeId] of slide.nodeShapes) {
      const shapes = shapeById(slides[i]!, shapeId);
      expect(shapes.length, nodeId).toBe(1);
      expect(shapes[0]!.localName, nodeId).toBe("sp");
      // One of PowerPoint's shapes, or an outline of its own with places for a connector to be glued to.
      const [preset, own] = ["prstGeom", "custGeom"].map((name) => shapes[0]!.getElementsByTagNameNS(NS_A, name).length);
      expect(preset! + own!, nodeId).toBe(1);
      if (own) expect(shapes[0]!.getElementsByTagNameNS(NS_A, "cxn").length, nodeId).toBeGreaterThanOrEqual(4);
    }
    expect([...slide.edgeShapes.keys()].sort()).toEqual(drawn.edges.map((e) => e.edge.id).sort());
    for (const [edgeId, shapeId] of slide.edgeShapes) {
      const [cxn] = shapeById(slides[i]!, shapeId);
      // A route no connector draws is a plain shape with that outline: drawn right, and glued to nothing.
      if (cxn?.localName === "sp") {
        expect(cxn.getElementsByTagNameNS(NS_A, "custGeom").length, edgeId).toBe(1);
        continue;
      }
      expect(cxn?.localName, edgeId).toBe("cxnSp");
      const edge = drawn.edges.find((e) => e.edge.id === edgeId)!.edge;
      const glue = (tag: string) => cxn!.getElementsByTagNameNS(NS_A, tag)[0]?.getAttribute("id");
      expect(glue("stCxn"), edgeId).toBe(String(slide.nodeShapes.get(edge.source)));
      expect(glue("endCxn"), edgeId).toBe(String(slide.nodeShapes.get(edge.target)));
    }
  });
  return { deck, slides, parts: checked.parts };
}

describe("what is on the slides", () => {
  it("draws each node as one preset shape named for it, its text its own", () => {
    const doc = example("multi-cloud-deployment.json");
    const { deck, slides } = checkContent(doc);
    const api = doc.nodes.find((n) => n.label === "REST API")!;
    const [shape] = shapeById(slides[0]!, deck.slides[0]!.nodeShapes.get(api.id)!);
    expect(shape!.getElementsByTagNameNS(NS_A, "prstGeom")[0]!.getAttribute("prst")).toBe("roundRect");
    const paras = [...shape!.getElementsByTagNameNS(NS_A, "p")].map((p) => p.textContent);
    expect(paras).toEqual([api.label, api.description]);
    // Wrapped in its shape, and shrunk by PowerPoint if its own font runs wider.
    expect(shape!.getElementsByTagNameNS(NS_A, "bodyPr")[0]!.getAttribute("wrap")).toBe("square");
    expect(shape!.getElementsByTagNameNS(NS_A, "normAutofit").length).toBe(1);
    // A database is a can.
    const db = doc.nodes.find((n) => n.kind === "database")!;
    expect(shapeById(slides[0]!, deck.slides[0]!.nodeShapes.get(db.id)!)[0]!.getElementsByTagNameNS(NS_A, "prstGeom")[0]!.getAttribute("prst")).toBe("can");
  });

  it("groups a card with its icon, drawn as custom geometry", () => {
    const doc = example("multi-cloud-deployment.json");
    const { deck, slides } = checkContent(doc);
    const api = doc.nodes.find((n) => n.label === "REST API")!;
    const [body] = shapeById(slides[0]!, deck.slides[0]!.nodeShapes.get(api.id)!);
    const group = body!.parentElement!;
    expect(group.localName).toBe("grpSp");
    const icon = [...group.children].find((c) => c.getElementsByTagNameNS(NS_P, "cNvPr")[0]?.getAttribute("name") === "REST API: icon");
    expect(icon?.getElementsByTagNameNS(NS_A, "custGeom").length).toBe(1);
    expect(icon!.getElementsByTagNameNS(NS_A, "cubicBezTo").length + icon!.getElementsByTagNameNS(NS_A, "lnTo").length).toBeGreaterThan(0);
  });

  it("maps a flow chart's kinds to PowerPoint's flow-chart shapes, its glyphs to ellipses and diamonds", () => {
    const doc = example("bpmn-shipment.json");
    const { deck, slides } = checkContent(doc);
    const prstOf = (kind: string) => {
      const node = doc.nodes.find((n) => n.kind === kind)!;
      return shapeById(slides[0]!, deck.slides[0]!.nodeShapes.get(node.id)!)[0]!.getElementsByTagNameNS(NS_A, "prstGeom")[0]!.getAttribute("prst");
    };
    expect(prstOf("process")).toBe("flowChartProcess");
    expect(prstOf("start")).toBe("ellipse");
    expect(prstOf("end")).toBe("ellipse");
    expect(prstOf("exclusive")).toBe("diamond");
    const flow = example("flowchart-euclid.json");
    const built = checkContent(flow);
    const prst = (kind: string) => {
      const node = flow.nodes.find((n) => n.kind === kind)!;
      return shapeById(built.slides[0]!, built.deck.slides[0]!.nodeShapes.get(node.id)!)[0]!.getElementsByTagNameNS(NS_A, "prstGeom")[0]!.getAttribute("prst");
    };
    expect(prst("decision")).toBe("flowChartDecision");
    expect(prst("terminator")).toBe("flowChartTerminator");
    expect(prst("io")).toBe("flowChartInputOutput");
  });

  it("draws BPMN's own marks: a filled icon for what an event sends, and the event over the task it is on", () => {
    const doc = example("methods/bpmn-refund.json");
    const { deck, slides } = checkContent(doc);
    const icon = (name: string) => [...slides[0]!.getElementsByTagNameNS(NS_P, "sp")].find((s) => s.getElementsByTagNameNS(NS_P, "cNvPr")[0]?.getAttribute("name") === `${name}: icon`)!;
    const filled = (name: string) => [...icon(name).getElementsByTagNameNS(NS_P, "spPr")[0]!.children].some((c) => c.localName === "solidFill");
    expect(filled("Turned down")).toBe(true);
    expect(filled("Claim received")).toBe(false);
    const order = [...slides[0]!.getElementsByTagNameNS(NS_P, "cNvPr")].map((c) => Number(c.getAttribute("id")));
    const at = (id: string) => order.indexOf(deck.slides[0]!.nodeShapes.get(id)!);
    expect(at("late")).toBeGreaterThan(at("check"));
  });

  it("draws an element open in its own outline: PowerPoint's cube for a node, a rounded box for a block, with its ports on it", () => {
    const prstIn = (doc: DiagramTemplate, id: string) => {
      const { deck, slides } = checkContent(doc);
      return shapeById(slides[0]!, deck.slides[0]!.nodeShapes.get(id)!)[0]!.getElementsByTagNameNS(NS_A, "prstGeom")[0]?.getAttribute("prst");
    };
    expect(prstIn(example("methods/uml-deployment.json"), "app")).toBe("cube");
    expect(prstIn(example("methods/sysml-internal-block.json"), "drive")).toBe("roundRect");
    expect(prstIn(example("methods/sysml-internal-block.json"), "p-wheel")).toBe("rect");
    expect(prstIn(example("methods/archimate-nested.json"), "either")).toBe("ellipse");
  });

  it("keeps a box's words in its middle when nothing else is written in it, however many lines the slide's font takes", () => {
    const doc = example("methods/service-blueprint.json");
    const { deck, slides } = checkContent(doc);
    const card = doc.nodes.find((n) => n.label === "Text: ready to collect")!;
    const body = shapeById(slides[0]!, deck.slides[0]!.nodeShapes.get(card.id)!)[0]!.getElementsByTagNameNS(NS_A, "bodyPr")[0]!;
    expect(body.getAttribute("anchor")).toBe("ctr");
    expect(Math.abs(Number(body.getAttribute("tIns")) - Number(body.getAttribute("bIns")))).toBeLessThan(40_000); // about 3pt
  });

  it("puts a group's frame and members in one real group, frame first", () => {
    const doc = example("swimlane-approvals.json");
    const { deck, slides } = checkContent(doc);
    const lane = doc.nodes.find((n) => n.kind === "lane" && doc.nodes.some((m) => m.parentId === n.id))!;
    const [frame] = shapeById(slides[0]!, deck.slides[0]!.nodeShapes.get(lane.id)!);
    const group = frame!.parentElement!;
    expect(group.localName).toBe("grpSp");
    expect(group.children[2]).toBe(frame); // after nvGrpSpPr and grpSpPr: behind what it holds
    for (const member of doc.nodes.filter((n) => n.parentId === lane.id)) {
      const [shape] = shapeById(slides[0]!, deck.slides[0]!.nodeShapes.get(member.id)!);
      expect(group.contains(shape!), member.label).toBe(true);
    }
  });

  it("writes arrowheads, dashes and colours from the line", () => {
    const doc = validateTemplate({
      version: 1,
      nodes: [
        { id: "a", label: "A", kind: "service", x: 0, y: 0, w: 180, h: 76 },
        { id: "b", label: "B", kind: "service", x: 400, y: 0, w: 180, h: 76 },
      ],
      edges: [{ id: "e", source: "a", target: "b", style: "dashed", color: "rose", direction: "both", label: "calls" }],
    });
    const { deck, slides } = checkContent(doc);
    const [cxn] = shapeById(slides[0]!, deck.slides[0]!.edgeShapes.get("e")!);
    expect(cxn!.getElementsByTagNameNS(NS_A, "prstGeom")[0]!.getAttribute("prst")).toBe("straightConnector1");
    expect(cxn!.getElementsByTagNameNS(NS_A, "headEnd")[0]!.getAttribute("type")).toBe("triangle");
    expect(cxn!.getElementsByTagNameNS(NS_A, "tailEnd")[0]!.getAttribute("type")).toBe("triangle");
    expect(cxn!.getElementsByTagNameNS(NS_A, "custDash").length).toBe(1);
    expect(cxn!.getElementsByTagNameNS(NS_A, "srgbClr")[0]!.getAttribute("val")).toBe("FB7185");
    // a's right side (site 3) to b's left (site 1).
    expect(cxn!.getElementsByTagNameNS(NS_A, "stCxn")[0]!.getAttribute("idx")).toBe("3");
    expect(cxn!.getElementsByTagNameNS(NS_A, "endCxn")[0]!.getAttribute("idx")).toBe("1");
    // Its label is a text box of its own.
    const label = [...slides[0]!.getElementsByTagNameNS(NS_P, "cNvPr")].find((c) => c.getAttribute("name") === "Label: calls");
    expect(label?.parentElement?.parentElement?.textContent).toBe("calls");
  });

  it("follows a light palette and the marketing dress", () => {
    const doc = example("architecture/platform-migration.json");
    const { slides } = checkContent(doc, LIGHT_EXPORT_PALETTE, { mode: "marketing" });
    const bg = slides[0]!.getElementsByTagNameNS(NS_P, "bg")[0]!;
    expect(bg.getElementsByTagNameNS(NS_A, "srgbClr")[0]!.getAttribute("val")).toBe("F8FAFC");
    expect(slides[0]!.getElementsByTagNameNS(NS_A, "gradFill").length).toBeGreaterThan(0);
    expect(slides[0]!.getElementsByTagNameNS(NS_A, "outerShdw").length).toBeGreaterThan(0);
  });

  it("gives every card with an inside a slide, linked both ways", () => {
    const migration = example("architecture/platform-migration.json");
    // Without the maps it infers, which have slides of their own.
    const doc = { ...migration, settings: { ...migration.settings, inferBoundary: undefined } };
    const { deck, slides } = checkContent(doc);
    const cards = doc.nodes.filter((n) => doc.nodes.some((m) => m.parentId === n.id) && n.kind !== "group");
    expect(deck.slides.map((s) => s.focus)).toEqual([null, ...cards.map((c) => c.id)]);
    const parts = unzip(deck.bytes);
    cards.forEach((card, i) => {
      const [shape] = shapeById(slides[0]!, deck.slides[0]!.nodeShapes.get(card.id)!);
      const link = shape!.getElementsByTagNameNS(NS_A, "hlinkClick")[0]!;
      // Slide 1 is the title slide; the top level is slide 2, each card's inside after it.
      const rels = xmlOf(parts, "ppt/slides/_rels/slide2.xml.rels");
      const rel = [...rels.getElementsByTagName("Relationship")].find((r) => r.getAttribute("Id") === link.getAttributeNS(NS_R, "id"))!;
      expect(rel.getAttribute("Target")).toBe(`slide${i + 3}.xml`);
      // The level names itself, and its title leads back up.
      const inside = slides[i + 1]!;
      const title = [...inside.getElementsByTagNameNS(NS_P, "cNvPr")].find((c) => c.getAttribute("name") === "Level title")!;
      expect(title.parentElement!.parentElement!.textContent).toContain(card.label);
      expect(title.getElementsByTagNameNS(NS_A, "hlinkClick").length).toBe(1);
    });
  });

  it("draws a level as its boundary map is seen: icons and names, or cards that nothing is named after", () => {
    const box = (id: string, label: string, x: number, more = {}) => ({ id, label, kind: "service", icon: "none", description: "", parentId: null, x, y: 0, w: 170, h: 76, ...more });
    const nodes = [box("crm", "CRM", 0), box("orders", "Orders", 400), box("search", "Order Search", 0, { parentId: "orders" })];
    const edges = [{ id: "e", source: "crm", target: "search", label: "customers", style: "solid", color: "slate" }];
    const seen = (boundaryView: "focus" | "summary") => {
      const { deck, slides } = checkContent(validateTemplate({ version: 1, settings: { boundaryView }, nodes, edges }));
      const at = deck.slides.findIndex((s) => s.focus === "orders");
      const named = (name: string) => [...slides[at]!.getElementsByTagNameNS(NS_P, "cNvPr")].find((c) => c.getAttribute("name") === name)?.parentElement?.parentElement;
      return { slide: slides[at]!, shapes: deck.slides[at]!.nodeShapes, named };
    };
    const focus = seen("focus");
    // The name stands clear of the shape a line holds on to: as wide as it needs to be, on one line.
    const name = focus.named("CRM: name")!;
    expect(name.textContent).toBe("CRM");
    expect(focus.shapes.has("ghost:crm")).toBe(true);
    expect(name.getElementsByTagNameNS(NS_A, "bodyPr")[0]!.getAttribute("wrap")).toBe("none");
    const [body] = shapeById(focus.slide, focus.shapes.get("ghost:crm")!);
    expect(body!.textContent).toBe("");
    const summary = seen("summary");
    expect(summary.slide.documentElement.textContent).toMatch(/Sources/);
    expect(summary.named("CRM: name")!.textContent).toBe("CRM");
  });

  it("names in a slide's notes who a crowded side folds, and links that name to nothing", () => {
    const box = (id: string, label: string, more = {}) => ({ id, label, kind: "service", x: 0, y: 0, w: 170, h: 76, ...more });
    const sources = Array.from({ length: 26 }, (_, i) => box(`s${i}`, `Source ${i}`));
    const { deck, slides, parts } = checkContent(validateTemplate({ version: 1, settings: { boundaryView: "focus" }, nodes: [box("orders", "Orders"), box("in", "Intake", { parentId: "orders" }), ...sources], edges: sources.map((s, i) => ({ id: `e${i}`, source: s.id, target: "in" })) }));
    const at = deck.slides.findIndex((s) => s.focus === "orders");
    expect(notesOf(parts, deck.slides[at]!.number)).toContain("And 3 more — Source 23, Source 24, Source 25");
    const more = [...slides[at]!.getElementsByTagNameNS(NS_P, "cNvPr")].find((c) => c.getAttribute("name")?.startsWith("and 3 more"))!;
    expect(more.getElementsByTagNameNS(NS_A, "hlinkClick")).toHaveLength(0);
  });

  it("is offered for architecture documents — as the diagram and as its hierarchy — and for sequence diagrams", async () => {
    const PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    expect(BUILTIN_EXPORTERS.pptx?.label).toBe("PowerPoint (.pptx)");
    const out = await BUILTIN_EXPORTERS.pptx!.run({ template: example("flowchart-euclid.json"), registry, filename: "flow" });
    expect(out!.filename).toBe("flow.pptx");
    expect(out!.blob.type).toBe(PPTX);
    checkPackage(new Uint8Array(await out!.blob.arrayBuffer()));

    expect(BUILTIN_EXPORTERS["pptx-hierarchy"]?.label).toBe("PowerPoint, as a hierarchy (.pptx)");
    const tree = await BUILTIN_EXPORTERS["pptx-hierarchy"]!.run({ template: example("architecture/platform-migration.json"), registry, filename: "migration" });
    expect(tree!.filename).toBe("migration-hierarchy.pptx");
    expect(tree!.blob.type).toBe(PPTX);
    checkPackage(new Uint8Array(await tree!.blob.arrayBuffer()));

    expect(BUILTIN_SEQUENCE_EXPORTERS.pptx?.label).toBe("PowerPoint (.pptx)");
    const seq = await BUILTIN_SEQUENCE_EXPORTERS.pptx!.run({ template: validateSequence(read("order-flow.json")), registry, filename: "order" });
    expect(seq!.filename).toBe("order.pptx");
    expect(seq!.blob.type).toBe(PPTX);
    checkPackage(new Uint8Array(await seq!.blob.arrayBuffer()));
  });
});

// ─── Every shipped example ───────────────────────────────────────────────────

describe("every shipped diagram", () => {
  // At any depth; a sequence file has participants, not nodes, and gets no deck.
  const examples = (readdirSync(EXAMPLES, { recursive: true }) as string[]).filter(
    (f) => f.endsWith(".json") && Array.isArray(read(f).nodes),
  );

  it("finds them", () => expect(examples.length).toBeGreaterThan(10));

  it.each(examples)("%s exports a deck that opens, in either dress", (file) => {
    const doc = example(file);
    checkContent(doc);
    checkContent(doc, LIGHT_EXPORT_PALETTE, { mode: "marketing" });
  });
});

/** A deck's slides and no more: the files themselves are checked above, every example's. */
function slidesAlone(bytes: Uint8Array): Document[] {
  const parts = unzip(bytes);
  const slides: Document[] = [];
  for (let n = 1; parts.has(`ppt/slides/slide${n}.xml`); n++) slides.push(parser.parseFromString(new TextDecoder().decode(parts.get(`ppt/slides/slide${n}.xml`)!), "application/xml"));
  return slides;
}

describe("the legend", () => {
  it("keeps every line on its card, where the slide's text is larger than the picture's", () => {
    let lines = 0;
    for (const file of readdirSync(EXAMPLES, { recursive: true }) as string[]) {
      if (!file.endsWith(".json") || !Array.isArray(read(file).nodes)) continue;
      for (const slide of slidesAlone(buildDeck(example(file), registry, LIGHT_EXPORT_PALETTE, { mode: "marketing", titleSlide: false }).bytes)) {
        const shapes = [...slide.getElementsByTagNameNS(NS_P, "sp")].map((sp) => {
          const at = (tag: string, name: string) => Number(sp.getElementsByTagNameNS(NS_A, tag)[0]?.getAttribute(name)) / 12700;
          return { sp, name: sp.getElementsByTagNameNS(NS_P, "cNvPr")[0]!.getAttribute("name")!, x: at("off", "x"), w: at("ext", "cx"), h: at("ext", "cy") };
        });
        const card = shapes.filter((s) => s.name === "Legend").sort((a, b) => b.w * b.h - a.w * a.h)[0];
        for (const { sp, name, x } of shapes) {
          if (!card || !name.startsWith("Legend: ") || (sp.getElementsByTagNameNS(NS_A, "pPr")[0]?.getAttribute("algn") ?? "l") !== "l") continue;
          const run = sp.getElementsByTagNameNS(NS_A, "rPr")[0]!;
          const size = Number(run.getAttribute("sz")) / 100;
          const font = run.getElementsByTagNameNS(NS_A, "latin")[0]!.getAttribute("typeface") !== "+mn-lt" ? "mono" : run.getAttribute("b") === "1" ? "sans-bold" : "sans";
          expect(linesIn(sp.textContent!.trim(), size, card.x + card.w - x, font), `${file}: ${name}`).toBe(1);
          lines++;
        }
      }
    }
    expect(lines).toBeGreaterThan(100);
  });

  it("stays on a slide that can grow no more", () => {
    const road = example("roadmap.json");
    const copies = [...Array(8).keys()];
    const own = (id: string | null | undefined, i: number) => (id ? `${id}-${i}` : id);
    const doc = validateTemplate({
      ...road,
      nodes: copies.flatMap((i) => road.nodes.map((n) => ({ ...n, id: own(n.id, i)!, parentId: own(n.parentId, i), date: undefined, x: (n.x ?? 0) + (n.parentId ? 0 : i * 3200) }))),
      edges: copies.flatMap((i) => road.edges.map((e) => ({ ...e, id: own(e.id, i)!, source: own(e.source, i)!, target: own(e.target, i)! }))),
    } as unknown as DiagramTemplate);
    const [slide] = slidesAlone(buildDeck(doc, registry, LIGHT_EXPORT_PALETTE, { mode: "marketing", titleSlide: false }).bytes);
    const right = [...slide!.getElementsByTagNameNS(NS_P, "sp")]
      .filter((sp) => sp.getElementsByTagNameNS(NS_P, "cNvPr")[0]!.getAttribute("name") === "Legend")
      .map((sp) => Number(sp.getElementsByTagNameNS(NS_A, "off")[0]!.getAttribute("x")) + Number(sp.getElementsByTagNameNS(NS_A, "ext")[0]!.getAttribute("cx")));
    // PowerPoint's largest slide is 56 inches wide.
    expect(Math.max(...right)).toBeGreaterThan(50 * 914400);
    expect(Math.max(...right)).toBeLessThan(56 * 914400);
  });
});

// ─── Boundary maps ───────────────────────────────────────────────────────────

describe("a box with only a boundary map", () => {
  const shop = (over: object = {}) =>
    validateTemplate({
      version: 1,
      nodes: [
        { id: "crm", label: "CRM", kind: "external" },
        { id: "orders", label: "Orders", x: 300 },
        { id: "vpc", label: "Network", kind: "group", x: 600, w: 300, h: 200 },
        { id: "api", label: "API", parentId: "vpc", x: 30, y: 60 },
        { id: "db", label: "Store", kind: "database", x: 300, y: 300 },
      ],
      edges: [
        { id: "a", source: "crm", target: "orders" },
        { id: "b", source: "orders", target: "vpc" },
        { id: "c", source: "api", target: "db" },
      ],
      ...over,
    } as never);
  const focuses = (doc: DiagramTemplate) => buildDeck(doc, registry).slides.map((s) => s.focus);

  it("has a slide where the document infers, or a map was made, and not otherwise", () => {
    expect(focuses(shop())).toEqual([null]);
    expect(focuses(shop({ settings: { inferBoundary: true } }))).toEqual([null, "crm", "orders", "vpc", "api", "db"]);
    expect(focuses(shop({ meta: { views: { orders: { shown: { "ghost:crm": true } } } } }))).toEqual([null, "orders"]);
    // A group's inside is on the slide the group is on; its map is not.
    expect(focuses(shop({ meta: { views: { vpc: { shown: { "ghost:orders": true } } } } }))).toEqual([null, "vpc"]);
  });

  it("is a click from its box, which wears a ⊞, and leads back", () => {
    const deck = buildDeck(shop({ meta: { title: "Shop", views: { orders: { shown: { "ghost:crm": true } } } } }), registry);
    const { parts, slides } = checkPackage(deck.bytes);
    const [top, map] = deck.slides;
    const shape = (slide: number, id: number) => [...slides[slide - 1]!.getElementsByTagNameNS(NS_P, "cNvPr")].find((c) => c.getAttribute("id") === String(id))!.parentElement!.parentElement!;
    expect(linkTarget(parts, top!.number, shape(top!.number, top!.nodeShapes.get("orders")!))).toBe(map!.number);
    expect(linkTarget(parts, map!.number, shape(map!.number, map!.nodeShapes.get("boundary:orders")!))).toBe(top!.number);
    expect(slides[top!.number - 1]!.documentElement.textContent!.match(/⊞/g)).toHaveLength(1);
    expect(slides[map!.number - 1]!.documentElement.textContent).not.toContain("⊞");
  });
});

// ─── The title slide and the speaker notes ───────────────────────────────────

const shapeNamed = (doc: Document, name: string) =>
  [...doc.getElementsByTagNameNS(NS_P, "cNvPr")].find((c) => c.getAttribute("name") === name)?.parentElement?.parentElement;

describe("a name longer than its box", () => {
  const nameOf = (shape: Element) => shape.getElementsByTagNameNS(NS_A, "p")[0]!.textContent!;
  const namesCut = (doc: DiagramTemplate, file: string) => {
    const { deck, slides } = checkContent(doc, LIGHT_EXPORT_PALETTE, { mode: "marketing" });
    const cut: string[] = [];
    for (const n of doc.nodes) {
      const id = deck.slides[0]!.nodeShapes.get(n.id);
      const [shape] = id === undefined ? [] : shapeById(slides[0]!, id);
      if (!shape?.getElementsByTagNameNS(NS_A, "p").length) continue;
      const said = nameOf(shape);
      if (!said || said === n.label.trim() || said === `▸ ${n.label}`) continue;
      expect(said, `${file}: ${n.label}`).toMatch(/…$/);
      expect(n.label.startsWith(said.replace(/^▸ /, "").slice(0, -1).trimEnd()), said).toBe(true);
      // What was cut is still said, to whoever asks the shape.
      const about = shape.getElementsByTagNameNS(NS_P, "cNvPr")[0]!;
      expect(about.getAttribute("name")).toBe(n.label);
      expect(about.getAttribute("descr")).toContain(n.label);
      cut.push(n.label);
    }
    return cut;
  };

  it("is cut on its one line, where its dates stand under it", () => {
    expect(namesCut(example("delivery/opening-night.json"), "opening-night")).toEqual(["Hang and focus the lights", "Dress rehearsal", "Opening night"]);
    expect(namesCut(example("roadmap.json"), "roadmap")).toEqual(["Public launch"]);
  });

  it("is whole wherever nothing is under it, and on every other diagram we ship", () => {
    for (const file of readdirSync(EXAMPLES, { recursive: true }) as string[]) {
      if (!file.endsWith(".json") || /opening-night|roadmap/.test(file) || !Array.isArray(read(file).nodes)) continue;
      expect(namesCut(example(file), file), file).toEqual([]);
    }
    // PowerPoint's diamond has half its width for words, where the picture has more: the name is told not to wrap.
    const plan = example("delivery/delivery-plan-states.json");
    const { deck, slides } = checkContent(plan, LIGHT_EXPORT_PALETTE, { mode: "marketing" });
    const [release] = shapeById(slides[0]!, deck.slides[0]!.nodeShapes.get(plan.nodes.find((n) => n.label === "Release 3.2")!.id)!);
    expect(release!.getElementsByTagNameNS(NS_A, "bodyPr")[0]!.getAttribute("wrap")).toBe("none");
    // On its own in a box too narrow for one line, it wraps, as PowerPoint's own shapes do.
    const doc = validateTemplate({
      version: 1,
      settings: { nodeLabels: "truncate" },
      nodes: [{ id: "a", label: "Reconcile every payment", kind: "service", icon: "none", x: 0, y: 0, w: 130, h: 90 }],
      edges: [],
    } as unknown as DiagramTemplate);
    expect(namesCut(doc, "alone")).toEqual([]);
  });

  it("is cut on a folded group and along a lane, which have one line for it", () => {
    const long = "Everything the warehouse does after closing time on a holiday";
    const doc = validateTemplate({
      version: 1,
      settings: { nodeLabels: "truncate" },
      nodes: [
        { id: "g", label: long, kind: "group", x: 0, y: 0, w: 300, h: 200, collapsed: true },
        { id: "in", label: "In", kind: "service", parentId: "g", x: 20, y: 50 },
        { id: "lane", label: long, kind: "lane", x: 0, y: 300, w: 700, h: 120 },
        { id: "step", label: "Step", kind: "process", parentId: "lane", x: 80, y: 30 },
      ],
      edges: [],
    } as unknown as DiagramTemplate);
    const { slides } = checkContent(doc);
    const text = slides[0]!.documentElement.textContent!;
    expect(text).not.toContain(long);
    expect(text.match(/Everything[^…]*…/g)!.length).toBe(2);
    // Who asks either shape is told all of it.
    expect([...slides[0]!.getElementsByTagNameNS(NS_P, "cNvPr")].filter((c) => c.getAttribute("descr") === long)).toHaveLength(2);
  });

  it("takes the lines there are over its rows, and its description what is left of them", () => {
    const about = "A baked loaf. Composition: deleting a recipe deletes its breads, and every label printed for them.";
    const card = (more: Record<string, unknown>) =>
      validateTemplate({ version: 1, settings: { nodeLabels: "truncate" }, nodes: [{ id: "a", label: "Bread", kind: "service", icon: "none", description: about, x: 0, y: 0, w: 220, h: 120, ...more }], edges: [] } as unknown as DiagramTemplate);
    const said = (doc: DiagramTemplate, mode: "marketing" | "technical") => {
      const { deck, slides } = checkContent(doc, LIGHT_EXPORT_PALETTE, { mode });
      const [shape] = shapeById(slides[0]!, deck.slides[0]!.nodeShapes.get("a")!);
      expect(shape!.getElementsByTagNameNS(NS_P, "cNvPr")[0]!.getAttribute("descr")).toContain(about);
      const inset = (side: string) => Number(shape!.getElementsByTagNameNS(NS_A, "bodyPr")[0]!.getAttribute(side));
      const wide = (Number(shape!.getElementsByTagNameNS(NS_A, "ext")[0]!.getAttribute("cx")) - inset("lIns") - inset("rIns")) / 12700;
      return [...shape!.getElementsByTagNameNS(NS_A, "p")].map((p, i) => {
        const size = Number(p.getElementsByTagNameNS(NS_A, "rPr")[0]!.getAttribute("sz")) / 100;
        return { text: p.textContent!, lines: linesIn(p.textContent!, size, wide, i ? "sans" : "sans-bold") };
      });
    };
    for (const mode of ["marketing", "technical"] as const) {
      const [name, text] = said(card({ kind: "table", fields: [{ id: "id", name: "id", type: "int", key: "pk" }] }), mode);
      expect(name).toEqual({ text: "Bread", lines: 1 });
      // A second line of it would stand on the rule over the row, with the kind shown or not.
      expect(text!.lines).toBe(1);
      expect(text!.text).toMatch(/^A baked loaf.*…$/);
      // With nothing under it, and the room, it is all there.
      expect(said(card({ wrap: true }), mode)[1]!.text).toBe(about);
    }
  });

  it("is not cut, nor is a description, where the picture has all of it", () => {
    let texts = 0;
    for (const file of readdirSync(EXAMPLES, { recursive: true }) as string[]) {
      if (!file.endsWith(".json") || !Array.isArray(read(file).nodes)) continue;
      const doc = example(file);
      for (const mode of ["marketing", "technical"] as const) {
        const { cmds } = emitTemplate({ ...doc, meta: { ...doc.meta, title: undefined, versionTag: undefined } }, registry, LIGHT_EXPORT_PALETTE, emitOptions({ mode }));
        const deck = buildDeck(doc, registry, LIGHT_EXPORT_PALETTE, { mode, titleSlide: false });
        const slide = slidesAlone(deck.bytes)[0]!;
        const shapes = new Map([...slide.getElementsByTagNameNS(NS_P, "cNvPr")].map((c) => [Number(c.getAttribute("id")), c.parentElement!.parentElement!]));
        for (const n of doc.nodes) {
          const shape = shapes.get(deck.slides[0]!.nodeShapes.get(n.id) ?? -1);
          const said = (shape ? [...shape.getElementsByTagNameNS(NS_A, "p")] : []).map((p) => p.textContent!);
          for (const whole of [n.label, n.description]) {
            const drawn = whole ? cmds.filter((c) => c.op === "text" && c.tag?.id === `node:${n.id}` && pieceOf(c.text, whole)) : [];
            if (!whole || !drawn.length || drawn.some((c) => c.op === "text" && isCut(c.text, whole))) continue;
            texts++;
            expect(said.filter((t) => isCut(t, whole) && pieceOf(t, whole)), `${file}, ${mode}: ${whole}`).toEqual([]);
          }
        }
      }
    }
    expect(texts).toBeGreaterThan(500);
    // A requirement's text stands under its rows, in the two lines there are.
    const drone = example("methods/sysml-requirements.json");
    const { deck, slides } = checkContent(drone);
    expect(shapeById(slides[0]!, deck.slides[0]!.nodeShapes.get("range")!)[0]!.textContent).toContain("Reach any address within 10 km and return.");
  });

  it("keeps clear of the rule over its rows, as its description does", () => {
    let ruled = 0;
    for (const file of readdirSync(EXAMPLES, { recursive: true }) as string[]) {
      if (!file.endsWith(".json") || !Array.isArray(read(file).nodes)) continue;
      const doc = example(file);
      for (const mode of ["marketing", "technical"] as const) {
        const deck = buildDeck(doc, registry, LIGHT_EXPORT_PALETTE, { mode, titleSlide: false });
        const slide = slidesAlone(deck.bytes)[0]!;
        const pt = (el: Element, tag: string, name: string) => Number(el.getElementsByTagNameNS(NS_A, tag)[0]?.getAttribute(name) ?? 0) / 12700;
        const shapes = new Map([...slide.getElementsByTagNameNS(NS_P, "cNvPr")].map((c) => [Number(c.getAttribute("id")), c.parentElement!.parentElement!]));
        for (const n of doc.nodes) {
          const shape = shapes.get(deck.slides[0]!.nodeShapes.get(n.id) ?? -1);
          const lineOf = (p: Element) => p.getElementsByTagNameNS(NS_A, "rPr")[0];
          const words = [...(shape?.getElementsByTagNameNS(NS_A, "p") ?? [])].filter(lineOf);
          if (!shape || !words.length || shape.getElementsByTagNameNS(NS_A, "bodyPr")[0]!.getAttribute("anchor") !== "t") continue;
          // Where the last of its lines stands, as PowerPoint sets them: each 1.2 of its size under the one before.
          const geom = shape.getElementsByTagNameNS(NS_A, "prstGeom")[0];
          const adj = Object.fromEntries([...(geom?.getElementsByTagNameNS(NS_A, "gd") ?? [])].map((g) => [g.getAttribute("name")!, Number(g.getAttribute("fmla")!.slice(4))]));
          const own = presetTextRect({ prst: geom?.getAttribute("prst") ?? "rect", adj }, pt(shape, "ext", "cx"), pt(shape, "ext", "cy"));
          const wide = pt(shape, "ext", "cx") - own.l - own.r - pt(shape, "bodyPr", "lIns") - pt(shape, "bodyPr", "rIns");
          let y = pt(shape, "off", "y") + own.t + pt(shape, "bodyPr", "tIns");
          let size = 0;
          words.forEach((p, i) => {
            size = Number(lineOf(p)!.getAttribute("sz")) / 100;
            y += Number(p.getElementsByTagNameNS(NS_A, "spcPts")[0]?.getAttribute("val") ?? 0) / 100 + linesIn(p.textContent!, size, wide, i ? "sans" : "sans-bold") * size * 1.2;
          });
          const baseline = y - size * 0.3;
          for (const rule of [...shape.parentElement!.children].filter((c) => c !== shape && c.localName === "sp" && pt(c, "ext", "cy") === 0 && pt(c, "ext", "cx") > wide * 0.8)) {
            // One through the words strikes them out.
            if (pt(rule, "off", "y") < baseline - size * 0.2) continue;
            ruled++;
            expect(pt(rule, "off", "y"), `${file}, ${mode}: ${n.label}`).toBeGreaterThan(baseline + size * 0.1);
          }
        }
      }
    }
    expect(ruled).toBeGreaterThan(50);
  });

  it("is counted in lines as PowerPoint breaks them, and cut to so many", () => {
    expect(linesIn("one two three", 13, 1000, "sans-bold")).toBe(1);
    expect(linesIn("one\ntwo", 13, 1000, "sans")).toBe(2);
    expect(linesIn("abcdefghijklmnopqrstuvwxyz", 13, 60, "mono")).toBeGreaterThan(3);
    const long = "Measure what every supplier sends to the northern region warehouse on a weekday 🚚🚚🚚";
    expect(onLines(long, 9, 13, 200)).toBe(long);
    for (const lines of [1, 2, 3]) {
      const cut = onLines(long, lines, 13, 120);
      expect(linesIn(cut, 13, 120, "sans-bold")).toBe(lines);
      expect(cut).toMatch(/^Measure.*[^ ]…$/);
    }
    // Never through half of a character, whatever is left of the room.
    expect(onLines("🚚🚚🚚🚚", 1, 13, 30)).toMatch(/^🚚+…$/u);
  });

  it("has a space for a break, where it has one line", () => {
    const doc = validateTemplate({ version: 1, settings: { nodeLabels: "truncate" }, nodes: [{ id: "a", label: "Order\nservice", kind: "service", date: "2027-01-02", x: 0, y: 0, w: 220, h: 76 }], edges: [] } as unknown as DiagramTemplate);
    for (const mode of ["marketing", "technical"] as const) {
      const { deck, slides } = checkContent(doc, LIGHT_EXPORT_PALETTE, { mode });
      expect(nameOf(shapeById(slides[0]!, deck.slides[0]!.nodeShapes.get("a")!)[0]!)).toBe("Order service");
    }
  });

  it("is cut in a hierarchy's cell, over its description", () => {
    const label = "Everything the warehouse does after closing time on a holiday, and who it does it for, and what comes of it in the end for them";
    const doc = validateTemplate({ version: 1, nodes: [{ id: "a", label, kind: "service", description: "What it is for.", x: 0, y: 0 }, { id: "b", label: "B", kind: "service", x: 0, y: 300 }], edges: [{ id: "e", source: "a", target: "b", relation: "hierarchy" }] } as unknown as DiagramTemplate);
    const deck = buildHierarchyDeck(doc, registry, LIGHT_EXPORT_PALETTE, { titleSlide: false });
    const [cell] = shapeById(checkPackage(deck.bytes).slides[0]!, deck.slides[0]!.cellShapes.get("a")!);
    expect(nameOf(cell!)).toMatch(/^Everything.*…$/);
    expect(cell!.getElementsByTagNameNS(NS_P, "cNvPr")[0]!.getAttribute("descr")).toBe(`${label}. What it is for.`);
  });

  it("is cut in a participant's box", () => {
    const label = "Overnight reconciliation and settlement service";
    const seq = validateSequence({ participants: [{ id: "a", label }, { id: "b", label: "Bank" }], messages: [{ from: "a", to: "b", label: "Pay" }] });
    const deck = buildSequenceDeck(seq, {}, { titleSlide: false });
    const slide = checkPackage(deck.bytes).slides[0]!;
    const [shape] = shapeById(slide, deck.participantShapes.get("a")!);
    expect([...shape!.getElementsByTagNameNS(NS_A, "p")].at(-1)!.textContent).toMatch(/^Overnight.*…$/);
    expect(shape!.getElementsByTagNameNS(NS_P, "cNvPr")[0]!.getAttribute("name")).toBe(label);
  });
});

describe("a line's ends", () => {
  const ends = (relation: Record<string, unknown>) => {
    const doc = validateTemplate({
      version: 1,
      nodes: [
        { id: "a", label: "A", kind: "uml-class", x: 0, y: 0, w: 180, h: 76 },
        { id: "b", label: "B", kind: "uml-class", x: 400, y: 0, w: 180, h: 76 },
      ],
      edges: [{ id: "e", source: "a", target: "b", ...relation }],
    } as unknown as DiagramTemplate);
    const { deck, slides } = checkContent(doc, LIGHT_EXPORT_PALETTE);
    const [cxn] = shapeById(slides[0]!, deck.slides[0]!.edgeShapes.get("e")!);
    const own = (tag: string) => cxn!.getElementsByTagNameNS(NS_A, tag)[0]!.getAttribute("type");
    const drawn = [...slides[0]!.getElementsByTagNameNS(NS_P, "sp")].filter((s) => s.getElementsByTagNameNS(NS_P, "cNvPr")[0]!.getAttribute("name") === "Line end");
    return { own: [own("headEnd"), own("tailEnd")], fills: drawn.map((s) => s.getElementsByTagNameNS(NS_P, "spPr")[0]!.querySelector(":scope > solidFill > srgbClr")?.getAttribute("val") ?? "none") };
  };
  const page = LIGHT_EXPORT_PALETTE.bg.replace("#", "").toUpperCase();

  it("are PowerPoint's own where it has the same: a filled arrow, an open one", () => {
    expect(ends({ relation: "uml-dependency" })).toEqual({ own: ["none", "arrow"], fills: [] });
    expect(ends({}).own).toEqual(["none", "triangle"]);
  });

  it("are drawn where it has none: a hollow one isn't a filled one, which would say something else", () => {
    expect(ends({ relation: "uml-generalization" })).toEqual({ own: ["none", "none"], fills: [page] });
    const [part, whole] = [ends({ relation: "uml-aggregation" }), ends({ relation: "uml-composition" })];
    expect(part.own).toEqual(["none", "none"]);
    expect(whole.own).toEqual(["none", "none"]);
    expect(part.fills).toEqual([page]);
    expect(whole.fills).toHaveLength(1);
    expect(whole.fills).not.toEqual(part.fills);
  });
});

describe("the title slide", () => {
  it("comes first: the title, the description, the facts, and a contents list linking to every level", () => {
    const doc = example("architecture/platform-migration.json");
    const described = validateTemplate({ ...read("architecture/platform-migration.json"), meta: { ...doc.meta, description: "From one deployable to five", versionTag: "v3" } });
    const deck = buildDeck(described, registry);
    const { parts, slides } = checkPackage(deck.bytes);
    const title = slides[0]!;
    expect(title.getElementsByTagNameNS(NS_P, "cSld")[0]!.getAttribute("name")).toBe("Title");
    expect(shapeNamed(title, "Title")!.textContent).toBe(doc.meta!.title);
    expect(shapeNamed(title, "Subtitle")!.textContent).toBe("From one deployable to five");
    expect(shapeNamed(title, "Facts")!.textContent).toContain("v3");
    // It has the inferring on: boxes with nothing inside have a slide of what is round them, counted apart.
    const inside = new Set(doc.nodes.map((n) => n.parentId));
    const maps = deck.slides.filter((s) => s.focus !== null && !inside.has(s.focus)).length;
    expect(maps).toBeGreaterThan(0);
    expect(shapeNamed(title, "Facts")!.textContent).toContain(`${deck.slides.length - maps} levels  ·  ${maps} boundary maps`);
    // The title starts the show; each contents line opens its level.
    expect(linkTarget(parts, 1, shapeNamed(title, "Title")!)).toBe(2);
    const labels = deck.slides.map((s) => (s.focus === null ? doc.meta!.title! : doc.nodes.find((n) => n.id === s.focus)!.label));
    deck.slides.forEach((s, i) => {
      const line = shapeNamed(title, `Contents: ${labels[i]}`);
      expect(line, labels[i]).toBeTruthy();
      expect(linkTarget(parts, 1, line!)).toBe(s.number);
    });
    // Nothing leads back to it.
    for (let n = 2; n <= slides.length; n++) {
      const rels = xmlOf(parts, `ppt/slides/_rels/slide${n}.xml.rels`);
      expect([...rels.getElementsByTagName("Relationship")].some((r) => r.getAttribute("Target") === "slide1.xml")).toBe(false);
    }
    // Its notes are the description.
    expect(notesOf(parts, 1)).toEqual(["From one deployable to five"]);
    // In the deck's palette.
    expect(title.getElementsByTagNameNS(NS_P, "bg")[0]!.getElementsByTagNameNS(NS_A, "srgbClr")[0]!.getAttribute("val")).toBe("0F172A");
    const light = checkPackage(buildDeck(described, registry, LIGHT_EXPORT_PALETTE).bytes).slides[0]!;
    expect(light.getElementsByTagNameNS(NS_P, "bg")[0]!.getElementsByTagNameNS(NS_A, "srgbClr")[0]!.getAttribute("val")).toBe("F8FAFC");
  });

  it("leaves the maps out of the contents when there are too many to read", () => {
    const doc = validateTemplate({
      version: 1,
      settings: { inferBoundary: true },
      nodes: [{ id: "hub", label: "Hub" }, { id: "in", label: "Inside", parentId: "hub" }, ...Array.from({ length: 60 }, (_, i) => ({ id: `n${i}`, label: `Box ${i}`, x: i * 200, y: 300 }))],
      edges: Array.from({ length: 60 }, (_, i) => ({ id: `e${i}`, source: `n${i}`, target: "hub" })),
    } as never);
    const deck = buildDeck(doc, registry);
    expect(deck.slides).toHaveLength(62);
    const title = checkPackage(deck.bytes).slides[0]!;
    const listed = [...title.getElementsByTagNameNS(NS_P, "cNvPr")].map((c) => c.getAttribute("name")!).filter((n) => n.startsWith("Contents: "));
    expect(listed).toEqual(["Contents: Overview", "Contents: Hub"]);
  });

  it("has no contents list for a deck of one level, and goes with titleSlide: false", () => {
    const doc = example("flowchart-euclid.json");
    const { slides } = checkPackage(renderTemplateToPptx(doc, registry));
    expect(slides.length).toBe(2);
    expect([...slides[0]!.getElementsByTagNameNS(NS_P, "cNvPr")].some((c) => c.getAttribute("name")!.startsWith("Contents"))).toBe(false);
    const bare = checkPackage(renderTemplateToPptx(doc, registry, {}, { titleSlide: false }));
    expect(bare.slides.length).toBe(1);
    expect(bare.slides[0]!.getElementsByTagNameNS(NS_P, "cSld")[0]!.getAttribute("name")).toBe(doc.meta!.title);
    // A document with no title still gets a title slide, named for what it is.
    const untitled = checkPackage(renderTemplateToPptx(validateTemplate({ version: 1, nodes: [], edges: [] }), registry));
    expect(shapeNamed(untitled.slides[0]!, "Title")!.textContent).toBe("Untitled diagram");
  });
});

describe("the speaker notes", () => {
  it("list each slide's described boxes, name then description, after the level's own description", () => {
    const raw = read("software-factory/agent-pipeline.json");
    raw.meta = { ...raw.meta, description: "The checkout feature, from spec to ship" };
    const doc = validateTemplate(raw);
    const deck = buildDeck(doc, registry);
    const { parts } = checkPackage(deck.bytes);
    for (const slide of deck.slides) {
      const view = slide.focus === null ? doc : scopedView(doc, slide.focus, { containerKinds: registry.containerKinds });
      const boxes = drawnGeometry(view, registry)
        .nodes.map((n) => n.node)
        .filter((n) => !n.id.startsWith("ghost:") && !n.id.startsWith("boundary:") && n.description?.trim());
      const own = slide.focus === null ? "The checkout feature, from spec to ship" : doc.nodes.find((n) => n.id === slide.focus)!.description?.trim();
      const expected = [...(own ? [own] : []), ...(own && boxes.length ? [""] : []), ...boxes.map((b) => `${b.label.trim()} — ${b.description!.trim()}`)];
      expect(notesOf(parts, slide.number), String(slide.focus)).toEqual(expected);
    }
    // At least one slide says something, and each notes page is its slide's.
    expect(deck.slides.some((s) => notesOf(parts, s.number).length > 0)).toBe(true);
  });

  it("set the name bold, and leave a slide with nothing to say without a notes page", () => {
    const doc = validateTemplate({
      version: 1,
      nodes: [
        { id: "a", label: "Ledger", kind: "service", description: "Book of record", x: 0, y: 0, w: 180, h: 76 },
        { id: "b", label: "Quiet", kind: "service", x: 300, y: 0, w: 180, h: 76 },
      ],
      edges: [],
    });
    const { parts } = checkPackage(renderTemplateToPptx(doc, registry, {}, { titleSlide: false }));
    expect(notesOf(parts, 1)).toEqual(["Ledger — Book of record"]);
    const notes = xmlOf(parts, "ppt/notesSlides/notesSlide1.xml");
    const runs = [...notes.getElementsByTagNameNS(NS_A, "r")];
    expect(runs[0]!.textContent).toBe("Ledger");
    expect(runs[0]!.getElementsByTagNameNS(NS_A, "rPr")[0]!.getAttribute("b")).toBe("1");
    // The slide image and the body: the master's placeholders.
    expect([...notes.getElementsByTagNameNS(NS_P, "ph")].map((ph) => ph.getAttribute("type"))).toEqual(["sldImg", "body"]);
    const quiet = checkPackage(renderTemplateToPptx(validateTemplate({ ...doc, nodes: [doc.nodes[1]!] }), registry, {}, { titleSlide: false }));
    expect(notesOf(quiet.parts, 1)).toEqual([]);
  });
});

// ─── The hierarchy deck ──────────────────────────────────────────────────────

/** Every hierarchy slide's cells one shape each, every line a connector glued to the cells it joins (or, for some curves, a plain shape). */
function checkHierarchy(doc: DiagramTemplate, palette = {}, options = {}) {
  const deck = buildHierarchyDeck(doc, registry, palette, options);
  const { parts, slides } = checkPackage(deck.bytes);
  expect(slides.length).toBe(deck.slides.length + 1);
  for (const slide of deck.slides) {
    const xml = slides[slide.number - 1]!;
    expect([...slide.cellShapes.keys()].sort()).toEqual(slide.view.cells.map((c) => c.id).sort());
    for (const cell of slide.view.cells) {
      const [shape] = shapeById(xml, slide.cellShapes.get(cell.id)!);
      expect(shape?.localName, cell.id).toBe("sp");
      expect(shape!.getElementsByTagNameNS(NS_A, "prstGeom")[0]!.getAttribute("prst"), cell.id).toBe("roundRect");
      // Its name is its own text (a frame's in capitals, as the view writes it).
      if (cell.role !== "boundary" && cell.label.trim()) {
        expect(shape!.getElementsByTagNameNS(NS_P, "txBody")[0]!.textContent!.toLowerCase(), cell.id).toContain(cell.label.trim().split(/\s+/)[0]!.toLowerCase());
      }
    }
    const drawnLinks = slide.view.links.filter((l) => l.points.length >= 2);
    for (const link of drawnLinks) {
      const [cxn] = shapeById(xml, slide.linkShapes.get(link.id)!);
      // A curve no connector draws, as on the diagram's own slides.
      if (link.curve && cxn?.localName === "sp") {
        expect(cxn.getElementsByTagNameNS(NS_A, "custGeom").length, link.id).toBe(1);
        continue;
      }
      expect(cxn?.localName).toBe("cxnSp");
      expect(cxn!.getElementsByTagNameNS(NS_A, "stCxn")[0]?.getAttribute("id"), link.id).toBe(String(slide.cellShapes.get(link.from)));
      expect(cxn!.getElementsByTagNameNS(NS_A, "endCxn")[0]?.getAttribute("id"), link.id).toBe(String(slide.cellShapes.get(link.to)));
      const prst = cxn!.getElementsByTagNameNS(NS_A, "prstGeom")[0]?.getAttribute("prst");
      // An elbow wherever the line runs level and plumb.
      const orthogonal = !link.curve && link.points.every((p, i) => i === 0 || Math.abs(p[0] - link.points[i - 1]![0]) < 2 || Math.abs(p[1] - link.points[i - 1]![1]) < 2);
      if (orthogonal && link.points.length <= 6) expect(prst, link.id).toMatch(/^bentConnector[2-5]$/);
      expect(cxn!.getElementsByTagNameNS(NS_A, "tailEnd")[0]!.getAttribute("type")).toBe(link.heads === "none" ? "none" : "triangle");
    }
  }
  return { deck, parts, slides };
}

describe("the hierarchy deck", () => {
  it("is a slide per level the Hierarchy view drills to, each cell a rounded rectangle and each line a glued elbow", () => {
    const doc = example("architecture/platform-migration.json");
    const { deck, parts, slides } = checkHierarchy(doc);
    const cards = doc.nodes.filter((n) => doc.nodes.some((m) => m.parentId === n.id) && n.kind !== "group");
    expect(deck.slides.map((s) => s.focus)).toEqual([null, ...cards.map((c) => c.id)]);
    const top = deck.slides[0]!;
    // A cell with a level inside opens it, and wears its count.
    for (const card of cards) {
      const [shape] = shapeById(slides[top.number - 1]!, top.cellShapes.get(card.id)!);
      expect(linkTarget(parts, top.number, shape!)).toBe(deck.slides.find((s) => s.focus === card.id)!.number);
      expect(shape!.textContent).toContain("⊞");
    }
    // Inside, the level's frame leads back up; what is outside leads to where it lives.
    for (const slide of deck.slides.slice(1)) {
      const xml = slides[slide.number - 1]!;
      const boundary = slide.view.cells.find((c) => c.role === "boundary")!;
      expect(linkTarget(parts, slide.number, shapeById(xml, slide.cellShapes.get(boundary.id)!)[0]!)).toBe(top.number);
      for (const outside of slide.view.cells.filter((c) => c.role === "context")) {
        const target = linkTarget(parts, slide.number, shapeById(xml, slide.cellShapes.get(outside.id)!)[0]!);
        expect(target, outside.id).not.toBeNull();
        const home = deck.slides.find((s) => s.number === target)!;
        expect(home.view.cells.some((c) => c.id === outside.id && c.role !== "context")).toBe(true);
      }
    }
    // The title slide names it the hierarchy.
    expect(shapeNamed(slides[0]!, "Facts")!.textContent).toContain("Hierarchy");
  });

  it("gives a fold of a level too big to read its own slide, and says in the notes what the reading left out", () => {
    // A root over six branches of seven: 49 cells, past the 36 a level shows.
    const nodes = [{ id: "root", label: "Root", kind: "service", x: 0, y: 0, w: 180, h: 76 }];
    const edges: Array<{ id: string; source: string; target: string }> = [];
    for (let b = 0; b < 6; b++) {
      nodes.push({ id: `b${b}`, label: `Branch ${b}`, kind: "service", x: b * 300, y: 200, w: 180, h: 76 });
      edges.push({ id: `e${b}`, source: "root", target: `b${b}` });
      for (let l = 0; l < 7; l++) {
        nodes.push({ id: `b${b}l${l}`, label: `Leaf ${b}.${l}`, kind: "service", x: b * 300, y: 400 + l * 100, w: 180, h: 76 });
        edges.push({ id: `e${b}l${l}`, source: `b${b}`, target: `b${b}l${l}` });
      }
    }
    nodes.push({ id: "lonely", label: "Lonely", kind: "service", x: 3000, y: 0, w: 180, h: 76 });
    const doc = validateTemplate({ version: 1, nodes, edges });
    const { deck, parts, slides } = checkHierarchy(doc);
    const folds = deck.slides.filter((s) => s.below.length > 0);
    expect(folds.length).toBeGreaterThan(0);
    const top = deck.slides[0]!;
    for (const fold of folds) {
      const cell = fold.below[fold.below.length - 1]!;
      const [shape] = shapeById(slides[top.number - 1]!, top.cellShapes.get(cell)!);
      expect(linkTarget(parts, top.number, shape!)).toBe(fold.number);
    }
    expect(notesOf(parts, top.number).join("\n")).toMatch(/Showing what shapes the hierarchy — .*not connected/);
    // Everything shown: nothing folded, nothing said to be left out.
    const all = checkHierarchy(doc, {}, { hierarchy: { showAll: true } });
    expect(all.deck.slides.filter((s) => s.below.length).length).toBe(0);
    expect(notesOf(all.parts, all.deck.slides[0]!.number).join("\n")).not.toMatch(/Showing what shapes/);
  });

  it("stands a person beside the hierarchy, their name in their own shape, and draws an empty document", () => {
    const doc = validateTemplate({
      version: 1,
      nodes: [
        { id: "u", label: "Shopper", kind: "actor", x: 0, y: 0, w: 120, h: 80 },
        { id: "a", label: "Storefront", kind: "service", description: "Where they buy", x: 300, y: 0, w: 180, h: 76 },
        { id: "b", label: "Orders", kind: "service", x: 300, y: 200, w: 180, h: 76 },
      ],
      edges: [
        { id: "e1", source: "u", target: "a" },
        { id: "e2", source: "a", target: "b" },
      ],
    });
    const { deck, parts, slides } = checkHierarchy(doc);
    const top = deck.slides[0]!;
    const person = top.view.cells.find((c) => c.id === "u")!;
    expect(person.role).toBe("actor");
    const [shape] = shapeById(slides[top.number - 1]!, top.cellShapes.get("u")!);
    expect(shape!.getElementsByTagNameNS(NS_P, "txBody")[0]!.textContent).toBe("Shopper");
    expect(shape!.getElementsByTagNameNS(NS_P, "spPr")[0]!.getElementsByTagNameNS(NS_A, "noFill").length).toBeGreaterThan(0);
    expect(notesOf(parts, top.number)).toContain("Storefront — Where they buy");
    checkHierarchy(validateTemplate({ version: 1, nodes: [], edges: [] }));
  });

  it("draws a line to a group that goes round what is in the way as one glued elbow, turns and all", () => {
    const at = (id: string, kind = "service", parentId?: string, y = 0) => ({ id, label: id, kind, x: 0, y, ...(parentId ? { parentId } : {}) });
    const edge = (source: string, target: string) => ({ id: `${source}>${target}`, source, target });
    // The worker's line back up to Sign-on has its own queue and the data services in between.
    const doc = validateTemplate({
      version: 1,
      nodes: [
        ...["App", "Sign-on", "Data", "Jobs"].map((id, i) => at(id, "group", undefined, i * 300)),
        at("api", "gateway", "App"),
        at("sessions", "cache", "Sign-on"),
        at("db", "database", "Data"),
        at("queue", "queue", "Jobs"),
        at("worker", "worker", "Jobs", 100),
      ],
      edges: [edge("api", "sessions"), edge("sessions", "db"), edge("db", "queue"), edge("queue", "worker"), edge("worker", "Sign-on")],
    });
    const { deck } = checkHierarchy(doc);
    const back = deck.slides[0]!.view.links.find((l) => l.edgeIds.includes("worker>Sign-on"))!;
    expect([back.from, back.to]).toEqual(["worker", "Sign-on"]);
    expect(back.points.length).toBeGreaterThan(2);
  });

  it.each((readdirSync(EXAMPLES, { recursive: true }) as string[]).filter((f) => f.endsWith(".json") && Array.isArray(read(f).nodes)))(
    "%s exports a hierarchy deck that opens",
    (file) => {
      const doc = example(file);
      checkHierarchy(doc);
      const a = renderTemplateToPptx(doc, registry, LIGHT_EXPORT_PALETTE, { view: "hierarchy" });
      expect(Buffer.from(a).equals(Buffer.from(renderTemplateToPptx(structuredClone(doc), registry, LIGHT_EXPORT_PALETTE, { view: "hierarchy" })))).toBe(true);
    },
  );
});

// ─── The sequence deck ───────────────────────────────────────────────────────

describe("the sequence deck", () => {
  const raw = read("order-flow.json");
  raw.participants[0].description = "The person checking out";
  const seq = validateSequence(raw);

  it("draws participants, lifelines, messages, bars, fragments and notes as native shapes", () => {
    const deck = buildSequenceDeck(seq);
    expect(Buffer.from(deck.bytes).equals(Buffer.from(renderSequenceToPptx(structuredClone(seq))))).toBe(true);
    const { parts, slides } = checkPackage(deck.bytes);
    expect(slides.length).toBe(2);
    expect(deck.number).toBe(2);
    const slide = slides[1]!;
    // A participant: one rounded rectangle holding its name, in a column with its dashed lifeline.
    for (const p of seq.participants) {
      const [shape] = shapeById(slide, deck.participantShapes.get(p.id)!);
      expect(shape!.getElementsByTagNameNS(NS_A, "prstGeom")[0]!.getAttribute("prst")).toBe("roundRect");
      expect(shape!.getElementsByTagNameNS(NS_P, "txBody")[0]!.textContent).toContain(p.label);
      const lifeline = shapeNamed(slide, `${p.label}: lifeline`)!;
      expect(lifeline.getElementsByTagNameNS(NS_A, "prstGeom")[0]!.getAttribute("prst")).toBe("line");
      expect(lifeline.getElementsByTagNameNS(NS_A, "custDash").length).toBe(1);
      expect(shapeNamed(slide, `Participant: ${p.label}`)!.contains(shape!)).toBe(true);
    }
    // A message: an arrow in its style.
    expect(deck.messageShapes.size).toBe(seq.messages.length);
    for (const m of seq.messages) {
      const [cxn] = shapeById(slide, deck.messageShapes.get(m.id)!);
      expect(cxn!.localName).toBe("cxnSp");
      const tail = cxn!.getElementsByTagNameNS(NS_A, "tailEnd")[0]!.getAttribute("type");
      const dashed = cxn!.getElementsByTagNameNS(NS_A, "custDash").length > 0;
      if (m.style === "sync") expect([tail, dashed], m.id).toEqual(["triangle", false]);
      else expect([tail, dashed], m.id).toEqual(["arrow", true]);
      if (m.from !== null && m.from === m.to) expect(cxn!.getElementsByTagNameNS(NS_A, "prstGeom")[0]!.getAttribute("prst")).toBe("bentConnector3");
      if (m.label.trim()) expect(cxn!.parentElement!.textContent, m.id).toContain(m.label.trim());
    }
    const names = [...slide.getElementsByTagNameNS(NS_P, "cNvPr")].map((c) => c.getAttribute("name")!);
    expect(names.filter((n) => n.endsWith(": activation")).length).toBe(seq.activations!.length);
    for (const f of seq.fragments!) expect(names.some((n) => n.startsWith(`Fragment: ${f.kind}`))).toBe(true);
    for (const note of seq.notes!) {
      const card = [...slide.getElementsByTagNameNS(NS_P, "cNvPr")].find((c) => c.getAttribute("name") === "Note" && c.getAttribute("descr") === note.text)!;
      expect(card.parentElement!.parentElement!.textContent).toContain(note.text.split(" ")[0]);
    }
    // The notes: the participants that say what they are.
    expect(notesOf(parts, 2)).toEqual(["Customer — The person checking out"]);
    // The title slide: its title and what it holds.
    expect(shapeNamed(slides[0]!, "Title")!.textContent).toBe(seq.meta!.title);
    expect(shapeNamed(slides[0]!, "Facts")!.textContent).toContain(`${seq.messages.length} messages`);
  });

  it("draws who is made and ended on the way, and what is told elsewhere", () => {
    const t = validateSequence(read("methods/uml-sequence.json"));
    const deck = buildSequenceDeck(t, {}, { titleSlide: false });
    const slide = checkPackage(deck.bytes).slides[0]!;
    const top = (el: Element) => Number(el.getElementsByTagNameNS(NS_A, "off")[0]!.getAttribute("y"));
    const box = (id: string) => top(shapeById(slide, deck.participantShapes.get(id)!)[0]!);
    expect(box("worker")).toBeGreaterThan(box("api"));
    expect(box("file")).toBeGreaterThan(box("worker"));
    expect(shapeNamed(slide, "Resize worker: ends")).toBeTruthy();
    expect(shapeNamed(slide, "Upload API: ends")).toBeFalsy();
    // One box over the lifelines, holding the other sequence's name, and no arrow.
    expect(shapeNamed(slide, "Reference: Sign in")!.textContent).toContain("Sign in");
    expect(deck.messageShapes.has("sign-in")).toBe(false);
    // Words in three lines are still one label.
    const making = shapeNamed(slide, "Message: start one for this picture")!;
    expect([...making.getElementsByTagNameNS(NS_P, "txBody")].map((b) => b.textContent!.replace(/\s+/g, "")).filter(Boolean)).toEqual(["2.startoneforthispicture"]);
    // The last of them stands as far over its arrow as one line does: PowerPoint sets lines further apart than the picture.
    const large = checkPackage(buildSequenceDeck(t, {}, { titleSlide: false, mode: "marketing" }).bytes).slides[0]!;
    const overArrow = (label: string, lines: number) => {
      const message = shapeNamed(large, `Message: ${label}`)!;
      const y = (tag: string) => Number(message.getElementsByTagNameNS(NS_P, tag)[0]!.getElementsByTagNameNS(NS_A, "off")[0]!.getAttribute("y"));
      const pitch = (Number(message.getElementsByTagNameNS(NS_A, "rPr")[0]!.getAttribute("sz")) / 100) * 12700 * 1.22;
      return y("cxnSp") - (y("sp") + lines * pitch);
    };
    const one = overArrow("read it", 1);
    expect(one).toBeGreaterThan(0);
    for (const [label, lines] of [["start one for this picture", 3], ["save the upload", 2]] as const) expect(Math.abs(overArrow(label, lines) - one), label).toBeLessThan(500);
  });

  it("ends each arrow where the picture's head points: a found message from its dot, a lost one into its dot, a call to itself back to its lifeline", () => {
    const odd = validateSequence({
      version: 1,
      participants: [
        { id: "a", label: "A", kind: "service" },
        { id: "b", label: "B", kind: "service" },
      ],
      messages: [
        { id: "m1", from: null, to: "a", label: "found", style: "sync" },
        { id: "m2", from: "a", to: "a", label: "self", style: "async" },
        { id: "m3", from: "a", to: null, label: "lost", style: "reply" },
        { id: "m4", from: "b", to: "a", label: "back", style: "sync" },
      ],
      activations: [{ id: "x", participant: "a", from: "m1", to: "m4" }],
    });
    const deck = buildSequenceDeck(odd, {}, { titleSlide: false });
    const { slides } = checkPackage(deck.bytes);
    const slide = slides[0]!;
    expect(deck.messageShapes.size).toBe(4);
    const names = [...slide.getElementsByTagNameNS(NS_P, "cNvPr")].map((c) => c.getAttribute("name"));
    expect(names).toContain("Found");
    expect(names).toContain("Lost");
    const prst = (id: string) => shapeById(slide, deck.messageShapes.get(id)!)[0]!.getElementsByTagNameNS(NS_A, "prstGeom")[0]!.getAttribute("prst");
    expect(prst("m1")).toBe("straightConnector1");
    expect(prst("m2")).toBe("bentConnector3");
    expect(prst("m4")).toBe("straightConnector1");
    // A message right to left is the connector turned round, its head still at its end.
    const back = shapeById(slide, deck.messageShapes.get("m4")!)[0]!;
    expect(back.getElementsByTagNameNS(NS_A, "xfrm")[0]!.getAttribute("flipH")).toBe("1");
    expect(back.getElementsByTagNameNS(NS_A, "tailEnd")[0]!.getAttribute("type")).toBe("triangle");
  });

  it("follows the light palette and the marketing dress, and a document with nothing in it", () => {
    const { slides } = checkPackage(renderSequenceToPptx(seq, LIGHT_EXPORT_PALETTE, { mode: "marketing", titleSlide: false }));
    expect(slides.length).toBe(1);
    expect(slides[0]!.getElementsByTagNameNS(NS_P, "bg")[0]!.getElementsByTagNameNS(NS_A, "srgbClr")[0]!.getAttribute("val")).toBe("F8FAFC");
    checkPackage(renderSequenceToPptx(validateSequence({ version: 1, participants: [], messages: [] })));
  });
});

// ─── The connectors' own geometry ────────────────────────────────────────────

/** A preset connector drawn out from presetShapeDefinitions.xml's paths, in world coordinates. */
function drawConnector(g: ConnectorGeometry, samples = 24): Pt[] {
  const { w, h } = g;
  const adj = (name: string, dflt = 50000) => (g.adj?.[name] ?? dflt) / 100000;
  const cubic = (p0: Pt, c1: Pt, c2: Pt, p1: Pt) =>
    Array.from({ length: samples + 1 }, (_, i) => {
      const t = i / samples;
      const u = 1 - t;
      return { x: u ** 3 * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t ** 3 * p1.x, y: u ** 3 * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t ** 3 * p1.y };
    });
  let local: Pt[];
  switch (g.prst) {
    case "straightConnector1":
      local = [{ x: 0, y: 0 }, { x: w, y: h }];
      break;
    case "bentConnector2":
      local = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }];
      break;
    case "bentConnector3": {
      const x1 = w * adj("adj1");
      local = [{ x: 0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: h }, { x: w, y: h }];
      break;
    }
    case "bentConnector4": {
      const [x1, y2] = [w * adj("adj1"), h * adj("adj2")];
      local = [{ x: 0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: y2 }, { x: w, y: y2 }, { x: w, y: h }];
      break;
    }
    case "bentConnector5": {
      const [x1, y2, x3] = [w * adj("adj1"), h * adj("adj2"), w * adj("adj3")];
      local = [{ x: 0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: y2 }, { x: x3, y: y2 }, { x: x3, y: h }, { x: w, y: h }];
      break;
    }
    case "curvedConnector2":
      local = cubic({ x: 0, y: 0 }, { x: w / 2, y: 0 }, { x: w, y: h / 2 }, { x: w, y: h });
      break;
    case "curvedConnector3": {
      const x2 = w * adj("adj1");
      local = [
        ...cubic({ x: 0, y: 0 }, { x: x2 / 2, y: 0 }, { x: x2, y: h / 4 }, { x: x2, y: h / 2 }),
        ...cubic({ x: x2, y: h / 2 }, { x: x2, y: (3 * h) / 4 }, { x: (w + x2) / 2, y: h }, { x: w, y: h }),
      ];
      break;
    }
    default:
      throw new Error(`no drawing for ${g.prst}`);
  }
  // Flip in the box, then turn about its centre — DrawingML's order.
  const cx = g.x + w / 2;
  const cy = g.y + h / 2;
  return local.map((p) => {
    const u = (g.flipH ? w - p.x : p.x) - w / 2;
    const v = (g.flipV ? h - p.y : p.y) - h / 2;
    return g.rot === 90 ? { x: cx - v, y: cy + u } : { x: cx + u, y: cy + v };
  });
}

const route = (pts: Array<[number, number]>): Seg[] => [
  { op: "M", p: { x: pts[0]![0], y: pts[0]![1] } },
  ...pts.slice(1).map(([x, y]): Seg => ({ op: "L", p: { x, y } })),
];
const near = (a: Pt, b: Pt, tol = 13000) => Math.hypot(a.x - b.x, a.y - b.y) <= tol;

describe("connector geometry", () => {
  /** Every orientation of a route: mirrored either way and turned a quarter. */
  const orientations = (pts: Array<[number, number]>) => {
    const out: Array<Array<[number, number]>> = [];
    for (const swap of [false, true]) {
      for (const sx of [1, -1]) {
        for (const sy of [1, -1]) {
          out.push(pts.map(([x, y]) => (swap ? [y * sx, x * sy] : [x * sx, y * sy]) as [number, number]));
        }
      }
    }
    return out;
  };

  it.each([
    ["one elbow", [[0, 0], [400000, 0], [400000, 300000]], "bentConnector2"],
    ["a Z", [[0, 0], [200000, 0], [200000, 300000], [500000, 300000]], "bentConnector3"],
    ["a U, out and back to the same side", [[0, 0], [250000, 0], [250000, 600000], [0, 600000]], "bentConnector3"],
    ["three elbows", [[0, 0], [200000, 0], [200000, 300000], [500000, 300000], [500000, 700000]], "bentConnector4"],
    ["four elbows", [[0, 0], [200000, 0], [200000, -300000], [500000, -300000], [500000, 400000], [800000, 400000]], "bentConnector5"],
  ] as Array<[string, Array<[number, number]>, string]>)("draws %s through every corner, in all eight orientations", (_name, pts, prst) => {
    for (const oriented of orientations(pts)) {
      const shifted = oriented.map(([x, y]) => [x + 3000000, y + 2000000] as [number, number]);
      const g = connectorFor(route(shifted));
      expect(g.prst).toBe(prst);
      const drawn = drawConnector(g);
      expect(drawn.length).toBe(shifted.length);
      drawn.forEach((p, i) => expect(near(p, { x: shifted[i]![0], y: shifted[i]![1] }), `${JSON.stringify(shifted)} vertex ${i}`).toBe(true));
    }
  });

  it("draws a straight line as one, either way it runs", () => {
    for (const [a, b] of [[[0, 0], [500000, 300000]], [[500000, 300000], [0, 0]], [[0, 300000], [500000, 0]]] as Array<[[number, number], [number, number]]>) {
      const g = connectorFor(route([a, b]));
      expect(g.prst).toBe("straightConnector1");
      const [s, e] = drawConnector(g);
      expect(near(s!, { x: a[0], y: a[1] }) && near(e!, { x: b[0], y: b[1] })).toBe(true);
    }
  });

  it("reads the picture's rounded corners back to the corners", () => {
    // What the router writes: a run, a quadratic round the corner, a run.
    const segs = parsePath("M 0 0 L 92 0 Q 100 0 100 8 L 100 200");
    expect(connectorFor(segs).prst).toBe("bentConnector2");
  });

  it("draws a curve that leaves and arrives across as curvedConnector3 — an S, or a C that comes back", () => {
    const s = parsePath("M 0 0 C 300000 0, 300000 600000, 600000 600000");
    const gs = connectorFor(s);
    expect(gs.prst).toBe("curvedConnector3");
    const drawnS = drawConnector(gs);
    expect(near(drawnS[0]!, { x: 0, y: 0 }) && near(drawnS[drawnS.length - 1]!, { x: 600000, y: 600000 })).toBe(true);
    // A C: out of one box's right side and back into the right side of the box below it.
    const c = parsePath("M 1000000 0 C 1400000 0, 1400000 800000, 1000000 800000");
    const gc = connectorFor(c);
    expect(gc.prst).toBe("curvedConnector3");
    const drawnC = drawConnector(gc);
    expect(near(drawnC[0]!, { x: 1000000, y: 0 }, 20000) && near(drawnC[drawnC.length - 1]!, { x: 1000000, y: 800000 }, 20000)).toBe(true);
    // Its bulge reaches as far as the curve's: x(½) of the cubic is 1300000.
    expect(Math.max(...drawnC.map((p) => p.x))).toBeCloseTo(1300000, -4);
  });

  it("draws a curve that turns a quarter as curvedConnector2", () => {
    const g = connectorFor(parsePath("M 0 0 C 200000 0, 400000 100000, 400000 400000"));
    expect(g.prst).toBe("curvedConnector2");
    const drawn = drawConnector(g);
    expect(near(drawn[0]!, { x: 0, y: 0 }) && near(drawn[drawn.length - 1]!, { x: 400000, y: 400000 })).toBe(true);
  });

  it("keeps a route no preset draws as custom geometry", () => {
    expect(connectorFor(parsePath("M 0 0 L 100 50 L 200 0")).prst).toBeNull();
    // Straight all the way in two pieces is one straight line; one that then bends isn't.
    const plumb = connectorFor(parsePath("M 500000 0 L 500000 400000 C 500000 500000, 500000 600000, 500000 800000"));
    expect(plumb).toMatchObject({ prst: "straightConnector1", x: 500000, y: 0, w: 0, h: 800000 });
    expect(connectorFor(parsePath("M 500000 0 L 500000 400000 C 500000 600000, 0 600000, 0 800000")).prst).toBeNull();
    expect(connectorFor(parsePath("M 0 0 C 10 -40, 60 -40, 70 0 C 80 40, 130 40, 140 0")).prst).toBeNull();
  });
});

describe("presets and paths", () => {
  it("numbers connection sites in each preset's own order", () => {
    expect(presetSites("roundRect", 100, 50)).toEqual([[0.5, 0], [0, 0.5], [0.5, 1], [1, 0.5]]);
    expect(presetSites("ellipse", 100, 100).length).toBe(8);
    // A can's first site is its lid's front edge.
    expect(presetSites("can", 100, 100, { adj: 25000 })[0]![1]).toBeCloseTo(0.25);
  });

  it("reads SVG path data: relative moves, shorthands, and arcs as cubics", () => {
    const segs = parsePath("m10 10 h20 v20 h-20 z M0 0 q10 0 10 10 t10 10 a5 5 0 011 1");
    expect(segs.filter((s) => s.op === "L").length).toBe(3);
    expect(segs.some((s) => s.op === "Z")).toBe(true);
    const lastEnd = (segs[segs.length - 1] as Extract<Seg, { op: "C" }>).p;
    expect(lastEnd.x).toBeCloseTo(21);
    expect(lastEnd.y).toBeCloseTo(21);
    // A full circle as two half arcs comes back to where it started.
    const circle = parsePath("M 0 10 A 10 10 0 1 1 20 10 A 10 10 0 1 1 0 10 Z");
    const ends = circle.filter((s): s is Extract<Seg, { op: "C" }> => s.op === "C").map((s) => s.p);
    expect(ends.length).toBe(4);
    expect(ends[ends.length - 1]!.x).toBeCloseTo(0);
  });

  it("recognises the picture's primitives as PowerPoint's own shapes", () => {
    expect(primitivePreset(primitiveOf("M 18 10 H 92 A 8 8 0 0 1 100 18 V 42 A 8 8 0 0 1 92 50 H 18 A 8 8 0 0 1 10 42 V 18 A 8 8 0 0 1 18 10 Z")!)).toEqual({ prst: "roundRect", adj: { adj: 20000 } });
    // A chip rounding two opposite corners alike; one rounding them unalike keeps its traced outline.
    expect(primitivePreset(primitiveOf("M 20 10 H 100 V 22 A 10 10 0 0 1 90 32 H 10 V 20 A 10 10 0 0 1 20 10 Z")!)!.prst).toBe("round2DiagRect");
    expect(primitivePreset(primitiveOf("M 20 10 H 100 V 26 A 6 6 0 0 1 94 32 H 10 V 20 A 10 10 0 0 1 20 10 Z")!)).toBeNull();
    // An assignee tab: its foot rounded, its top square.
    expect(primitivePreset(primitiveOf("M 10 10 H 60 V 24 A 6 6 0 0 1 54 30 H 16 A 6 6 0 0 1 10 24 V 10 Z")!)).toMatchObject({ prst: "round2SameRect", flipV: true });
    expect(primitiveOf("M 0 0 h 50 v 20 h -50 Z")).toMatchObject({ kind: "rect", w: 50, h: 20 });
    expect(primitiveOf("M 0 5 A 5 5 0 1 0 10 5 A 5 5 0 1 0 0 5 Z")).toMatchObject({ kind: "ellipse", w: 10, h: 10 });
    expect(primitiveOf("M 0 0 L 10 10")).toMatchObject({ kind: "line" });
    expect(primitiveOf("M 0 0 L 10 10 L 20 0")).toBeNull();
  });
});
