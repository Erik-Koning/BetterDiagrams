/**
 * Boxes that show their whole name (`settings.nodeLabels`): what grows, by
 * how much, how the layout opens out round it, and what is left alone.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateTemplate, type DiagramTemplate } from "./schema";
import { approxTextWidth, titleWidthBound } from "./text";
import { FIT_WIDEST, titleFitWidth } from "./fit-labels";

const card = (id: string, label: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, label, kind: "service", icon: "box", description: "", parentId: null, x, y, w: 170, h: 76, ...extra,
});
const doc = (nodes: unknown[], more: Record<string, unknown> = {}): DiagramTemplate =>
  validateTemplate({ version: 1, nodes, edges: [], ...more });
const at = (d: DiagramTemplate, id: string) => d.nodes.find((n) => n.id === id)!;
/** The title row a box leaves, in each mode — the canvas's own arithmetic (padding, icon chip, corner check). */
const titleRoom = (w: number, opts: { icon?: boolean; task?: boolean } = {}) => ({
  technical: w - 24 - (opts.icon ? 38 : 0) - (opts.task ? 14 : 0),
  marketing: w - 28 - (opts.icon ? 48 : 0) - (opts.task ? 14 : 0),
});

describe("titleWidthBound", () => {
  it("never comes in under the mean the exporters ellipsise by", () => {
    for (const text of ["illiterate filling", "Payments API", "iiii", "a"]) {
      for (const size of [13, 16]) expect(titleWidthBound(text, size)).toBeGreaterThanOrEqual(approxTextWidth(text, size, "sans"));
    }
  });

  it("measures capitals and wide letters as wide as they draw", () => {
    // "WAF" draws ~1.4× the mean; "MMMM" ~1.7×.
    expect(titleWidthBound("WAF", 13)).toBeGreaterThan(approxTextWidth("WAF", 13, "sans") * 1.35);
    expect(titleWidthBound("MMMMMMMMMM", 16)).toBeGreaterThan(approxTextWidth("MMMMMMMMMM", 16, "sans") * 1.6);
    // Full-width and emoji are wider than any Latin letter.
    expect(titleWidthBound("日本", 13)).toBeGreaterThan(titleWidthBound("WW", 13) * 0.95);
  });
});

