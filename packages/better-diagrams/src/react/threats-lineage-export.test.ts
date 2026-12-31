/**
 * What a picture, a page, a deck and a text of a diagram say of its threats,
 * of where its columns come from, and of what it left out.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { exportDiagram } from "../agent/exchange";
import { checkDiagram } from "../agent/check";
import { HOST } from "../agent/host.fixture";
import { drawDiagram } from "../agent/render";
import { dashedStroke, straightEdgeGeometry } from "../contract/geometry";
import type { DiagramTemplate } from "../contract/schema";

const text = (name: string) => readFileSync(resolve(process.cwd(), `../../templates/examples/methods/${name}.json`), "utf8");
const MODEL = text("dfd-threat-model");
const LINEAGE = text("data-lineage");
const changed = (json: string, change: (doc: DiagramTemplate) => void) => {
  const doc = JSON.parse(json) as DiagramTemplate;
  change(doc);
  return JSON.stringify(doc);
};
const svg = (json: string, look: "marketing" | "technical" = "marketing") => {
  const drawn = drawDiagram(HOST, "x.json", json, { look, theme: "light" });
  if ("report" in drawn) throw new Error(drawn.report);
  return drawn;
};
const words = (picture: string) => [...picture.matchAll(/<text[^>]*>([^<]*)</g)].map((m) => m[1]!);
const out = async (json: string, as: string) => {
  const result = await exportDiagram(HOST, "x.json", json, { as } as never);
  return "report" in result ? result.report : typeof result.data === "string" ? result.data : new TextDecoder().decode(result.data);
};

describe("a threat model handed over", () => {
  it.each(["marketing", "technical"] as const)("says what is open, as a picture in the %s look", (look) => {
    const said = words(svg(MODEL, look).svg);
    expect(said.some((w) => /threats? open/i.test(w))).toBe(true);
    expect(said.some((w) => /open threats/i.test(w))).toBe(true);
    expect(said.some((w) => /settled threats/i.test(w))).toBe(true);
  });

  it("says nothing of them where the document hides them", async () => {
    const hidden = changed(MODEL, (doc) => void (doc.settings = { ...doc.settings, threats: "hide" }));
    expect(words(svg(hidden).svg).some((w) => /threats? (open|settled)/i.test(w))).toBe(false);
    expect(await out(hidden, "markdown")).not.toContain("| Where | Threat |");
    // Asked for by name, they are still there to give.
    expect(await out(hidden, "threats-csv")).toContain("Where,Threat");
  });

  it("lists them in a Markdown file, a spreadsheet, a page and a deck", async () => {
    expect(await out(MODEL, "markdown")).toContain("| Where | Threat | What could happen | Severity | Status | Answer |");
    const csv = await out(MODEL, "threats-csv");
    expect(csv.split("\n").length).toBeGreaterThan(5);
    expect(await out(MODEL, "html")).toContain("Threats");
    expect((await out(MODEL, "pptx")).length).toBeGreaterThan(1000);
    expect(await out(LINEAGE, "threats-csv")).toMatch(/nothing to write as/);
  });
});

describe("column lineage in a picture", () => {
  const lines = (picture: string) => new Set([...picture.matchAll(/data-id="(lineage:[^"]+)"/g)].map((m) => m[1])).size;

  it("is a line for each link, dashed, with its row in the legend, when the document shows it", () => {
    const drawn = svg(LINEAGE).svg;
    const violet = [...drawn.matchAll(/<path[^>]*stroke="#8b5cf6"[^>]*>/g)].map((m) => m[0]);
    expect(violet.filter((path) => path.includes('stroke-dasharray="6 4"')).length).toBeGreaterThanOrEqual(10);
    expect(words(drawn)).toContain("Column lineage");
    const off = svg(changed(LINEAGE, (doc) => void delete doc.settings)).svg;
    expect(off).not.toContain("#8b5cf6");
    expect(words(off)).not.toContain("Column lineage");
    expect(lines(off)).toBe(0);
  });

  it("runs to the card that stands for a table that isn't drawn, and is gone where nothing does", () => {
    const folded = changed(LINEAGE, (doc) => {
      doc.nodes.push({ id: "raw", label: "Raw", kind: "group", collapsed: true, parentId: null, x: -60, y: -60, w: 400, h: 900 } as never);
      for (const n of doc.nodes) if (["payments", "orders", "customers"].includes(n.id)) n.parentId = "raw";
    });
    const drawn = svg(folded).svg;
    expect(drawn).toContain("#8b5cf6");
    expect(drawn).not.toContain("NaN");
  });
});

describe("lines a picture leaves to the level inside", () => {
  const SHOP = readFileSync(resolve(process.cwd(), "src/react/__fixtures__/left-out.json"), "utf8");
  it("are counted under its title and named in what comes with it", () => {
    const drawn = svg(SHOP);
    expect(words(drawn.svg).some((w) => /3 elements · 2 connections · 2 more inside/i.test(w))).toBe(true);
    expect(drawn.notes.join(" ")).toContain('"opens" (Buyer → Web page), under "buys from"');
    // What threatens one of them is said by the line that is drawn.
    expect(words(drawn.svg)).toContain("1 threat open");
    expect(checkDiagram(HOST, "x.json", SHOP)).toContain("On the top level, 2 lines aren't drawn here");
  });
});

describe("a short dashed line", () => {
  const box = (x: number) => ({ x, y: 0, width: 100, height: 60 });
  const geo = (gap: number) => straightEdgeGeometry(box(0), box(100 + gap));
  it("shows a dash at each end, scaled to what there is of it", () => {
    const short = dashedStroke(geo(14), 0, 0, [6, 4]);
    expect(short.dash[0]! * 3).toBeCloseTo(14, 0);
    expect(short.dash[0]).toBe(short.dash[1]);
  });
  it("is as it was when there is room for two", () => {
    expect(dashedStroke(geo(200), 0, 8, [6, 4]).dash).toEqual([6, 4]);
    expect(dashedStroke(geo(14), 0, 0, []).dash).toEqual([]);
  });
});
