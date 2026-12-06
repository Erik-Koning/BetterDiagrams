/**
 * Tests for the sequence export formats — text fidelity and the image
 * emitter's palette-parameterized structure.
 */
import { describe, expect, it } from "vitest";
import { EXAMPLE_SEQUENCE, toSequenceFlow, validateSequence } from "../contract/sequence";
import { createRegistry } from "./create-registry";
import { emitSequence } from "./sequence-draw";
import { LIGHT_EXPORT_PALETTE } from "./draw";
import {
  BUILTIN_SEQUENCE_EXPORTERS,
  renderSequenceToMermaid,
  renderSequenceToPlantUml,
  renderSequenceToSvg,
} from "./sequence-exporters";

const t = validateSequence(EXAMPLE_SEQUENCE);

describe("renderSequenceToMermaid", () => {
  const out = renderSequenceToMermaid(t);

  it("declares the diagram, autonumber, and participants in order", () => {
    expect(out).toMatch(/^sequenceDiagram/);
    expect(out).toContain("  autonumber");
    expect(out).toContain("actor user as Customer");
    expect(out).toContain("participant pay as Payment Gateway");
    // Participants appear before any message.
    expect(out.indexOf("actor user")).toBeLessThan(out.indexOf("user->>web"));
  });

  it("maps styles to arrows and carries tech in the label", () => {
    expect(out).toContain("user->>web: Place order");
    // Async is dashed on the canvas, so it is `--)` here — `-)` is the
    // SOLID open arrow, which disagreed with every other rendering.
    expect(out).toContain("api--)pay: Charge [gRPC]");
    expect(out).toContain("db-->>api: order id");
    // Self-message.
    expect(out).toContain("api->>api: Validate cart");
  });

  it("wraps fragments and activations around the right messages", () => {
    expect(out).toContain("loop retry ×3");
    expect(out).toContain("alt card valid");
    expect(out).toContain("else card declined");
    expect((out.match(/^ {2}end$/gm) ?? []).length).toBe(2);
    expect(out).toContain("activate api");
    expect(out).toContain("deactivate api");
    // The db activation closes right after its reply.
    const deactivateDb = out.indexOf("deactivate db");
    expect(deactivateDb).toBeGreaterThan(out.indexOf("db-->>api"));
  });

  it("emits notes beside their anchor", () => {
    expect(out).toContain("Note right of db: Idempotent by order id");
  });

  it("comments out lost/found messages Mermaid cannot express", () => {
    const lossy = renderSequenceToMermaid(
      validateSequence({
        participants: [{ id: "a", label: "A" }],
        messages: [{ id: "m", from: "a", to: null, label: "fire" }],
      }),
    );
    expect(lossy).toContain("%% lost: a -> ? : fire");
  });
});

describe("renderSequenceToPlantUml", () => {
  const out = renderSequenceToPlantUml(t);

  it("uses kind keywords and stereotypes", () => {
    expect(out).toMatch(/^@startuml/);
    expect(out.trimEnd()).toMatch(/@enduml$/);
    expect(out).toContain('actor "Customer" as user');
    expect(out).toContain('database "Orders DB" as db');
    expect(out).toContain('participant "Payment Gateway" as pay <<external>>');
    expect(out).toContain("title Order flow");
  });

  it("keeps full fidelity for lost/found messages", () => {
    const lossy = renderSequenceToPlantUml(
      validateSequence({
        participants: [{ id: "a", label: "A" }],
        messages: [
          { id: "m1", from: "a", to: null, label: "fire" },
          { id: "m2", from: null, to: "a", label: "webhook" },
        ],
      }),
    );
    expect(lossy).toContain("a ->] : fire");
    expect(lossy).toContain("[-> a : webhook");
  });

  it("emits fragments, activations, and notes", () => {
    expect(out).toContain("loop retry ×3");
    expect(out).toContain("alt card valid");
    expect(out).toContain("else card declined");
    expect(out).toContain("activate pay");
    expect(out).toContain("deactivate pay");
    expect(out).toContain("note right of db : Idempotent by order id");
  });
});

