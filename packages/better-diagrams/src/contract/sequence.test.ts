/**
 * Tests for the sequence-diagram contract: repair rules, the id-anchored
 * span model, adapter totality, and the order-from-geometry pipeline.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  EMPTY_SEQUENCE,
  EXAMPLE_SEQUENCE,
  buildSequencePrompt,
  fromSequenceFlow,
  migrateSequence,
  parseLlmSequence,
  parseLlmSequenceReport,
  sequenceFromTemplate,
  toSequenceFlow,
  validateSequence,
  validateSequenceReport,
  type SequenceTemplate,
} from "./sequence";
import { validateTemplate } from "./schema";
import {
  FIRST_MSG_Y,
  ROW_HEIGHT,
  messageRowAt,
  orderByCoordinate,
  rowY,
  slotX,
} from "./sequence-layout";

const base = (over: Partial<SequenceTemplate> = {}): SequenceTemplate =>
  validateSequence({
    version: 1,
    participants: [
      { id: "a", label: "A", kind: "service" },
      { id: "b", label: "B", kind: "service" },
    ],
    messages: [
      { id: "m1", from: "a", to: "b", label: "one", style: "sync" },
      { id: "m2", from: "b", to: "a", label: "two", style: "reply" },
      { id: "m3", from: "a", to: "b", label: "three", style: "async" },
    ],
    ...over,
  });

describe("validateSequence — repair", () => {
  it("coerces unknown kinds and styles", () => {
    const t = validateSequence({
      participants: [{ id: "a", kind: "spaceship" }],
      messages: [{ id: "m", from: "a", to: "a", style: "smoke-signal" }],
    });
    expect(t.participants[0].kind).toBe("service");
    expect(t.messages[0].style).toBe("sync");
  });

  it("suffixes duplicate ids and invents missing ones", () => {
    const t = validateSequence({
      participants: [{ id: "a" }, { id: "a" }, {}],
      messages: [],
    });
    expect(t.participants.map((p) => p.id)).toEqual(["a", "a_2", "p3"]);
  });

  it("round-trips a validated document byte-identically", () => {
    const t = validateSequence(EXAMPLE_SEQUENCE);
    expect(JSON.stringify(validateSequence(JSON.parse(JSON.stringify(t))))).toBe(
      JSON.stringify(t),
    );
  });

  /**
   * The example is kept twice: built in, and as a file the app lists under
   * Templates. The built-in one had its note moved from the API to the DB, off
   * the arrow it was printed across, and the file never followed.
   */
  it("ships the built-in example as templates/examples/order-flow.json, the same document", () => {
    const shipped = JSON.parse(
      readFileSync(join(__dirname, "../../../../templates/examples/order-flow.json"), "utf8"),
    );
    expect(validateSequence(shipped)).toEqual(validateSequence(EXAMPLE_SEQUENCE));
  });

  it("keeps self-messages and lost/found endpoints, drops both-null", () => {
    const t = validateSequence({
      participants: [{ id: "a" }],
      messages: [
        { id: "self", from: "a", to: "a", label: "tick" },
        { id: "lost", from: "a", to: null, label: "fire-and-forget" },
        { id: "found", from: null, to: "a", label: "webhook" },
        { id: "void", from: null, to: null, label: "meaningless" },
      ],
    });
    expect(t.messages.map((m) => m.id)).toEqual(["self", "lost", "found"]);
  });

  it("drops a message with a dangling endpoint, cascading to its activation", () => {
    const t = validateSequence({
      participants: [{ id: "a" }],
      messages: [{ id: "m", from: "a", to: "ghost" }],
      activations: [{ id: "act", participant: "a", from: "m" }],
    });
    expect(t.messages).toHaveLength(0);
    expect(t.activations).toBeUndefined();
  });

  it("strips the default status and keeps team/status like the architecture schema", () => {
    const t = validateSequence({
      participants: [
        { id: "a", team: " Core ", status: "deprecated" },
        { id: "b", status: "active" },
      ],
      messages: [],
    });
    expect(t.participants[0].team).toBe("Core");
    expect(t.participants[0].status).toBe("deprecated");
    expect("status" in t.participants[1]).toBe(false);
  });
});

