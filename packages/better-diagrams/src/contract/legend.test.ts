/**
 * legend.test.ts — the key to a diagram's own notation: derived from what is
 * drawn, with only what a line MEANS written in the document.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_LINE_STYLE_MEANINGS, setLegendMeaning, setLegendSymbols, symbolKey, symbolKeySize, symbolsShown } from "./legend";
import { DIAGRAM_SYSTEM_PROMPT, SETTINGS_KEYS, validateTemplate, type DiagramTemplate } from "./schema";
import { validateTemplateReport } from "./validation-report";
import { diagramJsonSchema } from "./json-schema";

const DOC: DiagramTemplate = validateTemplate({
  version: 1,
  nodes: [
    { id: "user", label: "User", kind: "actor", x: 0, y: 0 },
    { id: "api", label: "API", kind: "service", x: 200, y: 0 },
    { id: "jobs", label: "Jobs", kind: "service", x: 200, y: 200 },
    { id: "db", label: "DB", kind: "database", x: 400, y: 0 },
    { id: "note", label: "A note", kind: "text", x: 0, y: 300 },
    { id: "dot", label: "", kind: "point", x: 500, y: 300 },
  ],
  edges: [
    { id: "e1", source: "user", target: "api" },
    { id: "e2", source: "api", target: "db", color: "amber" },
    { id: "e3", source: "api", target: "jobs", style: "dashed", color: "violet" },
    { id: "e4", source: "jobs", target: "db", color: "amber" },
  ],
});

const drawn = (t: DiagramTemplate) => ({ nodes: t.nodes.map((n) => ({ kind: n.kind as string })), edges: t.edges });

describe("symbolKey", () => {
  it("lists every kind of element drawn, in the given order, with notes and arrow ends left out", () => {
    const key = symbolKey(drawn(DOC), undefined, { kindOrder: ["service", "database", "actor"] });
    expect(key.kinds).toEqual([
      { kind: "service", count: 2 },
      { kind: "database", count: 1 },
      { kind: "actor", count: 1 },
    ]);
    // With no order given, as first drawn.
    expect(symbolKey(drawn(DOC), undefined).kinds.map((k) => k.kind)).toEqual(["actor", "service", "database"]);
  });

  it("names the line styles in use by the usual convention, once there are two", () => {
    expect(symbolKey(drawn(DOC), undefined).styles).toEqual([
      { style: "solid", count: 3, label: DEFAULT_LINE_STYLE_MEANINGS.solid, stated: false },
      { style: "dashed", count: 1, label: DEFAULT_LINE_STYLE_MEANINGS.dashed, stated: false },
    ]);
    const solidOnly = { nodes: [], edges: [{ style: "solid" }, {}] };
    expect(symbolKey(solidOnly, undefined).styles).toEqual([]);
  });

  it("uses the document's own words for a style, and shows a lone style that has them", () => {
    const settings = { legend: { lineStyles: { solid: "Call" } } };
    expect(symbolKey({ nodes: [], edges: [{}] }, settings).styles).toEqual([
      { style: "solid", count: 1, label: "Call", stated: true },
    ]);
  });

  it("lists only the colours that mean something, unless an editor wants the others to name", () => {
    const settings = { legend: { lineColors: { amber: "Data" } } };
    expect(symbolKey(drawn(DOC), settings).colors).toEqual([{ color: "amber", count: 2, label: "Data" }]);
    expect(symbolKey(drawn(DOC), undefined).colors).toEqual([]);
    expect(symbolKey(drawn(DOC), settings, { unnamedColors: true }).colors).toEqual([
      { color: "amber", count: 2, label: "Data" },
      { color: "violet", count: 1, label: "" },
    ]);
    // The neutral grey is in the key only when it is named.
    expect(symbolKey(drawn(DOC), { legend: { lineColors: { slate: "Default" } } }).colors.map((c) => c.color)).toEqual(["slate"]);
  });

  it("leaves a line that states a relationship kind to the Relationships section", () => {
    const key = symbolKey(
      { nodes: [], edges: [{ style: "dashed", color: "slate", relation: "reference" }, { style: "solid" }] },
      { legend: { lineColors: { slate: "Plain" } } },
    );
    expect(key.styles).toEqual([]);
    expect(key.colors).toEqual([{ color: "slate", count: 1, label: "Plain" }]);
  });

  it("counts its rows", () => {
    expect(symbolKeySize(symbolKey(drawn(DOC), undefined))).toBe(5);
    expect(symbolKeySize(symbolKey({ nodes: [], edges: [] }, undefined))).toBe(0);
  });
});

describe("settings.legend", () => {
  it("is a document setting, kept only for what it says", () => {
    expect(SETTINGS_KEYS).toContain("legend");
    const kept = validateTemplate({
      ...DOC,
      settings: {
        legend: {
          symbols: "show",
          lineStyles: { dashed: "  Event,   asynchronous ", wavy: "?" },
          lineColors: { amber: "Data", teal: "?", rose: "" },
        },
      },
    });
    expect(kept.settings?.legend).toEqual({
      symbols: "show",
      lineStyles: { dashed: "Event, asynchronous" },
      lineColors: { amber: "Data" },
    });
    expect(validateTemplate({ ...DOC, settings: { legend: { symbols: "hide" } } }).settings).toBeUndefined();
    expect(validateTemplate({ ...DOC, settings: { legend: "yes" } }).settings).toBeUndefined();
  });

  it("is noted in the validation report when its value isn't one", () => {
    const { issues } = validateTemplateReport({ ...DOC, settings: { legend: { symbols: "always" } } });
    expect(issues.some((i) => i.path === "/settings/legend/symbols")).toBe(true);
  });

  it("is in the JSON Schema an editor checks a document against", () => {
    const schema = JSON.stringify(diagramJsonSchema());
    expect(schema).toContain('"legend"');
    expect(schema).toContain('"lineColors"');
    expect(schema).toContain("Which C4 level the top canvas shows");
  });

  it("is something a model is told when to write", () => {
    expect(DIAGRAM_SYSTEM_PROMPT).toContain("settings.legend is the key to the diagram's notation");
    expect(DIAGRAM_SYSTEM_PROMPT).toContain('"lineColors":{"amber":"what it means"}');
  });
});

describe("setLegendSymbols and setLegendMeaning", () => {
  it("switch the key on and off without losing what the lines mean", () => {
    const on = setLegendSymbols(DOC, true);
    expect(symbolsShown(on.settings)).toBe(true);
    expect(setLegendSymbols(on, true)).toBe(on);
    const named = setLegendMeaning(on, "color", "amber", "  Patient   data ");
    expect(named.settings?.legend).toEqual({ symbols: "show", lineColors: { amber: "Patient data" } });
    const off = setLegendSymbols(named, false);
    expect(off.settings?.legend).toEqual({ lineColors: { amber: "Patient data" } });
    expect(symbolsShown(off.settings)).toBe(false);
  });

  it("take a meaning back when it is emptied, and leave no empty settings behind", () => {
    const named = setLegendMeaning(DOC, "style", "dashed", "Event");
    expect(named.settings?.legend?.lineStyles).toEqual({ dashed: "Event" });
    expect(setLegendMeaning(named, "style", "dashed", "Event")).toBe(named);
    const cleared = setLegendMeaning(named, "style", "dashed", "   ");
    expect("settings" in cleared).toBe(false);
    expect(setLegendMeaning(DOC, "color", "amber", "")).toBe(DOC);
  });

  it("refuse a style or colour a document can't keep", () => {
    expect(setLegendMeaning(DOC, "color", "chartreuse", "Billing")).toBe(DOC);
    expect(setLegendMeaning(DOC, "style", "wavy", "Billing")).toBe(DOC);
    expect(setLegendMeaning(DOC, "color", "dashed", "Billing")).toBe(DOC);
  });

  it("keeps the document's other settings", () => {
    const withOther = validateTemplate({ ...DOC, settings: { assignees: "hide" } });
    const on = setLegendSymbols(withOther, true);
    expect(on.settings).toEqual({ assignees: "hide", legend: { symbols: "show" } });
    expect(setLegendSymbols(on, false).settings).toEqual({ assignees: "hide" });
  });

  it("round-trips through validation", () => {
    const doc = setLegendMeaning(setLegendSymbols(DOC, true), "color", "violet", "Events");
    expect(validateTemplate(doc).settings).toEqual(doc.settings);
  });
});