describe("boxes grow to show their whole name", () => {
  it("widens a card until the name fits in both modes, and leaves one that fits alone", () => {
    const d = doc([card("long", "Payment reconciliation", 0, 0), card("short", "API", 0, 200)]);
    const long = at(d, "long");
    expect(long.w).toBeGreaterThan(170);
    const room = titleRoom(long.w, { icon: true });
    expect(room.technical).toBeGreaterThanOrEqual(titleWidthBound("Payment reconciliation", 13));
    expect(room.marketing).toBeGreaterThanOrEqual(titleWidthBound("Payment reconciliation", 16));
    // Only just: two pixels less would not have fitted.
    expect(titleRoom(long.w - 2, { icon: true }).marketing).toBeLessThan(titleWidthBound("Payment reconciliation", 16));
    expect(at(d, "short")).toMatchObject({ x: 0, y: 200, w: 170, h: 76 });
    expect(long.h).toBe(76);
    expect(long.wrap).toBeUndefined();
  });

  it("leaves a task room for its corner check, and an author's font size is the size", () => {
    const d = doc([
      card("svc", "Integration tests", 0, 0),
      card("task", "Integration tests", 0, 200, { kind: "task" }),
      card("big", "Integration tests", 0, 400, { fontSize: 20 }),
    ]);
    expect(at(d, "task").w - at(d, "svc").w).toBeGreaterThanOrEqual(12);
    expect(titleRoom(at(d, "big").w, { icon: true }).technical).toBeGreaterThanOrEqual(titleWidthBound("Integration tests", 20));
  });

  it("widens a diamond, keeping its height, while it stays a diamond", () => {
    const d = doc([card("ship", "Ship", 0, 0, { kind: "milestone", icon: "none", w: 80, h: 80 })]);
    const ship = at(d, "ship");
    expect(ship.w).toBeGreaterThan(80);
    expect(ship.w).toBeLessThanOrEqual(80 * 1.6);
    expect(ship.h).toBe(80);
    // The corners eat 18% each side: the name sits in what is left.
    expect(ship.w - 28 - 0.36 * ship.w).toBeGreaterThanOrEqual(titleWidthBound("Ship", 16));
  });

  it("wraps a name too long for the widest box, growing down (a diamond in proportion)", () => {
    const name = "Reconcile every payment against the ledger nightly";
    const d = doc([
      card("c", name, 0, 0),
      card("m", "Release 3.2 to every customer", 0, 300, { kind: "milestone", icon: "none", w: 84, h: 84 }),
    ]);
    expect(at(d, "c")).toMatchObject({ w: FIT_WIDEST, wrap: true });
    expect(at(d, "c").h).toBeGreaterThan(76);
    const m = at(d, "m");
    expect(m.wrap).toBe(true);
    expect(m.w).toBeGreaterThan(84);
    expect(m.w / m.h).toBeCloseTo(1, 1);
  });

  it("gives a name its author wrapped a column wide enough for each word as drawn", () => {
    const wrapped = card("m", "Release 3.2", 100, 100, { kind: "milestone", icon: "none", wrap: true, w: 84, h: 84 });
    // Validation's own wrap counts mean characters: "Release" draws wider than that.
    const mean = at(doc([wrapped], { settings: { nodeLabels: "truncate" } }), "m");
    const drawn = at(doc([wrapped]), "m");
    expect(drawn.w).toBeGreaterThan(mean.w);
    expect(drawn.wrap).toBe(true);
    expect(drawn.w / drawn.h).toBeCloseTo(1, 1);
  });

  it("keeps a locked box's size, and every box under nodeLabels: truncate", () => {
    const nodes = [card("l", "Payment reconciliation", 0, 0, { locked: true }), card("u", "Payment reconciliation", 0, 200)];
    expect(at(doc(nodes), "l").w).toBe(170);
    expect(at(doc(nodes), "u").w).toBeGreaterThan(170);
    const kept = doc(nodes, { settings: { nodeLabels: "truncate" } });
    expect(kept.nodes.map((n) => n.w)).toEqual([170, 170]);
    expect(kept.settings).toEqual({ nodeLabels: "truncate" });
    // "fit" is the default, and isn't stored.
    expect("settings" in doc(nodes, { settings: { nodeLabels: "fit" } })).toBe(false);
  });

  it("leaves a roadmap's bars alone: their widths are dates", () => {
    const d = doc([card("t", "Payment reconciliation", 0, 0, { kind: "task", date: "2026-06-01" })], { settings: { arrange: "roadmap" } });
    expect(at(d, "t").w).toBe(170);
  });

  it("leaves frames, notes and glyphs to size themselves", () => {
    const d = doc([
      card("g", "A group with a very long name indeed", 0, 0, { kind: "group", w: 200, h: 120 }),
      card("note", "A note with a very long text in it", 0, 300, { kind: "text", w: 120, h: 40 }),
    ]);
    expect(at(d, "g").w).toBe(200);
    expect(at(d, "note").w).toBe(120);
  });

  it("widens a table to its name, and never wraps it over its rows", () => {
    const table = (label: string, more = {}) => at(doc([card("t", label, 0, 0, { kind: "table", icon: "none", fields: [{ id: "id", name: "id" }], ...more })]), "t");
    const grown = table("a_table_with_a_long_name");
    expect(grown.w).toBeGreaterThan(170);
    expect(titleRoom(grown.w).marketing).toBeGreaterThanOrEqual(titleWidthBound("a_table_with_a_long_name", 16));
    expect(grown.h).toBe(table("t").h);
    const long = table("a_table_whose_name_goes_on_for_longer_than_any_box_ought_to_be");
    expect(long).toMatchObject({ w: FIT_WIDEST, h: grown.h });
    expect(long.wrap).toBeUndefined();
    // One that fits keeps the size it was given, and so does one asked to wrap.
    expect(table("orders").w).toBe(170);
  });
});