describe("emitSequence images", () => {
  it("renders the whole example to SVG with every element family", () => {
    const svg = renderSequenceToSvg(t);
    expect(svg).toMatch(/^<svg /);
    expect(svg).toContain("Customer");
    expect(svg).toContain("Place order");
    // Autonumbered labels.
    expect(svg).toContain("1. Place order");
    // Fragment operator tabs.
    expect(svg).toContain(">loop</text>");
    expect(svg).toContain(">alt</text>");
    // The note.
    expect(svg).toContain("Idempotent by order id");
  });

  it("includes every label and tag family: teams, tech, eyebrows, guards", () => {
    const svg = renderSequenceToSvg(
      validateSequence({ ...t, meta: { ...t.meta, versionTag: "v3" } }),
    );
    // Owning-team pills.
    expect(svg).toContain(">Frontend</text>");
    expect(svg).toContain(">Platform</text>");
    // Tech tags on messages.
    expect(svg).toContain("[gRPC]");
    expect(svg).toContain("[SQL]");
    // Kind eyebrows and the version tag.
    expect(svg).toContain("ACTOR");
    expect(svg).toContain("SERVICE");
    expect(svg).toContain(">v3</text>");
    // Fragment guard + branch labels.
    expect(svg).toContain("[card valid]");
    expect(svg).toContain("[card declined]");
  });

  it("grows the image bounds to contain notes beside the outer columns", () => {
    const withEdgeNotes = validateSequence({
      ...t,
      notes: [
        ...(t.notes ?? []),
        { id: "nl", text: "left of first", side: "left", participant: "user" },
        { id: "nr", text: "right of last", side: "right", participant: "pay" },
      ],
    });
    const e = emitSequence(withEdgeNotes);
    // Every drawn text lands inside the image after the origin translate.
    for (const cmd of e.cmds) {
      if (cmd.op === "text") {
        expect(cmd.x + e.originX).toBeGreaterThanOrEqual(0);
        expect(cmd.x + e.originX).toBeLessThanOrEqual(e.width);
      }
    }
    const svg = renderSequenceToSvg(withEdgeNotes);
    expect(svg).toContain("left of first");
    expect(svg).toContain("right of last");
  });

  /**
   * The canvas paints every message label through `EdgeLabelRenderer`, over
   * everything. An export that let a later row's arrow — or a note card —
   * bury the words above it is the canvas/export drift this emitter exists to
   * prevent, so message TEXT is the last thing before the title chrome.
   */
  it("paints message text over every line, arrow and note card", () => {
    const { cmds } = emitSequence(t);
    const isMessage = (i: number) => cmds[i].tag?.id.startsWith("message:");
    const messageText = cmds
      .map((cmd, i) => ({ cmd, i }))
      .filter(({ cmd, i }) => cmd.op === "text" && isMessage(i));
    expect(messageText.length).toBeGreaterThan(0);

    const firstLabel = messageText[0].i;
    // Nothing a message draws WITH ink — its line, its arrowhead, its
    // lost/found dot — may come after the first word any message says.
    const lastMessageInk = cmds.reduce(
      (last, cmd, i) => (cmd.op !== "text" && isMessage(i) ? i : last),
      -1,
    );
    expect(lastMessageInk).toBeLessThan(firstLabel);
    // Nor may a note card, which sits at a lower zIndex on the canvas.
    const lastNote = cmds.reduce(
      (last, cmd, i) => (cmd.tag?.id.startsWith("note:") ? i : last),
      -1,
    );
    expect(lastNote).toBeLessThan(firstLabel);
    // The label text itself survived the move.
    expect(messageText.map(({ cmd }) => (cmd as { text: string }).text)).toContain(
      "1. Place order",
    );
  });

  /**
   * The canvas stacks by zIndex: a bar under a frame, a frame under a note, a
   * note under a message. The picture painted frames first, so a bar running
   * through a frame's corner painted over its guard, and the shipped example's
   * "[retry ×3]" came out "[retry  3]". The order is read off the canvas's own
   * numbers here, so the two cannot be changed apart.
   */
  it("paints bars, frames, notes and messages in the order the canvas stacks them", () => {
    const { nodes, edges } = toSequenceFlow(t);
    const z = (type: string) => nodes.find((n) => n.type === type)?.zIndex ?? Number.NaN;
    const families = [
      { tag: "activation:", z: z("activation") },
      { tag: "fragment:", z: z("fragment") },
      { tag: "note:", z: z("seqnote") },
      { tag: "message:", z: edges[0].zIndex ?? Number.NaN },
    ].sort((a, b) => a.z - b.z);
    expect(families.map((family) => family.tag)).toEqual(["activation:", "fragment:", "note:", "message:"]);

    const { cmds } = emitSequence(t);
    const span = (tag: string) => {
      const at = cmds.flatMap((cmd, i) => (cmd.tag?.id.startsWith(tag) ? [i] : []));
      return { first: at[0], last: at[at.length - 1] };
    };
    for (let i = 0; i + 1 < families.length; i++) {
      const under = families[i].tag;
      const over = families[i + 1].tag;
      expect(span(under).last, `${under} under ${over}`).toBeLessThan(span(over).first);
    }
  });

  /**
   * A guard runs on over whatever stands in its frame's corner. A halo of the
   * page keeps a bar's border out of its letters; a plate the colour of the
   * page, which the branch guards had, takes a bite out of the bar instead.
   */
  it("draws a frame's guards with a halo, and no plate behind them", () => {
    const guards = emitSequence(t).cmds.flatMap((cmd) =>
      cmd.op === "text" && cmd.tag?.id.startsWith("fragment:") && cmd.text.startsWith("[") ? [cmd] : [],
    );
    expect(guards.map((cmd) => cmd.text)).toEqual(["[retry ×3]", "[card valid]", "[card declined]"]);
    for (const cmd of guards) {
      expect(cmd.halo, cmd.text).toBeDefined();
      expect(cmd.knockout, cmd.text).toBeUndefined();
    }
  });

  it("changes only colours between palettes, never structure", () => {
    const dark = emitSequence(t);
    const light = emitSequence(t, LIGHT_EXPORT_PALETTE);
    expect(light.cmds.length).toBe(dark.cmds.length);
    expect(light.cmds.map((c) => c.op)).toEqual(dark.cmds.map((c) => c.op));
    expect(light.width).toBe(dark.width);
    const svg = renderSequenceToSvg(t, LIGHT_EXPORT_PALETTE);
    expect(svg).toContain('fill="#f8fafc"');
    expect(svg).not.toContain('fill="#0b1220"');
  });
});

