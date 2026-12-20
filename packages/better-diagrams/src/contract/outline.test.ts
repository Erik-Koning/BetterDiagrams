/**
 * outline.test.ts — an indented list as people paste it, read as items under
 * items, and built as boxes the hierarchy reads in the outline's order.
 */
import { describe, expect, it } from "vitest";
import { addOutline, parseOutline, type OutlineItem } from "./outline";
import { hierarchyView, type HierarchyView } from "./hierarchy";
import { validateTemplate, type DiagramNode, type DiagramTemplate } from "./schema";

/** An outline as nested arrays: a label, or a label and what is under it. */
type Shape = string | [string, Shape[]];
const shape = (items: OutlineItem[]): Shape[] => items.map((i) => (i.children.length ? [i.label, shape(i.children)] : i.label));

describe("parseOutline", () => {
  it("reads Markdown bullets of every kind, nested by indent", () => {
    expect(shape(parseOutline("- Web\n  - Auth\n  * Search\n    + Index\n- Ops"))).toEqual([["Web", ["Auth", ["Search", ["Index"]]]], "Ops"]);
  });

  it("reads numbered items and checkboxes as items", () => {
    expect(shape(parseOutline("1. Plan\n   1) Scope\n   2) Budget\n2. Build\n   - [ ] Code\n   - [x] Test\n   * [X] Ship"))).toEqual([
      ["Plan", ["Scope", "Budget"]],
      ["Build", ["Code", "Test", "Ship"]],
    ]);
  });

  it("nests headings by level, with the bullets after a heading under it", () => {
    const text = "# Platform\n\n## Services\n- Orders\n  - Orders DB\n- Billing\n## Data\n- Warehouse\n# Clients\nWeb\n";
    expect(shape(parseOutline(text))).toEqual([
      ["Platform", [["Services", [["Orders", ["Orders DB"]], "Billing"]], ["Data", ["Warehouse"]]]],
      ["Clients", ["Web"]],
    ]);
  });

  it("reads plain indented lines, with tabs or spaces, and indentation that isn't consistent", () => {
    expect(shape(parseOutline("App\n\tAPI\n\t\tDB\n\tUI"))).toEqual([["App", [["API", ["DB"]], "UI"]]]);
    // Two spaces, then four, then an indent between the open ones: under the shallower.
    expect(shape(parseOutline("A\n  B\n      C\n    D\n E\nF"))).toEqual([["A", [["B", ["C", "D"]], "E"]], "F"]);
    // A tab and spaces mixed: a tab is as deep as four spaces.
    expect(shape(parseOutline("- A\n\t- B\n    - C\n  \t- D"))).toEqual([["A", ["B", "C", "D"]]]);
    // A list indented as a whole is a list.
    expect(shape(parseOutline("    - A\n      - B\n    - C"))).toEqual([["A", ["B"]], "C"]);
  });

  it("skips blank lines, trailing spaces, rules and code fences, and takes the emphasis off the words", () => {
    const text = "```\n- **Orders** service   \n\n  - *Orders* `db`\n---\n  - __Cache__ and _queue_\n- snake_case_name ~~old~~ [docs](https://x.y)\n```\n";
    expect(shape(parseOutline(text))).toEqual([["Orders service", ["Orders db", "Cache and queue"]], "snake_case_name old docs"]);
  });

  it("is one item for one line, and nothing for nothing", () => {
    expect(parseOutline("Payments")).toEqual([{ label: "Payments", children: [] }]);
    expect(parseOutline("  - Payments  ")).toEqual([{ label: "Payments", children: [] }]);
    expect(parseOutline("")).toEqual([]);
    expect(parseOutline("\n  \n- \n#\n")).toEqual([]);
  });

  it("reads Windows line ends", () => {
    expect(shape(parseOutline("- A\r\n  - B\r\n- C"))).toEqual([["A", ["B"]], "C"]);
  });
});

type Extra = Record<string, unknown>;
const node = (id: string, x: number, y: number, extra: Extra = {}) => ({ id, label: id, kind: "service", x, y, w: 170, h: 76, ...extra });
const edge = (source: string, target: string, extra: Extra = {}) => ({ id: `${source}>${target}`, source, target, ...extra });
const doc = (nodes: unknown[], edges: unknown[] = [], extra: Extra = {}): DiagramTemplate => validateTemplate({ version: 1, nodes, edges, ...extra });
const byId = (t: DiagramTemplate, id: string): DiagramNode => {
  const n = t.nodes.find((m) => m.id === id);
  if (!n) throw new Error(`no node "${id}"`);
  return n;
};
const abs = (t: DiagramTemplate, id: string) => {
  let n = byId(t, id);
  let x = n.x;
  let y = n.y;
  while (n.parentId) {
    n = byId(t, n.parentId);
    x += n.x;
    y += n.y;
  }
  return { x, y, w: byId(t, id).w, h: byId(t, id).h };
};
const apart = (p: { x: number; y: number; w: number; h: number }, q: typeof p) =>
  p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y;
