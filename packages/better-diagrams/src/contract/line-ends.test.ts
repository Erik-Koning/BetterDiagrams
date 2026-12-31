import { describe, expect, it } from "vitest";
import { edgeLabelLayout } from "../react/shapes";
import { edgeGeometryFor } from "./geometry";
import { diffTemplates } from "./diff";
import { insertOnLine } from "./insert-on-line";
import { autoLayout } from "./layout";
import { edgeWordsRect, lintLayout } from "./layout-lint";
import { setLegendMeaning, symbolKey } from "./legend";
import {
  END_BADGE_FILLS,
  END_BADGE_SHAPES,
  MAX_END_BADGE_TEXT,
  alignedReach,
  alignedWords,
  endBadgeSize,
  endOffsets,
  endRoom,
  lineEndMarks,
  placeEndBadge,
  stepBetween,
  validateEndBadge,
} from "./line-ends";
import { settleLines } from "./route-lines";
import { fromReactFlow, toReactFlow, validateTemplate, type DiagramEdge, type DiagramTemplate } from "./schema";
import { approxTextWidth } from "./text";
import { validateTemplateReport } from "./validation-report";

const node = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({ id, label: id, kind: "service", x, y, w: 160, h: 76, ...extra });
const doc = (nodes: unknown[], edges: unknown[], extra: Record<string, unknown> = {}): DiagramTemplate => validateTemplate({ version: 1, nodes, edges, ...extra });
const box = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => ({ x, y, width: w, height: h });
const badged = { startBadge: { text: "S", shape: "circle", fill: "solid" }, endBadge: { text: "ACL" } } as const;

describe("a badge at a line's end", () => {
  it("is read, repaired and left out when it says nothing", () => {
    expect(validateEndBadge({ text: " ACL ", shape: "oval", fill: "solid" })).toEqual({ text: "ACL", shape: "oval", fill: "solid" });
    // The defaults aren't stored, and neither is a word that isn't one of ours.
    expect(validateEndBadge({ text: "CF", shape: "squircle", fill: "outline" })).toEqual({ text: "CF" });
    expect(validateEndBadge({ text: "CF", shape: "hexagon", fill: "stripes" })).toEqual({ text: "CF" });
    // A shape alone is a mark: a ring is one.
    expect(validateEndBadge({ shape: "circle" })).toEqual({ shape: "circle" });
    for (const nothing of [undefined, null, 3, [], {}]) expect(validateEndBadge(nothing)).toBeUndefined();
    expect(validateEndBadge({ text: "x".repeat(80) })!.text).toHaveLength(MAX_END_BADGE_TEXT);
  });

  it("round-trips through a document and the canvas", () => {
    const t = doc([node("a", 0, 0), node("b", 400, 0)], [{ id: "e", source: "a", target: "b", label: "Records", labelAlign: "end", ...badged }]);
    expect(t.edges[0]).toMatchObject({ labelAlign: "end", ...badged });
    const flow = toReactFlow(t);
    expect(fromReactFlow(flow.nodes, flow.edges, t).edges[0]).toMatchObject({ labelAlign: "end", ...badged });
    // A document with none says nothing about them.
    const plain = doc([node("a", 0, 0), node("b", 400, 0)], [{ id: "e", source: "a", target: "b" }]).edges[0]!;
    for (const key of ["startBadge", "endBadge", "labelAlign"]) expect(plain).not.toHaveProperty(key);
  });

  it("is reported when it can't be read", () => {
    const { issues } = validateTemplateReport({
      version: 1,
      nodes: [node("a", 0, 0), node("b", 400, 0)],
      edges: [{ id: "e", source: "a", target: "b", labelAlign: "leftmost", endBadge: { text: "CF", shape: "hexagon" } }],
      settings: { arrange: "context-map", contextMap: { hub: "gone" } },
    });
    const said = issues.map((i) => i.path).join(" ");
    expect(said).toMatch(/labelAlign/);
    expect(said).toMatch(/endBadge/);
    expect(said).toMatch(/contextMap/);
  });

  it("counts as a change in a diff", () => {
    const before = doc([node("a", 0, 0), node("b", 400, 0)], [{ id: "e", source: "a", target: "b" }]);
    const after = { ...before, edges: before.edges.map((e): DiagramEdge => ({ ...e, endBadge: { text: "CF" } })) };
    expect(JSON.stringify(diffTemplates(before, after))).toContain("endBadge");
  });

  it("stays at its box when a node is put on the line", () => {
    const t = doc([node("a", 0, 0), node("b", 600, 0)], [{ id: "e", source: "a", target: "b", ...badged }]);
    const split = insertOnLine(t, "e")!.template;
    const [first, second] = [split.edges.find((e) => e.source === "a")!, split.edges.find((e) => e.target === "b")!];
    expect(first.startBadge).toEqual(badged.startBadge);
    expect(first.endBadge).toBeUndefined();
    expect(second.endBadge).toEqual(badged.endBadge);
    expect(second.startBadge).toBeUndefined();
  });

  it("holds its text, in every shape", () => {
    for (const shape of END_BADGE_SHAPES) {
      for (const text of ["S", "ACL", "Open host service"]) {
        const { w, h } = endBadgeSize({ text, shape });
        expect(w, `${shape} ${text}`).toBeGreaterThan(approxTextWidth(text, 10, "sans"));
        expect(h, `${shape} ${text}`).toBeGreaterThanOrEqual(14);
      }
      const { w, h } = endBadgeSize({ text: "S", shape });
      if (["circle", "square"].includes(shape)) expect(w).toBe(h);
    }
    expect(END_BADGE_FILLS).toEqual(["outline", "solid"]);
  });

  it("stands against its box, on whichever side the line meets it", () => {
    const from = { x: 0, y: 0, w: 100, h: 60 };
    for (const [side, to] of [["right", { x: 400, y: 0, w: 100, h: 60 }], ["bottom", { x: 0, y: 400, w: 100, h: 60 }]] as const) {
      const geo = edgeGeometryFor("curved", box(from), box(to), 0.5, { start: { side }, end: { side: side === "right" ? "left" : "top" } });
      const { w, h } = endBadgeSize({ text: "ACL" });
      const end = placeEndBadge({ text: "ACL" }, geo, "end");
      // Touching the box, its middle on the line.
      if (side === "right") expect([end.x + w, end.y + h / 2]).toEqual([to.x, to.y + to.h / 2]);
      else expect([end.x + w / 2, end.y + h]).toEqual([to.x + to.w / 2, to.y]);
    }
  });

  it("takes the place of the arrowhead, unless one is asked for", () => {
    const edge = { startBadge: { text: "S" }, endBadge: { text: "ACL" } };
    expect(lineEndMarks(edge, undefined).end).toEqual({ badge: { text: "ACL" } });
    expect(lineEndMarks({ endHead: "arrow" as const, ...edge }, undefined).end.head).toBe("arrow");
    expect(lineEndMarks({}, undefined).end.head).toBeTruthy();
  });
});

