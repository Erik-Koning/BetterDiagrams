/**
 * A process, as it leaves the app: the outlines its kinds are drawn with, the
 * picture of a swimlane and of a glyph with its name, and what each becomes
 * in a text format that has a shape for it.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createRegistry } from "./create-registry";
import { emitTemplate, type DrawCmd } from "./draw";
import { renderTemplateToC4Puml, renderTemplateToMermaid, renderTemplateToSvg } from "./exporters";
import { kindDef } from "./registry";
import { silhouettePath } from "./shapes";
import { autoLayout } from "../contract/layout";
import { LANE_BAND } from "../contract/shapes";
import { PROCESS_KINDS, validateTemplate, type DiagramTemplate } from "../contract/schema";

const registry = createRegistry();
const doc = (partial: Record<string, unknown>) =>
  validateTemplate({ version: 1, edges: [], ...partial } as unknown as DiagramTemplate) as DiagramTemplate;

type TextCmd = Extract<DrawCmd, { op: "text" }>;
type PathCmd = Extract<DrawCmd, { op: "path" }>;
const texts = (cmds: DrawCmd[]) => cmds.filter((c): c is TextCmd => c.op === "text");
const paths = (cmds: DrawCmd[]) => cmds.filter((c): c is PathCmd => c.op === "path");

describe("the outlines a process is drawn with", () => {
  it("every process kind is in the registry, with the shape the contract gives it", () => {
    for (const kind of [...PROCESS_KINDS, "lane"]) expect(registry.nodeKinds[kind], kind).toBeDefined();
    expect(kindDef(registry, "start").shape).toBe("circle");
    expect(kindDef(registry, "end").shape).toBe("circle-bold");
    expect(kindDef(registry, "event").shape).toBe("circle-double");
    expect(kindDef(registry, "exclusive").shape).toBe("diamond-cross");
    expect(kindDef(registry, "subprocess").shape).toBe("subroutine");
    expect(kindDef(registry, "lane").container).toBe(true);
    expect(registry.containerKinds).toContain("lane");
  });

  it("a gateway is a diamond that holds its mark", () => {
    const plain = silhouettePath("diamond", 0, 0, 52, 52);
    for (const shape of ["diamond-cross", "diamond-plus", "diamond-ring"] as const) {
      const s = silhouettePath(shape, 0, 0, 52, 52);
      expect(s.body, shape).toBe(plain.body);
      expect(s.mark, shape).toBeDefined();
      expect(s.mark!.fill, shape).toBe(false);
      expect(s.mark!.width, shape).toBeGreaterThan(1);
    }
    expect(plain.mark).toBeUndefined();
    // The cross is two strokes, the plus two more at right angles, the ring one closed curve.
    expect(silhouettePath("diamond-cross", 0, 0, 52, 52).mark!.d.match(/M/g)).toHaveLength(2);
    expect(silhouettePath("diamond-plus", 0, 0, 52, 52).mark!.d).toMatch(/[HV]/);
    expect(silhouettePath("diamond-ring", 0, 0, 52, 52).mark!.d).toContain("A");
  });

  it("an event is a ring: one for a start, a heavy one round a dot for an end, two for one on the way", () => {
    const start = silhouettePath("circle", 0, 0, 36, 36);
    const end = silhouettePath("circle-bold", 0, 0, 36, 36);
    const between = silhouettePath("circle-double", 0, 0, 40, 40);
    expect(start.body).toContain("A");
    expect(start.mark).toBeUndefined();
    expect(start.weight).toBeUndefined();
    expect(end.weight).toBeGreaterThan(2);
    expect(end.mark).toMatchObject({ fill: true });
    expect(between.detail ?? between.mark?.d).toContain("A");
  });

  it("a document has a wave for a foot, and a subprocess a bar down each side", () => {
    const document = silhouettePath("document", 0, 0, 170, 76);
    expect(document.body).toMatch(/[CQ]/);
    expect(document.contentBottom).toBeGreaterThan(0);
    const sub = silhouettePath("subroutine", 0, 0, 180, 64);
    expect(sub.detail).toBeDefined();
    expect(sub.contentInlinePad).toBeGreaterThan(0);
  });
});

const LANES = autoLayout(
  doc({
    nodes: [
      { id: "pool", label: "Hardware Retailer", kind: "group" },
      { id: "clerk", label: "Clerk", kind: "lane", parentId: "pool" },
      { id: "worker", label: "Warehouse Worker", kind: "lane", parentId: "pool" },
      { id: "start", label: "Goods to ship", kind: "start", parentId: "clerk" },
      { id: "mode", label: "Mode of delivery", kind: "exclusive", parentId: "clerk" },
      { id: "post", label: "Check insurance", kind: "process", parentId: "clerk" },
      { id: "pack", label: "Package goods", kind: "process", parentId: "worker" },
      { id: "end", label: "Goods available", kind: "end", parentId: "worker" },
    ],
    edges: [
      { id: "e1", source: "start", target: "mode" },
      { id: "e2", source: "mode", target: "post", label: "Normal post" },
      { id: "e3", source: "mode", target: "pack", label: "Special carrier" },
      { id: "e4", source: "post", target: "end" },
      { id: "e5", source: "pack", target: "end" },
    ],
  }),
);

describe("the picture of a process", () => {
  it("draws a lane's name up its band, and a column's along the top", () => {
    const cmds = emitTemplate(LANES, registry).cmds;
    const clerk = texts(cmds).find((t) => t.text === "Clerk")!;
    expect(clerk).toBeDefined();
    expect(clerk.rotateDeg).toBe(-90);
    expect(clerk.anchor).toBe("middle");
    // In the band: within its width of the lane's left edge.
    const lane = LANES.nodes.find((n) => n.id === "clerk")!;
    const pool = LANES.nodes.find((n) => n.id === "pool")!;
    expect(clerk.x).toBeGreaterThan(pool.x + lane.x);
    expect(clerk.x).toBeLessThan(pool.x + lane.x + LANE_BAND + 80);

    const columns = autoLayout({ ...LANES, settings: { ...LANES.settings, layout: { direction: "down" } } });
    const down = texts(emitTemplate(columns, registry).cmds).find((t) => t.text === "Clerk")!;
    expect(down.rotateDeg ?? 0).toBe(0);
  });

  it("a rotated name survives both ways out: the SVG turns it about its own point", () => {
    const svg = renderTemplateToSvg(LANES, registry);
    expect(svg).toMatch(/transform="rotate\(-90 [\d.-]+ [\d.-]+\)"[^>]*>\s*Clerk|Clerk/);
    expect(svg).toContain("rotate(-90");
    expect(svg).toContain("Warehouse Worker");
  });

  it("draws a glyph as its mark with the name outside it, on the side its lines leave free", () => {
    const cmds = emitTemplate(LANES, registry).cmds;
    const at = (id: string) => {
      const n = LANES.nodes.find((x) => x.id === id)!;
      let x = n.x;
      let y = n.y;
      for (let p = n.parentId; p; ) {
        const up = LANES.nodes.find((o) => o.id === p)!;
        x += up.x;
        y += up.y;
        p = up.parentId ?? null;
      }
      return { x, y, w: n.w, h: n.h };
    };
    // The start's name hangs under its ring…
    const start = at("start");
    const startName = texts(cmds).filter((t) => ["Goods to ship", "Goods to", "ship", "Goods"].includes(t.text));
    expect(startName.length).toBeGreaterThan(0);
    for (const line of startName) {
      expect(line.y).toBeGreaterThan(start.y + start.h);
      expect(line.anchor).toBe("middle");
    }
    // …and the gateway's stands over it, because a branch leaves by its foot.
    const mode = at("mode");
    const modeName = texts(cmds).filter((t) => ["Mode of delivery", "Mode of", "delivery"].includes(t.text));
    expect(modeName.length).toBeGreaterThan(0);
    for (const line of modeName) expect(line.y).toBeLessThan(mode.y);
    // The gateway's cross is drawn once, two round-ended strokes heavier than the outline's.
    // (The picture draws a shape half its outline in from the box, so the mark is that much smaller too.)
    const outline = paths(cmds).find((p) => p.d.match(/^M [\d.]+ [\d.]+ L /) && p.strokeWidth === 1.5)!;
    expect(outline).toBeDefined();
    const drawn = paths(cmds).filter((p) => p.round && !p.transform && (p.strokeWidth ?? 0) > outline.strokeWidth! && p.d.match(/M/g)?.length === 2);
    expect(drawn).toHaveLength(1);
    // And the end is a filled dot inside a ring heavier than a start's.
    const rings = paths(cmds).filter((p) => p.d.includes(" A ") && p.stroke);
    expect(Math.max(...rings.map((p) => p.strokeWidth ?? 0))).toBeGreaterThan(Math.min(...rings.map((p) => p.strokeWidth ?? 0)));
    expect(paths(cmds).some((p) => p.d.includes(" A ") && p.fill && !p.stroke && p.fillAlpha === 1)).toBe(true);
  });

  it("a step's words are centred in its box", () => {
    const step = texts(emitTemplate(LANES, registry).cmds).find((t) => t.text === "Check insurance")!;
    expect(step.anchor).toBe("middle");
  });
});

describe("an end that says how it ends", () => {
  it("draws its icon in place of the dot, and the dot without one", () => {
    // Its surface and its wash are filled, and so is the dot. An icon is strokes.
    const drawn = (icon: string) => {
      const all = paths(emitTemplate(doc({ nodes: [{ id: "e", label: "Refused", kind: "end", icon, x: 0, y: 0 }] }), registry).cmds);
      return { filled: all.filter((p) => p.fill).length, icon: all.some((p) => p.transform) };
    };
    const [plain, mail] = [drawn("none"), drawn("mail")];
    expect(plain.icon).toBe(false);
    expect(mail).toEqual({ filled: plain.filled - 1, icon: true });
  });
});

describe("a process in a text format", () => {
  const FLOW = doc({
    nodes: [
      { id: "s", label: "", kind: "start", x: 0, y: 0 },
      { id: "sub", label: "Charge card", kind: "subprocess", x: 100, y: 0 },
      { id: "x", label: "", kind: "exclusive", x: 320, y: 0 },
      { id: "p", label: "", kind: "parallel", x: 320, y: 120 },
      { id: "st", label: "Paid", kind: "state", x: 420, y: 0 },
      { id: "t", label: "Wait a day", kind: "event", x: 420, y: 120 },
      { id: "e", label: "Done", kind: "end", x: 640, y: 0 },
    ],
    edges: [
      { id: "e1", source: "s", target: "sub" },
      { id: "e2", source: "sub", target: "x" },
      { id: "e3", source: "x", target: "st", label: "ok" },
      { id: "e4", source: "x", target: "sub", label: "retry" },
      { id: "e5", source: "st", target: "e" },
      { id: "e6", source: "st", target: "st", label: "refund" },
    ],
  });

  it("Mermaid: rings for events, a diamond for a gateway, and every loop kept", () => {
    const out = renderTemplateToMermaid(FLOW);
    expect(out).toContain('s((" "))');
    expect(out).toContain('e((("Done")))');
    expect(out).toContain('t(("Wait a day"))');
    expect(out).toContain('sub[["Charge card"]]');
    expect(out).toContain('x{"X"}');
    expect(out).toContain('p{"+"}');
    expect(out).toContain('st("Paid")');
    // A loop back with its words, and a loop on one box.
    expect(out).toContain('x -->|"retry"| sub');
    expect(out).toContain('st -->|"refund"| st');
    // A process model reads across; a flow chart reads down.
    expect(out).toContain("flowchart LR");
    const chart = doc({
      nodes: [
        { id: "a", label: "Start", kind: "terminator", x: 0, y: 0 },
        { id: "b", label: "Valid?", kind: "decision", x: 0, y: 120 },
      ],
      edges: [{ id: "e1", source: "a", target: "b" }],
    });
    expect(renderTemplateToMermaid(chart)).toContain("flowchart TD");
  });

  it("a lane is a frame like any group: a subgraph in Mermaid, a boundary in C4", () => {
    const mermaid = renderTemplateToMermaid(LANES);
    expect(mermaid).toMatch(/subgraph clerk\["Clerk"\]/);
    expect(mermaid).toMatch(/subgraph worker\["Warehouse Worker"\]/);
    // The lane itself is not also a box.
    expect(mermaid).not.toMatch(/^\s*clerk\[/m);
    const c4 = renderTemplateToC4Puml(LANES);
    expect(c4).toMatch(/Boundary\(clerk, "Clerk"/);
  });
});

describe("BPMN, as it leaves the app", () => {
  const T = validateTemplate(JSON.parse(readFileSync(new URL("../../../../templates/examples/methods/bpmn-refund.json", import.meta.url), "utf8")));
  const cmds = emitTemplate(T, registry).cmds;

  it("fills in what a sending event sends, and leaves what a catching one waits for in outline", () => {
    const of = (kind: string, icon: string) => {
      const one = emitTemplate(doc({ nodes: [{ id: "a", label: "", kind, icon }] }), registry).cmds;
      return paths(one).filter((c) => c.transform && c.transform.scale < 2);
    };
    expect(of("bpmn-throw", "mail").every((c) => !!c.fill)).toBe(true);
    expect(of("bpmn-catch", "mail").some((c) => !!c.fill)).toBe(false);
  });

  it("dashes the rings of an event that breaks nothing off", () => {
    const dashed = (markers?: string[]) =>
      paths(emitTemplate(doc({ nodes: [{ id: "a", label: "", kind: "bpmn-catch", icon: "clock", ...(markers ? { markers } : {}) }] }), registry).cmds).filter((c) => c.dash?.length).length;
    expect(dashed()).toBe(0);
    expect(dashed(["non-interrupting"])).toBeGreaterThan(0);
  });

  it("draws the event over its task, its name off the task", () => {
    const task = T.nodes.find((n) => n.id === "check")!;
    const event = T.nodes.find((n) => n.id === "late")!;
    const at = (label: string) => texts(cmds).find((c) => c.text === label)!;
    expect(cmds.indexOf(at("2 days"))).toBeGreaterThan(cmds.indexOf(at("Check the photos")));
    // The word's baseline is under the task's foot, which is level with the event's middle.
    const foot = at("Check the photos").y + (event.y + event.h / 2 - (task.y + task.h / 2)) - 12;
    expect(at("2 days").y).toBeGreaterThan(foot);
  });

  it("Mermaid: its shapes, and a line from a task to the event on its edge", () => {
    const out = renderTemplateToMermaid(T);
    expect(out).toContain('late(("2 days"))');
    expect(out).toContain('done((("Refunded")))');
    expect(out).toContain('pay[["Pay back each item"]]');
    expect(out).toContain("check -.- late");
    expect(renderTemplateToC4Puml(T)).toContain('Rel(check, late, "")');
    expect(renderTemplateToMermaid(doc({ nodes: [{ id: "g", label: "", kind: "bpmn-event-gateway" }] }))).toContain('g{"event"}');
  });
});
