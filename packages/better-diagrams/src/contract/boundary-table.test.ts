import { describe, expect, it } from "vitest";
import { boundaryTable, hasBoundaryTable } from "./boundary-table";
import { validateTemplate, type DiagramTemplate } from "./schema";

const node = (id: string, more: Record<string, unknown> = {}) => ({ id, label: id, kind: "service", x: 0, y: 0, w: 170, h: 76, ...more });
const line = (source: string, target: string, label = "", more: Record<string, unknown> = {}) => ({ id: `${source}-${target}`, source, target, label, ...more });

/** A shop with two parts and an API of its own, in a platform group, and a mailer nothing is said about but its line. */
const doc = (more: Record<string, unknown> = {}): DiagramTemplate =>
  validateTemplate({
    version: 1,
    nodes: [
      node("web", { label: "Web store", kind: "frontend" }),
      node("platform", { kind: "group", w: 800, h: 600 }),
      node("shop", { parentId: "platform" }),
      node("cart", { parentId: "shop" }),
      node("orders", { parentId: "shop" }),
      node("api", { parentId: "shop", outside: "right", label: "Orders API" }),
      node("db", { label: "Orders database", kind: "database" }),
      node("mailer"),
      node("printer"),
    ],
    edges: [
      line("web", "cart", "adds to", { tech: "REST" }),
      { ...line("web", "orders", "tracks"), id: "tracks" },
      line("orders", "db", "writes", { tech: "SQL" }),
      line("orders", "api", "serves"),
      line("cart", "orders", "becomes"),
      line("mailer", "printer", "prints"),
    ],
    ...more,
  });

const read = (t: DiagramTemplate) =>
  boundaryTable(t).map(({ node: box, path, rows }) => ({
    box: box.id,
    in: path.map((n) => n.id),
    rows: rows.map((r) => [r.side, r.node.id, ...r.connections.map((c) => `${c.label} [${c.tech}] ${c.to.id}`)]),
  }));

describe("boundaryTable", () => {
  it("has a section for each box and group with something round it, a box before what is inside it", () => {
    expect(read(doc())).toEqual([
      {
        box: "platform",
        in: [],
        rows: [
          ["left", "web", "adds to [REST] shop", "tracks [] shop"],
          ["bottom", "db", "writes [SQL] shop"],
        ],
      },
      {
        box: "shop",
        in: ["platform"],
        rows: [
          ["left", "web", "adds to [REST] cart", "tracks [] orders"],
          ["right", "api", "serves [] orders"],
          ["bottom", "db", "writes [SQL] orders"],
        ],
      },
    ]);
  });

  it("takes in what is joined to a box alone once the document infers it", () => {
    const boxes = (t: DiagramTemplate) => boundaryTable(t).map((s) => s.node.id);
    expect(boxes(doc())).not.toContain("mailer");
    const inferred = doc({ settings: { inferBoundary: true } });
    expect(boxes(inferred)).toEqual(expect.arrayContaining(["mailer", "printer"]));
    expect(boundaryTable(inferred, { closedKinds: ["service"] }).map((s) => s.node.id)).not.toContain("mailer");
  });

  it("follows the level: the side something was put on, and what was hidden from it", () => {
    const shop = (view: Record<string, unknown>) => read(doc({ meta: { views: { shop: view } } })).find((s) => s.box === "shop")!.rows.map(([side, id]) => `${side} ${id}`);
    expect(shop({ sides: { "ghost:db": "right" } })).toEqual(["left web", "right db", "right api"]);
    expect(shop({ shown: { "ghost:web": false } })).toEqual(["right api", "bottom db"]);
  });

  it("leaves out what the provider selection hides", () => {
    const zoned = (active: string) =>
      doc({
        zones: [{ id: "cloud", label: "Cloud", shape: "rect", provider: active, providers: ["aws", "azure"], x: 0, y: 0, w: 900, h: 900 }],
        nodes: doc().nodes.map((n) => (n.id === "db" ? { ...n, zoneId: "cloud", providers: ["aws"] } : n)),
      });
    const beside = (t: DiagramTemplate) => boundaryTable(t).flatMap((s) => s.rows.map((r) => r.node.id));
    expect(beside(zoned("aws"))).toContain("db");
    expect(beside(zoned("azure"))).not.toContain("db");
  });

  it("says one line once, and says a function's sides are its own", () => {
    const twice = doc({ edges: [line("web", "cart", "adds to"), { ...line("web", "cart", "adds to"), id: "again" }] });
    expect(read(twice).find((s) => s.box === "shop")!.rows[0]).toEqual(["left", "web", "adds to [] cart"]);
    const fn = doc({ nodes: doc().nodes.map((n) => (n.id === "shop" ? { ...n, kind: "idef0-function" } : n)) });
    expect(boundaryTable(fn).map((s) => [s.node.id, s.functions])).toEqual([["platform", false], ["shop", true]]);
  });

  it("is empty for a document of boxes with nothing in them", () => {
    const flat = doc({ nodes: [node("a"), node("b")], edges: [line("a", "b")] });
    expect(boundaryTable(flat)).toEqual([]);
    expect(hasBoundaryTable(flat)).toBe(false);
    expect(hasBoundaryTable(doc())).toBe(true);
  });
});