describe("lifecycle stages in the sequence image export", () => {
  const doc = (status: string) =>
    validateSequence({
      version: 1,
      participants: [{ id: "p", label: "P", kind: "service", status }],
      messages: [],
    });

  it("stubbed and dark carry the same conventions as the architecture export", () => {
    expect(renderSequenceToSvg(doc("stubbed"))).toContain('stroke-dasharray="10 4"');
    const dark = renderSequenceToSvg(doc("dark"));
    expect(dark).toContain('stroke="#020617"');
    expect(dark).toMatch(/stroke="#f8fafc"[^/]*stroke-dasharray="6 6"/);
  });

  it("deprecated's status token exports in salmon, date segment intact", () => {
    const withDate = validateSequence({
      version: 1,
      participants: [
        { id: "p", label: "P", kind: "service", status: "deprecated", date: "2026-06-15" },
      ],
      messages: [],
    });
    const svg = renderSequenceToSvg(withDate);
    expect(svg).toContain('fill="#fa8072"');
    expect(svg).toContain("DEPRECATED");
    // The date still renders as its own accent-coloured segment — ellipsised
    // to the header's remaining width, so assert the un-truncated prefix.
    expect(svg).toContain("· Jun");
    expect(renderSequenceToSvg(doc("retired"))).not.toContain("#fa8072");
  });

  it("an active participant carries neither", () => {
    const svg = renderSequenceToSvg(doc("active"));
    expect(svg).not.toContain("#020617");
    expect(svg).not.toContain("stroke-dasharray=\"10 4\"");
  });
});

