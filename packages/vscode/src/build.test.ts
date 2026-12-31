import { describe, expect, it } from "vitest";
import { hierarchyView } from "@mosphere/better-diagrams";
import { BUILD_OPS, buildDiagram, checkDiagram } from "./agent";

const json = (doc: unknown) => `${JSON.stringify(doc, null, 2)}\n`;
const box = (id: string, label: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({ id, label, kind: "service", x, y, w: 170, h: 76, ...extra });
const line = (source: string, target: string, extra: Record<string, unknown> = {}) => ({ id: `${source}-${target}`, source, target, ...extra });
/** An API over three services, Orders with a database under it; laid out left to right. */
const shop = {
  version: 1,
  nodes: [box("api", "Public API", 0, 120), box("orders", "Orders", 300, 0), box("ship", "Shipping", 300, 120), box("bill", "Billing", 300, 240), box("db", "Orders DB", 600, 0, { kind: "database" })],
  edges: [line("api", "orders", { label: "calls" }), line("api", "ship"), line("api", "bill"), line("orders", "db")],
};
type Doc = { nodes: Array<{ id: string; label: string; kind: string; x: number; y: number; w: number; h: number; parentId?: string | null }>; edges: Array<{ id: string; source: string; target: string; label?: string }> };
const parsed = (text: string | undefined): Doc => JSON.parse(text!);
const ends = (doc: Doc) => doc.edges.map((e) => `${e.source}>${e.target}`).sort();
const at = (doc: Doc, id: string) => doc.nodes.find((n) => n.id === id)!;
const apart = (a: Doc["nodes"][number], b: Doc["nodes"][number]) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
const noOverlaps = (doc: Doc) => {
  for (const a of doc.nodes) for (const b of doc.nodes) if (a.id < b.id && (a.parentId ?? null) === (b.parentId ?? null)) expect(apart(a, b), `${a.id} overlaps ${b.id}`).toBe(true);
};

describe("buildDiagram", () => {
  it("applies each operation by box id, in order, and says what each did", async () => {
    const { text, report, created, moved, refused } = await buildDiagram("shop.json", json(shop), {
      ops: [
        { op: "add_below", id: "ship", label: "Carriers", newId: "carriers" },
        { op: "add_beside", id: "bill", label: "Refunds" },
        { op: "move_under", id: "db", parent: "carriers" },
        { op: "connect", from: "bill", to: "refunds", label: "issues" },
        { op: "reorder", ids: ["bill", "orders", "ship", "refunds"] },
        { op: "add_outline", under: "orders", text: "- Cart\n  - Pricing\n- Checkout" },
        { op: "group", ids: ["cart", "checkout"], label: "Storefront" },
      ],
    });
    expect(refused).toEqual([]);
    const doc = parsed(text);
    expect(created).toEqual(["carriers", "refunds", "cart", "pricing", "checkout", "storefront"]);
    expect(at(doc, "carriers")).toMatchObject({ label: "Carriers", kind: "service" });
    expect(ends(doc)).toEqual(
      expect.arrayContaining(["ship>carriers", "api>refunds", "carriers>db", "bill>refunds", "orders>cart", "cart>pricing", "orders>checkout"]),
    );
    expect(ends(doc)).not.toContain("orders>db");
    // The database's line from Orders said "nothing"; the connect's says what it was given.
    expect(doc.edges.find((e) => e.source === "bill" && e.target === "refunds")!.label).toBe("issues");
    expect(at(doc, "cart").parentId).toBe("storefront");
    expect(moved).toEqual(expect.arrayContaining(["db"]));
    expect(report).toMatch(/^Built in shop\.json:\n1\. add_below ship: added carriers under ship\.\n2\. add_beside bill: added refunds after bill, fed by api/);
    expect(report).toContain("3. move_under db → carriers: hung db under carriers");
    expect(report).toContain("6. add_outline under orders: added 3 boxes under orders (cart, pricing, checkout) and 3 lines");
    expect(report).toContain("New boxes: carriers, refunds, cart, pricing, checkout, storefront.");
    expect(report).toMatch(/Layout score \d+ → \d+\./);
    expect(report).toContain("The person can take it all back with one Undo.");
    noOverlaps(doc);
  });

  it("sets a box into a line, which then runs through it", async () => {
    const { text, report, created, moved, refused } = await buildDiagram("shop.json", json(shop), {
      ops: [
        { op: "insert_on_line", from: "api", to: "orders", label: "Gateway" },
        { op: "insert_on_line", id: "orders-db", label: "Cache", kind: "cache", newId: "hot" },
      ],
    });
    expect(refused).toEqual([]);
    const doc = parsed(text);
    expect(created).toEqual(["gateway", "hot"]);
    expect(ends(doc)).toEqual(["api>bill", "api>gateway", "api>ship", "gateway>orders", "hot>db", "orders>hot"]);
    // The line's words stay with the half that leaves where it left.
    expect(doc.edges.find((e) => e.source === "api" && e.target === "gateway")).toMatchObject({ id: "api-orders", label: "calls" });
    expect([at(doc, "gateway").kind, at(doc, "hot").kind]).toEqual(["service", "cache"]);
    // The line went up and across: the box stands in its corner, level with Orders.
    expect(at(doc, "gateway").y).toBe(at(doc, "orders").y);
    expect(at(doc, "gateway").x + at(doc, "gateway").w).toBeLessThan(at(doc, "orders").x);
    // Orders → its database had no room for a box: the database moved along.
    expect(moved).toEqual(["db"]);
    expect(report).toContain("1. insert_on_line api → orders: set gateway between api and orders");
    expect(report).toContain("2. insert_on_line orders-db: set hot between orders and db");
    noOverlaps(doc);
  });

  it("asks which line, where there is none or more than one", async () => {
    const two = { ...shop, edges: [...shop.edges, { id: "again", source: "api", target: "orders" }, { id: "loop", source: "ship", target: "ship" }] };
    const why = async (op: Record<string, unknown>) => (await buildDiagram("shop.json", json(two), { ops: [{ op: "insert_on_line", label: "X", ...op }] })).refused[0]?.reason;
    expect(await why({ from: "orders", to: "api" })).toBe("no line runs from orders to api");
    expect(await why({ from: "api", to: "orders" })).toBe("2 lines run from api to orders: give one's id, api-orders, again");
    expect(await why({ id: "nope" })).toBe('no line has the id "nope"');
    expect(await why({ id: "loop" })).toBe("line loop runs from a box to itself");
    expect(await why({ id: "again", label: "" })).toBe("give label");
  });

  it("places a moved box and its branch beside its new parent's children, and an outline in the outline's order", async () => {
    const { text } = await buildDiagram("shop.json", json(shop), {
      ops: [
        { op: "move_under", id: "orders", parent: "ship" },
        { op: "add_outline", under: "api", text: "Search\n\tIndex\n\tQuery" },
      ],
    });
    const doc = parsed(text);
    noOverlaps(doc);
    // Out from Shipping along the flow, Orders DB where it was from Orders.
    expect(at(doc, "orders").x).toBeGreaterThan(at(doc, "ship").x + 170);
    expect(at(doc, "db").x - at(doc, "orders").x).toBe(300);
    const view = hierarchyView(doc as never);
    const cell = (id: string) => view.cells.find((c) => c.id === id)!;
    expect(cell("orders").y).toBeGreaterThan(cell("ship").y);
    expect(cell("index").x).toBeLessThan(cell("query").x);
    expect(cell("search").x).toBeGreaterThan(cell("bill").x);
  });

  it("lets a later operation name a box an earlier one made", async () => {
    const { text, refused } = await buildDiagram("shop.json", json(shop), {
      ops: [
        { op: "add_below", id: "bill", label: "Ledger", newId: "ledger" },
        { op: "add_below", id: "ledger", label: "Ledger DB", kind: "database" },
      ],
    });
    expect(refused).toEqual([]);
    const doc = parsed(text);
    expect(at(doc, "ledger-db")).toMatchObject({ kind: "database" });
    expect(ends(doc)).toEqual(expect.arrayContaining(["bill>ledger", "ledger>ledger-db"]));
  });

  it("is all or nothing: one operation that can't be done leaves the file as it was, and says which and why", async () => {
    const result = await buildDiagram("shop.json", json(shop), {
      ops: [
        { op: "add_below", id: "ship", label: "Carriers" },
        { op: "move_under", id: "orders", parent: "db" },
        { op: "connect", from: "api", to: "nope" },
      ],
    });
    expect(result.text).toBeUndefined();
    expect(result.created).toEqual([]);
    expect(result.refused.map((r) => r.index)).toEqual([2, 3]);
    expect(result.report).toMatch(/^Nothing was changed in shop\.json: the operations go in all together or not at all, and 2 of 3 were refused\./);
    expect(result.report).toContain("- 2 (move_under orders → db): db is under orders already, so orders can't hang under it");
    expect(result.report).toContain('- 3 (connect api → nope): no box has the id "nope".');
    expect(result.report).toContain("The others would have gone in: 1. add_below ship.");
  });

  it("checks every operation's input", async () => {
    const reasons = async (op: unknown) => (await buildDiagram("shop.json", json(shop), { ops: [op] })).refused[0]?.reason;
    expect(await reasons({ op: "explode" })).toBe(`op is one of ${BUILD_OPS.join(", ")}, not "explode"`);
    expect(await reasons("add_below")).toBe('each operation is an object with an "op"');
    expect(await reasons({ op: "add_below", id: "ship" })).toBe("give label");
    expect(await reasons({ op: "add_below", label: "X" })).toBe("give id");
    expect(await reasons({ op: "add_beside", id: "ship", label: "X", side: "above" })).toBe('side is before or after, not "above"');
    expect(await reasons({ op: "add_beside", id: "ship", label: "X", newId: "bill" })).toBe('the id "bill" is taken');
    expect(await reasons({ op: "add_below", id: "ship", label: "X", kind: "spaceship" })).toMatch(/^kind "spaceship" isn't one of the diagram's kinds/);
    expect(await reasons({ op: "move_under", id: "orders", parent: "orders" })).toBe("a box can't hang under itself");
    expect(await reasons({ op: "move_under", id: "orders", parent: "api" })).toBe("orders hangs under api already, and under nothing else");
    expect(await reasons({ op: "reorder", ids: ["orders"] })).toBe("give at least 2 box ids as ids");
    expect(await reasons({ op: "reorder", ids: ["orders", "orders"] })).toBe("ids names a box twice");
    expect(await reasons({ op: "connect", from: "api", to: "orders" })).toBe("a line runs from api to orders already");
    expect(await reasons({ op: "group", ids: "ship, nope" })).toBe('no box has the id "nope"');
    expect(await reasons({ op: "add_outline", text: "\n\n" })).toMatch(/^the outline has no items/);
    expect(await reasons({ op: "add_outline", text: "A", under: "api", frame: "ship" })).toMatch(/^give under or frame, not both/);
    expect(await reasons({ op: "label", id: 3 })).toMatch(/^op is one of/);
    expect(await reasons({ op: "add_below", id: 3, label: "X" })).toBe("id is text, not 3");
  });

  it("takes the operations as JSON text too, and says what's wrong with a list that isn't one", async () => {
    const asText = await buildDiagram("shop.json", json(shop), { ops: JSON.stringify([{ op: "add_below", id: "ship", label: "Carriers" }]) });
    expect(asText.created).toEqual(["carriers"]);
    expect((await buildDiagram("shop.json", json(shop), { ops: [] })).report).toMatch(/^Nothing was built in shop\.json: Give the operations as ops, a list/);
    expect((await buildDiagram("shop.json", json(shop), { ops: "[{" })).report).toMatch(/^Nothing was built in shop\.json: ops isn't valid JSON/);
  });

  it("won't build on what isn't an architecture diagram, or a file reading would change", async () => {
    expect((await buildDiagram("seq.json", json({ version: 1, participants: [], messages: [] }), { ops: [{ op: "add_outline", text: "A" }] })).report).toMatch(/is a sequence diagram/);
    expect((await buildDiagram("bad.json", "{", { ops: [{ op: "add_outline", text: "A" }] })).report).toMatch(/^bad\.json isn't valid JSON .* validate_better_diagram with fix: true\.$/);
    const odd = { ...shop, nodes: [{ ...shop.nodes[0], colour: "red" }, ...shop.nodes.slice(1)] };
    const refused = await buildDiagram("odd.json", json(odd), { ops: [{ op: "add_outline", text: "A" }] });
    expect(refused.text).toBeUndefined();
    expect(refused.report).toMatch(/^Nothing was built in odd\.json: the editor would repair or drop 1 thing as it reads it/);
  });

  it("builds an outline at the top of an empty diagram", async () => {
    const { text, created } = await buildDiagram("new.json", json({ version: 1, nodes: [], edges: [] }), {
      ops: [{ op: "add_outline", text: "# Platform\n- Web\n- API\n  - Orders\n  - Billing" }],
    });
    expect(created).toEqual(["platform", "web", "api", "orders", "billing"]);
    const doc = parsed(text);
    noOverlaps(doc);
    expect(ends(doc)).toEqual(["api>billing", "api>orders", "platform>api", "platform>web"]);
  });

  it("draws a box open and closed, and puts boxes in it", async () => {
    const site = {
      version: 1,
      nodes: [box("web", "Web server", 0, 0, { kind: "uml-node" }), box("db", "Database server", 420, 0, { kind: "uml-node" }), box("war", "shop.war", 0, 300, { kind: "uml-artifact" }), box("sql", "orders", 0, 420, { kind: "uml-artifact" })],
      edges: [line("war", "sql")],
    };
    const { text, report, refused, created } = await buildDiagram("site.json", json(site), {
      ops: [
        { op: "open", id: "web" },
        { op: "put_inside", ids: ["war"], frame: "web" },
        { op: "put_inside", ids: ["sql"], frame: "db" },
        { op: "open", id: "db" },
      ],
    });
    expect(refused).toEqual([]);
    expect(created).toEqual([]);
    const doc = parsed(text);
    expect([at(doc, "web").kind, at(doc, "db").kind]).toEqual(["uml-node-frame", "uml-node-frame"]);
    expect([at(doc, "war").parentId, at(doc, "sql").parentId]).toEqual(["web", "db"]);
    noOverlaps(doc);
    expect(report).toContain("1. open web: drew web open, with nothing in it yet");
    expect(report).toContain("2. put_inside war → web: put war in web");
    expect(report).toContain("3. put_inside sql → db: put sql inside db, one level down");
    expect(report).toContain("4. open db: drew db open, with the 1 box inside it");

    const shut = await buildDiagram("site.json", text!, { ops: [{ op: "close", id: "db" }] });
    expect(at(parsed(shut.text), "db").kind).toBe("uml-node");
    expect(at(parsed(shut.text), "sql").parentId).toBe("db");
  });

  it("says why a box can't open, close or take another in", async () => {
    const doc = { version: 1, nodes: [box("a", "A", 0, 0), box("g", "G", 300, 0, { kind: "group", w: 300, h: 200 }), box("in", "In", 40, 60, { parentId: "g" })], edges: [] };
    const reason = async (op: Record<string, unknown>) => (await buildDiagram("d.json", json(doc), { ops: [op] })).refused[0]!.reason;
    expect(await reason({ op: "open", id: "a" })).toMatch(/nothing in it, and a "service" has no frame of its own/);
    expect(await reason({ op: "open", id: "g" })).toBe("g is drawn open already");
    expect(await reason({ op: "close", id: "a" })).toBe("a is drawn closed already");
    expect(await reason({ op: "close", id: "g" })).toMatch(/give the kind of box it becomes as kind/);
    expect(await reason({ op: "put_inside", ids: ["in"], frame: "g" })).toBe("in is there already");
    expect(await reason({ op: "put_inside", ids: ["g"], frame: "in" })).toMatch(/in can't hold g/);
    const named = await buildDiagram("d.json", json(doc), { ops: [{ op: "close", id: "g", kind: "system" }] });
    expect(at(parsed(named.text), "g").kind).toBe("system");
  });

  it("makes a chart, puts boxes on it by value, and changes its columns", async () => {
    const { text, report, refused, created } = await buildDiagram("trip.json", json({ version: 1, nodes: [], edges: [] }), {
      ops: [
        { op: "add_chart", label: "A first visit", newId: "trip", axes: { use: "journey", x: { bands: ["Search", "Book"] } } },
        { op: "put_on_chart", chart: "trip", label: "Types a city", at: { x: "Search", y: "Doing" } },
        { op: "put_on_chart", chart: "trip", label: "Hopeful", newId: "mood", at: { x: "Search", y: "Feeling", level: 0.8 } },
        { op: "change_bands", chart: "trip", axis: "x", change: "add", name: "Travel" },
        { op: "change_bands", chart: "trip", axis: "x", change: "rename", band: "Book", name: "Pay" },
        { op: "put_on_chart", id: "mood", at: { level: 0.2 } },
      ],
    });
    expect(refused).toEqual([]);
    expect(created).toEqual(["trip", "types-a-city", "mood"]);
    const doc = parsed(text);
    expect((at(doc, "trip") as unknown as { axes: { x: { bands: Array<{ name: string }> } } }).axes.x.bands.map((b) => b.name)).toEqual(["Search", "Pay", "Travel"]);
    expect(at(doc, "types-a-city")).toMatchObject({ kind: "chart-note", parentId: "trip", at: { x: "Search", y: "Doing" } });
    expect(at(doc, "mood")).toMatchObject({ kind: "chart-point", at: { x: "Search", y: "Feeling", level: 0.2 } });
    expect(report).toContain('1. add_chart "A first visit": added the chart trip');
    expect(report).toContain("4. change_bands trip add: columns are now Search, Book, Travel");
    expect(report).toContain("Layout score");
  });

  it("puts a box from anywhere on a chart, and one on a Wardley map as a component", async () => {
    const both = { version: 1, nodes: [{ id: "m", label: "M", kind: "chart", axes: "wardley", x: 0, y: 0 }, box("s", "S", 1400, 0)], edges: [] };
    const { text, refused } = await buildDiagram("m.json", json(both), {
      ops: [
        { op: "put_on_chart", chart: "m", label: "Power", at: { x: 0.85, y: 0.1 } },
        { op: "put_on_chart", chart: "m", id: "s", at: { x: "Genesis", y: 0.9 } },
      ],
    });
    expect(refused).toEqual([]);
    expect(at(parsed(text), "power").kind).toBe("wardley-component");
    expect(at(parsed(text), "s")).toMatchObject({ kind: "service", parentId: "m" });
  });

  it("says why a chart can't be made, or a value can't be placed", async () => {
    const doc = { version: 1, nodes: [{ id: "c", label: "C", kind: "chart", axes: { use: "journey", x: { bands: ["One"] } }, x: 0, y: 0 }, box("a", "A", 1200, 0)], edges: [] };
    const reason = async (op: Record<string, unknown>) => (await buildDiagram("d.json", json(doc), { ops: [op] })).refused[0]!.reason;
    expect(await reason({ op: "add_chart", label: "X" })).toMatch(/^give axes: a ready-made chart \(quadrant, wardley, journey, blueprint\)/);
    expect(await reason({ op: "add_chart", label: "X", axes: "radar" })).toMatch(/^no ready-made chart is called "radar"/);
    expect(await reason({ op: "put_on_chart", chart: "a", label: "X", at: { x: 1 } })).toBe('a is a "service", not a chart');
    expect(await reason({ op: "put_on_chart", chart: "c", label: "X" })).toMatch(/^give at, what it is worth: x is one of "One"; y is one of "Doing"/);
    expect(await reason({ op: "put_on_chart", chart: "c", label: "X", at: { x: "Two", y: "Doing" } })).toMatch(/^"Two" isn't a column of c/);
    expect(await reason({ op: "put_on_chart", id: "a", at: { x: "One" } })).toMatch(/^a isn't on a chart: give chart/);
    expect(await reason({ op: "change_bands", chart: "c", axis: "x", change: "remove", band: "One" })).toBe("a chart keeps at least one");
    expect(await reason({ op: "change_bands", chart: "c", axis: "y", change: "rename", band: "Selling", name: "X" })).toMatch(/^c has no row called "Selling": it has Doing/);
  });

  it("makes a map from an outline, grows it, folds it and draws it the other way", async () => {
    const { text, report, refused, created } = await buildDiagram("trip.json", json({ version: 1, nodes: [box("api", "API", 0, 0)], edges: [] }), {
      ops: [
        { op: "add_map", label: "School trip", newId: "trip", text: "- Travel\n  - Coach\n- Food\n- People" },
        { op: "add_below", id: "food", label: "Lunch boxes" },
        { op: "add_beside", id: "coach", label: "Train", side: "before" },
        { op: "add_outline", under: "people", text: "- Teachers\n- Parents" },
        { op: "move_under", id: "coach", parent: "food" },
        { op: "close", id: "people" },
        { op: "connect", from: "train", to: "api" },
        { op: "change_map", id: "food", style: "fishbone" },
      ],
    });
    expect(refused).toEqual([]);
    expect(created).toEqual(["trip", "travel", "coach", "food", "people", "lunch-boxes", "train", "teachers", "parents"]);
    const doc = parsed(text);
    expect(at(doc, "trip")).toMatchObject({ kind: "fish-cause", label: "School trip" });
    expect(at(doc, "people")).toMatchObject({ collapsed: true });
    const under = (id: string) => (doc.edges as Array<{ source: string; target: string; relation?: string }>).filter((e) => e.source === id && e.relation === "fish-bone").map((e) => e.target).sort((a, b) => at(doc, a).y - at(doc, b).y);
    expect(under("food")).toEqual(["lunch-boxes", "coach"]);
    expect(under("travel")).toEqual(["train"]);
    expect(report).toContain('1. add_map "School trip": added the mind-map trip, with 3 main branches and 5 topics in all');
    expect(report).toContain("6. close people: folded away the 2 under people");
    // The API made room for the spine. The map's own topics shifting about is no news.
    expect(report).toContain("Moved on the canvas: api.");
  });

  it("starts a fishbone with the usual categories when none are given", async () => {
    const { text } = await buildDiagram("d.json", json({ version: 1, nodes: [], edges: [] }), { ops: [{ op: "add_map", style: "fishbone-service", label: "Long queue" }] });
    expect(parsed(text).nodes.map((n) => n.label)).toEqual(["Long queue", "Policy", "Process", "People", "Place"]);
  });

  it("draws who reports to whom, a line for each person and their job", async () => {
    const { text, report, refused } = await buildDiagram("d.json", json({ version: 1, nodes: [], edges: [] }), {
      ops: [
        { op: "add_map", style: "org-chart", newId: "ada", text: "- Ada Quist, Director\n  - Omar Haddad, Head baker\n    - Vacant, Night baker\n  - Grace Lim (Shop manager)" },
        { op: "add_below", id: "grace-lim", label: "Eli Stone, Counter", newId: "eli" },
        { op: "move_under", id: "vacant", parent: "grace-lim" },
        { op: "reorder", ids: ["grace-lim", "omar-haddad"] },
      ],
    });
    expect(refused).toEqual([]);
    const doc = parsed(text);
    expect(at(doc, "ada")).toMatchObject({ kind: "org-person", label: "Ada Quist", description: "Director" });
    expect(at(doc, "vacant")).toMatchObject({ description: "Night baker", status: "planned" });
    expect(at(doc, "eli")).toMatchObject({ label: "Eli Stone", description: "Counter" });
    expect(at(doc, "grace-lim").x).toBeLessThan(at(doc, "omar-haddad").x);
    expect((doc.edges as Array<{ target: string; source: string; relation?: string }>).find((e) => e.target === "vacant")).toMatchObject({ source: "grace-lim", relation: "org-line" });
    expect(report).toContain('added the org-chart ada, with 2 people under the head and 4 in all');
    const turned = await buildDiagram("d.json", text!, { ops: [{ op: "change_map", id: "ada", style: "mind-map" }] });
    expect(at(parsed(turned.text), "ada").kind).toBe("mind-topic");
    expect((await buildDiagram("d.json", text!, { ops: [{ op: "change_map", id: "ada", sides: "left" }] })).refused[0]!.reason).toMatch(/runs down from its head/);
  });

  it("says why a map can't be changed that way", async () => {
    const map = { version: 1, nodes: [box("a", "A", 0, 0), { id: "m", label: "M", kind: "fish-cause", x: 600, y: 0 }, { id: "t", label: "T", kind: "fish-cause" }], edges: [{ id: "e", source: "m", target: "t", relation: "fish-bone" }] };
    const reason = async (op: Record<string, unknown>) => (await buildDiagram("d.json", json(map), { ops: [op] })).refused[0]!.reason;
    expect(await reason({ op: "add_map" })).toMatch(/^give label, what is in the middle, or text/);
    expect(await reason({ op: "add_map", label: "X", style: "tree" })).toMatch(/^style is mind-map, fishbone, fishbone-service, fishbone-support, org-chart, not "tree"/);
    expect(await reason({ op: "change_map", id: "a", sides: "left" })).toMatch(/^a is a "service", not a topic/);
    expect(await reason({ op: "change_map", id: "t" })).toMatch(/^give style .* sides .* or levels/);
    expect(await reason({ op: "change_map", id: "t", style: "fishbone" })).toBe("m is a fishbone already");
    expect(await reason({ op: "change_map", id: "t", sides: "left" })).toMatch(/both sides of its spine/);
    expect(await reason({ op: "change_map", id: "t", levels: 0 })).toMatch(/^levels is a whole number from 1/);
    expect(await reason({ op: "group", ids: ["t"] })).toMatch(/^t is a branch of a map.*group m, the middle/);
    expect(await reason({ op: "put_inside", ids: ["t"], frame: "a" })).toMatch(/^t is a branch of a map.*put m, the middle, there/);
    expect(await reason({ op: "move_under", id: "a", parent: "t" })).toMatch(/^a is a "service" and t a topic of a map.*connect joins/);
    expect(await reason({ op: "open", id: "t" })).toBe("t has nothing under it to show");
  });

  it("moves later work along, keeps a baseline, and says how one task waits on another", async () => {
    const task = (id: string, startDate: string, date: string) => ({ ...box(id, id, 0, 0, { kind: "task" }), startDate, date });
    const plan = {
      version: 1,
      nodes: [{ ...task("a", "2099-01-05", "2099-01-14"), x: 0 }, { ...task("b", "2099-01-12", "2099-01-14"), x: 300 }, { ...task("c", "2099-01-12", "2099-01-13"), x: 600 }],
      edges: [line("a", "b")],
    };
    const { text, report } = await buildDiagram("plan.json", json(plan), {
      ops: [{ op: "set_baseline" }, { op: "move_along" }, { op: "connect", from: "a", to: "c", dependency: "start-start", lag: 7 }, { op: "connect", from: "a", to: "b", lag: 2 }],
    });
    const doc = parsed(text) as unknown as { nodes: Array<Record<string, unknown>>; edges: Array<Record<string, unknown>>; settings: Record<string, unknown> };
    // Thursday the 15th is the first day after a is done; three weekdays from there.
    expect(doc.nodes[1]).toMatchObject({ startDate: "2099-01-15", date: "2099-01-19", baseline: { startDate: "2099-01-12", date: "2099-01-14" } });
    expect(doc.settings.baseline).toMatchObject({ finish: "2099-01-14" });
    expect(doc.edges.find((e) => e.target === "c")).toMatchObject({ dependency: "start-start", lag: 7 });
    expect(doc.edges.find((e) => e.target === "b")).toMatchObject({ id: "a-b", lag: 2 });
    expect(report).toContain("1. set_baseline: kept the dates as they are as the baseline, which ends 2099-01-14.");
    expect(report).toContain("2. move_along: gave 1 piece of later work the first dates that work: b 2099-01-15 to 2099-01-19.");
    expect(report).toContain("4. connect a → b: line a-b from a to b now waits +2 days.");
    expect(report).toMatch(/^Plan: \d+ days late\. Ends 2099-/m);
  });

  it("says why a plan can't be changed that way", async () => {
    const reason = async (op: Record<string, unknown>) => (await buildDiagram("shop.json", json(shop), { ops: [op] })).refused[0]!.reason;
    expect(await reason({ op: "move_along" })).toBe("nothing starts before what it waits on is done");
    expect(await reason({ op: "set_baseline" })).toBe("no task or milestone has a date to keep");
    expect(await reason({ op: "set_baseline", clear: true })).toBe("there is no baseline to clear");
    expect(await reason({ op: "connect", from: "ship", to: "bill", lag: 2 })).toMatch(/^dependency and lag are for lines between tasks/);
  });
});

describe("buildDiagram: fix_checks", () => {
  const model = {
    version: 1,
    nodes: [box("a", "Order", 0, 0, { kind: "uml-class" }), box("b", "Line", 300, 0, { kind: "uml-class" }), box("i", "Payable", 0, 300, { kind: "uml-interface" })],
    edges: [line("a", "b", { endLabel: "5..2" }), line("a", "i", { relation: "uml-generalization" })],
  };

  it("makes what the checks have one right answer for, and names it", async () => {
    const { text, report, refused } = await buildDiagram("model.json", json(model), { ops: [{ op: "fix_checks" }] });
    expect(refused).toEqual([]);
    const doc = parsed(text) as unknown as { edges: Array<Record<string, unknown>> };
    expect(doc.edges.map((e) => [e.endLabel, e.relation])).toEqual([["2..5", undefined], [undefined, "uml-realization"]]);
    expect(report).toContain('put right 2 findings: uml-count ("5..2" ends before it starts');
    expect(report).toContain("make it a realization");
    expect(report).toContain("Nothing that was there moved.");
  });

  it("makes one rule's, or one box's", async () => {
    const only = async (op: Record<string, unknown>) => (parsed((await buildDiagram("model.json", json(model), { ops: [{ op: "fix_checks", ...op }] })).text) as unknown as { edges: Array<Record<string, unknown>> }).edges.map((e) => [e.endLabel, e.relation]);
    expect(await only({ rule: "uml-count" })).toEqual([["2..5", undefined], [undefined, "uml-generalization"]]);
    expect(await only({ id: "i" })).toEqual([["5..2", undefined], [undefined, "uml-realization"]]);
  });

  it("folds nothing with the rest, and what is too much for one view when it is asked for by name", async () => {
    const nodes = Array.from({ length: 5 }, (_, g) => [box(`g${g}`, `Group ${g}`, g * 1100, 0, { kind: "group", w: 960, h: 760 }), ...Array.from({ length: 6 }, (_, i) => box(`g${g}n${i}`, `Box ${g}.${i}`, 40 + (i % 3) * 300, 60 + Math.floor(i / 3) * 300, { parentId: `g${g}` }))]).flat();
    const edges = Array.from({ length: 5 }, (_, g) => [1, 2].flatMap((k) => Array.from({ length: 6 }, (_, i) => ({ id: `e${g}-${i}-${k}`, source: `g${g}n${i}`, target: `g${g}n${(i + k) % 6}` })))).flat();
    const doc = { version: 1, nodes, edges };
    const check = checkDiagram("shop.json", json(doc));
    expect(check).toContain('info crowded-level: 30 boxes and 60 lines on the top level: more than can be read at once (g0) Could: fold "Group 0", leaving 25 boxes and 48 lines.');
    expect(check).toContain('What follows "Could:" changes only what is seen');
    expect((await buildDiagram("shop.json", json(doc), { ops: [{ op: "fix_checks" }] })).refused[0]!.reason).toContain("crowded-level only offers a change of what is seen");
    const { text } = await buildDiagram("shop.json", json(doc), { ops: [{ op: "fix_checks", rule: "crowded-level" }] });
    const folded = (JSON.parse(text!) as { nodes: Array<{ id: string; collapsed?: boolean }> }).nodes.filter((n) => n.collapsed).map((n) => n.id);
    // As many as it takes, and no more.
    expect(folded).toEqual(["g0", "g1"]);
  });

  it("says why it changed nothing", async () => {
    const reason = async (op: Record<string, unknown>) => (await buildDiagram("shop.json", json(shop), { ops: [op] })).refused[0]!.reason;
    expect(await reason({ op: "fix_checks" })).toBe("no check here has a fix of its own to make");
    expect(await reason({ op: "fix_checks", rule: "tidy" })).toBe('no check is called "tidy": validate_better_diagram names each one it finds');
  });

  it("works on a sequence, which nothing else here does", async () => {
    const talk = {
      version: 1,
      participants: [{ id: "a", label: "Web" }, { id: "b", label: "API" }],
      messages: [{ id: "m1", from: "a", to: "b", label: "ask" }, { id: "m2", from: "b", to: "a", label: "answer", style: "reply" }],
      fragments: [{ id: "f", kind: "alt", label: "signed in", from: "m1", to: "m2" }],
    };
    const { text, report } = await buildDiagram("talk.json", json(talk), { ops: [{ op: "fix_checks" }] });
    expect(JSON.parse(text!).fragments[0].kind).toBe("opt");
    expect(report).toBe('In talk.json:\n1. fix_checks: put right 1 finding: seq-one-branch (The alt "signed in" has one branch): make it an opt.');
    expect((await buildDiagram("talk.json", text!, { ops: [{ op: "fix_checks" }] })).report).toBe("Nothing was changed in talk.json: no check here has a fix of its own to make.");
    expect((await buildDiagram("talk.json", json(talk), { ops: [{ op: "fix_checks" }, { op: "add_below", id: "a", label: "x" }] })).report).toContain("fix_checks alone works on one");
  });
});