/** No two boxes on one level overlap. */
const noOverlaps = (t: DiagramTemplate) => {
  for (const a of t.nodes) {
    for (const b of t.nodes) {
      if (a.id < b.id && (a.parentId ?? null) === (b.parentId ?? null)) expect(apart(abs(t, a.id), abs(t, b.id)), `${a.id} and ${b.id} overlap`).toBe(true);
    }
  }
};
const cell = (view: HierarchyView, id: string) => view.cells.find((c) => c.id === id)!;
/** What hangs straight under `id` in the hierarchy, left to right: the cells of the next row within its span. */
const under = (view: HierarchyView, id: string, t: DiagramTemplate) => {
  const p = cell(view, id);
  const kids = t.edges.filter((e) => e.source === id).map((e) => e.target);
  return view.cells
    .filter((c) => kids.includes(c.id) && c.x >= p.x - 0.5 && c.x + c.w <= p.x + p.w + 0.5)
    .sort((a, b) => a.x - b.x)
    .map((c) => c.id);
};

/** An API over three services, Orders with a database under it; laid out left to right. */
const API = doc(
  [node("api", 0, 120), node("orders", 300, 0), node("ship", 300, 120), node("bill", 300, 240), node("db", 600, 0, { kind: "database" })],
  [edge("api", "orders"), edge("api", "ship"), edge("api", "bill"), edge("orders", "db")],
);
const SEARCH = parseOutline("- Search\n  - Index\n  - Query\n- Notify\n  - Email\n  - SMS\n  - Push");