describe("activation anchoring", () => {
  it("deleting the closing message degrades the bar to open-ended", () => {
    const t = base({
      activations: [{ id: "act", participant: "a", from: "m1", to: "ghost" }],
    });
    expect(t.activations![0].from).toBe("m1");
    expect("to" in t.activations![0]).toBe(false);
  });

  it("deleting the opening message drops the bar", () => {
    const t = base({ activations: [{ id: "act", participant: "a", from: "ghost", to: "m2" }] });
    expect(t.activations).toBeUndefined();
  });

  it("a closer before the opener is degraded away", () => {
    const t = base({ activations: [{ id: "act", participant: "a", from: "m3", to: "m1" }] });
    expect("to" in t.activations![0]).toBe(false);
  });
});

describe("fragment anchoring", () => {
  it("swaps reversed endpoints and drops out-of-span else markers", () => {
    const t = base({
      fragments: [
        {
          id: "f",
          kind: "alt",
          label: "ok",
          from: "m3",
          to: "m1",
          elses: [
            { label: "in", at: "m2" },
            { label: "out", at: "m1" }, // at === from after swap → not strictly inside
            { label: "gone", at: "ghost" },
          ],
        },
      ],
    });
    const f = t.fragments![0];
    expect([f.from, f.to]).toEqual(["m1", "m3"]);
    expect(f.elses).toEqual([{ label: "in", at: "m2" }]);
  });

  it("keeps at most one branch divider per row", () => {
    const t = base({
      fragments: [
        {
          id: "f",
          kind: "alt",
          label: "a",
          from: "m1",
          to: "m3",
          elses: [
            { label: "first", at: "m2" },
            { label: "duplicate", at: "m2" },
          ],
        },
      ],
    });
    expect(t.fragments![0].elses).toEqual([{ label: "first", at: "m2" }]);
  });

  it("drops the fragment when an endpoint is gone", () => {
    const t = base({ fragments: [{ id: "f", kind: "loop", label: "", from: "m1", to: "ghost" }] });
    expect(t.fragments).toBeUndefined();
  });

  it("a message inserted inside the span joins it (id-anchored range)", () => {
    const t = base({ fragments: [{ id: "f", kind: "loop", label: "", from: "m1", to: "m3" }] });
    const withInsert = validateSequence({
      ...t,
      messages: [
        t.messages[0],
        { id: "new", from: "a", to: "b", label: "inserted", style: "sync" },
        ...t.messages.slice(1),
      ],
    });
    // The span is (from..to) by index, so the inserted message is inside it.
    const idx = new Map(withInsert.messages.map((m, i) => [m.id, i]));
    expect(idx.get("new")!).toBeGreaterThan(idx.get("m1")!);
    expect(idx.get("new")!).toBeLessThan(idx.get("m3")!);
    expect(withInsert.fragments![0]).toMatchObject({ from: "m1", to: "m3" });
  });
});

describe("note anchoring", () => {
  it("defining participant gone drops the note; auxiliary anchors degrade", () => {
    const t = base({
      notes: [
        { id: "n1", text: "keep", side: "left", participant: "a", across: "ghost", at: "ghost" },
        { id: "n2", text: "drop", side: "right", participant: "ghost" },
      ],
    });
    expect(t.notes).toHaveLength(1);
    expect(t.notes![0].id).toBe("n1");
    expect("across" in t.notes![0]).toBe(false);
    expect("at" in t.notes![0]).toBe(false);
  });
});

describe("versioning", () => {
  it("a future version throws; a missing version is v1", () => {
    expect(() => migrateSequence({ version: 9 })).toThrow(/v9/);
    expect(validateSequence({ participants: [], messages: [] }).version).toBe(1);
  });
});