describe("the layout opens out round what grew", () => {
  it("moves what is right of a grown box right by its growth, keeping every gap and column", () => {
    const d = doc([
      card("a", "A", 0, 0),
      card("b", "Payment reconciliation", 250, 0),
      card("c", "C", 500, 0),
      // Another row: right of b's column, so it moves too, and stays in c's column.
      card("d", "D", 500, 200),
      // Under b: nothing grew into it.
      card("e", "E", 250, 200),
    ]);
    const grew = at(d, "b").w - 170;
    expect(grew).toBeGreaterThan(0);
    expect(at(d, "a").x).toBe(0);
    expect(at(d, "c").x).toBe(500 + grew);
    expect(at(d, "c").x - (at(d, "b").x + at(d, "b").w)).toBe(80);
    expect(at(d, "d").x).toBe(at(d, "c").x);
    expect(at(d, "e")).toMatchObject({ x: 250, y: 200 });
  });

  it("counts growth in one column once, and growth in two columns twice", () => {
    const d = doc([
      card("a1", "Payment reconciliation", 0, 0),
      card("a2", "Payment reconciliation service", 0, 200),
      card("b", "Order reconciliation", 250, 0),
      card("z", "Z", 500, 0),
    ]);
    const colA = Math.max(at(d, "a1").w, at(d, "a2").w) - 170;
    const b = at(d, "b");
    expect(b.x).toBe(250 + colA);
    expect(at(d, "z").x).toBe(500 + colA + (b.w - 170));
  });

  it("grows a frame round its grown children, keeping its padding, and moves its siblings along", () => {
    const d = doc([
      card("g", "Build", 0, 0, { kind: "group", w: 226, h: 160 }),
      card("in", "Schema and migrations", 28, 52, { parentId: "g" }),
      card("out", "Out", 400, 0),
    ]);
    const inner = at(d, "in");
    const g = at(d, "g");
    expect(inner).toMatchObject({ x: 28, y: 52 });
    // The 28px it kept on the right, kept to the pixel.
    expect(g.w - (inner.x + inner.w)).toBe(28);
    expect(at(d, "out").x).toBe(400 + (g.w - 226));
  });

  it("lets a child grow into a frame's empty room before the frame grows", () => {
    const d = doc([
      card("g", "Build", 0, 0, { kind: "group", w: 400, h: 160 }),
      card("in", "Schema and migrations", 28, 52, { parentId: "g" }),
      card("out", "Out", 500, 0),
    ]);
    // 202px of room: the child takes what it needs, down to the usual 24.
    const inner = at(d, "in");
    expect(at(d, "g").w).toBe(Math.max(400, inner.x + inner.w + 24));
    expect(at(d, "out").x).toBe(500 + (at(d, "g").w - 400));
  });

  it("keeps a folded group's chip where it was: its children grow on their own canvas", () => {
    const d = doc([
      card("g", "Build", 0, 0, { kind: "group", w: 260, h: 160, collapsed: true }),
      card("in", "Schema and migrations", 28, 52, { parentId: "g" }),
      card("out", "Out", 400, 0),
    ]);
    expect(at(d, "in").w).toBeGreaterThan(170);
    expect(at(d, "g").w).toBe(260);
    expect(at(d, "out").x).toBe(400);
  });

  it("stretches a zone over what grew in it, and moves waypoints with the boxes", () => {
    const d = validateTemplate({
      version: 1,
      zones: [{ id: "z", label: "Region", shape: "rect", x: 0, y: 0, w: 500, h: 200, providers: [] }],
      nodes: [card("a", "Payment reconciliation", 20, 40, { zoneId: "z" }), card("b", "B", 700, 40)],
      edges: [{ id: "e", source: "a", target: "b", points: [[600, 80]] }],
    });
    const grew = at(d, "a").w - 170;
    expect(d.zones![0]).toMatchObject({ x: 0, w: 500 + grew });
    expect(at(d, "b").x).toBe(700 + grew);
    expect(d.edges[0]!.points).toEqual([[600 + grew, 80]]);
  });

  it("grows a provider's alternates together, so switching never changes the size", () => {
    const alt = (id: string, label: string, provider: string) =>
      card(id, label, 100, 100, { providers: [provider], w: 180 });
    const d = doc([alt("az", "Azure SQL", "azure"), alt("aws", "Amazon RDS Postgres", "aws"), alt("gcp", "Cloud SQL", "gcp")]);
    const sizes = new Set(d.nodes.map((n) => `${n.x},${n.y},${n.w},${n.h}`));
    expect(sizes.size).toBe(1);
    expect(at(d, "aws").w).toBeGreaterThan(180);
  });

  it("grows a diamond about its middle: what is either side moves out of its way", () => {
    const d = doc([
      card("left", "L", 40, 32),
      card("ship", "Ship", 300, 30, { kind: "milestone", icon: "none", w: 80, h: 80 }),
      card("right", "R", 480, 32),
    ]);
    const ship = at(d, "ship");
    const half = (ship.w - 80) / 2;
    expect(ship.x + ship.w / 2).toBe(340);
    expect(at(d, "left")).toMatchObject({ x: 40 - half, y: 32 });
    expect(at(d, "right")).toMatchObject({ x: 480 + half, y: 32 });
  });
});