describe("sequence colour theming", () => {
  it("light exports darken the participant accents", () => {
    const doc = validateSequence({
      version: 1,
      participants: [{ id: "p", label: "P", kind: "service" }],
      messages: [],
    });
    expect(renderSequenceToSvg(doc)).toContain("#38bdf8");
    const light = renderSequenceToSvg(doc, LIGHT_EXPORT_PALETTE);
    expect(light).toContain("#0369a1");
    expect(light).not.toContain("#38bdf8");
  });

  it("an overdue participant's date segment exports amber", () => {
    const doc = validateSequence({
      version: 1,
      participants: [{ id: "p", label: "P", kind: "service", status: "planned", date: "2020-01-01" }],
      messages: [],
    });
    const svg = renderSequenceToSvg(doc);
    expect(svg).toContain('fill="#f59e0b"');
  });
});

describe("marketing without gradients", () => {
  const isGradient = (c: { op: string; gradient?: unknown }) => c.op === "path" && !!c.gradient;

  it("paints participant headers flat, and everything else the same", () => {
    const glossy = emitSequence(t, {}, { mode: "marketing" });
    const flat = emitSequence(t, {}, { mode: "marketing", gradients: false });
    expect(glossy.cmds.some(isGradient)).toBe(true);
    expect(flat.cmds.some(isGradient)).toBe(false);
    const strip = (cmds: typeof flat.cmds) =>
      cmds.map((c) => (c.op === "path" ? { ...c, gradient: undefined, fill: undefined, fillAlpha: undefined } : c));
    expect(strip(flat.cmds)).toEqual(strip(glossy.cmds));
    // Technical never had one, so the setting is inert there.
    expect(emitSequence(t, {}, { gradients: false })).toEqual(emitSequence(t));
  });

  it("reaches the SVG and the HTML page through the built-in exporters", async () => {
    const ctx = { template: t, registry: createRegistry(), filename: "x", mode: "marketing", gradients: false };
    const svg = await (BUILTIN_SEQUENCE_EXPORTERS.svg.run(ctx) as { blob: Blob }).blob.text();
    expect(svg).not.toMatch(/<linearGradient/);
    expect(svg).toMatch(/<feDropShadow /);
    const html = await ((await BUILTIN_SEQUENCE_EXPORTERS.html.run(ctx)) as { blob: Blob }).blob.text();
    expect(html).not.toMatch(/<linearGradient/);
    // And the default still has them.
    const glossy = await (BUILTIN_SEQUENCE_EXPORTERS.svg.run({ ...ctx, gradients: undefined }) as { blob: Blob }).blob.text();
    expect(glossy).toMatch(/<linearGradient/);
  });
});