describe("adapters", () => {
  it("toSequenceFlow ∘ fromSequenceFlow is the identity on the full-feature example", () => {
    const t = validateSequence(EXAMPLE_SEQUENCE);
    const { nodes, edges } = toSequenceFlow(t);
    const back = fromSequenceFlow(nodes, edges, { meta: t.meta });
    expect(JSON.stringify(back)).toBe(JSON.stringify(t));
  });

  it("derives participant order from x and message order from y", () => {
    const t = base();
    const { nodes, edges } = toSequenceFlow(t);
    // Drag B left of A and message three above message one.
    const moved = nodes.map((n) =>
      n.id === "b" ? { ...n, position: { ...n.position, x: slotX(0) - 10 } } : n,
    );
    const rows = edges.map((e) =>
      e.id === "m3" ? { ...e, data: { ...e.data, y: FIRST_MSG_Y - 10 } } : e,
    );
    const back = fromSequenceFlow(moved, rows);
    expect(back.participants.map((p) => p.id)).toEqual(["b", "a"]);
    expect(back.messages.map((m) => m.id)).toEqual(["m3", "m1", "m2"]);
  });

  it("materializes lost/found messages with real node endpoints", () => {
    const t = validateSequence({
      participants: [{ id: "a" }],
      messages: [{ id: "lost", from: "a", to: null }],
    });
    const { edges } = toSequenceFlow(t);
    expect(edges[0].source).toBe("a");
    expect(edges[0].target).toBe("a");
    expect(edges[0].data.message.to).toBeNull();
  });
});

describe("sequenceFromTemplate", () => {
  const arch = validateTemplate({
    version: 1,
    meta: { title: "Checkout" },
    nodes: [
      { id: "u", label: "User", kind: "client", icon: "user", description: "", parentId: null, x: 0, y: 0, w: 170, h: 76 },
      { id: "api", label: "API", kind: "service", icon: "box", description: "Node", parentId: null, team: "Core", x: 300, y: 0, w: 170, h: 76 },
      { id: "db", label: "DB", kind: "database", icon: "database", description: "", parentId: null, status: "deprecated", x: 600, y: 0, w: 170, h: 76 },
      { id: "misc", label: "Misc", kind: "service", icon: "box", description: "", parentId: null, x: 900, y: 0, w: 170, h: 76 },
    ],
    edges: [
      // Deliberately out of order: seq decides, not array position.
      { id: "e2", source: "api", target: "db", label: "query", style: "solid", color: "amber", tech: "SQL", seq: 2, direction: "both" },
      { id: "e1", source: "u", target: "api", label: "request", style: "dashed", color: "slate", seq: 1 },
      { id: "e3", source: "api", target: "misc", label: "not in flow", style: "solid", color: "slate" },
    ],
  });

  it("builds the base sequence from the numbered flow, in seq order", () => {
    const seq = sequenceFromTemplate(arch);
    // Participants appear in first-use order; nodes outside the flow stay out.
    expect(seq.participants.map((p) => p.id)).toEqual(["u", "api", "db"]);
    expect(seq.messages.map((m) => m.id)).toEqual(["e1", "e2", "e2__reply"]);
    expect(seq.meta?.title).toBe("Checkout");
    expect(seq.meta?.autonumber).toBe(true);
  });

  it("maps kinds and carries team, status, and tech", () => {
    const seq = sequenceFromTemplate(arch);
    expect(seq.participants.find((p) => p.id === "u")!.kind).toBe("actor");
    expect(seq.participants.find((p) => p.id === "db")!.kind).toBe("database");
    expect(seq.participants.find((p) => p.id === "api")!.team).toBe("Core");
    expect(seq.participants.find((p) => p.id === "db")!.status).toBe("deprecated");
    const query = seq.messages.find((m) => m.id === "e2")!;
    expect(query.style).toBe("sync");
    expect(query.tech).toBe("SQL");
    // dashed → async; direction both → an extra dashed reply.
    expect(seq.messages.find((m) => m.id === "e1")!.style).toBe("async");
    expect(seq.messages.find((m) => m.id === "e2__reply")).toMatchObject({
      from: "db",
      to: "api",
      style: "reply",
    });
  });

  it("falls back to every edge in document order when nothing is numbered", () => {
    const plain = validateTemplate({
      ...arch,
      edges: arch.edges.map(({ seq: _seq, ...e }) => e),
    });
    const seq = sequenceFromTemplate(plain);
    expect(seq.messages.map((m) => m.id)).toEqual(["e2", "e2__reply", "e1", "e3"]);
    expect(seq.participants.map((p) => p.id)).toContain("misc");
  });
});