describe("words at a line's end", () => {
  const from = { x: 0, y: 0, w: 120, h: 60 };
  const to = { x: 520, y: 0, w: 120, h: 60 };
  const words = { label: "Customer records", tech: "Bulk" };

  it("read away from the box, past the badge, and above the line", () => {
    const geo = edgeGeometryFor("curved", box(from), box(to), 0.5, { start: { side: "right" }, end: { side: "left" } });
    const marks = lineEndMarks({ ...badged }, undefined);
    const start = alignedWords(geo, "start", marks.start, words, 11, "mono");
    const end = alignedWords(geo, "end", marks.end, words, 11, "mono");
    expect(start.anchor).toBe("start");
    expect(start.rect.x).toBeGreaterThan(120 + endBadgeSize(badged.startBadge).w);
    expect(end.anchor).toBe("end");
    expect(end.rect.x + end.rect.w).toBeLessThan(520 - endBadgeSize(badged.endBadge).w);
    for (const { rect } of [start, end]) expect(rect.y + rect.h).toBeLessThan(30);
    expect(520 - end.rect.x).toBeLessThanOrEqual(alignedReach(marks.end, "left", words));
  });

  it("are measured where they are drawn", () => {
    for (const labelAlign of ["start", "end"] as const) {
      for (const target of [to, { ...to, y: 260 }, { x: 0, y: 420, w: 120, h: 60 }]) {
        const edge = { ...words, ...badged, labelAlign };
        const geo = edgeGeometryFor("curved", box(from), box(target));
        const rect = edgeWordsRect(geo, 0.5, edge as never)!;
        const drawn = edgeLabelLayout(geo, 0.5, words, 11, "mono", { which: labelAlign, marks: lineEndMarks(edge, undefined)[labelAlign] });
        const edges = drawn.anchor === "end" ? [rect.x + rect.w, rect.x] : [rect.x, rect.x + rect.w];
        expect(drawn.x).toBeCloseTo(edges[0]!, 0);
        for (const y of [...drawn.baselines, drawn.techY]) {
          expect(y).toBeGreaterThan(rect.y);
          expect(y).toBeLessThanOrEqual(rect.y + rect.h + 1);
        }
      }
    }
  });
});