describe("growth validation already makes room for", () => {
  it("moves down what is under a table grown for its rows, and a name its author wrapped", () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, name: `column_${i}` }));
    const d = doc([
      card("t", "orders", 0, 0, { kind: "table", icon: "none", w: 220, h: 80, fields: rows }),
      card("under", "Under", 0, 140),
      card("w", "A long name its author asked to wrap over several lines", 400, 0, { wrap: true, w: 160 }),
      card("below", "Below", 400, 120),
    ]);
    const t = at(d, "t");
    const w = at(d, "w");
    expect(t.h).toBeGreaterThan(80);
    expect(w.h).toBeGreaterThan(76);
    // Rows stay rows: whatever lies wholly below both moves down by the most either grew.
    const most = Math.max(t.h - 80, w.h - 76);
    expect(at(d, "under").y).toBe(140 + most);
    expect(at(d, "below").y).toBe(120 + most);
  });

  it("but not under nodeLabels: truncate, where a box's growth was never the layout's to answer", () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, name: `column_${i}` }));
    const d = doc([card("t", "orders", 0, 0, { kind: "table", icon: "none", w: 220, h: 80, fields: rows }), card("under", "Under", 0, 140)], {
      settings: { nodeLabels: "truncate" },
    });
    expect(at(d, "under").y).toBe(140);
  });
});

describe("titleFitWidth: the narrowest a box shows its name on one line", () => {
  it("is the width the fit grows to, from below", () => {
    const d = doc([card("a", "Payment reconciliation", 0, 0)]);
    expect(titleFitWidth({ ...at(d, "a") }, "card", false)).toBe(at(d, "a").w);
  });

  it("is null for a name no box should go wide enough for on one line", () => {
    expect(titleFitWidth({ label: "x ".repeat(80), kind: "service", icon: "box", h: 76 }, "card", false)).toBeNull();
  });
});