describe("addOutline", () => {
  it("builds a box for each item and a line to each item under it, hung under the box given", () => {
    const result = addOutline(API, SEARCH, { under: "api" })!;
    const t = result.template;
    expect(result.nodeIds).toEqual(["search", "index", "query", "notify", "email", "sms", "push"]);
    const lines = result.edgeIds.map((id) => t.edges.find((e) => e.id === id)!).map((e) => `${e.source}>${e.target}`);
    expect(lines).toEqual(["api>search", "search>index", "search>query", "api>notify", "notify>email", "notify>sms", "notify>push"]);
    expect(byId(t, "search")).toMatchObject({ label: "Search", kind: "service", parentId: null, w: 170, h: 76 });
    noOverlaps(t);
    // After the API's own children, in the outline's order; each item's children in its order.
    const view = hierarchyView(t);
    expect(under(view, "api", t)).toEqual(["orders", "ship", "bill", "search", "notify"]);
    expect(under(view, "search", t)).toEqual(["index", "query"]);
    expect(under(view, "notify", t)).toEqual(["email", "sms", "push"]);
    // Nothing that was there moved: there was room after Billing.
    expect(result.moved).toEqual([]);
    for (const n of API.nodes) expect(byId(t, n.id)).toEqual(n);
  });

  it("lays the outline out as a tree out along the flow, siblings across it", () => {
    const t = addOutline(API, SEARCH, { under: "api" })!.template;
    // Left to right: the top items in the column Billing is in, after it; theirs a column on.
    expect(byId(t, "search").x).toBe(300);
    expect(byId(t, "notify").x).toBe(300);
    expect(byId(t, "search").y).toBeGreaterThan(240 + 76);
    for (const id of ["index", "query", "email", "sms", "push"]) expect(byId(t, id).x).toBe(300 + 170 + 96);
    expect(byId(t, "index").y).toBeLessThan(byId(t, "query").y);
    expect(byId(t, "email").y).toBeLessThan(byId(t, "sms").y);
    expect(byId(t, "sms").y).toBeLessThan(byId(t, "push").y);
  });

  it("goes out from a box with nothing under it yet, making room either side", () => {
    const result = addOutline(API, SEARCH, { under: "ship" })!;
    const t = result.template;
    noOverlaps(t);
    expect(byId(t, "search").x).toBe(300 + 170 + 96);
    const view = hierarchyView(t);
    expect(under(view, "ship", t)).toEqual(["search", "notify"]);
    expect(under(view, "search", t)).toEqual(["index", "query"]);
    expect(under(view, "notify", t)).toEqual(["email", "sms", "push"]);
    expect(under(view, "api", t)).toEqual(["orders", "ship", "bill"]);
  });

  it("follows a top-down flow: the tree grows down, siblings side by side", () => {
    const down = doc([node("a", 0, 0), node("b", 0, 200), node("c", 240, 200)], [edge("a", "b"), edge("a", "c")], { settings: { layout: { direction: "down" } } });
    const t = addOutline(down, SEARCH, { under: "a" })!.template;
    noOverlaps(t);
    expect(byId(t, "search").y).toBe(200);
    expect(byId(t, "index").y).toBeGreaterThan(200 + 76);
    const view = hierarchyView(t);
    expect(under(view, "a", t)).toEqual(["b", "c", "search", "notify"]);
    expect(under(view, "notify", t)).toEqual(["email", "sms", "push"]);
  });

  it("makes new top boxes after what the canvas holds, without a box to hang under", () => {
    const result = addOutline(API, SEARCH)!;
    const t = result.template;
    noOverlaps(t);
    expect(t.edges.filter((e) => e.target === "search" || e.target === "notify")).toEqual([]);
    for (const n of API.nodes) expect(byId(t, n.id)).toEqual(n);
    // Below everything, from the left edge of it.
    expect(byId(t, "search").x).toBe(0);
    expect(abs(t, "search").y).toBeGreaterThan(240 + 76);
    const view = hierarchyView(t);
    expect(under(view, "search", t)).toEqual(["index", "query"]);
    expect(under(view, "notify", t)).toEqual(["email", "sms", "push"]);
    expect(cell(view, "search").x).toBeLessThan(cell(view, "notify").x);
  });

  it("builds inside a frame, which grows to hold it, and what is past the frame moves along", () => {
    const framed = doc([node("g", 0, 0, { kind: "group", w: 300, h: 200 }), node("x", 24, 48, { parentId: "g" }), node("y", 400, 0)]);
    const result = addOutline(framed, SEARCH, { frame: "g" })!;
    const t = result.template;
    for (const id of result.nodeIds) expect(byId(t, id).parentId).toBe("g");
    const g = abs(t, "g");
    for (const id of result.nodeIds) {
      const b = abs(t, id);
      expect(b.x >= g.x && b.y >= g.y && b.x + b.w <= g.x + g.w && b.y + b.h <= g.y + g.h, `${id} inside the group`).toBe(true);
    }
    expect(result.moved).toEqual(expect.arrayContaining(["g", "y"]));
    noOverlaps(t);
    const view = hierarchyView(t);
    expect(under(view, "notify", t)).toEqual(["email", "sms", "push"]);
  });

  it("starts an empty frame or card inside it, clear of its name", () => {
    const empty = doc([node("g", 0, 0, { kind: "group", w: 320, h: 240 }), node("other", 400, 0)]);
    const t = addOutline(empty, parseOutline("Solo"), { frame: "g" })!.template;
    expect(byId(t, "solo")).toMatchObject({ parentId: "g", x: 24, y: 48 });
    const card = doc([node("card", 0, 0)]);
    const inCard = addOutline(card, parseOutline("- A\n  - B"), { frame: "card" })!.template;
    expect(byId(inCard, "a")).toMatchObject({ parentId: "card", x: 40, y: 64 });
    expect(byId(inCard, "card")).toEqual(byId(card, "card"));
  });

  it("makes ids from the labels, unique in the document, and takes the document's usual box kind unless told", () => {
    const tables = doc([node("users", 0, 0, { kind: "database" }), node("orders", 0, 200, { kind: "database" }), node("app", 300, 0)]);
    const result = addOutline(tables, parseOutline("- Users\n- Users"))!;
    expect(result.nodeIds).toEqual(["users-2", "users-3"]);
    expect(byId(result.template, "users-2").kind).toBe("database");
    expect(byId(addOutline(tables, parseOutline("Cache"), { kind: "queue" })!.template, "cache").kind).toBe("queue");
    // People, notes and frames aren't what a box is usually.
    const peopled = doc([node("u1", 0, 0, { kind: "actor" }), node("u2", 0, 100, { kind: "actor" }), node("svc", 300, 0)]);
    expect(byId(addOutline(peopled, parseOutline("New"))!.template, "new").kind).toBe("service");
  });

  it("leaves the document it was given as it was, and is null for nothing or a box that isn't there", () => {
    const before = JSON.stringify(API);
    addOutline(API, SEARCH, { under: "ship" });
    addOutline(API, SEARCH);
    expect(JSON.stringify(API)).toBe(before);
    expect(addOutline(API, [])).toBeNull();
    expect(addOutline(API, SEARCH, { under: "nope" })).toBeNull();
    expect(addOutline(API, SEARCH, { frame: "nope" })).toBeNull();
  });
});