describe("sequence LLM contract", () => {
  it("buildSequencePrompt advertises the exact vocabulary", () => {
    const prompt = buildSequencePrompt();
    expect(prompt).toContain("actor|service|database|queue|external");
    expect(prompt).toContain("sync|async|reply");
    expect(prompt).toContain("loop|alt|opt|par|break");
    expect(prompt).toContain("left|right|over");
    expect(prompt).toContain("ARRAY ORDER is time");
  });

  it("parseLlmSequence strips fences and validates", () => {
    const t = parseLlmSequence(
      'Sure! Here it is:\n```json\n{"version":1,"participants":[{"id":"a","label":"A"}],"messages":[]}\n```',
    );
    expect(t.participants).toHaveLength(1);
    expect(() => parseLlmSequence("no json here")).toThrow(/No JSON/);
  });
});

describe("sequence layout", () => {
  it("rowY and messageRowAt are exact inverses at row centres", () => {
    const rows = Array.from({ length: 13 }, (_, i) => rowY(i));
    for (const i of [0, 1, 5, 12]) expect(messageRowAt(rowY(i), rows)).toBe(i);
    expect(messageRowAt(rowY(2) + ROW_HEIGHT / 2 - 1, rows)).toBe(2);
  });

  it("orderByCoordinate is stable, hence idempotent", () => {
    const items = [
      { id: "x", c: 5 },
      { id: "y", c: 5 },
      { id: "z", c: 1 },
    ];
    const once = orderByCoordinate(items, (i) => i.c);
    const twice = orderByCoordinate(once, (i) => i.c);
    expect(once.map((i) => i.id)).toEqual(["z", "x", "y"]);
    expect(twice).toEqual(once);
  });
});

