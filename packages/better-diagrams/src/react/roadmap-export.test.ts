/**
 * A roadmap in a picture: the ruler over the drawing, a line where each unit
 * begins, and today's — and nothing of it on a document not laid out by date.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRegistry } from "./create-registry";
import { emitTemplate, type DrawCmd } from "./draw";
import { roadmapLayout } from "../contract/roadmap";
import { footBarPath } from "./shapes";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";

const registry = createRegistry();
type TextCmd = Extract<DrawCmd, { op: "text" }>;
const texts = (cmds: DrawCmd[]) => cmds.filter((c): c is TextCmd => c.op === "text").map((c) => c.text);

/** A small plan laid out by date, 3px a day from March. */
const roadmap = () =>
  roadmapLayout(
    validateTemplate({
      version: 1,
      nodes: [
        { id: "a", label: "Design", kind: "task", date: "2026-03-20" },
        { id: "b", label: "Build", kind: "task", date: "2026-05-08" },
        { id: "u", label: "Someday", kind: "task" },
      ],
      edges: [],
      settings: { arrange: "roadmap", roadmap: { from: "2026-03-01", dayWidth: 3 } },
    } as unknown as DiagramTemplate),
  );

afterEach(() => vi.useRealTimers());

describe("roadmap export", () => {
  it("names the months over the drawing, the first with its year, and the Unscheduled column", () => {
    const labels = texts(emitTemplate(roadmap(), registry).cmds);
    // Design is a standard card ending Mar 20: at 3px a day it reaches back
    // into January, which is where the calendar starts — not over the
    // Unscheduled column left of it.
    expect(labels.slice(0, 6)).toEqual(["Jan ’26", "Feb", "Mar", "Apr", "May", "Unscheduled"]);
  });

  it("makes room for the ruler above the drawing", () => {
    const laid = roadmap();
    const plain = { ...laid, settings: {} } as DiagramTemplate;
    expect(emitTemplate(laid, registry).height - emitTemplate(plain, registry).height).toBe(26 + 10);
  });

  it("draws today's line when today is on the plan, and not when it isn't", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 3, 1));
    expect(texts(emitTemplate(roadmap(), registry).cmds)).toContain("Today");
    vi.setSystemTime(new Date(2031, 0, 1));
    expect(texts(emitTemplate(roadmap(), registry).cmds)).not.toContain("Today");
  });

  it("reads a task with a start as its range, start to due", () => {
    const doc = validateTemplate({
      version: 1,
      nodes: [{ id: "t", label: "Build", kind: "task", startDate: "2026-03-02", date: "2026-03-06", x: 0, y: 0 }],
      edges: [],
    } as unknown as DiagramTemplate);
    expect(texts(emitTemplate(doc, registry).cmds)).toContain("Mar 2 ’26 – Mar 6 ’26");
  });

  it("draws nothing of it when the document isn't laid out by date", () => {
    const laid = roadmap();
    const flow: DiagramTemplate = { ...laid, settings: { arrange: "flow", roadmap: { from: "2026-03-01", dayWidth: 3 } } };
    const plain = { ...laid, settings: {} } as DiagramTemplate;
    expect(emitTemplate(flow, registry)).toEqual(emitTemplate(plain, registry));
  });
});

describe("a slipped plan in a picture", () => {
  /** Pack slipped to the 13th; Drive waits on it, and Moved in on Drive. Keys has time to spare. */
  const SLIPPED = {
    version: 1,
    meta: { title: "Move" },
    settings: { baseline: { set: "2027-01-04", finish: "2027-01-15" } },
    nodes: [
      { id: "pack", label: "Pack", kind: "task", x: 0, y: 0, startDate: "2027-01-04", date: "2027-01-13", progress: 50, baseline: { startDate: "2027-01-04", date: "2027-01-08" } },
      { id: "drive", label: "Drive", kind: "task", x: 300, y: 0, startDate: "2027-01-11", date: "2027-01-12" },
      { id: "keys", label: "Keys", kind: "task", x: 0, y: 200, startDate: "2027-01-04", date: "2027-01-06" },
      { id: "in", label: "Moved in", kind: "milestone", x: 600, y: 0, date: "2027-01-15", baseline: { date: "2027-01-15" } },
    ],
    edges: [
      { id: "p-d", source: "pack", target: "drive" },
      { id: "d-i", source: "drive", target: "in", lag: 3 },
      { id: "k-i", source: "keys", target: "in" },
    ],
  };
  const drawn = () => emitTemplate(roadmapLayout(validateTemplate({ ...SLIPPED, settings: { ...SLIPPED.settings, arrange: "roadmap" } })), registry);

  it("says how late it is, when it ends and why, and how far each date has slipped", () => {
    vi.useFakeTimers({ now: new Date(2027, 0, 5, 12), toFake: ["Date"] });
    const said = texts(drawn().cmds);
    expect(said).toContain("3 days late");
    expect(said).toContain("ends Jan 18 ’27");
    expect(said).toContain("Pack: 5 days late");
    expect(said).toContain("50%");
    expect(said.some((t) => t.endsWith("+5 d"))).toBe(true);
    expect(said).toContain("+3 days");
  });

  it("leaves the year out of dates that have no room for it: the ruler says it", () => {
    vi.useFakeTimers({ now: new Date(2027, 0, 5, 12), toFake: ["Date"] });
    const said = texts(drawn().cmds);
    expect(said).toContain("Jan 11 – Jan 12");
    const flat = emitTemplate(validateTemplate({ ...SLIPPED, nodes: SLIPPED.nodes.map((n) => ({ ...n, w: 90 })) }), registry);
    expect(texts(flat.cmds)).toContain("Jan 11 ’27 – Jan 12 ’27");
  });

  it("draws a card's progress to its corners, and nothing past them", () => {
    const box = { x: 0, y: 0, w: 100, h: 50 };
    expect(footBarPath(box, 10, 0)).toBe("");
    expect(footBarPath(box, 10, 0.5)).toContain("H 50 V 50");
    const ends = (f: number) => [...footBarPath(box, 10, f).matchAll(/-?\d+(?:\.\d+)?/g)].map(Number);
    for (const f of [0.03, 0.06, 0.5, 0.93, 0.97, 1]) expect(Math.max(...ends(f))).toBeLessThanOrEqual(100);
  });
});
