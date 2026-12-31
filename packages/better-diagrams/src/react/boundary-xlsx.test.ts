/**
 * @vitest-environment jsdom
 *
 * boundary-xlsx.test.ts — the boundary maps sheet: when the Export menu offers
 * it, what its sections and rows say, and that the file around them is whole.
 */
import { describe, expect, it } from "vitest";
import { createRegistry } from "./create-registry";
import { BUILTIN_EXPORTERS } from "./exporters";
import { exportMenuRows } from "./export-menu";
import { linkAddress, xlsxBytes } from "./xlsx";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";

const registry = createRegistry();
const exporter = BUILTIN_EXPORTERS["boundary-xlsx"]!;

const node = (id: string, more: Record<string, unknown> = {}) => ({ id, label: id, kind: "service", x: 0, y: 0, w: 170, h: 76, ...more });
const doc = (more: Record<string, unknown> = {}): DiagramTemplate =>
  validateTemplate({
    version: 1,
    nodes: [
      node("web", { label: "Web <store>", kind: "external", url: "https://example.com/?a=1&b=2" }),
      node("shop", { label: "Shop", description: "Takes orders" }),
      node("cart", { label: "Cart", parentId: "shop" }),
      node("orders", { label: "Orders", parentId: "shop" }),
      node("data", { label: "Data", kind: "group", w: 400, h: 300 }),
      node("db", { label: "=1+1", kind: "database", parentId: "data", status: "planned", url: "file:Orders model" }),
    ],
    edges: [
      { id: "e1", source: "web", target: "cart", label: "adds to", tech: "REST" },
      { id: "e2", source: "web", target: "orders", label: "tracks" },
      { id: "e3", source: "orders", target: "db", label: "writes" },
    ],
    ...more,
  });

/** The parts of a store-only ZIP, read from its local headers. */
function partsOf(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts = new Map<string, string>();
  const text = (from: number, length: number) => new TextDecoder().decode(bytes.subarray(from, from + length));
  for (let at = 0; view.getUint32(at, true) === 0x04034b50; ) {
    const [size, name, extra] = [view.getUint32(at + 18, true), view.getUint16(at + 26, true), view.getUint16(at + 28, true)];
    const data = at + 30 + name + extra;
    parts.set(text(at + 30, name), text(data, size));
    at = data + size;
  }
  return parts;
}

const parse = (xml: string) => {
  const parsed = new DOMParser().parseFromString(xml, "application/xml");
  expect(parsed.querySelector("parsererror")).toBeNull();
  return parsed;
};

/** The sheet's cells as text, a list a row. */
function cellsOf(parts: Map<string, string>): string[][] {
  const strings = [...parse(parts.get("xl/sharedStrings.xml")!).getElementsByTagName("si")].map((si) => si.textContent ?? "");
  return [...parse(parts.get("xl/worksheets/sheet1.xml")!).getElementsByTagName("row")].map((row) =>
    [...row.getElementsByTagName("c")].map((c) => (c.textContent ? strings[Number(c.textContent)]! : "")),
  );
}

const run = async (template: DiagramTemplate) => {
  const out = (await exporter.run({ template, registry, filename: "shop" }))!;
  return { filename: out.filename, parts: partsOf(new Uint8Array(await out.blob.arrayBuffer())) };
};