describe("a message's arrowhead points at where the message arrives", () => {
  // Two lifelines, at x=140 and x=340.
  const doc = validateSequence({
    version: 1,
    participants: [
      { id: "a", label: "A", kind: "service" },
      { id: "b", label: "B", kind: "service" },
    ],
    messages: [
      { id: "call", from: "a", to: "b", label: "call", style: "sync" },
      { id: "answer", from: "b", to: "a", label: "answer", style: "reply" },
      { id: "think", from: "b", to: "b", label: "think", style: "sync" },
      { id: "gone", from: "a", to: null, label: "gone", style: "sync" },
    ],
  });
  const { cmds } = emitSequence(doc);
  const ink = (id: string) => cmds.filter((c) => c.tag?.id === `message:${id}` && c.op !== "text");
  const poly = (id: string) => ink(id).find((c) => c.op === "poly") as Extract<(typeof cmds)[number], { op: "poly" }>;
  const line = (id: string) => (ink(id).find((c) => c.op === "path") as Extract<(typeof cmds)[number], { op: "path" }>).d;

  it("a solid head is drawn back from its point, which is on the lifeline", () => {
    // It used to be drawn forward of the lifeline, its point nine past it.
    expect(poly("call")).toMatchObject({ points: "-9,-4.5 0,0 -9,4.5", tx: 340, rotateDeg: 0 });
    // The line stops inside the head: run to the point, it shows past it.
    expect(line("call")).toMatch(/^M 140 \d+ H 333$/);
  });

  it("an open head's line still runs to its point", () => {
    expect(ink("answer").some((c) => c.op === "poly")).toBe(false);
    const [stroke, chevron] = ink("answer") as Array<Extract<(typeof cmds)[number], { op: "path" }>>;
    expect(stroke.d).toMatch(/^M 340 \d+ H 140$/);
    expect(chevron.d).toMatch(/^M 149 [\d.]+ L 140 \d+ L 149 [\d.]+$/);
  });

  it("a message to itself leaves its lifeline and points back at it", () => {
    // It used to float 6 to the right, where a bar's edge would be, bar or none.
    expect(poly("think")).toMatchObject({ tx: 340, rotateDeg: 180 });
    // Out 48, down 20, and back all but the 7 the head covers.
    expect(line("think")).toMatch(/^M 340 \d+ h 48 v 20 h -41$/);
    // The head is on the line coming back: it used to hang in the middle of the loop.
    expect(poly("think").ty).toBe(Number(line("think").split(" ")[2]) + 20);
  });

  it("a message that meets an activation bar stops at its edge, and leaves from it", () => {
    // Both are active from the call to its answer: bars 12 wide about 140 and 340.
    const barred = emitSequence(
      validateSequence({
        version: 1,
        participants: doc.participants,
        messages: [
          { id: "call", from: "a", to: "b", label: "call", style: "sync" },
          { id: "think", from: "b", to: "b", label: "think", style: "sync" },
          { id: "answer", from: "b", to: "a", label: "answer", style: "reply" },
          { id: "later", from: "a", to: "b", label: "later", style: "sync" },
        ],
        activations: [
          { id: "waiting", participant: "a", from: "call", to: "answer" },
          { id: "busy", participant: "b", from: "call", to: "answer" },
        ],
      }),
    ).cmds;
    const inkOf = (id: string) => barred.filter((c) => c.tag?.id === `message:${id}` && c.op !== "text");
    const polyOf = (id: string) => inkOf(id).find((c) => c.op === "poly") as Extract<(typeof cmds)[number], { op: "poly" }>;
    const pathsOf = (id: string) => inkOf(id).filter((c) => c.op === "path") as Array<Extract<(typeof cmds)[number], { op: "path" }>>;

    // Run to the lifeline, the head ended in the middle of the bar.
    expect(polyOf("call").tx).toBe(334);
    expect(pathsOf("call")[0].d).toMatch(/^M 146 \d+ H 327$/);
    // To itself, inside its bar: out from the bar's edge and back to it.
    expect(polyOf("think").tx).toBe(346);
    expect(pathsOf("think")[0].d).toMatch(/^M 346 \d+ h 42 v 20 h -35$/);
    // A reply's chevron, too: a pixel off the bar, so its round point stays clear of the border.
    expect(pathsOf("answer")[0].d).toMatch(/^M 334 \d+ H 147$/);
    expect(pathsOf("answer")[1].d).toMatch(/^M 156 [\d.]+ L 147 \d+ L 156 [\d.]+$/);
    // Below the bars, the lifelines again.
    expect(polyOf("later").tx).toBe(340);
    expect(pathsOf("later")[0].d).toMatch(/^M 140 \d+ H 333$/);
  });

  it("a lost message points at its dot, not through it", () => {
    const dot = ink("gone").find((c) => c.op === "circle") as Extract<(typeof cmds)[number], { op: "circle" }>;
    expect(dot).toMatchObject({ cx: 230, r: 4 });
    expect(poly("gone").tx).toBe(226);
    expect(line("gone")).toMatch(/^M 140 \d+ H 219$/);
  });
});