describe("room for what stands at the ends", () => {
  it("spaces neighbours by their badges and words, and closes up evenly when there isn't enough", () => {
    const bare = endRoom({}, "left");
    const wordy = endRoom({ badge: { text: "ACL" } }, "left", { label: "Customer records", tech: "Bulk", run: 300 });
    expect(stepBetween(bare, bare)).toBe(0);
    expect(stepBetween(wordy, wordy)).toBeGreaterThan(endBadgeSize({ text: "ACL" }).h);
    expect(endOffsets([bare, bare, bare], 18, 500)).toEqual([0, 18, 36]);
    const roomy = endOffsets([wordy, wordy, wordy], 18, 500);
    expect(roomy[1]).toBe(stepBetween(wordy, wordy));
    const tight = endOffsets([wordy, wordy, wordy], 18, 40);
    expect(tight[2]).toBeCloseTo(40);
    expect(tight[1]).toBeCloseTo(20);
  });

  it("is kept when lines share a side", () => {
    for (const routing of ["curved", "straight"]) {
      const lines = (extra: object) =>
        settleLines(
          doc(
            [node("hub", 600, 0, { h: 420 }), ...[0, 1, 2, 3].map((i) => node(`s${i}`, 0, i * 115))],
            [0, 1, 2, 3].map((i) => ({ id: `e${i}`, source: `s${i}`, target: "hub", ...extra })),
            { meta: { routing } },
          ),
        );
      const places = (t: DiagramTemplate) => t.edges.map((e) => (e.end?.t ?? 0.5) * 420).sort((a, b) => a - b);
      const t = lines({ label: "Customer records", tech: "Bulk", labelAlign: "end", endBadge: { text: "ACL" } });
      const at = places(t);
      const need = stepBetween(...(Array(2).fill(endRoom({ badge: { text: "ACL" } }, "left", { label: "Customer records", tech: "Bulk", run: 440 })) as [never, never]));
      for (let i = 1; i < at.length; i += 1) expect(at[i]! - at[i - 1]!, routing).toBeGreaterThanOrEqual(Math.floor(need) - 1);
      const { counts } = lintLayout(t);
      expect(counts["words-collision"], routing).toBeUndefined();
      expect(counts["crowded-ends"], routing).toBeUndefined();
    }
  });
});

describe("badges in the legend", () => {
  const t = doc([node("a", 0, 0), node("b", 400, 0), node("c", 400, 200)], [
    { id: "e1", source: "a", target: "b", ...badged },
    { id: "e2", source: "a", target: "c", startBadge: badged.startBadge, endBadge: { shape: "circle" } },
  ]);

  it("lists the ones the document explains, once a word", () => {
    expect(symbolKey(t, undefined).badges).toEqual([]);
    const explained = setLegendMeaning(t, "badge", "S", "Supplier");
    const { settings } = explained;
    expect(settings?.legend?.badges).toEqual({ S: "Supplier" });
    expect(symbolKey(t, settings).badges).toMatchObject([{ text: "S", label: "Supplier", count: 2 }]);
    // An editor is shown the rest too, to explain them. A ring with nothing in it has no word to explain.
    expect(symbolKey(t, settings, { unnamedColors: true }).badges.map((b) => b.text)).toEqual(["S", "ACL"]);
    expect(setLegendMeaning(explained, "badge", "S", "").settings?.legend?.badges).toBeUndefined();
  });
});

describe("an end an arrangement places", () => {
  it("is written as the editor writes it: one at the middle says no place", () => {
    const line = (source: string, target: string) => ({ id: `${source}-${target}`, source, target });
    const doc = validateTemplate({
      version: 1,
      nodes: ["a", "b", "c", "d", "e"].map((id) => ({ id, label: id, x: 0, y: 0, w: 170, h: 76 })),
      edges: [line("a", "b"), line("a", "c"), line("a", "d"), line("c", "e")],
    });
    for (const mode of ["auto", "flow", "untangle"] as const) {
      const { edges } = autoLayout(doc, { mode });
      expect(edges.some((e) => e.start?.auto && e.start.t === undefined), mode).toBe(true);
      expect(edges.some((e) => e.start?.t !== undefined), mode).toBe(true);
      expect(edges, mode).toEqual(validateTemplate({ ...doc, edges }).edges);
    }
  });
});
