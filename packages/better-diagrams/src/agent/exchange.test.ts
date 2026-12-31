import { describe, expect, it } from "vitest";
import { treesOf } from "../contract/trees";
import { exportDiagram, formatFor, formatsOf, importOutline, notForExport } from "./exchange";
import { HOST as host } from "./host.fixture";

const LIST = "# School trip\n\n- Travel\n  - Coach\n- Food\n";
const made = (...args: Parameters<typeof importOutline> extends [unknown, ...infer Rest] ? Rest : never) => {
  const result = importOutline(host, ...args);
  if ("report" in result) throw new Error(result.report);
  return result;
};

describe("the boundary maps as an Excel sheet", () => {
  const box = (id: string, more: Record<string, unknown> = {}) => ({ id, label: id, kind: "service", x: 0, y: 0, w: 170, h: 76, ...more });
  const web = box("web", { x: 300 });
  const text = (nodes: unknown[], target: string) => JSON.stringify({ version: 1, nodes, edges: [{ id: "e", source: "web", target }] });
  const mapped = text([web, box("shop"), box("cart", { parentId: "shop" })], "cart");
  const flat = text([web, box("shop")], "shop");

  it("is written for an agent as it is from the menu", async () => {
    const out = await exportDiagram(host, "docs/shop.json", mapped, { as: "boundary-xlsx" });
    if ("report" in out) throw new Error(out.report);
    expect(out.ending).toBe("-boundary-maps.xlsx");
    // A ZIP, which is what an .xlsx is.
    expect([...(out.data as Uint8Array).slice(0, 4)]).toEqual([0x50, 0x4b, 3, 4]);
  });

  it("is no file for a diagram with no map: the answer says why", async () => {
    expect(await exportDiagram(host, "flat.json", flat, { as: "boundary-xlsx" })).toEqual({ report: expect.stringMatching(/^flat\.json: This diagram has no boundary maps, so there is nothing to export\./) });
    // It is still one to choose, so that somebody who does is told.
    expect(formatsOf(host, "flat.json", flat).map((f) => f.as)).toContain("boundary-xlsx");
  });

  it("is of the whole diagram, and goes to an .xlsx and nothing else", async () => {
    expect(await exportDiagram(host, "shop.json", mapped, { as: "boundary-xlsx", level: "shop" })).toEqual({ report: expect.stringContaining("leave the level out") });
    expect(formatFor("out/maps.xlsx")).toBe("boundary-xlsx");
    expect(notForExport("maps.xlsx", "boundary-xlsx")).toBeUndefined();
    expect(notForExport("maps.csv", "boundary-xlsx")).toContain("end it in .xlsx");
    expect(notForExport("maps.xlsx", "mermaid")).toContain("isn't a name for mermaid");
  });

  it("goes into a frame of a kind the diagram made up, as the editor does", async () => {
    // Drawn without a fill, which only a frame can be: how a kind nobody registered is told for one.
    const rack = box("rack", { kind: "server-rack", fill: false, w: 400, h: 300 });
    const out = await exportDiagram(host, "shop.json", text([rack, { ...web, parentId: "rack" }, box("shop"), box("cart", { parentId: "shop" })], "cart"), { as: "boundary-xlsx" });
    if ("report" in out) throw new Error(out.report);
    // The parts of the file are stored as they are, so its rows can be read off the bytes.
    const file = new TextDecoder().decode(out.data as Uint8Array);
    const strings = [...file.matchAll(/<si><t[^>]*>([^<]*)/g)].map(([, words]) => words);
    const rows = [...file.matchAll(/<row .*?<\/row>/g)].map(([row]) => [...row.matchAll(/<v>(\d+)<\/v>/g)].map(([, at]) => strings[Number(at)]));
    expect(rows.filter(([type]) => type === "Source").map(([, name]) => name)).toEqual(["web"]);
  });
});

describe("a list as a diagram", () => {
  it("is a mind map, its one top line the middle", () => {
    const { doc, said } = made("notes/trip.md", LIST);
    expect(said).toBe("a mind map of 4 topics");
    const [tree] = treesOf(doc.nodes, doc.edges);
    expect(tree).toMatchObject({ style: "mind", root: "school-trip" });
    expect(tree!.children.get("school-trip")).toEqual(["travel", "food"]);
  });

  it("takes the middle from the file's name, or what it is told, when the list has several top lines", () => {
    const several = "- New baker\n- Cold oven";
    expect(made("notes/bread-comes-out-flat.txt", several, { as: "fishbone" }).doc.nodes[0]!.label).toBe("Bread comes out flat");
    expect(made("x.md", several, { as: "fishbone", label: "Flat bread" }).doc.nodes[0]).toMatchObject({ label: "Flat bread", kind: "fish-cause" });
  });

  it("is boxes and lines when asked for those", () => {
    const { doc, said } = made("trip.md", LIST, { as: "boxes" });
    expect(said).toBe("4 boxes and 3 lines");
    expect(new Set(doc.nodes.map((n) => n.kind))).toEqual(new Set(["service"]));
  });

  it("says so when there is no list", () => {
    expect(importOutline(host, "empty.md", "\n---\n")).toEqual({ report: "empty.md has no list in it: one line per item, indented under the one it belongs to." });
  });
});