describe("the boundary maps sheet", () => {
  it("is offered for a document with a boundary map, in the last section of the menu", () => {
    expect(exporter.available!({ template: doc(), registry })).toBe(true);
    expect(exporter.available!({ template: doc({ nodes: [node("a")], edges: [] }), registry })).toBe(false);

    const own = createRegistry({ exporters: { terraform: { label: "Terraform", run: () => undefined } } });
    const rows = exportMenuRows(own, (e) => e.available?.({ template: doc(), registry: own }) ?? true);
    expect(rows.slice(-2).map((r) => [r.key, r.heading])).toEqual([["terraform", undefined], ["boundary-xlsx", "Data & specification"]]);
  });

  it("has a titled section for each box, and a row for each source, API and technology", async () => {
    const { filename, parts } = await run(doc());
    expect(filename).toBe("shop-boundary-maps.xlsx");
    expect(cellsOf(parts)).toEqual([
      ["Type", "Name", "Kind", "Description", "Relationship", "Protocol", "Connects to", "Part of", "Status", "Links"],
      ["Shop", ...Array(9).fill("")],
      ["Service · Takes orders", ...Array(9).fill("")],
      ["Source", "Web <store>", "External", "", "adds to\ntracks", "REST", "Cart\nOrders", "", "", "https://example.com/?a=1&b=2"],
      ["Technology", "=1+1", "Database", "", "writes", "", "Orders", "Data", "Planned", "file:Orders model"],
      ["Data", ...Array(9).fill("")],
      ["Group", ...Array(9).fill("")],
      ["Source", "Shop", "Service", "Takes orders", "writes", "", "=1+1", "", "", ""],
    ]);
    // A web address opens; a link to another diagram is only text.
    const rels = parse(parts.get("xl/worksheets/_rels/sheet1.xml.rels")!).getElementsByTagName("Relationship");
    expect([...rels].map((r) => [r.getAttribute("Target"), r.getAttribute("TargetMode")])).toEqual([["https://example.com/?a=1&b=2", "External"]]);
  });

  it("calls an IDEF0 function's sides what they are, and an unnamed arrow what it says", async () => {
    const { parts } = await run(
      doc({
        nodes: [node("make", { kind: "idef0-function" }), node("cut", { kind: "idef0-function", parentId: "make" }), node("in", { label: "", kind: "point" }), node("saw", { parentId: "make", outside: "bottom" })],
        edges: [{ id: "e1", source: "in", target: "cut", label: "Timber" }],
      }),
    );
    const rows = cellsOf(parts).filter((row) => ["Input", "Mechanism"].includes(row[0]!));
    expect(rows.map((row) => row.slice(0, 2))).toEqual([["Input", "Timber"], ["Mechanism", "saw"]]);
  });

  it("writes every part it names, and the same bytes each time", async () => {
    const { parts } = await run(doc());
    const named = [...parse(parts.get("[Content_Types].xml")!).getElementsByTagName("Override")].map((o) => o.getAttribute("PartName")!.slice(1));
    for (const part of named) expect(parts.has(part), part).toBe(true);
    for (const [name, xml] of parts) if (name.endsWith(".xml") || name.endsWith(".rels")) parse(xml);
    expect((await run(doc())).parts).toEqual(parts);
  });

  it("keeps to what Excel opens: text no longer than a cell, and an escape that isn't one", () => {
    const parts = partsOf(xlsxBytes({ name: "It's", widths: [10], rows: [[{ text: "x".repeat(40000), style: "body" }], [{ text: "_x0041_", style: "body" }]] }, "t"));
    expect(cellsOf(parts).map(([text]) => text!.length)).toEqual([32767, "_x005F_x0041_".length]);
    expect(parts.has("xl/worksheets/_rels/sheet1.xml.rels")).toBe(false);
    expect(parts.get("xl/workbook.xml")).toContain("'It''s'!$1:$1");
  });

  it("links only to addresses a workbook can hold, with what it can't have in one escaped", () => {
    expect(["https://example.com/my doc", "https://example.com/[a]?q=b|c", "https://example.com/100%", "mailto:desk@example.com"].map(linkAddress)).toEqual([
      "https://example.com/my%20doc",
      "https://example.com/%5Ba%5D?q=b%7Cc",
      "https://example.com/100%25",
      "mailto:desk@example.com",
    ]);
    for (const url of ["file:Orders model", "/docs", "http://", "https://exa mple.com", "https://[::1]/x", `https://example.com/${"a".repeat(3000)}`]) expect(linkAddress(url), url).toBeUndefined();
  });

  it("lists every link a node has, and opens the first there is a page for", async () => {
    const links = [{ url: "https://example.com/spec", label: "Spec" }, { url: "https://example.com/runbook" }];
    const { parts } = await run(doc({ nodes: doc().nodes.map((n) => (n.id === "db" ? { ...n, links } : { ...n, url: undefined })) }));
    expect(cellsOf(parts).find((row) => row[0] === "Technology")!.at(-1)).toBe("file:Orders model\nSpec: https://example.com/spec\nhttps://example.com/runbook");
    expect(parts.get("xl/worksheets/_rels/sheet1.xml.rels")).toContain('Target="https://example.com/spec"');
  });

  it("says the kind of relationship where a line has no words of its own", async () => {
    const { parts } = await run(doc({ edges: [{ id: "e1", source: "web", target: "cart", label: "", relation: "dependency" }, { id: "e2", source: "web", target: "orders", label: "tracks", relation: "dependency" }] }));
    expect(cellsOf(parts).find((row) => row[0] === "Source")).toContain("Dependency\ntracks");
  });

  it("is a sheet of headings alone for a document with no map, asked for by hand", async () => {
    expect(cellsOf((await run(doc({ nodes: [node("a")], edges: [] }))).parts)).toEqual([["Type", "Name", "Kind", "Connects to"]]);
  });
});