describe("validation stays settled", () => {
  const read = (file: string) => JSON.parse(readFileSync(new URL(`../../../../templates/examples/${file}`, import.meta.url), "utf8"));
  // Every shipped diagram (a sequence file has participants, not nodes).
  // Every shipped diagram at any depth — the use-case folders included.
  const examples = (readdirSync(new URL("../../../../templates/examples/", import.meta.url), { recursive: true }) as string[]).filter(
    (f) => f.endsWith(".json") && Array.isArray(read(f).nodes),
  );

  it.each(examples)("%s: validating twice changes nothing", (file) => {
    const raw = read(file);
    const once = validateTemplate(raw);
    expect(validateTemplate(once)).toEqual(once);
    expect(JSON.stringify(validateTemplate(once))).toBe(JSON.stringify(once));
  });

  it("keeps everything else in the document through the pass", () => {
    const raw = {
      version: 1,
      meta: { title: "Kept" },
      nodes: [card("a", "Payment reconciliation", 0, 0), card("b", "B", 300, 0)],
      edges: [{ id: "e", source: "a", target: "b" }],
      paths: [{ id: "p", title: "P", steps: ["a", "e", "b"] }],
      settings: { groupContents: "show" },
    };
    const d = validateTemplate(raw);
    expect(at(d, "a").w).toBeGreaterThan(170);
    expect(d.meta).toEqual({ title: "Kept" });
    expect(d.paths).toHaveLength(1);
    expect(d.settings).toEqual({ groupContents: "show" });
  });

  it("doesn't move a box being dragged: nothing changes size, so nothing makes room", () => {
    const d = doc([card("a", "Payment reconciliation", 0, 0), card("b", "B", 300, 0)]);
    // Dragged on top of its neighbour: an overlap the author made stays theirs.
    const dragged = validateTemplate({ ...d, nodes: d.nodes.map((n) => (n.id === "a" ? { ...n, x: 280 } : n)) });
    expect(at(dragged, "a").x).toBe(280);
    expect(at(dragged, "b").x).toBe(at(d, "b").x);
  });
});

describe("a box without a position", () => {
  const placed = [card("a", "A", 0, 100), card("b", "B", 300, 0)];
  const where = (d: DiagramTemplate) => ["a", "b"].map((id) => [at(d, id).x, at(d, id).y]);
  const { x: _x, y: _y, ...long } = card("new", "A name a good deal longer than the card it was given could ever show", 0, 0);
  const rows = { id: "new", label: "New", kind: "table", fields: Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, name: `col${i}` })) };

  it("grows to show its name or its rows, and moves nothing to do it", () => {
    for (const added of [long, rows]) {
      const d = doc([...placed, added]);
      expect(where(d)).toEqual([[0, 100], [300, 0]]);
      expect(at(d, "new").w * at(d, "new").h).toBeGreaterThan(170 * 76);
      // Read again, now with the position it was stood at, it still moves nothing.
      expect(validateTemplate(d)).toEqual(d);
    }
  });

  it("isn't taken for another drawing of the box that is at the origin", () => {
    const d = doc([card("a", "A", 0, 0), card("b", "B", 300, 0), long]);
    expect([at(d, "a").w, at(d, "b").x]).toEqual([170, 300]);
    expect(at(d, "new").w).toBeGreaterThan(170);
  });

  it("doesn't stretch the frame it is in when something else there grows", () => {
    const { x: _fx, y: _fy, ...decision } = { ...card("new", "Is there anything left in stock?", 0, 0), kind: "decision", parentId: "g" };
    const frame = { ...card("g", "Group", 600, 0), kind: "group", w: 400, h: 300 };
    const grower = { ...card("in", "A name a good deal longer than the card it was given could ever show", 200, 200), kind: "decision", parentId: "g" };
    const box = (d: DiagramTemplate, id: string) => [at(d, id).x, at(d, id).y, at(d, id).w, at(d, id).h];
    const without = doc([frame, grower]);
    const d = doc([frame, grower, decision]);
    expect(box(d, "g")).toEqual(box(without, "g"));
    expect(box(d, "in")).toEqual(box(without, "in"));
  });

  it("is made room for once it has a position", () => {
    const d = doc([...placed, { ...long, x: 0, y: 0 }]);
    expect(where(d)).not.toEqual([[0, 100], [300, 0]]);
  });
});