describe("validateSequenceReport", () => {
  const base = () =>
    structuredClone({
      version: 1,
      meta: { title: "Order", autonumber: true } as Record<string, unknown>,
      participants: [
        { id: "web", label: "Web", kind: "service" },
        { id: "api", label: "API", kind: "service" },
      ] as Array<Record<string, unknown>>,
      messages: [
        { id: "m1", from: "web", to: "api", label: "POST", style: "sync" },
        { id: "m2", from: "api", to: "web", label: "201", style: "reply" },
      ] as unknown[],
      activations: [{ id: "a1", participant: "api", from: "m1", to: "m2" }] as unknown[],
      fragments: [{ id: "f1", kind: "alt", label: "ok", from: "m1", to: "m2", elses: [{ label: "not", at: "m2" }] }] as unknown[],
      notes: [{ id: "n1", text: "hi", side: "over", participant: "web", across: "api", at: "m1" }] as unknown[],
    }) as unknown as Record<string, unknown[]> & { meta: Record<string, unknown> };

  it("returns exactly what validateSequence does, and nothing to say of a sound document", () => {
    for (const doc of [base(), EXAMPLE_SEQUENCE, EMPTY_SEQUENCE]) {
      const report = validateSequenceReport(doc);
      expect(report.sequence).toEqual(validateSequence(doc));
      expect(report.issues).toEqual([]);
      expect(validateSequenceReport(report.sequence).issues).toEqual([]);
    }
  });

  it("says nothing of a default written out, or a frame's ends in the other order", () => {
    const doc = base();
    Object.assign(doc.participants![0] as object, { status: "active", description: "", team: null });
    doc.meta.autonumber = false;
    Object.assign(doc.fragments![0] as object, { from: "m2", to: "m1" });
    expect(validateSequenceReport(doc).issues).toEqual([]);
  });

  type Doc = ReturnType<typeof base>;
  const set = (list: string, more: object) => (doc: Doc) => void Object.assign(doc[list]![0] as object, more);
  it.each<[string, (doc: Doc) => void, string]>([
    ["a key of its own", (doc) => void (doc.colour = ["red"]), "unknown-key /colour"],
    ["a list that isn't one", (doc) => void (doc.notes = "none" as unknown as unknown[]), "unknown-value /notes"],
    ["a meta that isn't an object", (doc) => void (doc.meta = "Order" as unknown as Doc["meta"]), "unknown-value /meta"],
    ["a tag in no corner", (doc) => void (doc.meta.versionTagPosition = "middle"), "unknown-value /meta/versionTagPosition"],
    ["a tag that isn't text", (doc) => void (doc.meta.versionTag = 3), "unknown-value /meta/versionTag"],
    ["autonumber as a word", (doc) => void (doc.meta.autonumber = "yes"), "unknown-value /meta/autonumber"],
    ["a participant that isn't an object", (doc) => void doc.participants!.push("cache"), "dropped /participants/2"],
    ["a repeated participant", (doc) => void doc.participants!.push({ id: "web", label: "Web again" }), "duplicate-id /participants/2/id"],
    ["a participant's unknown kind", set("participants", { kind: "robot" }), "unknown-value /participants/0/kind"],
    ["a participant's unknown status", set("participants", { status: "asleep" }), "unknown-value /participants/0/status"],
    ["a participant's label that isn't text", set("participants", { label: 7 }), "unknown-value /participants/0/label"],
    ["a participant's bad date", set("participants", { date: "soon" }), "invalid-date /participants/0/date"],
    ["a participant's typo'd key", set("participants", { "a/b~c": 1 }), "unknown-key /participants/0/a~1b~0c"],
    ["a message to no one there", (doc) => void doc.messages!.push({ id: "m3", from: "api", to: "paymnts" }), "missing-reference /messages/2"],
    ["a message between nobody", (doc) => void doc.messages!.push({ id: "m3", from: null, to: null }), "dropped /messages/2"],
    ["a message's unknown style", set("messages", { style: "wavy" }), "unknown-value /messages/0/style"],
    ["a message's tech that isn't text", set("messages", { tech: ["gRPC"] }), "unknown-value /messages/0/tech"],
    ["a bar on nobody", set("activations", { participant: "db" }), "missing-reference /activations/0"],
    ["a bar that ends before it starts", set("activations", { from: "m2", to: "m1" }), "missing-reference /activations/0/to"],
    ["a frame round nothing", set("fragments", { to: "m9" }), "missing-reference /fragments/0"],
    ["a frame's unknown kind", set("fragments", { kind: "maybe" }), "unknown-value /fragments/0/kind"],
    ["a branch outside its frame", set("fragments", { elses: [{ label: "not", at: "m1" }] }), "missing-reference /fragments/0/elses/0"],
    ["a branch that isn't an object", set("fragments", { elses: [{ label: "not", at: "m2" }, "or"] }), "dropped /fragments/0/elses/1"],
    ["branches that aren't a list", set("fragments", { elses: "m2" }), "unknown-value /fragments/0/elses"],
    ["a note by nobody", set("notes", { participant: "db" }), "missing-reference /notes/0"],
    ["a note across to nobody", set("notes", { across: "db" }), "missing-reference /notes/0/across"],
    ["a note across to where it is", set("notes", { across: "web" }), "not-applicable /notes/0/across"],
    ["a note at no message", set("notes", { at: "m9" }), "missing-reference /notes/0/at"],
    ["a note on no side", set("notes", { side: "below" }), "unknown-value /notes/0/side"],
  ])("lists %s", (_what, damage, expected) => {
    const doc = base();
    damage(doc);
    const { sequence, issues } = validateSequenceReport(doc);
    expect(issues.map((i) => `${i.code} ${i.path}`)).toEqual([expected]);
    expect(issues[0]!.message).toMatch(/^["A-Z\d\[{].*\.$/);
    expect(sequence).toEqual(validateSequence(doc));
  });

  it("names what an id that isn't text became, and what was lost for pointing at it", () => {
    const doc = base();
    doc.participants!.push({ id: 5, label: "DB" });
    doc.messages!.push({ id: "m3", from: "api", to: 5 });
    expect(validateSequenceReport(doc).issues.map((i) => i.message)).toEqual([
      'A participant\'s id is text, so 5 became "p3".',
      'Message "m3" goes to 5, which names no participant, so it was left out.',
    ]);
  });

  it("comes with a parsed reply", () => {
    const doc = base();
    doc.messages!.push({ id: "m3", from: "api", to: "paymnts" });
    const report = parseLlmSequenceReport(`Here you go:\n${JSON.stringify(doc)}`);
    expect(report.truncated).toBe(false);
    expect(report.sequence.messages).toHaveLength(2);
    expect(report.issues.map((i) => i.path)).toEqual(["/messages/2"]);
  });
});
